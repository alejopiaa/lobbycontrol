import { ApplicationError, type SujetosPasivosApplicationService } from "@lobbycontrol/application";
import type {
  SujetoPasivoIncorporacionItem,
  SujetoPasivoIncorporacionListInput,
  SujetoPasivoIncorporacionPage,
} from "@lobbycontrol/contracts";
import {
  Button,
  EmptyState,
  ErrorState,
  StatusIndicator,
  TableSkeleton,
  UniversalFilterBar,
  UniversalInspectorLayout,
  UniversalMasterDetail,
  UniversalMetricStrip,
  UniversalTableLayout,
  type EditorialColumnDef,
  type EditorialMetricItem,
  type FilterTokenDef,
  type SemanticTone,
} from "@lobbycontrol/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "../session/SessionContext";
import {
  collectFilteredRows,
  describeActiveFilterTokens,
  joinCellLines,
} from "../shared/export-helpers";
import {
  formatDisplayFolio,
  formatLocalIsoDate,
  formatShortDate,
} from "../shared/status-semantics";
import { TruncatedText } from "../shared/TruncatedText";
import { useDelayedLoading } from "../shared/use-delayed-loading";
import { useInspectorNavigation } from "../shared/use-inspector-navigation";
import { usePagination } from "../shared/use-pagination";
import { useQueryFilters } from "../shared/use-query-filters";
import { useTableExport } from "../shared/use-table-export";

type IncorporacionFilterState = {
  readonly search: string;
  readonly status: "" | "Ingresada" | "Aceptada" | "Rechazada" | "Finalizada";
  readonly dateFrom: string;
  readonly dateTo: string;
};

const EMPTY_INCORPORACION_FILTERS: IncorporacionFilterState = {
  search: "",
  status: "",
  dateFrom: "",
  dateTo: "",
};

const SISPH_STATUS_OPTIONS = [
  { value: "Ingresada", label: "Ingresada" },
  { value: "Aceptada", label: "Aceptada" },
  { value: "Rechazada", label: "Rechazada" },
  { value: "Finalizada", label: "Finalizada" },
];

function resolveSisphStatusTone(status: string): SemanticTone {
  const normalized = status.trim().toLowerCase();
  if (normalized === "finalizada") return "success";
  if (normalized === "aceptada") return "info";
  if (normalized === "rechazada") return "danger";
  return "warning";
}

function resolveDeadlineBadge(
  row: Pick<SujetoPasivoIncorporacionItem, "status" | "daysRemaining" | "deadline">,
): { readonly label: string; readonly tone: SemanticTone } | null {
  if (row.status.trim().toLowerCase() !== "ingresada" || row.daysRemaining === null) {
    return null;
  }
  const days = row.daysRemaining;
  if (days < 0) {
    const overdue = Math.abs(days);
    return {
      label: `Vencida (${overdue} d.h.)`,
      tone: "danger",
    };
  }
  if (days === 0) {
    return { label: "Vence hoy", tone: "warning" };
  }
  if (days <= 2) {
    return { label: `Quedan ${days} d.h.`, tone: "warning" };
  }
  return { label: `Quedan ${days} d.h.`, tone: "success" };
}

function publicFailure(error: unknown): ApplicationError {
  return error instanceof ApplicationError
    ? error
    : new ApplicationError(
        "PASSIVE_SUBJECTS_UNAVAILABLE",
        "No fue posible cargar las solicitudes de incorporación.",
        true,
        crypto.randomUUID(),
      );
}

/**
 * Pestaña de seguimiento e inspección de solicitudes de incorporación de sujetos pasivos (SISPH).
 *
 * @param props - Servicio de dominio y notificador opcional de conteo total.
 * @param props.service - Servicio de aplicación para consultar incorporaciones SISPH.
 * @param props.onTotalChange - Callback invocado con el total de registros para actualizar el badge de pestaña.
 */
