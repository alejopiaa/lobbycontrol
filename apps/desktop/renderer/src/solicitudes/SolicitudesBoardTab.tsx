import {
  ApplicationError,
  SolicitudesApplicationService,
  type SolicitudesGateway,
} from "@lobbycontrol/application";
import type { SolicitudListInput, SolicitudListItem } from "@lobbycontrol/contracts";
import {
  Button,
  EmptyState,
  ErrorState,
  StatusIndicator,
  TableSkeleton,
  UniversalFilterBar,
  UniversalMasterDetail,
  cn,
  type FilterTokenDef,
} from "@lobbycontrol/ui";
import { ArrowRight } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSession } from "../session/SessionContext";
import {
  formatShortDate,
  formatTimeLabel,
  resolveSolicitudCompliance,
  resolveStatusTone,
} from "../shared/status-semantics";
import { TruncatedText } from "../shared/TruncatedText";
import { useDelayedLoading } from "../shared/use-delayed-loading";
import type { UseQueryFiltersResult } from "../shared/use-query-filters";
import { useSubjectScopeFilters } from "../shared/use-subject-scope-filters";
import { SolicitudDetailModal } from "./SolicitudDetailModal";
import { SOLICITUDES_COMPLIANCE_OPTIONS, type SolicitudesFilterState } from "./solicitudes-filters";

const COLUMN_PAGE_SIZE = 10;

function defaultSolicitudesService(): SolicitudesApplicationService {
  const gateway: SolicitudesGateway = {
    ...window.lobbyControl.solicitudes,
    selectSaveTarget: window.lobbyControl.desktop.selectSaveTarget,
    generateExcel: window.lobbyControl.desktop.generateExcel,
    generatePdf: window.lobbyControl.desktop.generatePdf,
    revealArtifact: window.lobbyControl.desktop.revealArtifact,
  };
  return new SolicitudesApplicationService(gateway);
}

function publicFailure(error: unknown): ApplicationError {
  return error instanceof ApplicationError
    ? error
    : new ApplicationError(
        "BOARD_UNAVAILABLE",
        "No fue posible cargar las etapas del tablero.",
        true,
        crypto.randomUUID(),
      );
}

interface LaneState {
  readonly items: readonly SolicitudListItem[];
  readonly total: number;
  readonly page: number;
  readonly loadingMore: boolean;
}

const INITIAL_LANE: LaneState = {
  items: [],
  total: 0,
  page: 1,
  loadingMore: false,
};

type BoardStageKey = "pending" | "agenda" | "suspended" | "toPublish";

