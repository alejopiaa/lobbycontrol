import {
  AlertsApplicationService,
  ApplicationError,
  type AlertsGateway,
} from "@lobbycontrol/application";
import type {
  AlertItem,
  AlertManagedState,
  AlertsListResult,
  AlertType,
} from "@lobbycontrol/contracts";
import {
  Button,
  EmptyState,
  ErrorState,
  StatusIndicator,
  TableSkeleton,
  UniversalFilterBar,
  UniversalPageLayout,
  notify,
  type EditorialTabItem,
  type FilterTokenDef,
  type SemanticTone,
} from "@lobbycontrol/ui";
import { ArrowRight, CheckCheck, RotateCcw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useSession } from "../session/SessionContext";
import { CopyableFolio } from "../shared/CopyableFolio";
import { useDelayedLoading } from "../shared/use-delayed-loading";
import { useQueryFilters } from "../shared/use-query-filters";

type AlertsTab = "pendientes" | "historial";

type AlertsFilterState = {
  readonly search: string;
  readonly category: string;
};

const EMPTY_ALERT_FILTERS: AlertsFilterState = {
  search: "",
  category: "",
};

const CATEGORY_OPTIONS = [
  { value: "solicitud", label: "Solicitudes" },
  { value: "publicacion", label: "Publicaciones" },
  { value: "agenda", label: "Agenda" },
];

const defaultGateway: AlertsGateway = {
  list: () => window.lobbyControl.alerts.list(),
  manage: (input) => window.lobbyControl.alerts.manage(input),
  getSequence: () => window.lobbyControl.reports.getSequence(),
  consumeSequence: (input) => window.lobbyControl.reports.consumeSequence(input),
  setSequence: (input) => window.lobbyControl.reports.setSequence(input),
};

function categoryLabel(type: AlertType): string {
  switch (type) {
    case "solicitud":
      return "Solicitud";
    case "publicacion":
      return "Publicación";
    case "agenda":
      return "Agenda";
  }
}

function severityBadge(item: AlertItem): { readonly label: string; readonly tone: SemanticTone } {
  if (item.severity === "danger") return { label: "VENCIDA", tone: "danger" };
  if (item.severity === "warning") return { label: "POR VENCER", tone: "warning" };
  return { label: "INFORMATIVA", tone: "info" };
}

