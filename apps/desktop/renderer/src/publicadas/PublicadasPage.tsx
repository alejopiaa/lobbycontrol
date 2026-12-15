import {
  ApplicationError,
  PublicadasApplicationService,
  type PublicadasGateway,
} from "@lobbycontrol/application";
import type {
  PublicadaListInput,
  PublicadaListItem,
  PublicadaListPage,
} from "@lobbycontrol/contracts";
import {
  Button,
  EmptyState,
  ErrorState,
  StatusIndicator,
  TableSkeleton,
  UniversalFilterBar,
  UniversalMasterDetail,
  UniversalPageLayout,
  UniversalTableLayout,
  type EditorialColumnDef,
  type FilterTokenDef,
} from "@lobbycontrol/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  EMPTY_SOLICITUDES_FILTERS,
  type SolicitudesFilterState,
} from "../solicitudes/solicitudes-filters";
import { useSession } from "../session/SessionContext";
import {
  collectFilteredRows,
  describeActiveFilterTokens,
  joinCellLines,
} from "../shared/export-helpers";
import {
  formatLocalIsoDate,
  formatShortDate,
  formatShortDateTime,
  formatTimeLabel,
  resolveComplianceTone,
} from "../shared/status-semantics";
import { CopyableFolio } from "../shared/CopyableFolio";
import { MateriaSummaryCell, SujetoActivoCell, SujetoPasivoCell } from "../shared/LobbyTableCells";
import { useDelayedLoading } from "../shared/use-delayed-loading";
import { useInspectorNavigation } from "../shared/use-inspector-navigation";
import { usePagination } from "../shared/use-pagination";
import { useQueryFilters, type UseQueryFiltersResult } from "../shared/use-query-filters";
import { useSubjectScopeFilters } from "../shared/use-subject-scope-filters";
import { useTableExport } from "../shared/use-table-export";
import { PublicadaDetailModal } from "./PublicadaDetailModal";

const PUBLICADAS_COMPLIANCE_OPTIONS = [
  { value: "en plazo", label: "En plazo" },
  { value: "fuera de plazo", label: "Fuera de plazo" },
];

function defaultService(): PublicadasApplicationService {
  const gateway: PublicadasGateway = window.lobbyControl.publicadas;
  return new PublicadasApplicationService(gateway);
}

function failure(caught: unknown): ApplicationError {
  return caught instanceof ApplicationError
    ? caught
    : new ApplicationError(
        "PUBLICADAS_UNAVAILABLE",
        "No fue posible cargar las audiencias publicadas.",
        true,
        crypto.randomUUID(),
      );
}

/**
 * Propiedades del contenido de audiencias publicadas reutilizable de forma autónoma o embebida.
 */
export interface PublicadasTabContentProps {
  /** Servicio de aplicación inyectable para pruebas o contextos aislados. */
  readonly service?: PublicadasApplicationService | undefined;
  /** Folio inicial para abrir o enfocar al montar la vista. */
  readonly initialFolio?: string | undefined;
  /** Filtro relacionado sincronizado desde otra pestaña o vista padre. */
  readonly relatedFilter?: string | undefined;
  /** Estado de filtros controlado externamente por un contenedor superior. */
  readonly externalFilterState?: UseQueryFiltersResult<SolicitudesFilterState> | undefined;
  /** Número de página controlado externamente. */
  readonly controlledPage?: number | undefined;
  /** Notifica cambios de página cuando el paginador es controlado. */
  readonly onControlledPageChange?: ((page: number) => void) | undefined;
  /** Limpia filtros externos compartidos desde el contenedor padre. */
  readonly onClearExternalFilters?: (() => void) | undefined;
  /** Propaga la selección de una relación cruzada hacia el contenedor. */
  readonly onSelectRelated?: ((label: string) => void) | undefined;
  /** Informa el total de registros tras cada consulta. */
  readonly onTotalChange?: ((total: number) => void) | undefined;
  /** Navega a la solicitud de origen asociada al folio indicado. */
  readonly onOpenSolicitudFolio?: ((folio: string) => void) | undefined;
}

