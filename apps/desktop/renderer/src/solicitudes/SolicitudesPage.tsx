import {
  ApplicationError,
  SolicitudesApplicationService,
  type SolicitudesGateway,
} from "@lobbycontrol/application";
import type {
  SolicitudListInput,
  SolicitudListItem,
  SolicitudListPage,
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
import { useSession } from "../session/SessionContext";
import {
  collectFilteredRows,
  describeActiveFilterTokens,
  joinCellLines,
  sanitizePdfDocumentModel,
} from "../shared/export-helpers";
import { useExportModal } from "../shared/ExportConfirmationModal";
import {
  formatShortDate,
  formatShortDateTime,
  resolveSolicitudCompliance,
  resolveStatusTone,
} from "../shared/status-semantics";
import { CopyableFolio } from "../shared/CopyableFolio";
import { MateriaSummaryCell, SujetoActivoCell, SujetoPasivoCell } from "../shared/LobbyTableCells";
import { useDelayedLoading } from "../shared/use-delayed-loading";
import { useInspectorNavigation } from "../shared/use-inspector-navigation";
import { usePagination } from "../shared/use-pagination";
import { useQueryFilters, type UseQueryFiltersResult } from "../shared/use-query-filters";
import { useSubjectScopeFilters } from "../shared/use-subject-scope-filters";
import { SolicitudDetailModal } from "./SolicitudDetailModal";
import {
  EMPTY_SOLICITUDES_FILTERS,
  SOLICITUDES_COMPLIANCE_OPTIONS,
  type SolicitudesFilterState,
} from "./solicitudes-filters";

/** Modo operativo de la tabla de solicitudes (`solicitudes` generales o `por-publicar`). */
export type SolicitudesTabMode = "solicitudes" | "por-publicar";

const STATUS_OPTIONS = [
  { value: "Ingresada", label: "Ingresada" },
  { value: "Aceptada", label: "Aceptada" },
  { value: "Rechazada", label: "Rechazada" },
  { value: "Suspendida", label: "Suspendida" },
  { value: "Cancelada", label: "Cancelada" },
  { value: "Encomendada", label: "Encomendada" },
];

function defaultService(): SolicitudesApplicationService {
  const gateway: SolicitudesGateway = {
    ...window.lobbyControl.solicitudes,
    selectSaveTarget: window.lobbyControl.desktop.selectSaveTarget,
    generateExcel: window.lobbyControl.desktop.generateExcel,
    generatePdf: window.lobbyControl.desktop.generatePdf,
    revealArtifact: window.lobbyControl.desktop.revealArtifact,
  };
  return new SolicitudesApplicationService(gateway);
}

function publicFailure(caught: unknown): ApplicationError {
  return caught instanceof ApplicationError
    ? caught
    : new ApplicationError(
        "SOLICITUDES_UNAVAILABLE",
        "No fue posible cargar las solicitudes.",
        true,
        crypto.randomUUID(),
      );
}

/** Propiedades de {@link SolicitudesTabContent} en modo autónomo o controlado por pestañas. */
export interface SolicitudesTabContentProps {
  /** Alterna columnas, fechas evaluadas y filtro implícito de pendientes de publicación. */
  readonly mode?: SolicitudesTabMode | undefined;
  readonly service?: SolicitudesApplicationService | undefined;
  readonly initialStatus?: string | undefined;
  readonly initialFolio?: string | undefined;
  /** Sujeto activo cruzado recibido desde el contenedor para filtrar relaciones. */
  readonly relatedFilter?: string | undefined;
  /** Estado de filtros elevado al contenedor padre cuando se comparte entre pestañas. */
  readonly externalFilterState?: UseQueryFiltersResult<SolicitudesFilterState> | undefined;
  /** Página controlada externamente para preservar paginación al cambiar de pestaña. */
  readonly controlledPage?: number | undefined;
  readonly onControlledPageChange?: ((page: number) => void) | undefined;
  readonly onClearExternalFilters?: (() => void) | undefined;
  readonly onSelectRelated?: ((label: string) => void) | undefined;
  readonly onTotalChange?: ((total: number) => void) | undefined;
  /** Salta hacia la pestaña de publicadas filtrando por el folio indicado. */
  readonly onOpenPublicadaFolio?: ((folio: string) => void) | undefined;
}

/**
 * Vista tabular paginada con inspector lateral y exportación Excel/PDF para solicitudes o pendientes de publicación.
 *
 * @param props - Modo de operación, filtros locales o externos y callbacks de navegación.
 */
export function SolicitudesTabContent({
  controlledPage,
  externalFilterState,
  initialFolio = "",
  initialStatus = "",
  mode = "solicitudes",
  onClearExternalFilters,
  onControlledPageChange,
  onOpenPublicadaFolio,
  onSelectRelated,
  onTotalChange,
  relatedFilter = "",
  service: suppliedService,
}: SolicitudesTabContentProps) {
  const { session } = useSession();
  const service = useMemo(() => suppliedService ?? defaultService(), [suppliedService]);
  const { page, pageSize, resetPage, setPage } = usePagination(10);

  const seededFilters = useMemo<SolicitudesFilterState>(
    () => ({
      ...EMPTY_SOLICITUDES_FILTERS,
      status: mode === "solicitudes" ? initialStatus : "",
      search: initialFolio,
    }),
    [initialFolio, initialStatus, mode],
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

  const [result, setResult] = useState<SolicitudListPage | null>(null);
  const [selected, setSelected] = useState<SolicitudListItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApplicationError | null>(null);
  const { exporting, exportModal, openExport } = useExportModal();

  const requestVersion = useRef(0);
  const detailTrigger = useRef<HTMLButtonElement | null>(null);
  // Almacena el callback en ref para evitar re-disparar consultas cuando el padre recrea su función.
  const onTotalChangeRef = useRef(onTotalChange);
  useEffect(() => {
    onTotalChangeRef.current = onTotalChange;
  }, [onTotalChange]);

  const query = useMemo<SolicitudListInput>(() => {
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
      status: mode === "solicitudes" ? debouncedFilters.status : "",
      validity,
      dateFrom: debouncedFilters.dateFrom,
      dateTo: debouncedFilters.dateTo,
      ...(debouncedFilters.direction ? { direction: debouncedFilters.direction } : {}),
      ...(debouncedFilters.position ? { position: debouncedFilters.position } : {}),
      ...(debouncedFilters.compliance ? { compliance: debouncedFilters.compliance } : {}),
      ...(debouncedFilters.search.trim() ? { search: debouncedFilters.search.trim() } : {}),
      ...(mode === "por-publicar" ? { pendingPublication: true } : {}),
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
    debouncedFilters.status,
    debouncedFilters.validity,
    mode,
    pageSize,
    relatedFilter,
  ]);

  const load = useCallback(async () => {
    // Marca la generación actual de consulta para ignorar respuestas tardías al cambiar filtros.
    const version = ++requestVersion.current;
    setLoading(true);
    setError(null);
    try {
      const next = await service.list(query);
      if (requestVersion.current === version) {
        setResult(next);
        onTotalChangeRef.current?.(next.total);
      }
    } catch (caught) {
      if (requestVersion.current === version) {
        setResult(null);
        setError(publicFailure(caught));
      }
    } finally {
      if (requestVersion.current === version) setLoading(false);
    }
  }, [query, service]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void load();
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

  const filterTokens = useMemo<ReadonlyArray<FilterTokenDef>>(() => {
    const tokens: FilterTokenDef[] = [...scopeTokens];
    if (mode === "solicitudes") {
      tokens.push({
        id: "status",
        label: "Estado",
        activeLabel: false,
        kind: "select",
        value: filters.status,
        options: STATUS_OPTIONS,
        onChange: (nextVal) => setFilter("status", nextVal),
        onClear: () => setFilter("status", ""),
      });
    }
    tokens.push({
      id: "compliance",
      label: "Plazo",
      activeLabel: false,
      kind: "select",
      value: filters.compliance,
      options: [...SOLICITUDES_COMPLIANCE_OPTIONS],
      onChange: (nextVal) => setFilter("compliance", nextVal),
      onClear: () => setFilter("compliance", ""),
    });
    return tokens;
  }, [filters.compliance, filters.status, mode, scopeTokens, setFilter]);

  const buildActiveFilterSummary = useCallback(
    () =>
      describeActiveFilterTokens(filterTokens, [
        ["Búsqueda", debouncedFilters.search],
        ["Relacionado", relatedFilter],
      ]),
    [debouncedFilters.search, filterTokens, relatedFilter],
  );

  const handleExportExcel = () => {
    if (!result?.items.length) return;
    const currentResult = result;
    const defaultName =
      mode === "por-publicar" ? "pendientes_publicacion_lobby.xlsx" : "solicitudes_lobby.xlsx";
    const moduleTitle =
      mode === "por-publicar" ? "Audiencias por Publicar" : "Solicitudes de Audiencia";

    openExport({
      format: "excel",
      moduleTitle,
      itemLabel: mode === "por-publicar" ? "audiencias" : "solicitudes",
      totalCount: currentResult.total,
      currentPageCount: currentResult.items.length,
      activeFiltersSummary: buildActiveFilterSummary(),
      defaultFileName: defaultName,
      onRevealArtifact: (artifactId) => service.revealArtifact(artifactId),
      execute: async ({ selection, updateProgress }) => {
        updateProgress(10, "Seleccionando ubicación de guardado...");
        const target = await service.selectSaveTarget({
          purpose: "excel-report",
          defaultName,
        });
        if (target.cancelled || !target.grantId) {
          return { fileName: defaultName, artifactId: null, exportedCount: 0, cancelled: true };
        }
        const exportedItems =
          selection.scope === "page"
            ? currentResult.items
            : (
                await collectFilteredRows({
                  currentItems: currentResult.items,
                  currentPage: activePage,
                  total: currentResult.total,
                  maxRows: selection.maxRows,
                  onProgress: (loaded, total) => {
                    const ratio = total > 0 ? Math.min(1, loaded / total) : 1;
                    updateProgress(
                      20 + Math.round(ratio * 55),
                      `Recopilando registros (${loaded} de ${total})...`,
                    );
                  },
                  fetchPage: async (pageNum, limit) =>
                    (await service.list({ ...query, page: pageNum, limit })).items,
                })
              ).items;

        updateProgress(80, "Generando planilla Excel...");
        const generated = await service.generateExcel({
          grantId: target.grantId,
          sheetName: mode === "por-publicar" ? "Por Publicar" : "Solicitudes",
          rows: exportedItems.map((item) => ({
            Folio: item.folio ?? "Sin folio",
            FechaIngreso: item.entryDate ?? "",
            FechaRespuesta: item.responseDate ?? "",
            FechaAgenda: item.scheduledDate ?? "",
            SujetoPasivo: item.sujetoPasivo ?? "",
            Cargo: item.cleanPosition ?? item.position ?? "",
            SujetoActivo: item.sujetoActivo ?? "",
            RUN: item.sujetoActivoRut ?? "",
            Representado: item.represented ?? "",
            Materia: item.detalleMateria ?? item.materia ?? "",
            Estado: item.status ?? "",
            Plazo: item.complianceStatus ?? "",
          })),
        });
        return {
          fileName: target.fileName ?? defaultName,
          artifactId: generated.artifactId,
          exportedCount: exportedItems.length,
        };
      },
    });
  };

  const handleExportPdf = () => {
    if (!result?.items.length) return;
    const currentResult = result;
    const defaultName =
      mode === "por-publicar" ? "reporte_por_publicar.pdf" : "reporte_solicitudes.pdf";
    const moduleTitle =
      mode === "por-publicar" ? "Audiencias por Publicar" : "Solicitudes de Audiencia";
    const activeSummary = buildActiveFilterSummary();

    openExport({
      format: "pdf",
      moduleTitle,
      itemLabel: mode === "por-publicar" ? "audiencias" : "solicitudes",
      totalCount: currentResult.total,
      currentPageCount: currentResult.items.length,
      activeFiltersSummary: activeSummary,
      defaultFileName: defaultName,
      onRevealArtifact: (artifactId) => service.revealArtifact(artifactId),
      execute: async ({ selection, updateProgress }) => {
        updateProgress(10, "Seleccionando ubicación de guardado...");
        const target = await service.selectSaveTarget({
          purpose: "pdf-report",
          defaultName,
        });
        if (target.cancelled || !target.grantId) {
          return { fileName: defaultName, artifactId: null, exportedCount: 0, cancelled: true };
        }
        const exportedItems =
          selection.scope === "page"
            ? currentResult.items
            : (
                await collectFilteredRows({
                  currentItems: currentResult.items,
                  currentPage: activePage,
                  total: currentResult.total,
                  maxRows: selection.maxRows,
                  onProgress: (loaded, total) => {
                    const ratio = total > 0 ? Math.min(1, loaded / total) : 1;
                    updateProgress(
                      20 + Math.round(ratio * 55),
                      `Recopilando registros (${loaded} de ${total})...`,
                    );
                  },
                  fetchPage: async (pageNum, limit) =>
                    (await service.list({ ...query, page: pageNum, limit })).items,
                })
              ).items;

        updateProgress(80, "Generando documento PDF...");
        const generated = await service.generatePdf({
          targetMode: "single-file",
          grantId: target.grantId,
          documentModel: sanitizePdfDocumentModel({
            title:
              mode === "por-publicar"
                ? "Audiencias Aceptadas Pendientes de Publicación"
                : "Reporte de Solicitudes de Audiencia — Ley del Lobby",
            subtitle: session?.representation
              ? `Representación activa: ${session.representation.name}`
              : "Consolidado general",
            reportCode: null,
            generatedAt: new Date().toISOString().slice(0, 10),
            summary: [
              { label: "Registros exportados", value: String(exportedItems.length) },
              { label: "Total filtrado", value: String(currentResult.total) },
              { label: "Filtros activos", value: activeSummary },
            ],
            sections: [
              {
                heading: mode === "por-publicar" ? "Pendientes de publicación" : "Solicitudes",
                columns: ["Folio", "Fechas", "Sujeto Pasivo", "Sujeto Activo", "Estado"],
                rows: exportedItems.map((item) => {
                  const plazo = resolveSolicitudCompliance(item, { mode });
                  const statusLabel =
                    mode === "por-publicar" ? "Pendiente de publicación" : (item.status ?? "—");
                  return [
                    item.folio ?? "Sin folio",
                    joinCellLines(
                      `Ing.: ${formatShortDate(item.entryDate)}`,
                      `Resp.: ${formatShortDate(item.responseDate)}`,
                      `Ag.: ${formatShortDateTime(item.scheduledDate)}`,
                    ),
                    joinCellLines(item.sujetoPasivo, item.cleanPosition ?? item.position),
                    joinCellLines(
                      item.sujetoActivo,
                      item.represented ?? item.sujetoActivoRut ?? "A nombre propio",
                    ),
                    joinCellLines(statusLabel, `${plazo.code} · ${plazo.detail}`),
                  ];
                }),
              },
            ],
            footerNote: null,
          }),
        });
        return {
          fileName: target.fileName ?? defaultName,
          artifactId: generated.artifactId,
          exportedCount: exportedItems.length,
        };
      },
    });
  };

  const hasDetail = Boolean(selected);

  const columns = useMemo<ReadonlyArray<EditorialColumnDef<SolicitudListItem>>>(() => {
    // Oculta materia y ajusta ancho de columnas cuando el inspector lateral ocupa espacio horizontal.
    const personWidthClass = !hasDetail ? "lg:w-44 xl:w-56" : undefined;
    return [
      {
        id: "folio",
        header: "Folio",
        mono: true,
        widthClass: "w-36",
        renderCell: (row) => <CopyableFolio folio={row.folio} />,
      },
      {
        id: "entryDate",
        header: mode === "por-publicar" ? "Agendada" : "Ingreso",
        mono: true,
        widthClass: "w-32",
        renderCell: (row) => {
          const primaryDate = mode === "por-publicar" ? row.scheduledDate : row.entryDate;
          const deadline = mode === "por-publicar" ? row.publicationDeadline : row.responseDeadline;
          return (
            <div className="space-y-1">
              <div className="truncate">{formatShortDate(primaryDate)}</div>
              {deadline ? (
                <div className="truncate text-muted-foreground">
                  Lím. {formatShortDate(deadline)}
                </div>
              ) : null}
            </div>
          );
        },
      },
      {
        id: "sujetoPasivo",
        header: "Sujeto Pasivo",
        widthClass: personWidthClass,
        renderCell: (row) => (
          <SujetoPasivoCell
            entityLabel="solicitud"
            folio={row.folio}
            onSelect={(trigger) => {
              detailTrigger.current = trigger;
              setSelected(row);
            }}
            position={row.cleanPosition ?? row.position}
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
              renderCell: (row: SolicitudListItem) => (
                <MateriaSummaryCell detalleMateria={row.detalleMateria} materia={row.materia} />
              ),
            } satisfies EditorialColumnDef<SolicitudListItem>,
          ]
        : []),
      {
        id: "statusCompliance",
        header: "Estado / Plazo",
        widthClass: "w-36",
        renderCell: (row) => {
          const plazo = resolveSolicitudCompliance(row, { mode });
          return (
            <div className="space-y-1" title={plazo.tooltip}>
              <StatusIndicator label={row.status ?? "—"} tone={resolveStatusTone(row.status)} />
              <div className="flex items-center gap-1.5 truncate font-mono text-muted-foreground">
                <span className="font-semibold text-foreground">{plazo.code}</span>
                <span>{plazo.detail}</span>
              </div>
            </div>
          );
        },
      },
    ];
  }, [hasDetail, mode, onSelectRelated]);

  const inspectorNav = useInspectorNavigation(
    result?.items ?? [],
    selected,
    setSelected,
    useCallback((item: SolicitudListItem) => item.id, []),
  );

  const isInitialLoading = loading && result === null;
  const showSkeleton = useDelayedLoading(isInitialLoading, 140);

  return (
    <div className="space-y-3">
      <UniversalFilterBar
        countLabel={mode === "por-publicar" ? "por publicar" : "solicitudes"}
        exportDisabled={exporting || !result?.items.length}
        hasActiveFilters={relatedFilter !== ""}
        onClearAll={handleClearAll}
        onExportExcel={handleExportExcel}
        onExportPdf={handleExportPdf}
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
          title="Solicitudes no disponibles"
        />
      ) : !result || result.items.length === 0 ? (
        <EmptyState
          description="No existen registros que coincidan con el alcance y filtros activos."
          title={
            mode === "por-publicar"
              ? "Sin audiencias pendientes de publicación"
              : "Sin solicitudes coincidentes"
          }
        />
      ) : (
        <UniversalMasterDetail
          inspector={
            <SolicitudDetailModal
              hasNext={inspectorNav.hasNext}
              hasPrevious={inspectorNav.hasPrevious}
              mode={mode}
              onClose={() => setSelected(null)}
              onNext={inspectorNav.onNext}
              onOpenPublicadaFolio={onOpenPublicadaFolio}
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
              emptyMessage="Sin solicitudes registradas."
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
 * Página independiente de solicitudes de audiencia con estado local.
 *
 * @param props - Propiedades de la página.
 * @param props.service - Servicio opcional inyectado para pruebas.
 */
export function SolicitudesPage({
  service,
}: {
  readonly service?: SolicitudesApplicationService | undefined;
}) {
  return (
    <UniversalPageLayout title="Solicitudes">
      <SolicitudesTabContent mode="solicitudes" service={service} />
    </UniversalPageLayout>
  );
}