function daysStatusLabel(daysRemaining: number): string {
  if (daysRemaining < 0) return `Atraso de ${Math.abs(daysRemaining)}d`;
  if (daysRemaining === 0) return "Vence hoy";
  return `En ${daysRemaining}d`;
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

/**
 * Página de gestión y consulta de alertas con pestañas de pendientes e historial, filtros y acciones en lote.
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

  const [tab, setTab] = useState<AlertsTab>("pendientes");
  const [alertsResult, setAlertsResult] = useState<AlertsListResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<ApplicationError | null>(null);

  const { clearAll, filters, setFilter } = useQueryFilters<AlertsFilterState>({
    initialFilters: EMPTY_ALERT_FILTERS,
  });

  const loadAlerts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const next = await service.list();
      setAlertsResult(next);
    } catch (caught) {
      setAlertsResult(null);
      setError(failure(caught));
    } finally {
      setLoading(false);
    }
  }, [service]);

  // Reconsulta las alertas cuando cambia la representación activa porque el alcance se filtra en backend.
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadAlerts();
    });
    return () => {
      active = false;
    };
  }, [loadAlerts, session?.representation?.rut]);

  const { historyItems, pendingItems } = useMemo(() => {
    const all = alertsResult?.items ?? [];
    return {
      pendingItems: all.filter((item) => item.managedState === null),
      historyItems: all.filter((item) => item.managedState !== null),
    };
  }, [alertsResult?.items]);

  const visibleItems = useMemo(() => {
    const source = tab === "pendientes" ? pendingItems : historyItems;
    const term = filters.search.trim().toLowerCase();
    return source.filter((item) => {
      if (filters.category && item.type !== filters.category) return false;
      if (!term) return true;
      const hay = [
        item.folio,
        item.sujetoPasivo,
        item.sujetoActivo,
        item.detalleMateria,
        item.materia,
        item.message,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(term);
    });
  }, [filters.category, filters.search, historyItems, pendingItems, tab]);

  const updateAlertStates = async (
    itemsToUpdate: ReadonlyArray<AlertItem>,
    nextState: AlertManagedState,
    feedback: string,
  ) => {
    if (itemsToUpdate.length === 0) return;
    setSaving(true);
    try {
      await service.manage({
        items: itemsToUpdate.map((item) => ({
          type: item.type,
          requestId: item.id,
          state: nextState,
        })),
      });
      await loadAlerts();
      notify.success(feedback);
    } catch (caught) {
      notify.error(failure(caught).message);
    } finally {
      setSaving(false);
    }
  };

  const tabs: ReadonlyArray<EditorialTabItem<AlertsTab>> = useMemo(
    () => [
      {
        id: "pendientes",
        label: "Pendientes",
        count: alertsResult ? pendingItems.length : undefined,
      },
      {
        id: "historial",
        label: "Historial",
        count: alertsResult ? historyItems.length : undefined,
      },
    ],
    [alertsResult, historyItems.length, pendingItems.length],
  );

  const tokens = useMemo<ReadonlyArray<FilterTokenDef>>(
    () => [
      {
        id: "category",
        label: "Categoría",
        kind: "select",
        value: filters.category,
        options: CATEGORY_OPTIONS,
        onChange: (nextVal) => setFilter("category", nextVal),
        onClear: () => setFilter("category", ""),
      },
    ],
    [filters.category, setFilter],
  );

  const goToRecord = (item: AlertItem) => {
    if (item.type === "agenda") {
      navigate("/calendario");
      return;
    }
    const targetTab = item.type === "publicacion" ? "publicadas" : "solicitudes";
    const folioParam = item.folio ? `&folio=${encodeURIComponent(item.folio)}` : "";
    navigate(`/solicitudes?tab=${targetTab}${folioParam}`);
  };

  const isInitialLoading = loading && alertsResult === null;
  const showDelayedLoading = useDelayedLoading(loading, 140);

  return (
    <UniversalPageLayout
      activeTab={tab}
      loading={showDelayedLoading}
      onTabChange={setTab}
      tabs={tabs}
      title="Alertas de Cumplimiento Legal"
      headerAccessory={
        tab === "pendientes" ? (
          <button
            className="font-mono text-xs text-primary underline hover:text-primary-hover disabled:pointer-events-none disabled:opacity-40"
            disabled={saving || pendingItems.length === 0}
            onClick={() =>
              void updateAlertStates(
                pendingItems,
                "leida",
                "Todas las alertas pendientes fueron marcadas como atendidas.",
              )
            }
            type="button"
          >
            Descartar todo
          </button>
        ) : (
          <button
            className="font-mono text-xs text-danger underline hover:opacity-80 disabled:pointer-events-none disabled:opacity-40"
            disabled={saving || historyItems.length === 0}
            onClick={() =>
              void updateAlertStates(
                historyItems,
                "borrada",
                "Historial de alertas limpiado correctamente.",
              )
            }
            type="button"
          >
            Limpiar historial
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
      <div className="pt-2">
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
              tab === "pendientes"
                ? "No existen alertas pendientes para el alcance y filtros activos."
                : "No hay alertas atendidas en el historial."
            }
            title={tab === "pendientes" ? "Sin alertas pendientes" : "Historial vacío"}
          />
        ) : (
          <ol
            className={
              loading
                ? "divide-y divide-border border-y border-border opacity-65 transition-opacity duration-150 motion-reduce:transition-none"
                : "lc-view-enter divide-y divide-border border-y border-border"
            }
          >
            {visibleItems.map((item) => {
              const badge = severityBadge(item);
              const folioText = item.folio ?? item.id;
              return (
                <li
                  className="flex flex-wrap items-center justify-between gap-4 py-3 text-xs"
                  key={`${item.type}-${item.id}`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <StatusIndicator label={badge.label} tone={badge.tone} />
                      <CopyableFolio folio={folioText} />
                      <span className="font-mono text-muted-foreground">
                        · {categoryLabel(item.type)}
                      </span>
                      <span className="font-mono text-muted-foreground">
                        · {daysStatusLabel(item.daysRemaining)}
                      </span>
                    </div>
                    <p className="truncate font-medium text-foreground">
                      {item.sujetoPasivo ?? "Sin sujeto pasivo"}
                      {item.detalleMateria?.trim() || item.materia?.trim()
                        ? ` — ${item.detalleMateria?.trim() || item.materia?.trim()}`
                        : ""}
                    </p>
                    <p className="truncate text-muted-foreground">{item.message}</p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-3">
                    <button
                      className="inline-flex items-center gap-1 font-mono text-xs text-primary underline hover:text-primary-hover"
                      onClick={() => goToRecord(item)}
                      type="button"
                    >
                      <span>Ir al registro</span>
                      <ArrowRight aria-hidden="true" className="size-3" />
                    </button>

                    {tab === "pendientes" ? (
                      <Button
                        aria-label={`Marcar atendida ${folioText}`}
                        disabled={saving}
                        onClick={() =>
                          void updateAlertStates(
                            [item],
                            "leida",
                            `Alerta ${folioText} marcada como atendida.`,
                          )
                        }
                        size="sm"
                        variant="secondary"
                      >
                        <CheckCheck aria-hidden="true" className="mr-1.5 size-3.5" />
                        Marcar atendida
                      </Button>
                    ) : (
                      <>
                        <Button
                          aria-label={`Restaurar ${folioText}`}
                          disabled={saving}
                          onClick={() =>
                            void updateAlertStates(
                              [item],
                              "no_leida",
                              `Alerta ${folioText} restaurada a pendientes.`,
                            )
                          }
                          size="sm"
                          variant="ghost"
                        >
                          <RotateCcw aria-hidden="true" className="mr-1.5 size-3.5" />
                          Restaurar
                        </Button>
                        <Button
                          aria-label={`Eliminar ${folioText}`}
                          disabled={saving}
                          onClick={() =>
                            void updateAlertStates(
                              [item],
                              "borrada",
                              `Alerta ${folioText} eliminada del historial.`,
                            )
                          }
                          size="sm"
                          variant="ghost"
                        >
                          <Trash2 aria-hidden="true" className="mr-1.5 size-3.5" />
                          Eliminar
                        </Button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </UniversalPageLayout>
  );
}
