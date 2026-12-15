import {
  AlertsApplicationService,
  ApplicationError,
  type AlertsGateway,
} from "@lobbycontrol/application";
import type { AlertItem, AlertManagedState, AlertsListResult } from "@lobbycontrol/contracts";
import {
  Button,
  EmptyState,
  ErrorState,
  Popover,
  PopoverContent,
  PopoverTrigger,
  StatusIndicator,
  TableSkeleton,
  UniversalFilterBar,
  UniversalInspectorLayout,
  UniversalMasterDetail,
  UniversalPageLayout,
  UniversalTableLayout,
  notify,
  type EditorialColumnDef,
  type EditorialTabItem,
  type FilterTokenDef,
} from "@lobbycontrol/ui";
import { ArrowRight, CheckCheck, Clock, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useSession } from "../session/SessionContext";
import { CopyableFolio } from "../shared/CopyableFolio";
import { MateriaDetailBlock } from "../shared/MateriaDetailBlock";
import { formatShortDate } from "../shared/status-semantics";
import { useDelayedLoading } from "../shared/use-delayed-loading";
import { useInspectorNavigation } from "../shared/use-inspector-navigation";
import { usePagination } from "../shared/use-pagination";
import { useQueryFilters } from "../shared/use-query-filters";
import {
  ALERTS_UPDATED_EVENT,
  categoryLabel,
  daysStatusLabel,
  dispatchAlertsUpdated,
  getAlertRecordPath,
  severityBadge,
  sortAlertsByUrgency,
  type AlertsUpdatedEventDetail,
} from "./alert-helpers";

const MAX_ALERTS_BATCH_SIZE = 200;

function getAlertKey(item: AlertItem): string {
  return `${item.type}-${item.id}`;
}

