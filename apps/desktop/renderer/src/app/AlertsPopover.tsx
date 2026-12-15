import type { AlertItem, AlertsListResult } from "@lobbycontrol/contracts";
import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  cn,
  notify,
  semanticDotVariants,
} from "@lobbycontrol/ui";
import { ArrowRight, Bell, CheckCheck } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  ALERTS_UPDATED_EVENT,
  categoryLabel,
  daysStatusLabel,
  dispatchAlertsUpdated,
  getAlertRecordPath,
  sortAlertsByUrgency,
  type AlertsUpdatedEventDetail,
} from "../alerts/alert-helpers";
import { useSession } from "../session/SessionContext";
import { formatDisplayFolio } from "../shared/status-semantics";

const MAX_POPOVER_ALERTS = 8;
const MAX_ALERTS_BATCH_SIZE = 200;

/**
 * Campana de alertas en la barra superior con contador dinámico de pendientes y popover de revisión rápida.
 * Permite marcar alertas como atendidas, saltar al registro relacionado o abrir el Centro de Alertas completo.
 *
 * @example
 * ```tsx
 * <AlertsPopover />
 * ```
 */
export function AlertsPopover() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { session } = useSession();

  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<AlertsListResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [dismissingAll, setDismissingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestVersionRef = useRef(0);

  const loadAlerts = useCallback(async () => {
    // Evita fallos cuando el componente se monta en entornos de prueba sin puente preload de Electron.
    if (typeof window === "undefined" || !window.lobbyControl?.alerts) return;
    const version = ++requestVersionRef.current;
    setLoading(true);
    setError(null);
    try {
      const response = await window.lobbyControl.alerts.list();
      if (requestVersionRef.current !== version) return;
      if (response.ok) {
        setResult(response.data);
      } else {
        setError(response.error.message);
      }
    } catch {
      if (requestVersionRef.current !== version) return;
      setError("No fue posible consultar las alertas.");
    } finally {
      if (requestVersionRef.current === version) {
        setLoading(false);
      }
    }
  }, []);

  // Recarga las alertas iniciales y cada vez que cambia la representación activa del usuario.
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setResult(null);
      void loadAlerts();
    });
    return () => {
      active = false;
    };
  }, [loadAlerts, session?.representation?.rut]);

  // Mantiene sincronizado el badge cuando las alertas se modifican desde la página /alertas.
  useEffect(() => {
    const onAlertsUpdated = (event: Event) => {
      const customEvent = event as CustomEvent<AlertsUpdatedEventDetail | undefined>;
      if (customEvent.detail?.source === "popover") return;
      void loadAlerts();
    };
    window.addEventListener(ALERTS_UPDATED_EVENT, onAlertsUpdated);
    return () => window.removeEventListener(ALERTS_UPDATED_EVENT, onAlertsUpdated);
  }, [loadAlerts]);

  const { dangerCount, infoCount, pendingItems, previewItems, warningCount } = useMemo(() => {
    const pending = sortAlertsByUrgency(
      (result?.items ?? []).filter((item) => item.managedState === null),
    );
    return {
      pendingItems: pending,
      previewItems: pending.slice(0, MAX_POPOVER_ALERTS),
      dangerCount: pending.filter((item) => item.severity === "danger").length,
      warningCount: pending.filter((item) => item.severity === "warning").length,
      infoCount: pending.filter((item) => item.severity === "info").length,
    };
  }, [result?.items]);

  const pendingCount = pendingItems.length;
  const remainingCount = Math.max(0, pendingCount - previewItems.length);
  const isAlertsRoute = pathname === "/alertas" || pathname.startsWith("/alertas/");

  const handleMarkAsRead = async (item: AlertItem) => {
    if (typeof window === "undefined" || !window.lobbyControl?.alerts) return;
    const itemKey = `${item.type}-${item.id}`;
    const folioText = item.folio ?? item.id;
    setSavingId(itemKey);
    try {
      const response = await window.lobbyControl.alerts.manage({
        items: [{ type: item.type, requestId: item.id, state: "leida" }],
      });
      if (!response.ok) {
        notify.error(response.error.message);
        return;
      }
      await loadAlerts();
      dispatchAlertsUpdated("popover");
      notify.success(`Alerta ${folioText} marcada como leída.`);
    } catch {
      notify.error("No fue posible actualizar la alerta.");
    } finally {
      setSavingId(null);
    }
  };

  const handleDismissAll = async () => {
    if (
      pendingItems.length === 0 ||
      typeof window === "undefined" ||
      !window.lobbyControl?.alerts
    ) {
      return;
    }
    setDismissingAll(true);
    try {
      for (let start = 0; start < pendingItems.length; start += MAX_ALERTS_BATCH_SIZE) {
        const batch = pendingItems.slice(start, start + MAX_ALERTS_BATCH_SIZE);
        const response = await window.lobbyControl.alerts.manage({
          items: batch.map((item) => ({ type: item.type, requestId: item.id, state: "leida" })),
        });
        if (!response.ok) {
          notify.error(response.error.message);
          return;
        }
      }
      await loadAlerts();
      dispatchAlertsUpdated("popover");
      notify.success("Todas las alertas activas fueron marcadas como leídas.");
    } catch {
      notify.error("No fue posible descartar las alertas.");
    } finally {
      setDismissingAll(false);
    }
  };

  const handleOpenRecord = (item: AlertItem) => {
    setOpen(false);
    navigate(getAlertRecordPath(item));
  };

  const handleOpenCenter = () => {
    setOpen(false);
    navigate("/alertas");
  };

  const triggerLabel =
    pendingCount > 0 ? `Alertas pendientes (${pendingCount})` : "Centro de Alertas";

  return (
    <Popover
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (nextOpen) void loadAlerts();
      }}
      open={open}
    >
      <PopoverTrigger asChild>
        <button
          aria-label={triggerLabel}
          className={cn(
            "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-sm px-2 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
            isAlertsRoute || open
              ? "bg-primary/10 text-primary"
              : "hover:bg-muted hover:text-foreground",
          )}
          title={triggerLabel}
          type="button"
        >
          <Bell aria-hidden="true" className="size-3.5 shrink-0" />
          {pendingCount > 0 ? (
            <span
              className={cn(
                "rounded-full px-1.5 py-0.5 font-mono text-xs leading-none font-bold",
                dangerCount > 0
                  ? "bg-danger text-danger-foreground"
                  : "bg-primary text-primary-foreground",
              )}
            >
              {pendingCount > 99 ? "99+" : pendingCount}
            </span>
          ) : null}
        </button>
      </PopoverTrigger>

      <PopoverContent
        align="end"
        className="w-96 p-0 text-xs"
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        <div className="flex items-center justify-between gap-2 border-b border-border px-3.5 py-2.5">
          <div className="flex items-center gap-1.5">
            <span className="font-bold text-foreground">Alertas</span>
            {pendingCount > 0 ? (
              <span className="font-mono text-muted-foreground">({pendingCount})</span>
            ) : null}
          </div>
          {pendingCount > 0 ? (
            <button
              className="inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 font-mono text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              disabled={dismissingAll || savingId !== null}
              onClick={() => void handleDismissAll()}
              type="button"
            >
              <CheckCheck aria-hidden="true" className="size-3.5 shrink-0" />
              <span>{dismissingAll ? "Marcando..." : "Marcar todo leído"}</span>
            </button>
          ) : (
            <span className="font-mono text-xs text-muted-foreground">Al día</span>
          )}
        </div>

        {pendingCount > 0 ? (
          <div className="flex flex-wrap items-center gap-2.5 border-b border-border bg-muted/20 px-3.5 py-1.5 font-mono text-xs text-muted-foreground">
            {dangerCount > 0 ? (
              <span className="inline-flex items-center gap-1 text-danger">
                <span aria-hidden="true" className={semanticDotVariants({ tone: "danger" })} />
                {dangerCount} {dangerCount === 1 ? "crítica" : "críticas"}
              </span>
            ) : null}
            {warningCount > 0 ? (
              <span className="inline-flex items-center gap-1 text-warning-strong">
                <span aria-hidden="true" className={semanticDotVariants({ tone: "warning" })} />
                {warningCount} por vencer
              </span>
            ) : null}
            {infoCount > 0 ? (
              <span className="inline-flex items-center gap-1 text-info-strong">
                <span aria-hidden="true" className={semanticDotVariants({ tone: "info" })} />
                {infoCount} hoy
              </span>
            ) : null}
          </div>
        ) : null}

        <div className="max-h-80 overflow-y-auto">
          {loading && !result ? (
            <p className="px-3.5 py-6 text-center text-muted-foreground">Cargando alertas...</p>
          ) : error && !result ? (
            <div className="flex flex-col items-center gap-2 px-3.5 py-5 text-center">
              <p className="text-muted-foreground">{error}</p>
              <Button onClick={() => void loadAlerts()} size="sm" variant="secondary">
                Reintentar
              </Button>
            </div>
          ) : previewItems.length === 0 ? (
            <div className="px-3.5 py-6 text-center">
              <p className="font-medium text-foreground">Sin alertas pendientes</p>
              <p className="mt-1 text-muted-foreground">
                No existen vencimientos activos para el alcance actual.
              </p>
            </div>
          ) : (
            <>
              {error ? (
                <div
                  className="flex items-center justify-between gap-2 border-b border-danger/25 bg-danger-soft px-3.5 py-2 text-danger"
                  role="alert"
                >
                  <span className="min-w-0 truncate">{error}</span>
                  <Button
                    className="shrink-0"
                    onClick={() => void loadAlerts()}
                    size="sm"
                    variant="secondary"
                  >
                    Reintentar
                  </Button>
                </div>
              ) : null}
              <ul className="divide-y divide-border">
                {previewItems.map((item) => {
                  const fullFolio = item.folio ?? item.id;
                  const displayFolio = formatDisplayFolio(item.folio, item.id);
                  const itemKey = `${item.type}-${item.id}`;
                  const isBusy = savingId === itemKey;
                  const deadlineClass =
                    item.severity === "danger"
                      ? "text-danger"
                      : item.severity === "warning"
                        ? "text-warning-strong"
                        : "text-muted-foreground";
                  return (
                    <li className="px-3.5 py-2.5 transition-colors hover:bg-muted/40" key={itemKey}>
                      <div className="flex items-start justify-between gap-2.5">
                        <button
                          className="-mx-1 -my-0.5 min-w-0 flex-1 rounded-md px-1 py-0.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                          onClick={() => handleOpenRecord(item)}
                          title={`${fullFolio} · ${item.message}`}
                          type="button"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span
                                aria-hidden="true"
                                className={semanticDotVariants({ tone: item.severity })}
                              />
                              <span className="shrink-0 font-mono font-semibold text-foreground">
                                {displayFolio}
                              </span>
                              <span className="truncate text-muted-foreground">
                                {categoryLabel(item.type)}
                              </span>
                              {item.escalated ? (
                                <span className="shrink-0 rounded bg-danger-soft px-1 py-0.5 font-mono text-xs font-semibold leading-none text-danger">
                                  Escalada
                                </span>
                              ) : null}
                            </div>
                            <span
                              className={cn(
                                "shrink-0 font-mono text-xs font-medium",
                                deadlineClass,
                              )}
                            >
                              {daysStatusLabel(item.daysRemaining)}
                            </span>
                          </div>
                          <p className="mt-1 truncate text-muted-foreground">
                            {item.sujetoPasivo ?? "Sin sujeto pasivo"}
                          </p>
                        </button>

                        <button
                          aria-label={`Marcar leída ${fullFolio}`}
                          className="shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                          disabled={isBusy || dismissingAll}
                          onClick={() => void handleMarkAsRead(item)}
                          title="Marcar leída"
                          type="button"
                        >
                          <CheckCheck aria-hidden="true" className="size-3.5" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-border bg-muted/30 px-3.5 py-2">
          <span className="font-mono text-muted-foreground">
            {remainingCount > 0 ? `+${remainingCount} más` : ""}
          </span>
          <button
            className="inline-flex items-center gap-1 font-mono font-semibold text-primary hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            onClick={handleOpenCenter}
            type="button"
          >
            <span>Ver Centro de Alertas</span>
            <ArrowRight aria-hidden="true" className="size-3" />
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
