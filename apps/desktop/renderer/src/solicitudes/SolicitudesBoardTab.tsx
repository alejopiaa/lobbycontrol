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
  type SemanticTone,
} from "@lobbycontrol/ui";
import { ArrowRight } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useSession } from "../session/SessionContext";
import {
  formatDisplayFolio,
  formatShortDate,
  formatTimeLabel,
  hasValidDateValue,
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
  readonly active: boolean;
  readonly compact: boolean;
  readonly emptyTitle: string;
  readonly emptyDescription: string;
  readonly onOpenTable: () => void;
  readonly onLoadMore: () => void;
  readonly renderCard: (row: SolicitudListItem) => ReactNode;
}

interface BoardCardProps {
  readonly row: SolicitudListItem;
  readonly badgeLabel: string;
  readonly badgeTone: SemanticTone;
  readonly footerLeft: string;
  readonly footerRight: string;
  readonly footerRightTitle?: string | undefined;
  readonly borderClassName?: string | undefined;
  readonly compact: boolean;
  readonly selected: boolean;
  readonly onClick: (event: React.MouseEvent<HTMLButtonElement>) => void;
}

function BoardCard({
  badgeLabel,
  badgeTone,
  borderClassName,
  compact,
  footerLeft,
  footerRight,
  footerRightTitle,
  onClick,
  row,
  selected,
}: BoardCardProps) {
  const actorText =
    row.sujetoActivo && row.represented
      ? `${row.sujetoActivo} · ${row.represented}`
      : (row.sujetoActivo ?? row.represented ?? "Sin solicitante");

  return (
    <button
      aria-pressed={selected}
      className={cn(
        "w-full min-w-0 rounded-lg border bg-background text-left transition-colors duration-200 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
        compact ? "p-2.5" : "p-3",
        selected
          ? "border-primary bg-primary/8 ring-1 ring-primary hover:bg-primary/10"
          : (borderClassName ?? "border-border"),
      )}
      onClick={onClick}
      type="button"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span
          className="whitespace-nowrap font-mono text-xs font-bold text-foreground"
          title={row.folio ?? undefined}
        >
          {formatDisplayFolio(row.folio)}
        </span>
        <StatusIndicator label={badgeLabel} tone={badgeTone} />
      </div>
      <TruncatedText
        className="mt-1 truncate text-sm font-semibold text-foreground"
        text={row.sujetoPasivo}
      />
      <div
        aria-hidden={compact || undefined}
        className="lc-board-card-details"
        data-compact={compact ? "true" : "false"}
      >
        <div className="space-y-1">
          <TruncatedText
            className="truncate text-xs text-muted-foreground"
            text={row.cleanPosition ?? row.position}
          />
          <TruncatedText className="truncate text-xs text-muted-foreground" text={actorText} />
          <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-1.5 font-mono text-xs text-muted-foreground">
            <span className="truncate">{footerLeft}</span>
            <span className="shrink-0" title={footerRightTitle}>
              {footerRight}
            </span>
          </div>
        </div>
      </div>
    </button>
  );
}