function addDaysIso(days: number): string {
  const target = new Date();
  target.setDate(target.getDate() + days);
  const year = target.getFullYear();
  const month = String(target.getMonth() + 1).padStart(2, "0");
  const day = String(target.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

type AlertsTab = "activas" | "pospuestas" | "leidas";

type AlertsFilterState = {
  readonly search: string;
  readonly category: string;
  readonly severity: string;
};

const EMPTY_ALERT_FILTERS: AlertsFilterState = {
  search: "",
  category: "",
  severity: "",
};

const CATEGORY_OPTIONS = [
  { value: "solicitud", label: "Solicitudes" },
  { value: "publicacion", label: "Publicaciones" },
  { value: "agenda", label: "Agenda" },
];

const SEVERITY_OPTIONS = [
  { value: "danger", label: "Crítica (vencida)" },
  { value: "warning", label: "Por vencer" },
  { value: "info", label: "Informativa (hoy)" },
];

const SNOOZE_CHOICES = [
  { id: "tomorrow", label: "Mañana", days: 1 },
  { id: "three-days", label: "En 3 días", days: 3 },
  { id: "seven-days", label: "En 7 días", days: 7 },
] as const;

const defaultGateway: AlertsGateway = {
  list: () => window.lobbyControl.alerts.list(),
  manage: (input) => window.lobbyControl.alerts.manage(input),
  getSequence: () => window.lobbyControl.reports.getSequence(),
  consumeSequence: (input) => window.lobbyControl.reports.consumeSequence(input),
  setSequence: (input) => window.lobbyControl.reports.setSequence(input),
};

function normalizeAlertSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function failure(caught: unknown): ApplicationError {
  return caught instanceof ApplicationError
    ? caught
    : new ApplicationError(
        "ALERTS_UNAVAILABLE",
        "No fue posible cargar las alertas.",
        true,
        crypto.randomUUID(),
      );
}

function SnoozePopoverButton({
  className,
  disabled,
  folioText,
  onSnooze,
  variant = "ghost",
}: {
  readonly className?: string | undefined;
  readonly disabled: boolean;
  readonly folioText: string;
  readonly onSnooze: (untilIso: string) => void;
  readonly variant?: "ghost" | "secondary" | undefined;
}) {
  const [open, setOpen] = useState(false);

  return (
    <Popover onOpenChange={setOpen} open={open}>
      <PopoverTrigger asChild>
        <Button
          aria-label={`Posponer ${folioText}`}
          className={className}
          disabled={disabled}
          size="sm"
          variant={variant}
        >
          <Clock aria-hidden="true" className="size-3.5 shrink-0" />
          <span>Posponer</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-44 p-1.5 text-xs">
        <div className="px-2 py-1 font-mono text-xs font-semibold text-muted-foreground">
          Recordar...
        </div>
        <div className="space-y-0.5">
          {SNOOZE_CHOICES.map((choice) => (
            <button
              className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              key={choice.id}
              onClick={() => {
                setOpen(false);
                onSnooze(addDaysIso(choice.days));
              }}
              type="button"
            >
              <span>{choice.label}</span>
              <span className="font-mono text-xs text-muted-foreground">+{choice.days}d</span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Centro de Alertas Operativas: bandeja paginada sin eliminación manual, con aislamiento por usuario/perfil,
 * postergación temporal y re-activación automática ante escalamiento de severidad.
 *
 * @param props - Propiedades de configuración de la vista.
 * @param props.gateway - Adaptador de alertas inyectable (por defecto consume `window.lobbyControl.alerts`).
 */
export function AlertsPage({
  gateway = defaultGateway,
}: {
  readonly gateway?: AlertsGateway | undefined;
}) {
  const navigate = useNavigate();
  const { session } = useSession();
  const service = useMemo(() => new AlertsApplicationService(gateway), [gateway]);

  const [tab, setTab] = useState<AlertsTab>("activas");
  const [alertsResult, setAlertsResult] = useState<AlertsListResult | null>(null);
  const [selected, setSelected] = useState<AlertItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ApplicationError | null>(null);
  const requestVersionRef = useRef(0);

  const { page, pageSize, resetPage, setPage } = usePagination(10);
  const { clearAll, filters, setFilter } = useQueryFilters<AlertsFilterState>({
    initialFilters: EMPTY_ALERT_FILTERS,
    onFiltersResetPage: resetPage,
  });

  const loadAlerts = useCallback(async () => {
    const version = ++requestVersionRef.current;
    setLoading(true);
    setError(null);
    try {
      const next = await service.list();
      if (requestVersionRef.current !== version) return;
      setAlertsResult(next);
    } catch (caught) {
      if (requestVersionRef.current !== version) return;
      setAlertsResult(null);
      setError(failure(caught));
    } finally {
      if (requestVersionRef.current === version) {
        setLoading(false);
      }
    }
  }, [service]);

  // Reconsulta las alertas cuando cambia la representación activa porque el alcance y estado son propios del perfil.
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setAlertsResult(null);
      void loadAlerts();
    });
    return () => {
      active = false;
    };
  }, [loadAlerts, session?.representation?.rut]);

  // Sincroniza la vista si el usuario marca alertas desde el popover de la barra superior.
  useEffect(() => {
    const onAlertsUpdated = (event: Event) => {
      const customEvent = event as CustomEvent<AlertsUpdatedEventDetail | undefined>;
      if (customEvent.detail?.source === "page") return;
      void loadAlerts();
    };
    window.addEventListener(ALERTS_UPDATED_EVENT, onAlertsUpdated);
    return () => window.removeEventListener(ALERTS_UPDATED_EVENT, onAlertsUpdated);
  }, [loadAlerts]);

  const { activeItems, readItems, snoozedItems } = useMemo(() => {
    const all = alertsResult?.items ?? [];
    return {
      activeItems: all.filter((item) => item.managedState === null),
      snoozedItems: all.filter((item) => item.managedState === "pospuesta"),
      readItems: all.filter((item) => item.managedState === "leida"),
    };
  }, [alertsResult?.items]);

  const visibleItems = useMemo(() => {
    const source =
      tab === "activas" ? activeItems : tab === "pospuestas" ? snoozedItems : readItems;
    const term = normalizeAlertSearch(filters.search);
    const filtered = source.filter((item) => {
      if (filters.category && item.type !== filters.category) return false;
      if (filters.severity && item.severity !== filters.severity) return false;
      if (!term) return true;
      const hay = normalizeAlertSearch(
        [
          item.folio,
          item.sujetoPasivo,
          item.sujetoActivo,
          item.detalleMateria,
          item.materia,
          item.message,
        ]
          .filter(Boolean)
          .join(" "),
      );
      return hay.includes(term);
    });
    return sortAlertsByUrgency(filtered);
  }, [
    activeItems,
    filters.category,
    filters.search,
    filters.severity,
    readItems,
    snoozedItems,
    tab,
  ]);

  const totalPages = Math.max(1, Math.ceil(visibleItems.length / pageSize));
  const effectivePage = Math.min(page, totalPages);
  const pagedItems = useMemo(
    () => visibleItems.slice((effectivePage - 1) * pageSize, effectivePage * pageSize),
    [effectivePage, pageSize, visibleItems],
  );

  const activeSelected = useMemo(() => {
    if (!selected) return null;
    const selectedKey = getAlertKey(selected);
    return visibleItems.find((item) => getAlertKey(item) === selectedKey) ?? null;
  }, [selected, visibleItems]);

  const inspectorNav = useInspectorNavigation(pagedItems, activeSelected, setSelected, getAlertKey);

  const updateAlertStates = useCallback(
    async (
      itemsToUpdate: ReadonlyArray<AlertItem>,
      nextState: AlertManagedState,
      feedback: string,
      snoozedUntil?: string | null,
    ) => {
      if (itemsToUpdate.length === 0) return;
      setSaving(true);
      try {
        for (let start = 0; start < itemsToUpdate.length; start += MAX_ALERTS_BATCH_SIZE) {
          const batch = itemsToUpdate.slice(start, start + MAX_ALERTS_BATCH_SIZE);
          await service.manage({
            items: batch.map((item) => ({
              type: item.type,
              requestId: item.id,
              state: nextState,
              ...(snoozedUntil !== undefined ? { snoozedUntil } : {}),
            })),
          });
        }
        await loadAlerts();
        dispatchAlertsUpdated("page");
        notify.success(feedback);
      } catch (caught) {
        notify.error(failure(caught).message);
      } finally {
        setSaving(false);
      }
    },
    [loadAlerts, service],
  );

  const tabs: ReadonlyArray<EditorialTabItem<AlertsTab>> = useMemo(
    () => [
      {
        id: "activas",
        label: "Activas",
        count: alertsResult ? activeItems.length : undefined,
      },
      {
        id: "pospuestas",
        label: "Pospuestas",
        count: alertsResult ? snoozedItems.length : undefined,
      },
      {
        id: "leidas",
        label: "Leídas",
        count: alertsResult ? readItems.length : undefined,
      },
    ],
    [activeItems.length, alertsResult, readItems.length, snoozedItems.length],
  );

  const tokens = useMemo<ReadonlyArray<FilterTokenDef>>(
    () => [
      {
        id: "category",
        label: "Tipo",
        kind: "select",
        value: filters.category,
        options: CATEGORY_OPTIONS,
        onChange: (nextVal) => setFilter("category", nextVal),
        onClear: () => setFilter("category", ""),
      },
      {
        id: "severity",
        label: "Severidad",
        kind: "select",
        value: filters.severity,
        options: SEVERITY_OPTIONS,
        onChange: (nextVal) => setFilter("severity", nextVal),
        onClear: () => setFilter("severity", ""),
      },
    ],
    [filters.category, filters.severity, setFilter],
  );

  const goToRecord = useCallback(
    (item: AlertItem) => {
      navigate(getAlertRecordPath(item));
    },
    [navigate],
  );

  const columns = useMemo<ReadonlyArray<EditorialColumnDef<AlertItem>>>(
    () => [
      {
        id: "urgency",
        header: "Urgencia",
        widthClass: "w-40",
        renderCell: (row) => {
          const badge = severityBadge(row);
          return (
            <div className="flex flex-col items-start gap-1">
              <StatusIndicator label={daysStatusLabel(row.daysRemaining)} mono tone={badge.tone} />
              {tab === "activas" && row.escalated ? (
                <span className="font-mono text-xs font-semibold uppercase tracking-wide text-danger">
                  Escalada
                </span>
              ) : null}
            </div>
          );
        },
      },
      {
        id: "type",
        header: "Tipo",
        widthClass: "w-28",
        renderCell: (row) => (
          <span className="font-mono text-xs text-muted-foreground">{categoryLabel(row.type)}</span>
        ),
      },
      {
        id: "folio",
        header: "Folio",
        widthClass: "w-32",
        mono: true,
        renderCell: (row) => <CopyableFolio folio={row.folio ?? row.id} />,
      },
      {
        id: "subject",
        header: "Sujeto Pasivo",
        renderCell: (row) => (
          <div className="min-w-0 truncate font-medium text-foreground">
            {row.sujetoPasivo ?? "Sin sujeto pasivo"}
          </div>
        ),
      },
      {
        id: "deadline",
        header: tab === "pospuestas" ? "Reaparece" : "Vencimiento",
        widthClass: "w-28",
        mono: true,
        renderCell: (row) => {
          const dateValue = tab === "pospuestas" ? row.snoozedUntil : row.deadline;
          return (
            <span className="text-xs text-muted-foreground">
              {dateValue ? formatShortDate(dateValue) : "—"}
            </span>
          );
        },
      },
      {
        id: "actions",
        header: "Acciones",
        widthClass: "w-44",
        align: "right",
        renderCell: (row) => {
          const folioText = row.folio ?? row.id;
          return (
            <div
              className="inline-flex items-center justify-end gap-1"
              onClick={(event) => event.stopPropagation()}
            >
              {tab === "activas" ? (
                <>
                  <SnoozePopoverButton
                    className="h-7 gap-1 px-2 text-xs"
                    disabled={saving}
                    folioText={folioText}
                    onSnooze={(untilIso) =>
                      void updateAlertStates(
                        [row],
                        "pospuesta",
                        `Alerta ${folioText} pospuesta hasta el ${formatShortDate(untilIso)}.`,
                        untilIso,
                      )
                    }
                  />
                  <Button
                    aria-label={`Marcar leída ${folioText}`}
                    className="h-7 gap-1 px-2 text-xs"
                    disabled={saving}
                    onClick={() =>
                      void updateAlertStates(
                        [row],
                        "leida",
                        `Alerta ${folioText} marcada como leída.`,
                      )
                    }
                    size="sm"
                    variant="secondary"
                  >
                    <CheckCheck aria-hidden="true" className="size-3.5 shrink-0" />
                    <span>Leída</span>
                  </Button>
                </>
              ) : (
                <Button
                  aria-label={`Reactivar ${folioText}`}
                  className="h-7 gap-1 px-2 text-xs"
                  disabled={saving}
                  onClick={() =>
                    void updateAlertStates(
                      [row],
                      "activa",
                      `Alerta ${folioText} reactivada en pendientes.`,
                    )
                  }
                  size="sm"
                  variant="ghost"
                >
                  <RotateCcw aria-hidden="true" className="size-3.5 shrink-0" />
                  <span>Reactivar</span>
                </Button>
              )}
            </div>
          );
        },
      },
    ],
    [saving, tab, updateAlertStates],
  );

  const isInitialLoading = loading && alertsResult === null;
  const showDelayedLoading = useDelayedLoading(loading, 140);

  return (
    <UniversalPageLayout
      activeTab={tab}
      loading={showDelayedLoading}
      onTabChange={(nextTab) => {
        setTab(nextTab);
        resetPage();
        setSelected(null);
      }}
      tabs={tabs}
      title="Centro de Alertas"
      headerAccessory={
        tab === "activas" ? (
          <button
            className="font-mono text-xs text-primary underline hover:text-primary-hover disabled:pointer-events-none disabled:opacity-40"
            disabled={saving || activeItems.length === 0}
            onClick={() =>
              void updateAlertStates(
                activeItems,
                "leida",
                "Todas las alertas activas fueron marcadas como leídas.",
              )
            }
            type="button"
          >
            Marcar todo como leído
          </button>
        ) : (
          <button
            className="font-mono text-xs text-primary underline hover:text-primary-hover disabled:pointer-events-none disabled:opacity-40"
            disabled={saving || visibleItems.length === 0}
            onClick={() =>
              void updateAlertStates(
                visibleItems,
                "activa",
                "Alertas reactivadas en la bandeja activa.",
              )
            }
            type="button"
          >
            Reactivar todo
          </button>
        )
      }
      filterBar={
        <UniversalFilterBar
          countLabel="alertas"
          onClearAll={clearAll}
          onSearchChange={(val) => setFilter("search", val)}
          searchPlaceholder="Folio o Sujeto Pasivo..."
          searchValue={filters.search}
          tokens={tokens}
          totalCount={alertsResult ? visibleItems.length : null}
        />
      }
    >
      <div className="space-y-3 pt-2">
        {error && alertsResult ? (
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger"
            role="alert"
          >
            <span>{error.message}</span>
            <Button onClick={() => void loadAlerts()} size="sm" variant="secondary">
              Reintentar
            </Button>
          </div>
        ) : null}
        {isInitialLoading ? (
          <TableSkeleton visible={showDelayedLoading} />
        ) : error && !alertsResult ? (
          <ErrorState
            action={
              <Button onClick={() => void loadAlerts()} size="sm" variant="secondary">
                Reintentar
              </Button>
            }
            description={error.message}
            title="Alertas no disponibles"
          />
        ) : visibleItems.length === 0 ? (
          <EmptyState
            description={
              tab === "activas"
                ? "No existen alertas activas para el alcance y filtros actuales."
                : tab === "pospuestas"
                  ? "No hay alertas pospuestas en espera de recordatorio."
                  : "No hay alertas marcadas como leídas."
            }
            title={
              tab === "activas"
                ? "Sin alertas activas"
                : tab === "pospuestas"
                  ? "Sin alertas pospuestas"
                  : "Sin alertas leídas"
            }
          />
        ) : (
          <UniversalMasterDetail
            inspector={
              <UniversalInspectorLayout
                ariaLabel={
                  activeSelected
                    ? `Detalle de alerta ${activeSelected.folio ?? activeSelected.id}`
                    : "Detalle de alerta"
                }
                footer={
                  activeSelected ? (
                    <>
                      <button
                        className="inline-flex items-center gap-1 font-mono text-xs font-medium text-primary underline hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                        onClick={() => goToRecord(activeSelected)}
                        type="button"
                      >
                        <span>Ir al registro</span>
                        <ArrowRight aria-hidden="true" className="size-3" />
                      </button>

                      <div className="flex flex-wrap items-center gap-2">
                        {tab === "activas" ? (
                          <>
                            <SnoozePopoverButton
                              className="gap-1.5"
                              disabled={saving}
                              folioText={activeSelected.folio ?? activeSelected.id}
                              onSnooze={(untilIso) =>
                                void updateAlertStates(
                                  [activeSelected],
                                  "pospuesta",
                                  `Alerta ${activeSelected.folio ?? activeSelected.id} pospuesta hasta el ${formatShortDate(untilIso)}.`,
                                  untilIso,
                                )
                              }
                              variant="secondary"
                            />
                            <Button
                              disabled={saving}
                              onClick={() =>
                                void updateAlertStates(
                                  [activeSelected],
                                  "leida",
                                  `Alerta ${activeSelected.folio ?? activeSelected.id} marcada como leída.`,
                                )
                              }
                              size="sm"
                              variant="secondary"
                            >
                              <CheckCheck aria-hidden="true" className="mr-1.5 size-3.5" />
                              Marcar leída
                            </Button>
                          </>
                        ) : (
                          <Button
                            disabled={saving}
                            onClick={() =>
                              void updateAlertStates(
                                [activeSelected],
                                "activa",
                                `Alerta ${activeSelected.folio ?? activeSelected.id} reactivada en pendientes.`,
                              )
                            }
                            size="sm"
                            variant="secondary"
                          >
                            <RotateCcw aria-hidden="true" className="mr-1.5 size-3.5" />
                            Volver a activas
                          </Button>
                        )}
                      </div>
                    </>
                  ) : null
                }
                hasNext={inspectorNav.hasNext}
                hasPrevious={inspectorNav.hasPrevious}
                headerActions={
                  activeSelected?.folio ? (
                    <CopyableFolio folio={activeSelected.folio} iconOnly showFull />
                  ) : undefined
                }
                headerBadge={
                  activeSelected ? (
                    <StatusIndicator
                      label={severityBadge(activeSelected).label}
                      tone={severityBadge(activeSelected).tone}
                    />
                  ) : undefined
                }
                onNext={inspectorNav.onNext}
                onOpenChange={(open) => {
                  if (!open) setSelected(null);
                }}
                onPrevious={inspectorNav.onPrevious}
                open={activeSelected !== null}
                positionLabel={inspectorNav.positionLabel}
                subtitle={activeSelected ? categoryLabel(activeSelected.type) : undefined}
                title={activeSelected?.folio ?? activeSelected?.id ?? "Detalle de alerta"}
              >
                {activeSelected ? (
                  <div className="space-y-4">
                    <dl className="grid grid-cols-2 gap-3 border-b border-border pb-3">
                      <div>
                        <dt className="font-mono text-xs text-muted-foreground">Vencimiento</dt>
                        <dd className="mt-0.5 font-mono font-semibold text-foreground">
                          {activeSelected.deadline ? formatShortDate(activeSelected.deadline) : "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-mono text-xs text-muted-foreground">
                          Estado del plazo
                        </dt>
                        <dd className="mt-0.5 font-mono font-semibold text-foreground">
                          {daysStatusLabel(activeSelected.daysRemaining)}
                        </dd>
                      </div>
                      {activeSelected.managedState === "pospuesta" &&
                      activeSelected.snoozedUntil ? (
                        <div className="col-span-2">
                          <dt className="font-mono text-xs text-muted-foreground">
                            Pospuesta hasta
                          </dt>
                          <dd className="mt-0.5 font-mono font-semibold text-foreground">
                            {formatShortDate(activeSelected.snoozedUntil)}
                          </dd>
                        </div>
                      ) : null}
                      {activeSelected.escalated ? (
                        <div className="col-span-2 rounded border border-danger/30 bg-danger-soft px-2.5 py-1.5 text-xs text-danger">
                          Esta alerta pasó a estado crítico y se reactivó automáticamente.
                        </div>
                      ) : null}
                    </dl>

                    <dl className="space-y-2.5 border-b border-border pb-3">
                      <div>
                        <dt className="font-mono text-xs text-muted-foreground">Sujeto Pasivo</dt>
                        <dd className="mt-0.5 font-medium text-foreground">
                          {activeSelected.sujetoPasivo ?? "Sin sujeto pasivo"}
                        </dd>
                      </div>
                      {activeSelected.sujetoActivo?.trim() ? (
                        <div>
                          <dt className="font-mono text-xs text-muted-foreground">Sujeto Activo</dt>
                          <dd className="mt-0.5 text-foreground">{activeSelected.sujetoActivo}</dd>
                        </div>
                      ) : null}
                    </dl>

                    <div>
                      <div className="font-mono text-xs text-muted-foreground">
                        Referencia de materia
                      </div>
                      <MateriaDetailBlock
                        detalleMateria={activeSelected.detalleMateria}
                        materia={activeSelected.materia}
                      />
                    </div>
                  </div>
                ) : null}
              </UniversalInspectorLayout>
            }
          >
            <UniversalTableLayout
              className={
                loading
                  ? "opacity-65 transition-opacity duration-150 motion-reduce:transition-none"
                  : "lc-view-enter"
              }
              columns={columns}
              emptyMessage="No existen alertas para mostrar."
              getRowKey={getAlertKey}
              onPageChange={setPage}
              onRowClick={(row) =>
                setSelected((prev) => (prev && getAlertKey(prev) === getAlertKey(row) ? null : row))
              }
              page={effectivePage}
              pageSize={pageSize}
              rows={pagedItems}
              selectedRowKey={activeSelected ? getAlertKey(activeSelected) : null}
              totalItems={visibleItems.length}
            />
          </UniversalMasterDetail>
        )}
      </div>
    </UniversalPageLayout>
  );
}
