import type { SynchronizationStatus } from "@lobbycontrol/contracts";
import { Popover, PopoverContent, PopoverTrigger, StatusIndicator } from "@lobbycontrol/ui";
import { useEffect, useState } from "react";
import { formatShortDate } from "../shared/status-semantics";

/**
 * Indicador de conectividad en cabecera con popover bajo demanda sobre el estado
 * de generaciones sincronizadas en persistencia.
 */
export function SyncStatusPopover() {
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [open, setOpen] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SynchronizationStatus | null>(null);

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
    try {
      const res = await window.lobbyControl.publication.status();
      if (res.ok) setSyncStatus(res.data);
    } catch {
      // Silencioso en caso de que el puente IPC no esté disponible en pruebas unitarias.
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
          {syncStatus?.states.length ? (
            <div className="divide-y divide-border">
              {syncStatus.states.map((item) => (
                <div className="flex items-center justify-between py-1.5" key={item.kind}>
                  <div>
                    <div className="font-mono font-bold text-foreground">{item.kind}.db</div>
                    <div className="font-mono text-xs text-muted-foreground">
                      {formatShortDate(item.updatedAt)}
                    </div>
                  </div>
                  <span className="font-mono text-xs font-semibold text-primary">
                    Gen #{item.generation}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="py-1 text-xs text-muted-foreground">
              Snapshots locales verificados en la generación activa.
            </p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
