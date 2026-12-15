import type { AdminOperationsSnapshot } from "@lobbycontrol/application";
import type { AdminReadResult, DataImportResult } from "@lobbycontrol/contracts";
import { Button, StatusIndicator } from "@lobbycontrol/ui";
import { ArrowDownToLine, ArrowRight, ArrowUpFromLine, FileSpreadsheet } from "lucide-react";
import { useMemo } from "react";
import {
  formatDateTimeLabel,
  formatSyncDirection,
  formatSyncState,
  syncStateTone,
  type SyncHistoryEntry,
} from "./admin-helpers";

interface AdminSyncTabProps {
  readonly canPublish: boolean;
  readonly submitting: boolean;
  readonly syncStates: ReadonlyArray<AdminOperationsSnapshot["syncStatus"]["states"][number]>;
  readonly syncHistoryItems: readonly SyncHistoryEntry[];
  readonly lastImport: AdminReadResult["lastImport"];
  readonly lastImportResult: DataImportResult | null;
  readonly lastImportFileName: string | null;
  readonly onOpenExcelImport: () => void;
  readonly onSyncData: () => void;
  readonly onSyncUsers: () => void;
  readonly onPublishSnapshot: (kind: "data" | "users") => void;
  readonly onOpenDatabase: () => void;
  readonly onOpenSecurity: () => void;
  readonly onOpenSyncLogs: () => void;
  readonly onInspectSyncHistory: (entry: SyncHistoryEntry) => void;
}

type RecentActivityItem =
  | {
      readonly id: string;
      readonly kind: "excel";
      readonly timestamp: string;
      readonly fileLabel: string;
      readonly insertedCount: number | null;
      readonly updatedCount: number | null;
    }
  | {
      readonly id: string;
      readonly kind: "sync";
      readonly timestamp: string;
      readonly entry: SyncHistoryEntry;
    };

const LOCAL_DB_DESCRIPTIONS: ReadonlyArray<{
  readonly kind: "data" | "users";
  readonly title: string;
  readonly description: string;
}> = [
  { kind: "data", title: "data.db", description: "Solicitudes, audiencias y viajes" },
  { kind: "users", title: "users.db", description: "Cuentas, roles y perfiles" },
];

