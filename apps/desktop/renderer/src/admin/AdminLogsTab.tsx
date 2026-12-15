import type { AdminLogEntry } from "@lobbycontrol/contracts";
import {
  Button,
  StatusIndicator,
  Tabs,
  TabsList,
  TabsTrigger,
  UniversalInspectorLayout,
  UniversalMasterDetail,
  UniversalTableLayout,
  type EditorialColumnDef,
} from "@lobbycontrol/ui";
import { useMemo } from "react";
import type { InspectorNavigation } from "../shared/use-inspector-navigation";
import {
  formatDateTimeLabel,
  formatSyncDirection,
  formatSyncState,
  logSeverityLabel,
  logTone,
  syncStateTone,
  type AdminRecordDetailModalState,
  type SyncHistoryEntry,
} from "./admin-helpers";

const SYNC_HISTORY_PAGE_SIZE = 10;

interface AdminLogsTabProps {
  readonly activeSubTab: "events" | "sync";
  readonly onSubTabChange: (next: "events" | "sync") => void;
  readonly logItems: readonly AdminLogEntry[];
  readonly logTotal: number;
  readonly logPage: number;
  readonly onLogPageChange: (page: number) => void;
  readonly selectedRecordDetail: AdminRecordDetailModalState | null;
  readonly onOpenLogEntry: (entry: AdminLogEntry) => void;
  readonly onCloseDetail: () => void;
  readonly inspectorNav: InspectorNavigation;
  readonly syncHistoryItems: readonly SyncHistoryEntry[];
  readonly syncHistoryHasMore: boolean;
  readonly syncHistoryPage: number;
  readonly onSyncHistoryPageChange: (page: number) => void;
  readonly onLoadMoreSyncHistory: () => void;
  readonly selectedSyncHistory: SyncHistoryEntry | null;
  readonly onSelectSyncHistory: (entry: SyncHistoryEntry | null) => void;
  readonly syncInspectorNav: InspectorNavigation;
  readonly loading: boolean;
}

