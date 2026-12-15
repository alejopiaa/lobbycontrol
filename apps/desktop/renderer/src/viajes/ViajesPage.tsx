import {
  ApplicationError,
  ViajesApplicationService,
  type ViajesGateway,
} from "@lobbycontrol/application";
import type { ViajeListInput, ViajeListItem, ViajeListPage } from "@lobbycontrol/contracts";
import {
  Button,
  EmptyState,
  ErrorState,
  StatusIndicator,
  TableSkeleton,
  UniversalFilterBar,
  UniversalInspectorLayout,
  UniversalMasterDetail,
  UniversalPageLayout,
  UniversalTableLayout,
  type EditorialColumnDef,
  type EditorialMetricItem,
  type FilterTokenDef,
} from "@lobbycontrol/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useSession } from "../session/SessionContext";
import {
  collectFilteredRows,
  describeActiveFilterTokens,
  joinCellLines,
} from "../shared/export-helpers";
import { formatClpCurrency, formatLocalIsoDate, formatShortDate } from "../shared/status-semantics";
import { TruncatedText } from "../shared/TruncatedText";
import { useDelayedLoading } from "../shared/use-delayed-loading";
import { useInspectorNavigation } from "../shared/use-inspector-navigation";
import { usePagination } from "../shared/use-pagination";
import { useQueryFilters } from "../shared/use-query-filters";
import { useSubjectScopeFilters } from "../shared/use-subject-scope-filters";
import { useTableExport } from "../shared/use-table-export";

type ViajesFilterState = {
  readonly search: string;
  readonly validity: string;
  readonly direction: string;
  readonly sujetoPasivo: string;
  readonly position: string;
  readonly funder: string;
  readonly dateFrom: string;
  readonly dateTo: string;
};

const EMPTY_VIAJE_FILTERS: ViajesFilterState = {
  search: "",
  validity: "",
  direction: "",
  sujetoPasivo: "",
  position: "",
  funder: "",
  dateFrom: "",
  dateTo: "",
};

function defaultService(): ViajesApplicationService {
  const gateway: ViajesGateway = window.lobbyControl.viajes;
  return new ViajesApplicationService(gateway);
}

function publicFailure(error: unknown): ApplicationError {
  return error instanceof ApplicationError
    ? error
    : new ApplicationError(
        "TRAVELS_UNAVAILABLE",
        "No fue posible cargar los viajes.",
        true,
        crypto.randomUUID(),
      );
}

/**
 * Página de consulta, filtrado, inspección y exportación del registro de viajes.
 *
 * @param props - Propiedades de configuración.
 * @param props.service - Servicio opcional inyectado para pruebas.
 */