function BoardLaneSection({
  active,
  ariaLabel,
  badgeClassName,
  compact,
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
      className={cn(
        "flex min-w-0 flex-col overflow-hidden rounded-xl border bg-surface/70 transition-all duration-200 motion-reduce:transition-none",
        active
          ? "border-primary/40 shadow-sm"
          : compact
            ? "border-border opacity-85 hover:opacity-100"
            : "border-border",
      )}
    >
      <header
        className={cn(
          "flex min-w-0 items-center justify-between gap-2 border-b border-border bg-surface transition-all duration-200",
          compact ? "px-2.5 py-2.5" : "px-3.5 py-3",
        )}
      >
        <div className="flex min-w-0 items-center gap-2">
          <span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-full", dotClassName)} />
          <h2 className="truncate font-mono text-xs font-bold uppercase tracking-wider text-foreground">
            {title}
          </h2>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span
            className={cn("rounded-full px-2 py-0.5 font-mono text-xs font-bold", badgeClassName)}
          >
            {lane.total}
          </span>
          {!compact ? (
            <button
              className="inline-flex items-center gap-0.5 font-mono text-xs text-primary hover:underline"
              onClick={onOpenTable}
              title="Ver en tabla"
              type="button"
            >
              <span>Tabla</span>
              <ArrowRight aria-hidden="true" className="size-3" />
            </button>
          ) : null}
        </div>
      </header>

      <div
        className={cn("flex-1 space-y-2.5 transition-all duration-200", compact ? "p-2" : "p-3")}
      >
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
    readonly stage: BoardStageKey;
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
      const version = requestVersion.current;
      const nextPage = lane.page + 1;
      setLane((prev) => ({ ...prev, loadingMore: true }));
      try {
        const res = await solicitudesService.list(queryForStage(stage, nextPage));
        if (requestVersion.current !== version) return;
        setLane((prev) => ({
          items: [...prev.items, ...res.items],
          total: res.total,
          page: nextPage,
          loadingMore: false,
        }));
      } catch (caught) {
        if (requestVersion.current !== version) return;
        setLane((prev) => ({ ...prev, loadingMore: false }));
        setError(publicFailure(caught));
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

  const activeLane: BoardStageKey | "none" = selectedSolicitud?.stage ?? "none";

  const openCardModal = (
    event: React.MouseEvent<HTMLButtonElement>,
    row: SolicitudListItem,
    mode: "solicitudes" | "por-publicar",
    stage: BoardStageKey,
  ) => {
    detailTrigger.current = event.currentTarget;
    setSelectedSolicitud({ item: row, mode, stage });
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
        <>
          {error ? (
            <div
              className="flex items-center justify-between gap-3 rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-xs text-danger-strong"
              role="alert"
            >
              <span>{error.message}</span>
              <Button onClick={() => void loadBoard()} size="sm" variant="secondary">
                Reintentar
              </Button>
            </div>
          ) : null}
          <UniversalMasterDetail
            inspector={
              <SolicitudDetailModal
                mode={selectedSolicitud?.mode}
                onClose={() => setSelectedSolicitud(null)}
                returnFocusRef={detailTrigger}
                selected={selectedSolicitud?.item ?? null}
              />
            }
          >
            <div
              className={cn(
                "lc-board-grid",
                loading
                  ? "opacity-65 transition-opacity duration-150 motion-reduce:transition-none"
                  : "lc-view-enter",
              )}
              data-active-lane={activeLane}
            >
              <BoardLaneSection
                active={activeLane === "pending"}
                ariaLabel="1. Por Responder"
                badgeClassName="bg-danger-soft text-danger"
                compact={activeLane !== "none" && activeLane !== "pending"}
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
                    <BoardCard
                      badgeLabel={plazo.code}
                      badgeTone={plazo.tone}
                      borderClassName={isOverdue ? "border-danger/45" : "border-border"}
                      compact={activeLane !== "none" && activeLane !== "pending"}
                      footerLeft={`Ing. ${formatShortDate(row.entryDate)}`}
                      footerRight={
                        hasValidDateValue(row.responseDeadline)
                          ? `DDL ${plazo.detail}`
                          : plazo.detail
                      }
                      footerRightTitle={plazo.tooltip}
                      onClick={(event) => openCardModal(event, row, "solicitudes", "pending")}
                      row={row}
                      selected={selectedSolicitud?.item.id === row.id}
                    />
                  );
                }}
                title="1. Por Responder"
              />

              <BoardLaneSection
                active={activeLane === "agenda"}
                ariaLabel="2. En Agenda"
                badgeClassName="bg-primary-soft text-primary"
                compact={activeLane !== "none" && activeLane !== "agenda"}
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
                    <BoardCard
                      badgeLabel={isToday ? "HOY" : "Aceptada"}
                      badgeTone={isToday ? "primary" : resolveStatusTone(row.status)}
                      borderClassName={
                        isToday ? "border-primary ring-1 ring-primary/30" : "border-border"
                      }
                      compact={activeLane !== "none" && activeLane !== "agenda"}
                      footerLeft={`Ag. ${formatShortDate(row.scheduledDate)}`}
                      footerRight={formatTimeLabel(row.scheduledDate)}
                      onClick={(event) => openCardModal(event, row, "solicitudes", "agenda")}
                      row={row}
                      selected={selectedSolicitud?.item.id === row.id}
                    />
                  );
                }}
                title="2. En Agenda"
              />

              <BoardLaneSection
                active={activeLane === "suspended"}
                ariaLabel="3. Suspendidas"
                badgeClassName="bg-warning-soft text-warning-strong"
                compact={activeLane !== "none" && activeLane !== "suspended"}
                dotClassName="bg-warning"
                emptyDescription="Sin audiencias suspendidas en espera de reagendamiento."
                emptyTitle="Sin suspendidas"
                lane={suspendedLane}
                onLoadMore={() => void loadMoreStage("suspended")}
                onOpenTable={() => onApplyStatusAndOpenSolicitudes("Suspendida")}
                renderCard={(row) => {
                  const plazo = resolveSolicitudCompliance(row, { mode: "solicitudes" });
                  return (
                    <BoardCard
                      badgeLabel={row.status ?? "Suspendida"}
                      badgeTone="warning"
                      borderClassName="border-warning/45"
                      compact={activeLane !== "none" && activeLane !== "suspended"}
                      footerLeft={`Ing. ${formatShortDate(row.entryDate)}`}
                      footerRight={plazo.code}
                      footerRightTitle={plazo.tooltip}
                      onClick={(event) => openCardModal(event, row, "solicitudes", "suspended")}
                      row={row}
                      selected={selectedSolicitud?.item.id === row.id}
                    />
                  );
                }}
                title="3. Suspendidas"
              />

              <BoardLaneSection
                active={activeLane === "toPublish"}
                ariaLabel="4. Por Publicar"
                badgeClassName="bg-info-soft text-info"
                compact={activeLane !== "none" && activeLane !== "toPublish"}
                dotClassName="bg-info"
                emptyDescription="Sin audiencias anteriores pendientes de publicación."
                emptyTitle="Al día"
                lane={toPublishLane}
                onLoadMore={() => void loadMoreStage("toPublish")}
                onOpenTable={onNavigatePorPublicar}
                renderCard={(row) => {
                  const plazo = resolveSolicitudCompliance(row, { mode: "por-publicar" });
                  const isOverdue = plazo.code === "FDP";
                  return (
                    <BoardCard
                      badgeLabel={isOverdue ? "FDP Pub." : "Por publicar"}
                      badgeTone={isOverdue ? "danger" : "warning"}
                      borderClassName={isOverdue ? "border-danger/45" : "border-border"}
                      compact={activeLane !== "none" && activeLane !== "toPublish"}
                      footerLeft={`Ag. ${formatShortDate(row.scheduledDate)}`}
                      footerRight={plazo.detail}
                      footerRightTitle={plazo.tooltip}
                      onClick={(event) => openCardModal(event, row, "por-publicar", "toPublish")}
                      row={row}
                      selected={selectedSolicitud?.item.id === row.id}
                    />
                  );
                }}
                title="4. Por Publicar"
              />
            </div>
          </UniversalMasterDetail>
        </>
      )}
    </div>
  );
}
