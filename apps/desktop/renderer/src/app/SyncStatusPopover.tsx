import { ApplicationError, reportSessionExpired } from "@lobbycontrol/application";
import type { SynchronizationStatus } from "@lobbycontrol/contracts";
import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  StatusIndicator,
  notify,
} from "@lobbycontrol/ui";
import { ArrowRight, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useOptionalDashboard } from "../dashboard/DashboardContext";
import { useSession } from "../session/SessionContext";
import { formatShortDate } from "../shared/status-semantics";

const RELATIVE_TIME_FORMATTER = new Intl.RelativeTimeFormat("es-CL", { numeric: "auto" });

function formatRelativeAge(iso?: string | null): string | null {
  if (!iso) return null;
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return null;
  const diffSeconds = Math.round((timestamp - Date.now()) / 1000);
  const absSeconds = Math.abs(diffSeconds);
  if (absSeconds < 60) return "hace unos segundos";
  if (absSeconds < 3600)
    return RELATIVE_TIME_FORMATTER.format(Math.round(diffSeconds / 60), "minute");
  if (absSeconds < 86_400) {
    return RELATIVE_TIME_FORMATTER.format(Math.round(diffSeconds / 3600), "hour");
  }
  return RELATIVE_TIME_FORMATTER.format(Math.round(diffSeconds / 86_400), "day");
}

/**
 * Indicador de conectividad en cabecera con popover bajo demanda sobre el estado
 * de generaciones sincronizadas en persistencia y actualización rápida de `data.db`.
 */
export function SyncStatusPopover() {
  const navigate = useNavigate();
  const { session } = useSession();
  const dashboard = useOptionalDashboard();
  const isAdmin = session?.role === "Administrador" && !session.representation;

  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [open, setOpen] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SynchronizationStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncingData, setSyncingData] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestVersionRef = useRef(0);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const loadStatus = async () => {
    if (typeof window === "undefined" || !window.lobbyControl?.publication?.status) {
      setError("Estado de sincronización no disponible en este entorno.");
      return;
    }
    const version = ++requestVersionRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await window.lobbyControl.publication.status();
      if (requestVersionRef.current !== version) return;
      if (res.ok) {
        setSyncStatus(res.data);
      } else {
        setError(res.error.message || "No fue posible consultar el estado de sincronización.");
      }
    } catch {
      if (requestVersionRef.current !== version) return;
      setError("No fue posible consultar el estado de sincronización.");
    } finally {
      if (requestVersionRef.current === version) {
        setLoading(false);
      }
    }
  };

  const handleSyncData = async () => {
    if (typeof window === "undefined" || !window.lobbyControl?.publication?.syncData) return;
    setSyncingData(true);
    setError(null);
    try {
      const res = await window.lobbyControl.publication.syncData(crypto.randomUUID());
      if (res.ok) {
        notify.success(`Base data.db sincronizada (Gen #${res.data.generation}).`);
        await loadStatus();
        void dashboard?.reload();
      } else if (
        res.error.code === "AUTH_REAUTH_REQUIRED" ||
        res.error.code === "AUTH_SESSION_EXPIRED"
      ) {
        setOpen(false);
        reportSessionExpired(
          new ApplicationError(
            res.error.code,
            res.error.message,
            res.error.retryable,
            res.error.correlationId,
          ),
        );
      } else {
        setError(res.error.message || "No fue posible sincronizar data.db.");
        notify.error(res.error.message || "No fue posible sincronizar data.db.");
      }
    } catch {
      setError("No fue posible sincronizar data.db.");
      notify.error("No fue posible sincronizar data.db.");
    } finally {
      setSyncingData(false);
    }
  };

  return (
    <Popover
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        // Consulta el estado IPC únicamente al abrir para evitar sondeos periódicos en cabecera.
        if (nextOpen) void loadStatus();
      }}
      open={open}
    >
      <PopoverTrigger asChild>
        <button
          aria-label="Estado de conexión y sincronización"
          className="inline-flex shrink-0 items-center whitespace-nowrap rounded-sm px-1.5 py-0.5 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          type="button"
        >
          <StatusIndicator
            label={online ? "En Línea" : "Sin Conexión"}
            mono
            tone={online ? "success" : "danger"}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-3 text-xs">
        <div className="space-y-2">
          <div className="flex items-center justify-between border-b border-border pb-1.5">
            <span className="font-bold text-foreground">Estado de Sincronización</span>
            <StatusIndicator
              label={online ? "Conectado" : "Offline"}
              mono
              tone={online ? "success" : "danger"}
            />
          </div>
          {loading && !syncStatus ? (
            <p className="py-1 text-xs text-muted-foreground">
              Consultando estado de sincronización...
            </p>
          ) : error ? (
            <div className="flex items-center justify-between gap-2 py-1 text-xs text-danger">
              <span>{error}</span>
              <button
                className="shrink-0 font-medium underline hover:text-foreground"
                onClick={() => void loadStatus()}
                type="button"
              >
                Reintentar
              </button>
            </div>
          ) : syncStatus?.states.length ? (
            <div className="divide-y divide-border">
              {syncStatus.states.map((item) => {
                const age = formatRelativeAge(item.updatedAt);
                return (
                  <div className="flex items-center justify-between py-1.5" key={item.kind}>
                    <div>
                      <div className="font-mono font-bold text-foreground">{item.kind}.db</div>
                      <div className="font-mono text-xs text-muted-foreground">
                        {formatShortDate(item.updatedAt)}
                        {age ? ` · ${age}` : ""}
                      </div>
                    </div>
                    <span className="font-mono text-xs font-semibold text-primary">
                      Gen #{item.generation}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="py-1 text-xs text-muted-foreground">
              Snapshots locales verificados en la generación activa.
            </p>
          )}
          {isAdmin ? (
            <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
              <Button
                className="h-7 gap-1.5 px-2.5 text-xs"
                disabled={!online || syncingData}
                onClick={() => void handleSyncData()}
                size="sm"
                variant="secondary"
              >
                <RefreshCw
                  aria-hidden="true"
                  className={syncingData ? "size-3 animate-spin" : "size-3"}
                />
                <span>{syncingData ? "Actualizando..." : "Actualizar data.db"}</span>
              </Button>
              <button
                className="inline-flex items-center gap-1 font-mono text-xs text-primary underline hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                onClick={() => {
                  setOpen(false);
                  void navigate("/administracion");
                }}
                type="button"
              >
                <span>Ir a Sincronización</span>
                <ArrowRight aria-hidden="true" className="size-3" />
              </button>
            </div>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}