/** Pestaña de visor paginado de bitácora de eventos e historial de sincronizaciones. */
export function AdminLogsTab({
  activeSubTab,
  inspectorNav,
  loading,
  logItems,
  logPage,
  logTotal,
  onCloseDetail,
  onLoadMoreSyncHistory,
  onLogPageChange,
  onOpenLogEntry,
  onSelectSyncHistory,
  onSubTabChange,
  onSyncHistoryPageChange,
  selectedRecordDetail,
  selectedSyncHistory,
  syncHistoryHasMore,
  syncHistoryItems,
  syncHistoryPage,
  syncInspectorNav,
}: AdminLogsTabProps) {
  const hasEventDetail = selectedRecordDetail !== null;
  const hasSyncDetail = selectedSyncHistory !== null;
  const totalSyncPages = Math.max(1, Math.ceil(syncHistoryItems.length / SYNC_HISTORY_PAGE_SIZE));
  const safeSyncPage = Math.min(totalSyncPages, Math.max(1, syncHistoryPage));

  const visibleSyncItems = useMemo(
    () =>
      syncHistoryItems.slice(
        (safeSyncPage - 1) * SYNC_HISTORY_PAGE_SIZE,
        safeSyncPage * SYNC_HISTORY_PAGE_SIZE,
      ),
    [safeSyncPage, syncHistoryItems],
  );

  const logColumns = useMemo<ReadonlyArray<EditorialColumnDef<AdminLogEntry>>>(
    () => [
      {
        id: "occurredAt",
        header: "Fecha y hora",
        mono: true,
        widthClass: "w-36",
        renderCell: (row) => (
          <button
            className="block w-full truncate text-left font-mono font-semibold text-primary hover:underline focus-visible:underline focus-visible:outline-none"
            onClick={(event) => {
              event.stopPropagation();
              onOpenLogEntry(row);
            }}
            type="button"
          >
            {formatDateTimeLabel(row.occurredAt)}
          </button>
        ),
      },
      {
        id: "severity",
        header: "Nivel",
        widthClass: "w-28",
        renderCell: (row) => (
          <StatusIndicator label={logSeverityLabel(row.severity)} tone={logTone(row.severity)} />
        ),
      },
      {
        id: "code",
        header: "Código",
        mono: true,
        widthClass: !hasEventDetail ? "w-36" : "hidden xl:table-cell xl:w-32",
        renderCell: (row) => <span className="block truncate font-mono font-bold">{row.code}</span>,
      },
      {
        id: "message",
        header: "Mensaje",
        renderCell: (row) => <div className="truncate">{row.message}</div>,
      },
    ],
    [hasEventDetail, onOpenLogEntry],
  );

  const syncColumns = useMemo<ReadonlyArray<EditorialColumnDef<SyncHistoryEntry>>>(
    () => [
      {
        id: "createdAt",
        header: "Fecha y hora",
        mono: true,
        widthClass: "w-40",
        renderCell: (row) => (
          <button
            className="inline-block whitespace-nowrap text-left font-mono font-semibold text-primary hover:underline focus-visible:underline focus-visible:outline-none"
            onClick={(event) => {
              event.stopPropagation();
              onSelectSyncHistory(row);
            }}
            type="button"
          >
            {formatDateTimeLabel(row.createdAt)}
          </button>
        ),
      },
      {
        id: "kind",
        header: "Base",
        mono: true,
        widthClass: "w-24",
        renderCell: (row) => <span className="whitespace-nowrap font-bold">{row.kind}.db</span>,
      },
      {
        id: "direction",
        header: "Operación",
        widthClass: "w-28",
        renderCell: (row) => (
          <span className="whitespace-nowrap">{formatSyncDirection(row.direction)}</span>
        ),
      },
      {
        id: "generation",
        header: "Generación",
        mono: true,
        widthClass: "w-28",
        renderCell: (row) => <span className="whitespace-nowrap">Gen #{row.generation}</span>,
      },
      {
        id: "reference",
        header: "Operación / SHA-256",
        mono: true,
        widthClass: !hasSyncDetail ? undefined : "hidden xl:table-cell",
        renderCell: (row) => {
          const shortHash = row.sha256 ? `${row.sha256.slice(0, 10)}…` : "—";
          return (
            <span
              className="block truncate text-muted-foreground"
              title={`Operación: ${row.operationId} · SHA-256: ${row.sha256 ?? "—"}`}
            >
              {row.operationId} · {shortHash}
            </span>
          );
        },
      },
      {
        id: "state",
        header: "Estado",
        widthClass: "w-32",
        renderCell: (row) => (
          <StatusIndicator label={formatSyncState(row.state)} tone={syncStateTone(row.state)} />
        ),
      },
    ],
    [hasSyncDetail, onSelectSyncHistory],
  );

  return (
    <div className="space-y-4">
      <Tabs
        onValueChange={(next) => onSubTabChange(next as "events" | "sync")}
        value={activeSubTab}
      >
        <TabsList aria-label="Categorías de bitácora" variant="subtle">
          <TabsTrigger value="events" variant="subtle">
            Eventos del sistema ({logTotal})
          </TabsTrigger>
          <TabsTrigger value="sync" variant="subtle">
            Sincronizaciones ({syncHistoryItems.length}
            {syncHistoryHasMore ? "+" : ""})
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {activeSubTab === "events" ? (
        <UniversalMasterDetail
          inspector={
            <UniversalInspectorLayout
              ariaLabel={selectedRecordDetail?.title ?? "Detalle del evento"}
              hasNext={inspectorNav.hasNext}
              hasPrevious={inspectorNav.hasPrevious}
              onNext={inspectorNav.onNext}
              onOpenChange={(open) => {
                if (!open) onCloseDetail();
              }}
              onPrevious={inspectorNav.onPrevious}
              open={selectedRecordDetail !== null}
              positionLabel={inspectorNav.positionLabel}
              subtitle={selectedRecordDetail?.subtitle}
              title={selectedRecordDetail?.title ?? "Detalle del evento"}
            >
              {selectedRecordDetail ? (
                <dl className="grid grid-cols-1 gap-3 text-xs">
                  {Object.entries(selectedRecordDetail.record)
                    .filter(([key]) => key !== "__rowKey")
                    .map(([key, val]) => (
                      <div key={key}>
                        <dt className="font-mono uppercase text-muted-foreground">{key}</dt>
                        <dd className="mt-0.5 break-all text-foreground">{String(val ?? "—")}</dd>
                      </div>
                    ))}
                </dl>
              ) : null}
            </UniversalInspectorLayout>
          }
        >
          <UniversalTableLayout
            columns={logColumns}
            emptyMessage="No hay eventos en la bitácora."
            getRowKey={(row) => row.id}
            onPageChange={onLogPageChange}
            onRowClick={onOpenLogEntry}
            page={logPage}
            pageSize={10}
            rows={logItems}
            selectedRowKey={selectedRecordDetail?.rowKey ?? null}
            totalItems={logTotal}
          />
        </UniversalMasterDetail>
      ) : (
        <div className="space-y-4">
          <UniversalMasterDetail
            inspector={
              <UniversalInspectorLayout
                ariaLabel={
                  selectedSyncHistory
                    ? `Sincronización Gen #${selectedSyncHistory.generation}`
                    : "Detalle de sincronización"
                }
                hasNext={syncInspectorNav.hasNext}
                hasPrevious={syncInspectorNav.hasPrevious}
                headerBadge={
                  selectedSyncHistory ? (
                    <StatusIndicator
                      label={formatSyncState(selectedSyncHistory.state)}
                      tone={syncStateTone(selectedSyncHistory.state)}
                    />
                  ) : undefined
                }
                onNext={syncInspectorNav.onNext}
                onOpenChange={(open) => {
                  if (!open) onSelectSyncHistory(null);
                }}
                onPrevious={syncInspectorNav.onPrevious}
                open={selectedSyncHistory !== null}
                positionLabel={syncInspectorNav.positionLabel}
                subtitle={
                  selectedSyncHistory
                    ? formatDateTimeLabel(selectedSyncHistory.createdAt)
                    : undefined
                }
                title={
                  selectedSyncHistory
                    ? `Sincronización Gen #${selectedSyncHistory.generation}`
                    : "Detalle de sincronización"
                }
              >
                {selectedSyncHistory ? (
                  <dl className="grid grid-cols-1 gap-3 text-xs">
                    <div>
                      <dt className="font-mono uppercase text-muted-foreground">Base</dt>
                      <dd className="mt-1 font-mono">{selectedSyncHistory.kind}.db</dd>
                    </div>
                    <div>
                      <dt className="font-mono uppercase text-muted-foreground">Operación</dt>
                      <dd className="mt-1 font-medium">
                        {formatSyncDirection(selectedSyncHistory.direction)}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-mono uppercase text-muted-foreground">ETag</dt>
                      <dd className="mt-1 break-all font-mono">{selectedSyncHistory.etag}</dd>
                    </div>
                    <div>
                      <dt className="font-mono uppercase text-muted-foreground">SHA-256</dt>
                      <dd className="mt-1 break-all font-mono">{selectedSyncHistory.sha256}</dd>
                    </div>
                    <div>
                      <dt className="font-mono uppercase text-muted-foreground">ID de operación</dt>
                      <dd className="mt-1 break-all font-mono">
                        {selectedSyncHistory.operationId}
                      </dd>
                    </div>
                  </dl>
                ) : null}
              </UniversalInspectorLayout>
            }
          >
            <UniversalTableLayout
              columns={syncColumns}
              emptyMessage="Sin operaciones de sincronización registradas."
              getRowKey={(row) => row.id}
              onPageChange={onSyncHistoryPageChange}
              onRowClick={onSelectSyncHistory}
              page={safeSyncPage}
              pageSize={SYNC_HISTORY_PAGE_SIZE}
              rows={visibleSyncItems}
              selectedRowKey={selectedSyncHistory?.id ?? null}
              totalItems={syncHistoryItems.length}
            />
          </UniversalMasterDetail>
          {syncHistoryHasMore && safeSyncPage === totalSyncPages ? (
            <div className="flex justify-center">
              <Button
                disabled={loading}
                onClick={onLoadMoreSyncHistory}
                size="sm"
                variant="secondary"
              >
                Cargar más historial
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