function getLocalTodayIso(): string {
  const now = new Date();
  const year = String(now.getFullYear());
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

interface BoardLaneSectionProps {
  readonly ariaLabel: string;
  readonly title: string;
  readonly dotClassName: string;
  readonly badgeClassName: string;
  readonly lane: LaneState;
  readonly emptyTitle: string;
  readonly emptyDescription: string;
  readonly onOpenTable: () => void;
  readonly onLoadMore: () => void;
  readonly renderCard: (row: SolicitudListItem) => ReactNode;
}

function BoardLaneSection({
  ariaLabel,
  badgeClassName,
  dotClassName,
  emptyDescription,
  emptyTitle,
  lane,
  onLoadMore,
  onOpenTable,
  renderCard,
  title,
}: BoardLaneSectionProps) {
  return (
    <section
      aria-label={ariaLabel}
      className="flex flex-col overflow-hidden rounded-xl border border-border bg-surface/70"
    >
      <header className="flex items-center justify-between gap-2 border-b border-border bg-surface px-3.5 py-3">
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className={cn("size-2.5 rounded-full", dotClassName)} />
          <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-foreground">
            {title}
          </h2>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={cn("rounded-full px-2 py-0.5 font-mono text-xs font-bold", badgeClassName)}
          >
            {lane.total}
          </span>
          <button
            className="inline-flex items-center gap-0.5 font-mono text-xs text-primary hover:underline"
            onClick={onOpenTable}
            title="Ver en tabla"
            type="button"
          >
            <span>Tabla</span>
            <ArrowRight aria-hidden="true" className="size-3" />
          </button>
        </div>
      </header>

      <div className="flex-1 space-y-2.5 p-3">
        {lane.items.length === 0 ? (
          <EmptyState description={emptyDescription} title={emptyTitle} />
        ) : (
          <ul className="space-y-2.5">
            {lane.items.map((row) => (
              <li key={row.id}>{renderCard(row)}</li>
            ))}
          </ul>
        )}

        {lane.items.length < lane.total ? (
          <Button
            className="w-full"
            disabled={lane.loadingMore}
            onClick={onLoadMore}
            size="sm"
            variant="secondary"
          >
            {lane.loadingMore
              ? "Cargando..."
              : `Cargar más (${lane.total - lane.items.length} restantes)`}
          </Button>
        ) : null}
      </div>
    </section>
  );
}

/** Propiedades de la pestaña de tablero Kanban por etapas operativas de solicitudes. */
export interface SolicitudesBoardTabProps {
  readonly solicitudesService?: SolicitudesApplicationService | undefined;
  /** Estado de filtros compartido con el contenedor de pestañas padre. */
  readonly externalFilterState: UseQueryFiltersResult<SolicitudesFilterState>;
  readonly relatedFilter: string;
  readonly onClearExternalFilters: () => void;
  readonly onNavigatePorPublicar: () => void;
  /** Aplica un filtro de estado y conmuta a la vista tabular de solicitudes. */
  readonly onApplyStatusAndOpenSolicitudes: (status: string) => void;
  readonly onOpenPublicadaFolio: (folio: string) => void;
  /** Informa al contenedor la suma total de gestiones en los cuatro carriles. */
  readonly onTotalChange?: ((total: number) => void) | undefined;
}

/**
 * Vista de tablero en 4 carriles (por responder, agenda, suspendidas y por publicar) con carga incremental por etapa.
 *
 * @param props - Filtros compartidos, servicio y callbacks de navegación cruzada.
 */
export function SolicitudesBoardTab({
  externalFilterState,
  onApplyStatusAndOpenSolicitudes,
  onClearExternalFilters,
  onNavigatePorPublicar,
  onOpenPublicadaFolio,
  onTotalChange,
  relatedFilter,
  solicitudesService: suppliedSolicitudesService,
}: SolicitudesBoardTabProps) {
  const { session } = useSession();
  const solicitudesService = useMemo(
    () => suppliedSolicitudesService ?? defaultSolicitudesService(),
    [suppliedSolicitudesService],
  );
  const { debouncedFilters, filters, patchFilters, setFilter } = externalFilterState;

  const [pendingLane, setPendingLane] = useState<LaneState>(INITIAL_LANE);
  const [agendaLane, setAgendaLane] = useState<LaneState>(INITIAL_LANE);
  const [suspendedLane, setSuspendedLane] = useState<LaneState>(INITIAL_LANE);
  const [toPublishLane, setToPublishLane] = useState<LaneState>(INITIAL_LANE);

  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<ApplicationError | null>(null);
  const [selectedSolicitud, setSelectedSolicitud] = useState<{
    readonly item: SolicitudListItem;
    readonly mode: "solicitudes" | "por-publicar";
  } | null>(null);

  const requestVersion = useRef(0);
  const detailTrigger = useRef<HTMLButtonElement | null>(null);
  // Estabiliza la referencia del callback para que cambios de identidad del padre no relancen los 4 listados.
  const onTotalChangeRef = useRef(onTotalChange);
  useEffect(() => {
    onTotalChangeRef.current = onTotalChange;
  }, [onTotalChange]);

  const baseQuery = useMemo<Omit<SolicitudListInput, "page" | "limit">>(() => {
    const validity =
      debouncedFilters.validity === "vigentes"
        ? "current"
        : debouncedFilters.validity === "no_vigentes"
          ? "expired"
          : "all";
    return {
      folio: "",
      sujetoPasivo: debouncedFilters.sujetoPasivo,
      sujetoActivo: relatedFilter,
      materia: "",
      status: "",
      validity,
      dateFrom: debouncedFilters.dateFrom,
      dateTo: debouncedFilters.dateTo,
      ...(debouncedFilters.direction ? { direction: debouncedFilters.direction } : {}),
      ...(debouncedFilters.position ? { position: debouncedFilters.position } : {}),
      ...(debouncedFilters.compliance ? { compliance: debouncedFilters.compliance } : {}),
      ...(debouncedFilters.search.trim() ? { search: debouncedFilters.search.trim() } : {}),
    };
  }, [
    debouncedFilters.compliance,
    debouncedFilters.dateFrom,
    debouncedFilters.dateTo,
    debouncedFilters.direction,
    debouncedFilters.sujetoPasivo,
    debouncedFilters.position,
    debouncedFilters.search,
    debouncedFilters.validity,
    relatedFilter,
  ]);

  const queryForStage = useCallback(
    (stage: BoardStageKey, page: number): SolicitudListInput => {
      const common = { ...baseQuery, page, limit: COLUMN_PAGE_SIZE };
      if (stage === "pending") return { ...common, status: "Ingresada" };
      if (stage === "agenda") return { ...common, boardStage: "scheduled_future" };
      if (stage === "suspended") return { ...common, status: "Suspendida" };
      return { ...common, boardStage: "pending_publication_past" };
    },
    [baseQuery],
  );

  const loadBoard = useCallback(async () => {
    // Descarta respuestas obsoletas si llegan nuevos cambios de filtros durante las 4 consultas paralelas.
    const version = ++requestVersion.current;
    setLoading(true);
    setError(null);
    try {
      const [pendingRes, agendaRes, suspendedRes, toPublishRes] = await Promise.all([
        solicitudesService.list(queryForStage("pending", 1)),
        solicitudesService.list(queryForStage("agenda", 1)),
        solicitudesService.list(queryForStage("suspended", 1)),
        solicitudesService.list(queryForStage("toPublish", 1)),
      ]);
      if (requestVersion.current !== version) return;
      setPendingLane({
        items: pendingRes.items,
        total: pendingRes.total,
        page: 1,
        loadingMore: false,
      });
      setAgendaLane({
        items: agendaRes.items,
        total: agendaRes.total,
        page: 1,
        loadingMore: false,
      });
      setSuspendedLane({
        items: suspendedRes.items,
        total: suspendedRes.total,
        page: 1,
        loadingMore: false,
      });
      setToPublishLane({
        items: toPublishRes.items,
        total: toPublishRes.total,
        page: 1,
        loadingMore: false,
      });
      onTotalChangeRef.current?.(
        pendingRes.total + agendaRes.total + suspendedRes.total + toPublishRes.total,
      );
      setHasLoaded(true);
    } catch (caught) {
      if (requestVersion.current !== version) return;
      setError(publicFailure(caught));
    } finally {
      if (requestVersion.current === version) setLoading(false);
    }
  }, [queryForStage, solicitudesService]);

  useEffect(() => {
    // Difiere la carga en una microtareas y avanza requestVersion al desmontar para cancelar respuestas tardías.
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadBoard();
    });
    return () => {
      active = false;
      requestVersion.current += 1;
    };
  }, [loadBoard, session?.representation?.rut]);

  const loadMoreStage = useCallback(
    async (stage: BoardStageKey) => {
      const laneMap: Record<BoardStageKey, { lane: LaneState; setLane: typeof setPendingLane }> = {
        pending: { lane: pendingLane, setLane: setPendingLane },
        agenda: { lane: agendaLane, setLane: setAgendaLane },
        suspended: { lane: suspendedLane, setLane: setSuspendedLane },
        toPublish: { lane: toPublishLane, setLane: setToPublishLane },
      };
      const { lane, setLane } = laneMap[stage];
      if (lane.loadingMore || lane.items.length >= lane.total) return;
      const nextPage = lane.page + 1;
      setLane((prev) => ({ ...prev, loadingMore: true }));
      try {
        const res = await solicitudesService.list(queryForStage(stage, nextPage));
        setLane((prev) => ({
          items: [...prev.items, ...res.items],
          total: res.total,
          page: nextPage,
          loadingMore: false,
        }));
      } catch {
        setLane((prev) => ({ ...prev, loadingMore: false }));
      }
    },
    [agendaLane, pendingLane, queryForStage, solicitudesService, suspendedLane, toPublishLane],
  );

  const scopeTokens = useSubjectScopeFilters({
    state: filters,
    onChange: patchFilters,
    dateRangeLabel: "Fecha",
  });

  const filterTokens = useMemo<ReadonlyArray<FilterTokenDef>>(
    () => [
      ...scopeTokens,
      {
        id: "compliance",
        label: "Plazo",
        activeLabel: false,
        kind: "select",
        value: filters.compliance,
        options: [...SOLICITUDES_COMPLIANCE_OPTIONS],
        onChange: (nextVal) => setFilter("compliance", nextVal),
        onClear: () => setFilter("compliance", ""),
      },
    ],
    [filters.compliance, scopeTokens, setFilter],
  );

  const totalBoardCount = hasLoaded
    ? pendingLane.total + agendaLane.total + suspendedLane.total + toPublishLane.total
    : null;
  const isInitialLoading = loading && !hasLoaded;
  const showSkeleton = useDelayedLoading(isInitialLoading, 140);
  const todayIso = getLocalTodayIso();

  const openCardModal = (
    event: React.MouseEvent<HTMLButtonElement>,
    row: SolicitudListItem,
    mode: "solicitudes" | "por-publicar",
  ) => {
    detailTrigger.current = event.currentTarget;
    setSelectedSolicitud({ item: row, mode });
  };

  return (
    <div className="space-y-5">
      <UniversalFilterBar
        countLabel="gestiones pendientes"
        onClearAll={onClearExternalFilters}
        onSearchChange={(next) => setFilter("search", next)}
        searchPlaceholder="Folio, Sujeto Activo, RUT o Materia..."
        searchValue={filters.search}
        tokens={filterTokens}
        totalCount={totalBoardCount}
      />

      {isInitialLoading ? (
        <TableSkeleton visible={showSkeleton} />
      ) : error && !hasLoaded ? (
        <ErrorState
          action={
            <Button onClick={() => void loadBoard()} size="sm" variant="secondary">
              Reintentar
            </Button>
          }
          description={error.message}
          title="Tablero no disponible"
        />
      ) : (
        <UniversalMasterDetail
          inspector={
            <SolicitudDetailModal
              mode={selectedSolicitud?.mode}
              onClose={() => setSelectedSolicitud(null)}
              onOpenPublicadaFolio={onOpenPublicadaFolio}
              returnFocusRef={detailTrigger}
              selected={selectedSolicitud?.item ?? null}
            />
          }
        >
          <div
            className={cn(
              "grid grid-cols-1 gap-4 md:grid-cols-2",
              selectedSolicitud ? "xl:grid-cols-2" : "xl:grid-cols-4",
              loading
                ? "opacity-65 transition-opacity duration-150 motion-reduce:transition-none"
                : "lc-view-enter",
            )}
          >
            <BoardLaneSection
              ariaLabel="1. Por Responder"
              badgeClassName="bg-danger-soft text-danger"
              dotClassName="bg-danger"
              emptyDescription="Sin solicitudes ingresadas para los filtros actuales."
              emptyTitle="Sin pendientes"
              lane={pendingLane}
              onLoadMore={() => void loadMoreStage("pending")}
              onOpenTable={() => onApplyStatusAndOpenSolicitudes("Ingresada")}
              renderCard={(row) => {
                const plazo = resolveSolicitudCompliance(row, { mode: "solicitudes" });
                const isOverdue = plazo.code === "FDP";
                return (
                  <button
                    className={cn(
                      "w-full space-y-1.5 rounded-lg border bg-background p-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
                      isOverdue ? "border-danger/45" : "border-border",
                    )}
                    onClick={(event) => openCardModal(event, row, "solicitudes")}
                    type="button"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-foreground">
                        {row.folio ?? "Sin folio"}
                      </span>
                      <StatusIndicator label={plazo.code} tone={plazo.tone} />
                    </div>
                    <TruncatedText
                      className="truncate text-sm font-semibold text-foreground"
                      text={row.sujetoPasivo}
                    />
                    <TruncatedText
                      className="truncate text-xs text-muted-foreground"
                      text={row.cleanPosition ?? row.position}
                    />
                    <TruncatedText
                      className="line-clamp-2 text-xs text-muted-foreground"
                      text={row.detalleMateria ?? row.materia}
                    />
                    <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-1.5 font-mono text-xs text-muted-foreground">
                      <span>Ing. {formatShortDate(row.entryDate)}</span>
                      <span title={plazo.tooltip}>{plazo.detail}</span>
                    </div>
                  </button>
                );
              }}
              title="1. Por Responder"
            />

            <BoardLaneSection
              ariaLabel="2. En Agenda"
              badgeClassName="bg-primary-soft text-primary"
              dotClassName="bg-primary"
              emptyDescription="Sin audiencias aceptadas programadas desde hoy en adelante."
              emptyTitle="Sin agenda próxima"
              lane={agendaLane}
              onLoadMore={() => void loadMoreStage("agenda")}
              onOpenTable={() => onApplyStatusAndOpenSolicitudes("Aceptada")}
              renderCard={(row) => {
                const scheduledIso = row.scheduledDate?.slice(0, 10) ?? "";
                const isToday = scheduledIso === todayIso;
                return (
                  <button
                    className={cn(
                      "w-full space-y-1.5 rounded-lg border bg-background p-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
                      isToday ? "border-primary ring-1 ring-primary/30" : "border-border",
                    )}
                    onClick={(event) => openCardModal(event, row, "solicitudes")}
                    type="button"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-foreground">
                        {row.folio ?? "Sin folio"}
                      </span>
                      <StatusIndicator
                        label={isToday ? "HOY" : "Aceptada"}
                        tone={isToday ? "primary" : resolveStatusTone(row.status)}
                      />
                    </div>
                    <TruncatedText
                      className="truncate text-sm font-semibold text-foreground"
                      text={row.sujetoPasivo}
                    />
                    <TruncatedText
                      className="truncate text-xs text-muted-foreground"
                      text={row.cleanPosition ?? row.position}
                    />
                    <TruncatedText
                      className="line-clamp-2 text-xs text-muted-foreground"
                      text={row.sujetoActivo ?? row.represented}
                    />
                    <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-1.5 font-mono text-xs text-muted-foreground">
                      <span>Ag. {formatShortDate(row.scheduledDate)}</span>
                      <span>{formatTimeLabel(row.scheduledDate)}</span>
                    </div>
                  </button>
                );
              }}
              title="2. En Agenda"
            />

            <BoardLaneSection
              ariaLabel="3. Suspendidas"
              badgeClassName="bg-warning-soft text-warning-strong"
              dotClassName="bg-warning"
              emptyDescription="Sin audiencias suspendidas en espera de reagendamiento."
              emptyTitle="Sin suspendidas"
              lane={suspendedLane}
              onLoadMore={() => void loadMoreStage("suspended")}
              onOpenTable={() => onApplyStatusAndOpenSolicitudes("Suspendida")}
              renderCard={(row) => {
                const plazo = resolveSolicitudCompliance(row, { mode: "solicitudes" });
                return (
                  <button
                    className="w-full space-y-1.5 rounded-lg border border-warning/45 bg-background p-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                    onClick={(event) => openCardModal(event, row, "solicitudes")}
                    type="button"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-foreground">
                        {row.folio ?? "Sin folio"}
                      </span>
                      <StatusIndicator label={row.status ?? "Suspendida"} tone="warning" />
                    </div>
                    <TruncatedText
                      className="truncate text-sm font-semibold text-foreground"
                      text={row.sujetoPasivo}
                    />
                    <TruncatedText
                      className="truncate text-xs text-muted-foreground"
                      text={row.cleanPosition ?? row.position}
                    />
                    <TruncatedText
                      className="line-clamp-2 text-xs text-muted-foreground"
                      text={row.detalleMateria ?? row.materia}
                    />
                    <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-1.5 font-mono text-xs text-muted-foreground">
                      <span>Ing. {formatShortDate(row.entryDate)}</span>
                      <span title={plazo.tooltip}>{plazo.code}</span>
                    </div>
                  </button>
                );
              }}
              title="3. Suspendidas"
            />

            <BoardLaneSection
              ariaLabel="4. Por Publicar"
              badgeClassName="bg-info-soft text-info"
              dotClassName="bg-info"
              emptyDescription="Sin audiencias anteriores pendientes de publicación."
              emptyTitle="Al día"
              lane={toPublishLane}
              onLoadMore={() => void loadMoreStage("toPublish")}
              onOpenTable={onNavigatePorPublicar}
              renderCard={(row) => {
                const plazo = resolveSolicitudCompliance(row, { mode: "por-publicar" });
                const isOverdue = plazo.detail.includes("(-");
                return (
                  <button
                    className={cn(
                      "w-full space-y-1.5 rounded-lg border bg-background p-3 text-left transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
                      isOverdue ? "border-danger/45" : "border-border",
                    )}
                    onClick={(event) => openCardModal(event, row, "por-publicar")}
                    type="button"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-foreground">
                        {row.folio ?? "Sin folio"}
                      </span>
                      <StatusIndicator
                        label={isOverdue ? "FDP Pub." : "Por publicar"}
                        tone={isOverdue ? "danger" : "warning"}
                      />
                    </div>
                    <TruncatedText
                      className="truncate text-sm font-semibold text-foreground"
                      text={row.sujetoPasivo}
                    />
                    <TruncatedText
                      className="truncate text-xs text-muted-foreground"
                      text={row.cleanPosition ?? row.position}
                    />
                    <TruncatedText
                      className="line-clamp-2 text-xs text-muted-foreground"
                      text={row.detalleMateria ?? row.materia}
                    />
                    <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-1.5 font-mono text-xs text-muted-foreground">
                      <span>Ag. {formatShortDate(row.scheduledDate)}</span>
                      <span title={plazo.tooltip}>{plazo.detail}</span>
                    </div>
                  </button>
                );
              }}
              title="4. Por Publicar"
            />
          </div>
        </UniversalMasterDetail>
      )}
    </div>
  );
}