function parseSortTimestamp(value: string): number {
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/** Pestaña operativa de flujo Excel → SQLite local → SharePoint y actividad reciente. */
export function AdminSyncTab({
  canPublish,
  lastImport,
  lastImportFileName,
  lastImportResult,
  onInspectSyncHistory,
  onOpenDatabase,
  onOpenExcelImport,
  onOpenSecurity,
  onOpenSyncLogs,
  onPublishSnapshot,
  onSyncData,
  onSyncUsers,
  submitting,
  syncHistoryItems,
  syncStates,
}: AdminSyncTabProps) {
  const sessionInserted = lastImportResult
    ? lastImportResult.stats.sh.inserts +
      lastImportResult.stats.ph.inserts +
      lastImportResult.stats.sph.inserts +
      lastImportResult.stats.vh.inserts +
      lastImportResult.stats.dh.inserts +
      lastImportResult.stats.sisph.inserts
    : null;
  const sessionUpdated = lastImportResult
    ? lastImportResult.stats.sh.updates +
      lastImportResult.stats.ph.updates +
      lastImportResult.stats.sph.updates +
      lastImportResult.stats.vh.updates +
      lastImportResult.stats.dh.updates +
      lastImportResult.stats.sisph.updates
    : null;

  const importFile = lastImportFileName ?? lastImport?.fileName ?? null;
  const insertedCount = sessionInserted ?? lastImport?.insertedCount ?? null;
  const updatedCount = sessionUpdated ?? lastImport?.updatedCount ?? null;
  const sharePointConnected = syncStates.length > 0;

  const recentActivity = useMemo<ReadonlyArray<RecentActivityItem>>(() => {
    const items: RecentActivityItem[] = syncHistoryItems.slice(0, 5).map((entry) => ({
      id: `sync-${entry.id}`,
      kind: "sync",
      timestamp: entry.createdAt,
      entry,
    }));

    if (importFile || lastImport || lastImportResult) {
      items.push({
        id: "excel-latest",
        kind: "excel",
        timestamp: lastImport?.occurredAt ?? "",
        fileLabel: importFile ?? "Libro Excel registrado",
        insertedCount,
        updatedCount,
      });
    }

    return items
      .sort((a, b) => {
        if (!a.timestamp && b.timestamp) return -1;
        if (a.timestamp && !b.timestamp) return 1;
        const diff = parseSortTimestamp(b.timestamp) - parseSortTimestamp(a.timestamp);
        return diff !== 0 ? diff : b.timestamp.localeCompare(a.timestamp);
      })
      .slice(0, 5);
  }, [importFile, insertedCount, lastImport, lastImportResult, syncHistoryItems, updatedCount]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 items-stretch gap-4 lg:grid-cols-3">
        {/* Paso 1: Importación desde Excel */}
        <section
          aria-label="Paso 1: Origen externo Excel"
          className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-surface p-4"
        >
          <div className="space-y-2.5">
            <div className="flex items-center justify-between font-mono text-xs">
              <span className="font-bold text-primary">1. ORIGEN EXTERNO</span>
              <span className="text-muted-foreground">.xlsx</span>
            </div>
            <h2 className="text-sm font-semibold text-foreground">Importar Libro Excel</h2>
            <p className="text-xs text-muted-foreground">
              Procesa un archivo consolidado para actualizar las tablas operativas de{" "}
              <span className="font-mono">data.db</span>.
            </p>
            {lastImportResult ? (
              <div className="grid grid-cols-3 gap-2 rounded-lg border border-border bg-muted/25 p-2.5 text-xs">
                {[
                  { label: "Solicitudes", count: lastImportResult.stats.sh.inserts },
                  { label: "Publicadas", count: lastImportResult.stats.ph.inserts },
                  { label: "Sujetos", count: lastImportResult.stats.sph.inserts },
                  { label: "Viajes", count: lastImportResult.stats.vh.inserts },
                  { label: "Donativos", count: lastImportResult.stats.dh.inserts },
                  { label: "Incorp.", count: lastImportResult.stats.sisph.inserts },
                ].map((stat) => (
                  <div key={stat.label}>
                    <div className="text-muted-foreground">{stat.label}</div>
                    <div className="font-mono font-semibold text-foreground">
                      {stat.count.toLocaleString("es-CL")}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          <div className="space-y-2.5 border-t border-border pt-3">
            <div className="truncate text-xs text-muted-foreground">
              {lastImport?.user ? (
                <>
                  Operador: <span className="text-foreground">{lastImport.user}</span>
                  {updatedCount !== null ? ` · ${updatedCount.toLocaleString("es-CL")} act.` : ""}
                </>
              ) : (
                "Selecciona un libro .xlsx para iniciar la carga local."
              )}
            </div>
            <Button className="w-full" disabled={submitting} onClick={onOpenExcelImport} size="sm">
              <FileSpreadsheet aria-hidden="true" className="mr-1.5 size-3.5" />
              Importar libro Excel (.xlsx)
            </Button>
          </div>
        </section>

        {/* Paso 2: Copia local SQLite */}
        <section
          aria-label="Paso 2: Estado de bases SQLite locales"
          className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-surface p-4"
        >
          <div className="space-y-2.5">
            <div className="flex items-center justify-between font-mono text-xs">
              <span className="font-bold text-primary">2. COPIA LOCAL</span>
              <StatusIndicator
                label={sharePointConnected ? "Sincronizada" : "Sin historial"}
                tone={sharePointConnected ? "success" : "neutral"}
              />
            </div>
            <h2 className="text-sm font-semibold text-foreground">Estado de Bases SQLite</h2>
            <div className="divide-y divide-border pt-1 text-xs">
              {LOCAL_DB_DESCRIPTIONS.map((item) => {
                const state = syncStates.find((entry) => entry.kind === item.kind) ?? null;
                return (
                  <div className="flex items-center justify-between gap-3 py-2.5" key={item.kind}>
                    <div className="min-w-0">
                      <div className="font-mono font-semibold text-foreground">{item.title}</div>
                      <div className="truncate text-muted-foreground">{item.description}</div>
                    </div>
                    <span className="shrink-0 font-mono font-semibold text-foreground">
                      {state ? `Gen #${state.generation}` : "Pendiente"}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end border-t border-border pt-3">
            <button
              className="inline-flex items-center gap-1 font-mono text-xs text-primary underline hover:text-primary-hover"
              onClick={onOpenDatabase}
              type="button"
            >
              <span>Inspeccionar tablas en Base de Datos</span>
              <ArrowRight aria-hidden="true" className="size-3" />
            </button>
          </div>
        </section>

        {/* Paso 3: SharePoint remoto */}
        <section
          aria-label="Paso 3: Sincronización con SharePoint"
          className="flex flex-col justify-between gap-4 rounded-xl border border-border bg-surface p-4"
        >
          <div className="space-y-2.5">
            <div className="flex items-center justify-between font-mono text-xs">
              <span className="font-bold text-primary">3. SHAREPOINT</span>
              <span className="text-muted-foreground">Remoto</span>
            </div>
            <h2 className="text-sm font-semibold text-foreground">Publicar o Descargar</h2>
            <div className="divide-y divide-border pt-1 text-xs">
              {LOCAL_DB_DESCRIPTIONS.map((item) => {
                const onSync = item.kind === "data" ? onSyncData : onSyncUsers;
                return (
                  <div
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                    key={item.kind}
                  >
                    <span className="font-mono font-semibold text-foreground">{item.title}</span>
                    <div className="flex items-center gap-1.5">
                      <Button
                        aria-label={`Actualizar ${item.title}`}
                        disabled={submitting}
                        onClick={onSync}
                        size="sm"
                        variant="secondary"
                      >
                        <ArrowDownToLine aria-hidden="true" className="mr-1 size-3.5" />
                        Actualizar
                      </Button>
                      <Button
                        aria-label={`Publicar ${item.title}`}
                        disabled={submitting || !canPublish}
                        onClick={() => onPublishSnapshot(item.kind)}
                        size="sm"
                        title={
                          canPublish
                            ? `Publicar snapshot de ${item.title}`
                            : "Requiere credencial de publicación activa en Seguridad"
                        }
                        variant="secondary"
                      >
                        <ArrowUpFromLine aria-hidden="true" className="mr-1 size-3.5" />
                        Publicar
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs">
            {!canPublish ? (
              <>
                <span className="text-warning-strong">Publicación requiere credencial</span>
                <button
                  className="inline-flex items-center gap-1 font-mono text-primary underline hover:text-primary-hover"
                  onClick={onOpenSecurity}
                  type="button"
                >
                  <span>Ir a Seguridad</span>
                  <ArrowRight aria-hidden="true" className="size-3" />
                </button>
              </>
            ) : (
              <>
                <span className="text-muted-foreground">Credencial de publicación activa</span>
                <button
                  className="inline-flex items-center gap-1 font-mono text-primary underline hover:text-primary-hover"
                  onClick={onOpenSyncLogs}
                  type="button"
                >
                  <span>Logs</span>
                  <ArrowRight aria-hidden="true" className="size-3" />
                </button>
              </>
            )}
          </div>
        </section>
      </div>

      {/* Actividad reciente unificada */}
      <section aria-label="Actividad reciente" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
          <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Actividad reciente (últimos 5 movimientos)
          </h2>
          <button
            className="inline-flex items-center gap-1 font-mono text-xs text-primary underline hover:text-primary-hover"
            onClick={onOpenSyncLogs}
            type="button"
          >
            <span>Ver historial completo en Logs</span>
            <ArrowRight aria-hidden="true" className="size-3" />
          </button>
        </div>

        {recentActivity.length === 0 ? (
          <p className="py-4 text-xs text-muted-foreground">
            Sin movimientos de importación o sincronización registrados.
          </p>
        ) : (
          <ul className="divide-y divide-border text-xs">
            {recentActivity.map((item) =>
              item.kind === "excel" ? (
                <li
                  className="flex flex-wrap items-center justify-between gap-3 py-2.5"
                  key={item.id}
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="rounded bg-primary px-1.5 py-0.5 font-mono text-xs font-semibold text-primary-foreground">
                      EXCEL
                    </span>
                    <span className="truncate font-mono font-semibold text-foreground">
                      {item.fileLabel}
                    </span>
                    {item.insertedCount !== null || item.updatedCount !== null ? (
                      <span className="text-muted-foreground">
                        · {item.insertedCount ?? 0} reg. nuevos, {item.updatedCount ?? 0} act.
                      </span>
                    ) : null}
                  </div>
                  <span className="shrink-0 font-mono text-muted-foreground">
                    {item.timestamp ? formatDateTimeLabel(item.timestamp) : "Sesión actual"}
                  </span>
                </li>
              ) : (
                <li key={item.id}>
                  <button
                    className="flex w-full flex-wrap items-center justify-between gap-3 rounded-sm py-2.5 text-left transition-colors hover:bg-muted/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                    onClick={() => onInspectSyncHistory(item.entry)}
                    type="button"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="rounded border border-border px-1.5 py-0.5 font-mono text-xs font-semibold text-muted-foreground">
                        SYNC
                      </span>
                      <span className="font-mono font-semibold text-foreground">
                        {item.entry.kind}.db
                      </span>
                      <span className="text-muted-foreground">·</span>
                      <span className="text-foreground">
                        {formatSyncDirection(item.entry.direction)}
                      </span>
                      <span className="font-mono text-muted-foreground">
                        Gen #{item.entry.generation}
                      </span>
                      <StatusIndicator
                        label={formatSyncState(item.entry.state)}
                        tone={syncStateTone(item.entry.state)}
                      />
                    </div>
                    <span className="shrink-0 font-mono text-muted-foreground">
                      {formatDateTimeLabel(item.timestamp)}
                    </span>
                  </button>
                </li>
              ),
            )}
          </ul>
        )}
      </section>
    </div>
  );
}
