import type { AdminDatabaseHealth, InspectorDatabase } from "@lobbycontrol/contracts";
import {
  Button,
  UniversalInspectorLayout,
  UniversalMasterDetail,
  UniversalTableLayout,
  type EditorialColumnDef,
} from "@lobbycontrol/ui";
import { DatabaseBackup } from "lucide-react";
import { useMemo } from "react";
import type { InspectorNavigation } from "../shared/use-inspector-navigation";
import type { AdminRecordDetailModalState, InspectorRow } from "./admin-helpers";

interface AdminDatabaseTabProps {
  readonly databaseHealth: readonly AdminDatabaseHealth[];
  readonly submitting: boolean;
  readonly onBackupDatabase: (database: InspectorDatabase, fileName: string) => void;
  readonly totalInspectorColumns: number;
  readonly inspectorColumnsRaw: readonly string[];
  readonly inspectorRows: readonly InspectorRow[];
  readonly inspectorPage: number;
  readonly inspectorTotal: number;
  readonly onInspectorPageChange: (page: number) => void;
  readonly selectedRecordDetail: AdminRecordDetailModalState | null;
  readonly onOpenInspectorRow: (row: InspectorRow) => void;
  readonly onCloseDetail: () => void;
  readonly inspectorNav: InspectorNavigation;
}

/** Pestaña de respaldo e inspección de tablas SQLite en Administración. */
export function AdminDatabaseTab({
  databaseHealth,
  inspectorColumnsRaw,
  inspectorNav,
  inspectorPage,
  inspectorRows,
  inspectorTotal,
  onBackupDatabase,
  onCloseDetail,
  onInspectorPageChange,
  onOpenInspectorRow,
  selectedRecordDetail,
  submitting,
  totalInspectorColumns,
}: AdminDatabaseTabProps) {
  const inspectorColumns = useMemo<ReadonlyArray<EditorialColumnDef<InspectorRow>>>(
    () =>
      inspectorColumnsRaw.slice(0, 5).map((col, idx) => ({
        id: col,
        header: col,
        mono: true,
        renderCell: (row: InspectorRow) =>
          idx === 0 ? (
            <button
              className="block max-w-44 truncate text-left font-mono font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              onClick={(event) => {
                event.stopPropagation();
                onOpenInspectorRow(row);
              }}
              type="button"
            >
              {String(row[col] ?? "—")}
            </button>
          ) : (
            <span className="block max-w-44 truncate">{String(row[col] ?? "—")}</span>
          ),
      })),
    [inspectorColumnsRaw, onOpenInspectorRow],
  );

  return (
    <div className="space-y-4">
      <section
        aria-label="Salud de bases de datos"
        className="flex flex-wrap items-center gap-2 border-b border-border pb-3"
      >
        {databaseHealth.map((db) => (
          <Button
            disabled={submitting}
            key={db.database}
            onClick={() => onBackupDatabase(db.database, db.fileName)}
            size="sm"
            variant="secondary"
          >
            <DatabaseBackup aria-hidden="true" className="mr-1.5 size-3.5" />
            Respaldar {db.fileName}
          </Button>
        ))}
      </section>
      {totalInspectorColumns > 5 ? (
        <p className="text-xs text-muted-foreground">
          Mostrando 5 de {totalInspectorColumns} columnas en vista previa. Selecciona cualquier fila
          para inspeccionar todos los campos.
        </p>
      ) : null}
      <UniversalMasterDetail
        inspector={
          <UniversalInspectorLayout
            ariaLabel={selectedRecordDetail?.title ?? "Detalle del registro"}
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
            title={selectedRecordDetail?.title ?? "Detalle del registro"}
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
          columns={inspectorColumns}
          emptyMessage="Sin registros en la tabla seleccionada."
          getRowKey={(row) => row.__rowKey}
          onPageChange={onInspectorPageChange}
          onRowClick={onOpenInspectorRow}
          page={inspectorPage}
          pageSize={10}
          rows={inspectorRows}
          selectedRowKey={selectedRecordDetail?.rowKey ?? null}
          totalItems={inspectorTotal}
        />
      </UniversalMasterDetail>
    </div>
  );
}