export function ViajesPage({
  service: suppliedService,
}: {
  readonly service?: ViajesApplicationService | undefined;
}) {
  const { session } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlSujetoPasivoParam = searchParams.get("sujetoPasivo") ?? "";
  const service = useMemo(() => suppliedService ?? defaultService(), [suppliedService]);
  const { page, pageSize, resetPage, setPage } = usePagination(10);
  const { exporting, exportModal, openExcelExport, openPdfExport } = useTableExport();

  const [initialSeed] = useState<Partial<ViajesFilterState>>(() =>
    urlSujetoPasivoParam ? { ...EMPTY_VIAJE_FILTERS, sujetoPasivo: urlSujetoPasivoParam } : {},
  );

  const { clearAll, debouncedFilters, filters, patchFilters, setFilter } =
    useQueryFilters<ViajesFilterState>({
      initialFilters: EMPTY_VIAJE_FILTERS,
      storageKey: "viajes",
      seedFilters: initialSeed,
      debounceKeys: ["search", "funder"],
      onFiltersResetPage: resetPage,
    });

  const lastAppliedDeepLink = useRef(urlSujetoPasivoParam);

  useEffect(() => {
    if (urlSujetoPasivoParam === "" || urlSujetoPasivoParam === lastAppliedDeepLink.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      lastAppliedDeepLink.current = urlSujetoPasivoParam;
      patchFilters({ ...EMPTY_VIAJE_FILTERS, sujetoPasivo: urlSujetoPasivoParam });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [patchFilters, urlSujetoPasivoParam]);

  const handleClearAll = useCallback(() => {
    clearAll();
    lastAppliedDeepLink.current = "";
    if (searchParams.has("sujetoPasivo")) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("sujetoPasivo");
      setSearchParams(nextParams, { replace: true });
    }
  }, [clearAll, searchParams, setSearchParams]);

  const [result, setResult] = useState<ViajeListPage | null>(null);
  const [selected, setSelected] = useState<ViajeListItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApplicationError | null>(null);
  const requestVersion = useRef(0);
  const detailTrigger = useRef<HTMLButtonElement | null>(null);

  const query = useMemo<ViajeListInput>(() => {
    const validity =
      debouncedFilters.validity === "vigentes"
        ? "current"
        : debouncedFilters.validity === "no_vigentes"
          ? "expired"
          : "all";
    return {
      page,
      limit: pageSize,
      sujetoPasivo: debouncedFilters.sujetoPasivo,
      position: debouncedFilters.position,
      funder: debouncedFilters.funder,
      destination: "",
      validity,
      dateFrom: debouncedFilters.dateFrom,
      dateTo: debouncedFilters.dateTo,
      ...(debouncedFilters.direction ? { direction: debouncedFilters.direction } : {}),
      ...(debouncedFilters.search.trim() ? { search: debouncedFilters.search.trim() } : {}),
    };
  }, [
    debouncedFilters.dateFrom,
    debouncedFilters.dateTo,
    debouncedFilters.direction,
    debouncedFilters.funder,
    debouncedFilters.sujetoPasivo,
    debouncedFilters.position,
    debouncedFilters.search,
    debouncedFilters.validity,
    page,
    pageSize,
  ]);

  const load = useCallback(async () => {
    // Marca la petición activa para descartar respuestas de consultas previas si cambian los filtros.
    const version = ++requestVersion.current;
    setLoading(true);
    setError(null);
    try {
      const next = await service.list(query);
      if (requestVersion.current === version) {
        setResult(next);
        setSelected((prev) =>
          prev && next.items.some((item) => item.id === prev.id) ? prev : null,
        );
      }
    } catch (caught) {
      if (requestVersion.current === version) {
        setResult(null);
        setSelected(null);
        setError(publicFailure(caught));
      }
    } finally {
      if (requestVersion.current === version) setLoading(false);
    }
  }, [query, service]);

  useEffect(() => {
    // Difiere la carga tras el montaje e invalida requestVersion en la limpieza.
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setSelected(null);
      void load();
    });
    return () => {
      active = false;
      requestVersion.current += 1;
    };
  }, [load, session?.representation?.rut]);

  const scopeTokens = useSubjectScopeFilters({
    state: filters,
    onChange: patchFilters,
    dateRangeLabel: "Fecha",
  });

  const filterTokens = useMemo<ReadonlyArray<FilterTokenDef>>(
    () => [
      ...scopeTokens,
      {
        id: "funder",
        label: "Financiamiento",
        kind: "text",
        placeholder: "Entidad o financista...",
        value: filters.funder,
        onChange: (nextVal) => setFilter("funder", nextVal),
        onClear: () => setFilter("funder", ""),
      },
    ],
    [filters.funder, scopeTokens, setFilter],
  );

  const metrics = useMemo<ReadonlyArray<EditorialMetricItem>>(() => {
    if (!result) return [];
    return [
      {
        id: "totalTravels",
        label: "Total Viajes",
        value: result.summary.totalTravels,
        subtitle: "Registros según filtros",
        tone: "neutral",
      },
      {
        id: "totalSubjects",
        label: "Sujetos Pasivos",
        value: result.summary.totalSubjects,
        subtitle: "Con viajes declarados",
        tone: "info",
      },
      {
        id: "totalInvestment",
        label: "Inversión Total ($ CLP)",
        value: formatClpCurrency(result.summary.totalInvestment),
        subtitle: "Monto acumulado filtrado",
        tone: "neutral",
      },
    ];
  }, [result]);

  const hasDetail = Boolean(selected);

  const columns = useMemo<ReadonlyArray<EditorialColumnDef<ViajeListItem>>>(
    () => [
      {
        id: "dates",
        header: "Fechas",
        mono: true,
        widthClass: "w-28",
        renderCell: (row) => (
          <button
            className="block w-full text-left font-mono focus-visible:underline focus-visible:outline-none"
            onClick={(event) => {
              // Evita propagar el clic hacia el onRowClick de la fila.
              event.stopPropagation();
              detailTrigger.current = event.currentTarget;
              setSelected(row);
            }}
            type="button"
          >
            <div className="truncate font-semibold text-primary">
              {formatShortDate(row.startDate)}
            </div>
            <div className="truncate text-muted-foreground">→ {formatShortDate(row.endDate)}</div>
          </button>
        ),
      },
      {
        id: "sujetoPasivo",
        header: "Sujeto Pasivo / Cargo",
        renderCell: (row) => (
          <div className="min-w-0 space-y-1">
            <TruncatedText
              className="truncate font-medium text-foreground"
              text={row.sujetoPasivo}
            />
            <TruncatedText className="truncate text-muted-foreground" text={row.position} />
          </div>
        ),
      },
      {
        id: "destination",
        header: "Destino",
        widthClass: !hasDetail ? "w-40" : "w-32",
        renderCell: (row) => (
          <TruncatedText className="truncate font-medium text-foreground" text={row.destination} />
        ),
      },
      {
        id: "funding",
        header: "Financiamiento",
        widthClass: !hasDetail ? "w-40" : "hidden xl:table-cell xl:w-36",
        renderCell: (row) => (
          <TruncatedText
            className="truncate text-foreground"
            fallback="Sin informar"
            text={row.fundedBy}
          />
        ),
      },
      {
        id: "totalCost",
        header: "Costo Total",
        align: "right",
        mono: true,
        widthClass: "w-28",
        renderCell: (row) => (
          <span className="block truncate font-mono font-semibold text-foreground">
            {formatClpCurrency(row.totalCost)}
          </span>
        ),
      },
    ],
    [hasDetail],
  );

  const inspectorNav = useInspectorNavigation(
    result?.items ?? [],
    selected,
    setSelected,
    useCallback((item: ViajeListItem) => item.id, []),
  );

  const isInitialLoading = loading && result === null;
  const showDelayedLoading = useDelayedLoading(loading, 140);

  return (
    <UniversalPageLayout
      loading={showDelayedLoading}
      metrics={metrics}
      metricsLoading={isInitialLoading}
      title="Registro de Viajes"
      filterBar={
        <UniversalFilterBar
          countLabel="viajes"
          exportDisabled={exporting || !result?.items.length}
          onClearAll={handleClearAll}
          onSearchChange={(val) => setFilter("search", val)}
          searchPlaceholder="Destino u Objeto del viaje..."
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
              defaultFileName: "registro_viajes_lobby.xlsx",
              sheetName: "Viajes",
              moduleTitle: "Registro de Viajes",
              itemLabel: "viajes",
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
                            (await service.list({ ...query, page: pageNum, limit })).items,
                        })
                      ).items;
                return exportedItems.map((item) => ({
                  Inicio: formatShortDate(item.startDate),
                  Termino: formatShortDate(item.endDate),
                  SujetoPasivo: item.sujetoPasivo ?? "",
                  Cargo: item.position ?? "",
                  Destino: item.destination ?? "",
                  Objeto: item.purpose ?? "",
                  Items: item.items ?? "",
                  CostoTotal: item.totalCost,
                  Financiamiento: item.fundedBy ?? "",
                  Tipo: item.type ?? "",
                }));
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
              defaultFileName: "reporte_viajes_lobby.pdf",
              moduleTitle: "Registro de Viajes",
              itemLabel: "viajes",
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
                            (await service.list({ ...query, page: pageNum, limit })).items,
                        })
                      ).items;
                return {
                  exportedCount: exportedItems.length,
                  model: {
                    title: "Registro de Viajes — Ley del Lobby",
                    subtitle: session?.representation
                      ? `Representación activa: ${session.representation.name}`
                      : "Consolidado general",
                    reportCode: null,
                    generatedAt: formatLocalIsoDate(),
                    summary: [
                      { label: "Registros exportados", value: String(exportedItems.length) },
                      { label: "Total viajes", value: String(currentResult.summary.totalTravels) },
                      {
                        label: "Inversión total",
                        value: formatClpCurrency(currentResult.summary.totalInvestment),
                      },
                      { label: "Filtros activos", value: activeSummary },
                    ],
                    sections: [
                      {
                        heading: "Viajes registrados",
                        columns: [
                          "Fechas",
                          "Sujeto Pasivo",
                          "Destino",
                          "Objeto del Viaje",
                          "Ítems",
                          "Costo Total",
                          "Financiamiento",
                        ],
                        rows: exportedItems.map((item) => [
                          joinCellLines(
                            formatShortDate(item.startDate),
                            item.endDate ? `Hasta ${formatShortDate(item.endDate)}` : null,
                          ),
                          joinCellLines(item.sujetoPasivo, item.position),
                          item.destination ?? "—",
                          item.purpose ?? "—",
                          item.items ?? "—",
                          formatClpCurrency(item.totalCost),
                          item.fundedBy ?? "Sin informar",
                        ]),
                      },
                    ],
                    footerNote: null,
                  },
                };
              },
            });
          }}
        />
      }
    >
      <div className="pt-3">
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
            title="Viajes no disponibles"
          />
        ) : !result || result.items.length === 0 ? (
          <EmptyState
            description="No existen viajes coincidentes con los filtros aplicados."
            title="Sin resultados"
          />
        ) : (
          <UniversalMasterDetail
            inspector={
              <UniversalInspectorLayout
                ariaLabel={`Viaje a ${selected?.destination ?? "destino sin informar"}`}
                hasNext={inspectorNav.hasNext}
                hasPrevious={inspectorNav.hasPrevious}
                headerBadge={
                  selected ? (
                    <StatusIndicator
                      label={selected.current ? "Vigente" : "No vigente"}
                      tone={selected.current ? "success" : "neutral"}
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
                subtitle={
                  selected
                    ? `${formatShortDate(selected.startDate)} al ${formatShortDate(selected.endDate)}`
                    : undefined
                }
                title={`Viaje a ${selected?.destination ?? "destino sin informar"}`}
              >
                {selected ? (
                  <dl className="grid grid-cols-1 gap-3 text-xs">
                    <div>
                      <dt className="font-mono uppercase text-muted-foreground">Sujeto pasivo</dt>
                      <dd className="mt-1 font-medium text-foreground">
                        {selected.sujetoPasivo ?? "Sin nombre"}
                      </dd>
                      <dd className="text-muted-foreground">{selected.position ?? "Sin cargo"}</dd>
                    </div>
                    <div>
                      <dt className="font-mono uppercase text-muted-foreground">Costo y tipo</dt>
                      <dd className="mt-1 font-mono font-semibold text-foreground">
                        {formatClpCurrency(selected.totalCost)}
                      </dd>
                      <dd className="text-muted-foreground">{selected.type ?? "Sin clasificar"}</dd>
                    </div>
                    <div>
                      <dt className="font-mono uppercase text-muted-foreground">Financiamiento</dt>
                      <dd className="mt-1 text-foreground">
                        {selected.fundedBy ?? "Sin informar"}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-mono uppercase text-muted-foreground">
                        Objeto del viaje
                      </dt>
                      <dd className="mt-1 rounded border border-border bg-muted/30 p-3 text-foreground">
                        {selected.purpose ?? "Sin especificar"}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-mono uppercase text-muted-foreground">
                        Ítems declarados
                      </dt>
                      <dd className="mt-1 text-foreground">
                        {selected.items ?? "Sin detalle de ítems"}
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
                emptyMessage="Sin viajes registrados."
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
      </div>

      {exportModal}
    </UniversalPageLayout>
  );
}