/**
 * Vista tabular y de detalle para audiencias publicadas con exportación a Excel y PDF.
 *
 * @param props - Configuración de filtros, servicio y callbacks de navegación.
 */
export function PublicadasTabContent({
  controlledPage,
  externalFilterState,
  initialFolio = "",
  onClearExternalFilters,
  onControlledPageChange,
  onOpenSolicitudFolio,
  onSelectRelated,
  onTotalChange,
  relatedFilter = "",
  service: suppliedService,
}: PublicadasTabContentProps) {
  const { session } = useSession();
  const service = useMemo(() => suppliedService ?? defaultService(), [suppliedService]);
  const { page, pageSize, resetPage, setPage } = usePagination(10);
  const { exporting, exportModal, openExcelExport, openPdfExport } = useTableExport();

  const seededFilters = useMemo<SolicitudesFilterState>(
    () => ({
      ...EMPTY_SOLICITUDES_FILTERS,
      search: initialFolio,
    }),
    [initialFolio],
  );

  const localFilterState = useQueryFilters<SolicitudesFilterState>({
    initialFilters: seededFilters,
    debounceKeys: ["search"],
    onFiltersResetPage: resetPage,
  });

  const { clearAll, debouncedFilters, filters, patchFilters, setFilter } =
    externalFilterState ?? localFilterState;
  const activePage = controlledPage ?? page;
  const handlePageChange = onControlledPageChange ?? setPage;
  const handleClearAll = onClearExternalFilters ?? clearAll;

  const [result, setResult] = useState<PublicadaListPage | null>(null);
  const [selected, setSelected] = useState<PublicadaListItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApplicationError | null>(null);

  const requestVersion = useRef(0);
  const detailTrigger = useRef<HTMLButtonElement | null>(null);
  // Almacena el último callback en ref para evitar re-disparar la carga si cambia su identidad.
  const onTotalChangeRef = useRef(onTotalChange);
  useEffect(() => {
    onTotalChangeRef.current = onTotalChange;
  }, [onTotalChange]);

  const query = useMemo<PublicadaListInput>(() => {
    const validity =
      debouncedFilters.validity === "vigentes"
        ? "current"
        : debouncedFilters.validity === "no_vigentes"
          ? "expired"
          : "all";
    return {
      page: activePage,
      limit: pageSize,
      folio: "",
      sujetoPasivo: debouncedFilters.sujetoPasivo,
      sujetoActivo: relatedFilter,
      materia: "",
      status: debouncedFilters.compliance,
      validity,
      dateFrom: debouncedFilters.dateFrom,
      dateTo: debouncedFilters.dateTo,
      ...(debouncedFilters.direction ? { direction: debouncedFilters.direction } : {}),
      ...(debouncedFilters.position ? { position: debouncedFilters.position } : {}),
      ...(debouncedFilters.compliance ? { compliance: debouncedFilters.compliance } : {}),
      ...(debouncedFilters.search.trim() ? { search: debouncedFilters.search.trim() } : {}),
    };
  }, [
    activePage,
    debouncedFilters.compliance,
    debouncedFilters.dateFrom,
    debouncedFilters.dateTo,
    debouncedFilters.direction,
    debouncedFilters.sujetoPasivo,
    debouncedFilters.position,
    debouncedFilters.search,
    debouncedFilters.validity,
    pageSize,
    relatedFilter,
  ]);

  const load = useCallback(async () => {
    // Descarta respuestas de consultas obsoletas si el usuario cambia filtros antes de terminar.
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
        onTotalChangeRef.current?.(next.total);
      }
    } catch (caught) {
      if (requestVersion.current === version) {
        setResult(null);
        setSelected(null);
        setError(failure(caught));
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
        id: "compliance",
        label: "Plazo",
        activeLabel: false,
        kind: "select",
        value: filters.compliance,
        options: PUBLICADAS_COMPLIANCE_OPTIONS,
        onChange: (nextVal) => setFilter("compliance", nextVal),
        onClear: () => setFilter("compliance", ""),
      },
    ],
    [filters.compliance, scopeTokens, setFilter],
  );

  const hasDetail = Boolean(selected);

  const columns = useMemo<ReadonlyArray<EditorialColumnDef<PublicadaListItem>>>(() => {
    // Estrecha columnas y oculta materia cuando el panel lateral de detalle está abierto.
    const personWidthClass = !hasDetail ? "lg:w-44 xl:w-52" : undefined;
    return [
      {
        id: "folio",
        header: "Folio",
        mono: true,
        widthClass: "w-32",
        renderCell: (row) => <CopyableFolio folio={row.folio ?? row.lobbyId ?? row.id} />,
      },
      {
        id: "startDate",
        header: "Audiencia",
        mono: true,
        widthClass: !hasDetail ? "w-28" : "hidden xl:table-cell xl:w-28",
        renderCell: (row) => (
          <div className="space-y-1">
            <div className="truncate">{formatShortDate(row.startDate)}</div>
            <div className="truncate text-muted-foreground">
              {formatTimeLabel(row.startDate)}
              {row.duration ? ` · ${row.duration}m` : ""}
            </div>
          </div>
        ),
      },
      {
        id: "sujetoPasivo",
        header: "Sujeto Pasivo",
        widthClass: personWidthClass,
        renderCell: (row) => (
          <SujetoPasivoCell
            entityLabel="audiencia"
            folio={row.folio}
            onSelect={(trigger) => {
              detailTrigger.current = trigger;
              setSelected(row);
            }}
            position={row.position}
            sujetoPasivo={row.sujetoPasivo}
          />
        ),
      },
      {
        id: "sujetoActivo",
        header: "Sujeto Activo",
        widthClass: personWidthClass,
        renderCell: (row) => (
          <SujetoActivoCell
            onSelectRelated={onSelectRelated}
            represented={row.represented}
            sujetoActivo={row.sujetoActivo}
            sujetoActivoRut={row.sujetoActivoRut}
          />
        ),
      },
      ...(!hasDetail
        ? [
            {
              id: "materia",
              header: "Materia",
              widthClass: "hidden lg:table-cell",
              renderCell: (row: PublicadaListItem) => (
                <MateriaSummaryCell detalleMateria={row.detalleMateria} materia={row.materia} />
              ),
            } satisfies EditorialColumnDef<PublicadaListItem>,
          ]
        : []),
      {
        id: "compliance",
        header: "Plazo / Pub.",
        widthClass: "w-44",
        renderCell: (row) => (
          <div className="space-y-1">
            <StatusIndicator
              label={row.compliance ?? "Publicada"}
              tone={resolveComplianceTone(row.compliance)}
            />
            {row.publishedAt ? (
              <div className="truncate font-mono text-muted-foreground">
                Pub. {formatShortDate(row.publishedAt)}
              </div>
            ) : null}
          </div>
        ),
      },
    ];
  }, [hasDetail, onSelectRelated]);

  const inspectorNav = useInspectorNavigation(
    result?.items ?? [],
    selected,
    setSelected,
    useCallback((item: PublicadaListItem) => item.id, []),
  );

  const isInitialLoading = loading && result === null;
  const showSkeleton = useDelayedLoading(isInitialLoading, 140);

  return (
    <div className="space-y-3">
      <UniversalFilterBar
        countLabel="publicadas"
        exportDisabled={exporting || !result?.items.length}
        hasActiveFilters={relatedFilter !== ""}
        onClearAll={handleClearAll}
        onExportExcel={() => {
          if (!result?.items.length) return;
          const currentResult = result;
          const activeFilters = debouncedFilters;
          const activeSummary = describeActiveFilterTokens(filterTokens, [
            ["Búsqueda", activeFilters.search],
            ["Relacionado", relatedFilter],
          ]);
          openExcelExport({
            defaultFileName: "audiencias_publicadas_lobby.xlsx",
            sheetName: "Publicadas",
            moduleTitle: "Audiencias Publicadas",
            itemLabel: "audiencias publicadas",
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
                        currentPage: activePage,
                        total: currentResult.total,
                        maxRows: selection.maxRows,
                        onProgress,
                        fetchPage: async (pageNum, limit) =>
                          (await service.list({ ...query, page: pageNum, limit })).items,
                      })
                    ).items;
              return exportedItems.map((item) => ({
                Folio: item.folio ?? item.lobbyId ?? item.id,
                FechaAudiencia: item.startDate ?? "",
                FechaPublicacion: item.publishedAt ?? "",
                SujetoPasivo: item.sujetoPasivo ?? "",
                Cargo: item.position ?? "",
                SujetoActivo: item.sujetoActivo ?? "",
                Representado: item.represented ?? "",
                Modalidad: item.format ?? "",
                Materia: item.detalleMateria ?? item.materia ?? "",
                Cumplimiento: item.compliance ?? "",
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
            ["Relacionado", relatedFilter],
          ]);
          openPdfExport({
            defaultFileName: "reporte_audiencias_publicadas.pdf",
            moduleTitle: "Audiencias Publicadas",
            itemLabel: "audiencias publicadas",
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
                        currentPage: activePage,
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
                  title: "Audiencias Publicadas — Ley del Lobby",
                  subtitle: session?.representation
                    ? `Representación activa: ${session.representation.name}`
                    : "Consolidado general",
                  reportCode: null,
                  generatedAt: formatLocalIsoDate(),
                  summary: [
                    { label: "Registros exportados", value: String(exportedItems.length) },
                    { label: "Total filtrado", value: String(currentResult.total) },
                    { label: "Filtros activos", value: activeSummary },
                  ],
                  sections: [
                    {
                      heading: "Audiencias Publicadas",
                      columns: ["Folio", "Fechas", "Sujeto Pasivo", "Sujeto Activo"],
                      rows: exportedItems.map((item) => [
                        item.folio ?? item.lobbyId ?? item.id,
                        joinCellLines(
                          `Ag.: ${formatShortDateTime(item.startDate)}`,
                          `Pub.: ${formatShortDate(item.publishedAt)}`,
                        ),
                        joinCellLines(item.sujetoPasivo, item.position),
                        joinCellLines(
                          item.sujetoActivo,
                          item.represented ?? item.sujetoActivoRut ?? "A nombre propio",
                        ),
                      ]),
                    },
                  ],
                  footerNote: null,
                },
              };
            },
          });
        }}
        onSearchChange={(val) => setFilter("search", val)}
        searchPlaceholder="Folio, Sujeto Activo, RUT o Materia..."
        searchValue={filters.search}
        tokens={filterTokens}
        totalCount={result?.total ?? null}
      />

      {isInitialLoading ? (
        <TableSkeleton visible={showSkeleton} />
      ) : error && !result ? (
        <ErrorState
          action={
            <Button onClick={() => void load()} size="sm" variant="secondary">
              Reintentar
            </Button>
          }
          description={error.message}
          title="Audiencias no disponibles"
        />
      ) : !result || result.items.length === 0 ? (
        <EmptyState
          description="No existen audiencias publicadas coincidentes con los filtros aplicados."
          title="Sin resultados"
        />
      ) : (
        <UniversalMasterDetail
          inspector={
            <PublicadaDetailModal
              hasNext={inspectorNav.hasNext}
              hasPrevious={inspectorNav.hasPrevious}
              onClose={() => setSelected(null)}
              onNext={inspectorNav.onNext}
              onOpenSolicitudFolio={onOpenSolicitudFolio}
              onPrevious={inspectorNav.onPrevious}
              positionLabel={inspectorNav.positionLabel}
              returnFocusRef={detailTrigger}
              selected={selected}
            />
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
              emptyMessage="Sin audiencias publicadas."
              getRowKey={(row) => row.id}
              onPageChange={handlePageChange}
              onRowClick={setSelected}
              page={activePage}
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

/**
 * Página independiente para consultar y exportar audiencias publicadas.
 *
 * @param props - Propiedades de la página.
 * @param props.service - Servicio opcional inyectado para pruebas.
 */
export function PublicadasPage({
  service,
}: {
  readonly service?: PublicadasApplicationService | undefined;
}) {
  return (
    <UniversalPageLayout title="Audiencias publicadas">
      <PublicadasTabContent service={service} />
    </UniversalPageLayout>
  );
}