export function SujetosPasivosIncorporacionesTab({
  onTotalChange,
  service,
}: {
  readonly service: SujetosPasivosApplicationService;
  readonly onTotalChange?: (total: number) => void;
}) {
  const { session } = useSession();
  const { page, pageSize, resetPage, setPage } = usePagination(10);
  const { exporting, exportModal, openExcelExport, openPdfExport } = useTableExport();

  const { clearAll, debouncedFilters, filters, patchFilters, setFilter } =
    useQueryFilters<IncorporacionFilterState>({
      initialFilters: EMPTY_INCORPORACION_FILTERS,
      storageKey: "sujetos-pasivos-incorporaciones",
      debounceKeys: ["search"],
      onFiltersResetPage: resetPage,
    });

  const [result, setResult] = useState<SujetoPasivoIncorporacionPage | null>(null);
  const [selected, setSelected] = useState<SujetoPasivoIncorporacionItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApplicationError | null>(null);
  const requestVersion = useRef(0);
  const detailTrigger = useRef<HTMLButtonElement | null>(null);

  const query = useMemo<SujetoPasivoIncorporacionListInput>(
    () => ({
      page,
      limit: pageSize,
      search: debouncedFilters.search,
      status: debouncedFilters.status,
      dateFrom: debouncedFilters.dateFrom,
      dateTo: debouncedFilters.dateTo,
    }),
    [
      debouncedFilters.dateFrom,
      debouncedFilters.dateTo,
      debouncedFilters.search,
      debouncedFilters.status,
      page,
      pageSize,
    ],
  );

  const load = useCallback(async () => {
    // Guarda de versión para descartar resultados antiguos si cambian filtros mientras hay consultas activas.
    const version = ++requestVersion.current;
    setLoading(true);
    setError(null);
    try {
      const next = await service.listIncorporaciones(query);
      if (requestVersion.current === version) {
        setResult(next);
        onTotalChange?.(next.summary.total);
      }
    } catch (caught) {
      if (requestVersion.current === version) {
        setResult(null);
        setError(publicFailure(caught));
      }
    } finally {
      if (requestVersion.current === version) setLoading(false);
    }
  }, [onTotalChange, query, service]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) {
        setSelected(null);
        void load();
      }
    });
    return () => {
      active = false;
      requestVersion.current += 1;
    };
  }, [load, session?.representation?.rut]);

  const filterTokens = useMemo<ReadonlyArray<FilterTokenDef>>(
    () => [
      {
        id: "status",
        label: "Estado",
        kind: "select",
        value: filters.status,
        options: SISPH_STATUS_OPTIONS,
        onChange: (nextVal) => setFilter("status", nextVal as IncorporacionFilterState["status"]),
        onClear: () => setFilter("status", ""),
      },
      {
        id: "dateFrom",
        label: "Ingreso desde",
        kind: "date",
        value: filters.dateFrom,
        maxDate: filters.dateTo || undefined,
        onChange: (nextVal) =>
          patchFilters({
            dateFrom: nextVal,
            ...(nextVal && filters.dateTo && nextVal > filters.dateTo ? { dateTo: nextVal } : {}),
          }),
        onClear: () => patchFilters({ dateFrom: "" }),
      },
      {
        id: "dateTo",
        label: "Ingreso hasta",
        kind: "date",
        value: filters.dateTo,
        minDate: filters.dateFrom || undefined,
        onChange: (nextVal) =>
          patchFilters({
            dateTo: nextVal,
            ...(nextVal && filters.dateFrom && nextVal < filters.dateFrom
              ? { dateFrom: nextVal }
              : {}),
          }),
        onClear: () => patchFilters({ dateTo: "" }),
      },
    ],
    [filters.dateFrom, filters.dateTo, filters.status, patchFilters, setFilter],
  );

  const metrics = useMemo<ReadonlyArray<EditorialMetricItem>>(() => {
    if (!result) return [];
    const { accepted, entered, finalized, overdueEntered, rejected, total } = result.summary;
    return [
      {
        id: "sisphTotal",
        label: "Solicitudes SISPH",
        value: total,
        subtitle: "Total registradas",
        tone: "neutral",
        onClick: () => setFilter("status", ""),
      },
      {
        id: "sisphEntered",
        label: "Ingresadas",
        value: entered,
        subtitle:
          overdueEntered > 0
            ? `${overdueEntered} vencidas (>10 d.h.)`
            : "Dentro de plazo (10 d.h.)",
        tone: overdueEntered > 0 ? "danger" : "warning",
        onClick: () => setFilter("status", "Ingresada"),
      },
      {
        id: "sisphAccepted",
        label: "Aceptadas",
        value: accepted,
        subtitle: "Incorporación aceptada",
        tone: "info",
        onClick: () => setFilter("status", "Aceptada"),
      },
      {
        id: "sisphResolved",
        label: "Finalizadas / Rechazadas",
        value: `${finalized} / ${rejected}`,
        subtitle: `Finalizadas (${finalized}) · Rechazadas (${rejected})`,
        tone: "success",
        onClick: () => setFilter("status", "Finalizada"),
      },
    ];
  }, [result, setFilter]);

  const hasDetail = Boolean(selected);

  const columns = useMemo<ReadonlyArray<EditorialColumnDef<SujetoPasivoIncorporacionItem>>>(
    () => [
      {
        id: "folio",
        header: "Folio",
        mono: true,
        widthClass: "w-36",
        renderCell: (row) => (
          <button
            className="inline-block whitespace-nowrap text-left font-mono font-medium text-primary hover:underline focus-visible:underline focus-visible:outline-none"
            onClick={(event) => {
              // Evita ejecutar dos veces la selección sobre el onRowClick de la fila.
              event.stopPropagation();
              detailTrigger.current = event.currentTarget;
              setSelected(row);
            }}
            title={row.folio}
            type="button"
          >
            {formatDisplayFolio(row.folio)}
          </button>
        ),
      },
      {
        id: "dates",
        header: "Ingreso / Plazo",
        mono: true,
        widthClass: !hasDetail ? "w-32" : "hidden xl:table-cell xl:w-32",
        renderCell: (row) => (
          <div className="space-y-1">
            <div className="truncate">{formatShortDate(row.entryDate)}</div>
            <div className="truncate text-muted-foreground">→ {formatShortDate(row.deadline)}</div>
          </div>
        ),
      },
      {
        id: "subject",
        header: "Sujeto Pasivo / Función",
        renderCell: (row) => (
          <div className="min-w-0 space-y-1">
            <TruncatedText
              className="truncate font-medium text-foreground"
              text={row.sujetoPasivo}
            />
            {row.funcion ? (
              <TruncatedText className="truncate text-muted-foreground" text={row.funcion} />
            ) : null}
          </div>
        ),
      },
      {
        id: "requester",
        header: "Solicitante",
        renderCell: (row) => (
          <div className="min-w-0 space-y-1">
            <TruncatedText className="truncate text-foreground" text={row.requesterName} />
            {row.requesterRut ? (
              <div className="truncate font-mono text-muted-foreground">{row.requesterRut}</div>
            ) : null}
          </div>
        ),
      },
      {
        id: "status",
        header: "Estado / Cumplimiento",
        widthClass: "w-44",
        renderCell: (row) => {
          const deadlineBadge = resolveDeadlineBadge(row);
          return (
            <div className="space-y-1">
              <StatusIndicator label={row.status} tone={resolveSisphStatusTone(row.status)} />
              {deadlineBadge ? (
                <div>
                  <StatusIndicator label={deadlineBadge.label} mono tone={deadlineBadge.tone} />
                </div>
              ) : null}
            </div>
          );
        },
      },
    ],
    [hasDetail],
  );

  const inspectorNav = useInspectorNavigation(
    result?.items ?? [],
    selected,
    setSelected,
    useCallback((item: SujetoPasivoIncorporacionItem) => item.id, []),
  );

  const isInitialLoading = loading && result === null;
  const showDelayedLoading = useDelayedLoading(loading, 140);

  return (
    <div className="space-y-4">
      <UniversalMetricStrip metrics={metrics} />

      <UniversalFilterBar
        countLabel="solicitudes de incorporación"
        exportDisabled={exporting || !result?.items.length}
        onClearAll={clearAll}
        onSearchChange={(val) => setFilter("search", val)}
        searchPlaceholder="Folio, Sujeto Pasivo, Función o Solicitante..."
        searchValue={filters.search}
        tokens={filterTokens}
        totalCount={result?.total ?? null}
        onExportExcel={() => {
          if (!result?.items.length) return;
          const currentResult = result;
          const activeFilters = debouncedFilters;
          const activeSummary = describeActiveFilterTokens(filterTokens, [
            ["Búsqueda", activeFilters.search],
          ]);
          openExcelExport({
            defaultFileName: "solicitudes_incorporacion_sisph.xlsx",
            sheetName: "Incorporaciones SISPH",
            moduleTitle: "Solicitudes de Incorporación (SISPH)",
            itemLabel: "solicitudes de incorporación",
            totalCount: currentResult.total,
            currentPageCount: currentResult.items.length,
            activeFiltersSummary: activeSummary,
            loadRows: async (selection, onProgress) => {
              const exportedItems =
                selection.scope === "page"
                  ? currentResult.items
                  : (
                      await collectFilteredRows({
                        currentItems: currentResult.items,
                        currentPage: page,
                        total: currentResult.total,
                        maxRows: selection.maxRows,
                        onProgress,
                        fetchPage: async (pageNum, limit) =>
                          (await service.listIncorporaciones({ ...query, page: pageNum, limit }))
                            .items,
                      })
                    ).items;
              return exportedItems.map((item) => {
                const badge = resolveDeadlineBadge(item);
                return {
                  Folio: item.folio,
                  FechaIngreso: formatShortDate(item.entryDate),
                  PlazoLimite: formatShortDate(item.deadline),
                  Cumplimiento: badge?.label ?? item.status,
                  SujetoPasivo: item.sujetoPasivo ?? "",
                  Funcion: item.funcion ?? "",
                  NombreSolicitante: item.requesterName ?? "",
                  RunSolicitante: item.requesterRut ?? "",
                  Estado: item.status,
                  Observaciones: item.observations ?? "",
                };
              });
            },
          });
        }}
        onExportPdf={() => {
          if (!result?.items.length) return;
          const currentResult = result;
          const activeFilters = debouncedFilters;
          const activeSummary = describeActiveFilterTokens(filterTokens, [
            ["Búsqueda", activeFilters.search],
          ]);
          openPdfExport({
            defaultFileName: "reporte_solicitudes_incorporacion_sisph.pdf",
            moduleTitle: "Solicitudes de Incorporación de Sujetos Pasivos (SISPH)",
            itemLabel: "solicitudes de incorporación",
            totalCount: currentResult.total,
            currentPageCount: currentResult.items.length,
            activeFiltersSummary: activeSummary,
            loadDocumentModel: async (selection, onProgress) => {
              const exportedItems =
                selection.scope === "page"
                  ? currentResult.items
                  : (
                      await collectFilteredRows({
                        currentItems: currentResult.items,
                        currentPage: page,
                        total: currentResult.total,
                        maxRows: selection.maxRows,
                        onProgress,
                        fetchPage: async (pageNum, limit) =>
                          (await service.listIncorporaciones({ ...query, page: pageNum, limit }))
                            .items,
                      })
                    ).items;
              return {
                exportedCount: exportedItems.length,
                model: {
                  title: "Solicitudes de Incorporación de Sujetos Pasivos",
                  subtitle: session?.representation
                    ? `Representación activa: ${session.representation.name}`
                    : "Consolidado SISPH · Plazo de 10 días hábiles",
                  reportCode: null,
                  generatedAt: formatLocalIsoDate(),
                  summary: [
                    { label: "Registros exportados", value: String(exportedItems.length) },
                    { label: "Total SISPH", value: String(currentResult.summary.total) },
                    {
                      label: "Ingresadas (vencidas)",
                      value: `${currentResult.summary.entered} (${currentResult.summary.overdueEntered})`,
                    },
                    { label: "Filtros activos", value: activeSummary },
                  ],
                  sections: [
                    {
                      heading: "Solicitudes SISPH",
                      columns: [
                        "Folio / Ingreso",
                        "Plazo (10 d.h.)",
                        "Sujeto Pasivo / Función",
                        "Solicitante",
                        "Estado",
                      ],
                      rows: exportedItems.map((item) => {
                        const badge = resolveDeadlineBadge(item);
                        return [
                          joinCellLines(item.folio, formatShortDate(item.entryDate)),
                          joinCellLines(formatShortDate(item.deadline), badge?.label ?? null),
                          joinCellLines(item.sujetoPasivo, item.funcion),
                          joinCellLines(item.requesterName, item.requesterRut),
                          item.status,
                        ];
                      }),
                    },
                  ],
                  footerNote: null,
                },
              };
            },
          });
        }}
      />

      {isInitialLoading ? (
        <TableSkeleton visible={showDelayedLoading} />
      ) : error && !result ? (
        <ErrorState
          action={
            <Button onClick={() => void load()} size="sm" variant="secondary">
              Reintentar
            </Button>
          }
          description={error.message}
          title="Solicitudes de incorporación no disponibles"
        />
      ) : !result || result.items.length === 0 ? (
        <EmptyState
          description="No existen solicitudes SISPH coincidentes con los filtros aplicados."
          title="Sin resultados"
        />
      ) : (
        <UniversalMasterDetail
          inspector={
            <UniversalInspectorLayout
              ariaLabel={selected?.folio ?? "Solicitud de incorporación"}
              hasNext={inspectorNav.hasNext}
              hasPrevious={inspectorNav.hasPrevious}
              headerBadge={
                selected ? (
                  <StatusIndicator
                    label={selected.status}
                    tone={resolveSisphStatusTone(selected.status)}
                  />
                ) : undefined
              }
              onNext={inspectorNav.onNext}
              onOpenChange={(open) => {
                if (!open) setSelected(null);
              }}
              onPrevious={inspectorNav.onPrevious}
              open={selected !== null}
              positionLabel={inspectorNav.positionLabel}
              returnFocusRef={detailTrigger}
              subtitle={selected?.sujetoPasivo ?? "Sin sujeto pasivo"}
              title={selected?.folio ?? "Solicitud SISPH"}
            >
              {selected ? (
                <dl className="grid grid-cols-1 gap-3 text-xs">
                  <div>
                    <dt className="font-mono uppercase text-muted-foreground">Fecha de ingreso</dt>
                    <dd className="mt-1 font-mono text-foreground">
                      {formatShortDate(selected.entryDate)}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-mono uppercase text-muted-foreground">
                      Plazo (10 días hábiles)
                    </dt>
                    <dd className="mt-1 flex flex-wrap items-center gap-2 font-mono text-foreground">
                      <span>{formatShortDate(selected.deadline)}</span>
                      {(() => {
                        const badge = resolveDeadlineBadge(selected);
                        return badge ? (
                          <StatusIndicator label={badge.label} mono tone={badge.tone} />
                        ) : null;
                      })()}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-mono uppercase text-muted-foreground">Sujeto pasivo</dt>
                    <dd className="mt-1 font-medium text-foreground">
                      {selected.sujetoPasivo ?? "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="font-mono uppercase text-muted-foreground">Función</dt>
                    <dd className="mt-1 text-foreground">{selected.funcion ?? "—"}</dd>
                  </div>
                  <div>
                    <dt className="font-mono uppercase text-muted-foreground">Solicitante</dt>
                    <dd className="mt-1 font-medium text-foreground">
                      {selected.requesterName ?? "—"}
                    </dd>
                    {selected.requesterRut ? (
                      <dd className="font-mono text-muted-foreground">{selected.requesterRut}</dd>
                    ) : null}
                  </div>
                  <div>
                    <dt className="font-mono uppercase text-muted-foreground">Observaciones</dt>
                    <dd className="mt-1 whitespace-pre-wrap text-foreground">
                      {selected.observations || "Sin observaciones."}
                    </dd>
                  </div>
                </dl>
              ) : null}
            </UniversalInspectorLayout>
          }
        >
          <div
            className={
              loading
                ? "opacity-65 transition-opacity duration-150 motion-reduce:transition-none"
                : "lc-view-enter"
            }
          >
            <UniversalTableLayout
              columns={columns}
              emptyMessage="Sin solicitudes de incorporación registradas."
              getRowKey={(row) => row.id}
              onPageChange={setPage}
              onRowClick={setSelected}
              page={page}
              pageSize={pageSize}
              rows={result.items}
              selectedRowKey={selected?.id ?? null}
              totalItems={result.total}
            />
          </div>
        </UniversalMasterDetail>
      )}

      {exportModal}
    </div>
  );
}
