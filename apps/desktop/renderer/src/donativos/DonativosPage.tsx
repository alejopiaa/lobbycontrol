import {
  ApplicationError,
  DonativosApplicationService,
  type DonativosGateway,
} from "@lobbycontrol/application";
import type {
  DonativoListInput,
  DonativoListItem,
  DonativoListPage,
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
import { formatLocalIsoDate, formatShortDate } from "../shared/status-semantics";
import { TruncatedText } from "../shared/TruncatedText";
import { useDelayedLoading } from "../shared/use-delayed-loading";
import { useInspectorNavigation } from "../shared/use-inspector-navigation";
import { usePagination } from "../shared/use-pagination";
import { useQueryFilters } from "../shared/use-query-filters";
import { useSubjectScopeFilters } from "../shared/use-subject-scope-filters";
import { useTableExport } from "../shared/use-table-export";

type DonativosFilterState = {
  readonly search: string;
  readonly validity: string;
  readonly direction: string;
  readonly sujetoPasivo: string;
  readonly position: string;
  readonly type: string;
  readonly dateFrom: string;
  readonly dateTo: string;
};

const EMPTY_DONATIVO_FILTERS: DonativosFilterState = {
  search: "",
  validity: "",
  direction: "",
  sujetoPasivo: "",
  position: "",
  type: "",
  dateFrom: "",
  dateTo: "",
};

function defaultService(): DonativosApplicationService {
  return new DonativosApplicationService(window.lobbyControl.donativos as DonativosGateway);
}

function publicFailure(error: unknown): ApplicationError {
  return error instanceof ApplicationError
    ? error
    : new ApplicationError(
        "DONATIONS_UNAVAILABLE",
        "No fue posible cargar los donativos.",
        true,
        crypto.randomUUID(),
      );
}

/**
 * Vista tabular paginada de donativos con filtros combinados, panel inspector y exportación Excel/PDF.
 *
 * @param props - Propiedades opcionales del componente.
 * @param props.service - Servicio de aplicación inyectable (por defecto usa `window.lobbyControl.donativos`).
 */
export function DonativosPage({
  service: suppliedService,
}: {
  readonly service?: DonativosApplicationService | undefined;
}) {
  const { session } = useSession();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlSujetoPasivoParam = searchParams.get("sujetoPasivo") ?? "";
  const service = useMemo(() => suppliedService ?? defaultService(), [suppliedService]);
  const { page, pageSize, resetPage, setPage } = usePagination(10);
  const { exporting, exportModal, openExcelExport, openPdfExport } = useTableExport();

  const [initialSeed] = useState<Partial<DonativosFilterState>>(() =>
    urlSujetoPasivoParam ? { ...EMPTY_DONATIVO_FILTERS, sujetoPasivo: urlSujetoPasivoParam } : {},
  );

  const { clearAll, debouncedFilters, filters, patchFilters, setFilter } =
    useQueryFilters<DonativosFilterState>({
      initialFilters: EMPTY_DONATIVO_FILTERS,
      storageKey: "donativos",
      seedFilters: initialSeed,
      debounceKeys: ["search", "type"],
      onFiltersResetPage: resetPage,
    });

  const lastAppliedDeepLink = useRef(urlSujetoPasivoParam);

  useEffect(() => {
    if (urlSujetoPasivoParam === "" || urlSujetoPasivoParam === lastAppliedDeepLink.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      lastAppliedDeepLink.current = urlSujetoPasivoParam;
      patchFilters({ ...EMPTY_DONATIVO_FILTERS, sujetoPasivo: urlSujetoPasivoParam });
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

  const [result, setResult] = useState<DonativoListPage | null>(null);
  const [selected, setSelected] = useState<DonativoListItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApplicationError | null>(null);
  const requestVersion = useRef(0);
  const detailTrigger = useRef<HTMLButtonElement | null>(null);

  const query = useMemo<DonativoListInput>(() => {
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
      source: "",
      type: debouncedFilters.type,
      occasion: "",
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
    debouncedFilters.sujetoPasivo,
    debouncedFilters.position,
    debouncedFilters.search,
    debouncedFilters.type,
    debouncedFilters.validity,
    page,
    pageSize,
  ]);

  const load = useCallback(async () => {
    // Evita condiciones de carrera cuando cambian paginación o filtros antes de responder una consulta previa.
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
        id: "type",
        label: "Tipo",
        kind: "text",
        placeholder: "Obsequio, Hospitalidad...",
        value: filters.type,
        onChange: (nextVal) => setFilter("type", nextVal),
        onClear: () => setFilter("type", ""),
      },
    ],
    [filters.type, scopeTokens, setFilter],
  );

  const metrics = useMemo<ReadonlyArray<EditorialMetricItem>>(() => {
    if (!result) return [];
    const currentYear = new Date().getFullYear();
    return [
      {
        id: "totalDonations",
        label: "Total Donativos",
        value: result.summary.totalDonations,
        subtitle: "Según alcance y filtros",
        tone: "neutral",
      },
      {
        id: "totalSubjects",
        label: "Autoridades Receptoras",
        value: result.summary.totalSubjects,
        subtitle: "Sujetos pasivos únicos",
        tone: "info",
      },
      {
        id: "totalSources",
        label: "Procedencias Únicas",
        value: result.summary.totalSources,
        subtitle: "Origen de donativos",
        tone: "neutral",
      },
      {
        id: "currentYearDonations",
        label: "Año en Curso",
        value: result.summary.currentYearDonations,
        subtitle: `Ingresados en ${currentYear}`,
        tone: "success",
      },
    ];
  }, [result]);

  const hasDetail = Boolean(selected);

  const columns = useMemo<ReadonlyArray<EditorialColumnDef<DonativoListItem>>>(
    () => [
      {
        id: "receivedAt",
        header: "Fecha",
        mono: true,
        widthClass: "w-28",
        renderCell: (row) => (
          <button
            className="text-left font-mono font-semibold text-primary hover:underline focus-visible:underline focus-visible:outline-none"
            onClick={(event) => {
              event.stopPropagation();
              detailTrigger.current = event.currentTarget;
              setSelected(row);
            }}
            type="button"
          >
            {formatShortDate(row.receivedAt)}
          </button>
        ),
      },
      {
        id: "sujetoPasivo",
        header: "Sujeto Pasivo / Cargo",
        widthClass: !hasDetail ? "w-48" : "w-40",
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
        id: "source",
        header: "Procedencia",
        widthClass: !hasDetail ? "w-44" : "hidden xl:table-cell xl:w-40",
        renderCell: (row) => (
          <TruncatedText className="truncate font-medium text-foreground" text={row.source} />
        ),
      },
      {
        id: "description",
        header: "Descripción",
        renderCell: (row) => (
          <TruncatedText className="line-clamp-2 text-foreground" text={row.description} />
        ),
      },
      {
        id: "type",
        header: "Tipo",
        widthClass: "w-36",
        renderCell: (row) => <StatusIndicator label={row.type ?? "Donativo"} tone="info" />,
      },
    ],
    [hasDetail],
  );

  const inspectorNav = useInspectorNavigation(
    result?.items ?? [],
    selected,
    setSelected,
    useCallback((item: DonativoListItem) => item.id, []),
  );

  const isInitialLoading = loading && result === null;
  const showDelayedLoading = useDelayedLoading(loading, 140);

  return (
    <UniversalPageLayout
      loading={showDelayedLoading}
      metrics={metrics}
      metricsLoading={isInitialLoading}
      title="Registro de Donativos"
      filterBar={
        <UniversalFilterBar
          countLabel="donativos"
          exportDisabled={exporting || !result?.items.length}
          onClearAll={handleClearAll}
          onSearchChange={(val) => setFilter("search", val)}
          searchPlaceholder="Descripción, Procedencia u Ocasión..."
          searchValue={filters.search}
          tokens={filterTokens}
          totalCount={result?.total ?? null}
          onExportExcel={() => {
            if (!result?.items.length) return;
            // Captura la página y filtros actuales en cierre para que el modal exporte una foto consistente.
            const currentResult = result;
            const activeFilters = debouncedFilters;
            const activeSummary = describeActiveFilterTokens(filterTokens, [
              ["Búsqueda", activeFilters.search],
            ]);
            openExcelExport({
              defaultFileName: "registro_donativos_lobby.xlsx",
              sheetName: "Donativos",
              moduleTitle: "Registro de Donativos",
              itemLabel: "donativos",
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
                  Fecha: formatShortDate(item.receivedAt),
                  SujetoPasivo: item.sujetoPasivo ?? "",
                  Cargo: item.position ?? "",
                  Procedencia: item.source ?? "",
                  Descripcion: item.description ?? "",
                  Ocasion: item.occasion ?? "",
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
              defaultFileName: "reporte_donativos_lobby.pdf",
              moduleTitle: "Registro de Donativos",
              itemLabel: "donativos",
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
                    title: "Registro de Donativos — Ley del Lobby",
                    subtitle: session?.representation
                      ? `Representación activa: ${session.representation.name}`
                      : "Consolidado general",
                    reportCode: null,
                    generatedAt: formatLocalIsoDate(),
                    summary: [
                      { label: "Registros exportados", value: String(exportedItems.length) },
                      {
                        label: "Total donativos",
                        value: String(currentResult.summary.totalDonations),
                      },
                      { label: "Autoridades", value: String(currentResult.summary.totalSubjects) },
                      { label: "Filtros activos", value: activeSummary },
                    ],
                    sections: [
                      {
                        heading: "Donativos registrados",
                        columns: [
                          "Fecha",
                          "Sujeto Pasivo",
                          "Procedencia",
                          "Descripción",
                          "Ocasión",
                          "Tipo",
                        ],
                        rows: exportedItems.map((item) => [
                          formatShortDate(item.receivedAt),
                          joinCellLines(item.sujetoPasivo, item.position),
                          item.source ?? "—",
                          item.description ?? "—",
                          item.occasion ?? "—",
                          item.type ?? "Donativo",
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
            title="Donativos no disponibles"
          />
        ) : !result || result.items.length === 0 ? (
          <EmptyState
            description="No existen donativos coincidentes con los filtros aplicados."
            title="Sin resultados"
          />
        ) : (
          <UniversalMasterDetail
            inspector={
              <UniversalInspectorLayout
                ariaLabel={`Donativo de ${selected?.source ?? "procedencia sin informar"}`}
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
                subtitle={selected ? formatShortDate(selected.receivedAt) : undefined}
                title={`Donativo de ${selected?.source ?? "procedencia sin informar"}`}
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
                      <dt className="font-mono uppercase text-muted-foreground">Tipo y ocasión</dt>
                      <dd className="mt-1 font-medium text-foreground">
                        {selected.type ?? "Donativo"}
                      </dd>
                      <dd className="text-muted-foreground">
                        {selected.occasion ?? "Sin especificar"}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-mono uppercase text-muted-foreground">Descripción</dt>
                      <dd className="mt-1 rounded border border-border bg-muted/30 p-3 text-foreground">
                        {selected.description ?? "Sin descripción"}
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
                emptyMessage="Sin donativos registrados."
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
