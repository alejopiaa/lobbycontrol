import {
  ApplicationError,
  SujetosPasivosApplicationService,
  type SujetosPasivosGateway,
} from "@lobbycontrol/application";
import type {
  SujetoPasivoListInput,
  SujetoPasivoListItem,
  SujetoPasivoListPage,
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
  UniversalPageLayout,
  UniversalTableLayout,
  notify,
  type EditorialColumnDef,
  type EditorialMetricItem,
  type EditorialTabItem,
  type FilterTokenDef,
} from "@lobbycontrol/ui";
import { Briefcase, Check, Copy, FileText, Gift, UserCheck } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useSession } from "../session/SessionContext";
import {
  collectFilteredRows,
  describeActiveFilterTokens,
  joinCellLines,
} from "../shared/export-helpers";
import { copyTextToClipboard } from "../shared/copy-to-clipboard";
import {
  computeHareNiemeyerPercentages,
  formatClpCurrency,
  formatLocalIsoDate,
  formatShortDate,
  formatShortDateTime,
} from "../shared/status-semantics";
import { TruncatedText } from "../shared/TruncatedText";
import { useDelayedLoading } from "../shared/use-delayed-loading";
import { useInspectorNavigation } from "../shared/use-inspector-navigation";
import { usePagination } from "../shared/use-pagination";
import { useQueryFilters } from "../shared/use-query-filters";
import { useSubjectScopeFilters } from "../shared/use-subject-scope-filters";
import { useTableExport } from "../shared/use-table-export";
import { SujetosPasivosIncorporacionesTab } from "./SujetosPasivosIncorporacionesTab";

type SujetosPasivosTab = "directorio" | "solicitudes";

type SujetosPasivosFilterState = {
  readonly search: string;
  readonly validity: string;
  readonly direction: string;
  readonly dateType: string;
  readonly dateFrom: string;
  readonly dateTo: string;
};

const EMPTY_SUBJECT_FILTERS: SujetosPasivosFilterState = {
  search: "",
  validity: "",
  direction: "",
  dateType: "",
  dateFrom: "",
  dateTo: "",
};

const DATE_TYPE_OPTIONS = [
  { value: "incorporation", label: "Incorporación" },
  { value: "end", label: "Término / Cese" },
];

function defaultService(): SujetosPasivosApplicationService {
  return new SujetosPasivosApplicationService(
    window.lobbyControl.sujetosPasivos as SujetosPasivosGateway,
  );
}

function isIndefiniteDate(value: string | null): boolean {
  return !value || /indefin|null|^-$|^\s*$/i.test(value);
}

function formatSubjectDate(value: string | null, fallback = "—"): string {
  if (isIndefiniteDate(value)) return fallback;
  return formatShortDate(value);
}

function splitScheduledParts(
  value: string | null,
): { readonly date: string; readonly time: string | null } | null {
  if (!value || !value.trim()) return null;
  const trimmed = value.trim();
  const date = formatShortDate(trimmed);
  const timeMatch = /(?:\s|T)(\d{1,2}):(\d{2})/.exec(trimmed);
  const time = timeMatch ? `${timeMatch[1]!.padStart(2, "0")}:${timeMatch[2]}` : null;
  return { date, time };
}

function normalizeRutDigits(value: string): string {
  return value.toLowerCase().replace(/[^0-9k]/g, "");
}

function publicFailure(error: unknown): ApplicationError {
  return error instanceof ApplicationError
    ? error
    : new ApplicationError(
        "PASSIVE_SUBJECTS_UNAVAILABLE",
        "No fue posible cargar los sujetos pasivos.",
        true,
        crypto.randomUUID(),
      );
}

/**
 * Página del módulo de sujetos pasivos con pestañas de directorio histórico e incorporaciones.
 *
 * @param props - Propiedades de configuración.
 * @param props.service - Servicio opcional inyectado para pruebas o aislamiento.
 */
export function SujetosPasivosPage({
  service: suppliedService,
}: {
  readonly service?: SujetosPasivosApplicationService | undefined;
}) {
  const service = useMemo(() => suppliedService ?? defaultService(), [suppliedService]);
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab: SujetosPasivosTab =
    searchParams.get("tab") === "solicitudes" ? "solicitudes" : "directorio";
  const [directorCount, setDirectorCount] = useState<number | undefined>(undefined);
  const [incorporacionesCount, setIncorporacionesCount] = useState<number | undefined>(undefined);

  const handleTabChange = useCallback(
    (nextTab: SujetosPasivosTab) => {
      const nextParams = new URLSearchParams(searchParams);
      if (nextTab === "directorio") nextParams.delete("tab");
      else nextParams.set("tab", nextTab);
      setSearchParams(nextParams, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const tabs = useMemo<ReadonlyArray<EditorialTabItem<SujetosPasivosTab>>>(
    () => [
      { id: "directorio", label: "Directorio", count: directorCount },
      { id: "solicitudes", label: "Solicitudes de incorporación", count: incorporacionesCount },
    ],
    [directorCount, incorporacionesCount],
  );

  return (
    <UniversalPageLayout
      activeTab={activeTab}
      onTabChange={handleTabChange}
      tabs={tabs}
      title="Sujetos Pasivos Institucionales"
    >
      <div className="pt-3">
        {activeTab === "directorio" ? (
          <SujetosPasivosDirectoryTab onTotalChange={setDirectorCount} service={service} />
        ) : (
          <SujetosPasivosIncorporacionesTab
            onTotalChange={setIncorporacionesCount}
            service={service}
          />
        )}
      </div>
    </UniversalPageLayout>
  );
}

function SujetosPasivosDirectoryTab({
  onTotalChange,
  service,
}: {
  readonly service: SujetosPasivosApplicationService;
  readonly onTotalChange?: (total: number) => void;
}) {
  const { representations, session, switchRepresentation } = useSession();
  const navigate = useNavigate();
  const { page, pageSize, resetPage, setPage } = usePagination(10);
  const { exporting, exportModal, openExcelExport, openPdfExport } = useTableExport();

  const { clearAll, debouncedFilters, filters, patchFilters, setFilter } =
    useQueryFilters<SujetosPasivosFilterState>({
      initialFilters: EMPTY_SUBJECT_FILTERS,
      storageKey: "sujetos-pasivos",
      debounceKeys: ["search"],
      onFiltersResetPage: resetPage,
    });

  const [result, setResult] = useState<SujetoPasivoListPage | null>(null);
  const [selected, setSelected] = useState<SujetoPasivoListItem | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [switchingProfile, setSwitchingProfile] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApplicationError | null>(null);
  const requestVersion = useRef(0);
  const detailTrigger = useRef<HTMLButtonElement | null>(null);
  const copyTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    };
  }, []);

  const query = useMemo<SujetoPasivoListInput>(() => {
    const validity =
      debouncedFilters.validity === "vigentes"
        ? "current"
        : debouncedFilters.validity === "no_vigentes"
          ? "expired"
          : "all";
    return {
      page,
      limit: pageSize,
      search: debouncedFilters.search,
      validity,
      dateType: debouncedFilters.dateType === "end" ? "end" : "incorporation",
      dateFrom: debouncedFilters.dateFrom,
      dateTo: debouncedFilters.dateTo,
      ...(debouncedFilters.direction ? { direction: debouncedFilters.direction } : {}),
    };
  }, [
    debouncedFilters.dateFrom,
    debouncedFilters.dateTo,
    debouncedFilters.dateType,
    debouncedFilters.direction,
    debouncedFilters.search,
    debouncedFilters.validity,
    page,
    pageSize,
  ]);

  const load = useCallback(async () => {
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
        onTotalChange?.(next.summary.totalSubjects);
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
  }, [onTotalChange, query, service]);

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

  const handleCopyRut = useCallback(async (row: SujetoPasivoListItem) => {
    if (!row.rut) return;
    const copiedOk = await copyTextToClipboard(row.rut);
    if (!copiedOk) return;
    setCopiedId(row.id);
    // Cancela el timeout anterior si el usuario copia consecutivamente varios RUN antes de 1600 ms.
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopiedId(null), 1600);
  }, []);

  const matchedRepresentation = useMemo(() => {
    if (!selected?.rut || session?.role !== "Administrador" || session.representation) {
      return null;
    }
    const targetDigits = normalizeRutDigits(selected.rut);
    return (
      representations.find(
        (candidate) =>
          candidate.rut === selected.rut ||
          (targetDigits.length > 0 && normalizeRutDigits(candidate.rut) === targetDigits),
      ) ?? null
    );
  }, [representations, selected, session?.representation, session?.role]);

  const handleSwitchToSelectedProfile = useCallback(async () => {
    if (!matchedRepresentation || switchingProfile) return;
    setSwitchingProfile(true);
    try {
      const switched = await switchRepresentation(matchedRepresentation);
      if (!switched) {
        notify.error("No fue posible cambiar a la representación seleccionada.");
        return;
      }
      void navigate("/");
    } finally {
      setSwitchingProfile(false);
    }
  }, [matchedRepresentation, navigate, switchRepresentation, switchingProfile]);

  const scopeTokens = useSubjectScopeFilters({
    state: filters,
    onChange: patchFilters,
    includeDirection: true,
    includeSubject: false,
    includePosition: false,
    dateRangeLabel: "Fecha",
  });

  const filterTokens = useMemo<ReadonlyArray<FilterTokenDef>>(() => {
    // Inserta Tipo de Fecha inmediatamente después de Vigencia para conservar el orden temporal antes de Dirección y rango.
    const [validityToken, ...restTokens] = scopeTokens;
    const dateTypeToken: FilterTokenDef = {
      id: "dateType",
      label: "Tipo de Fecha",
      kind: "select",
      value: filters.dateType,
      options: DATE_TYPE_OPTIONS,
      onChange: (nextVal) => setFilter("dateType", nextVal),
      onClear: () => setFilter("dateType", ""),
    };
    return validityToken
      ? [validityToken, dateTypeToken, ...restTokens]
      : [dateTypeToken, ...restTokens];
  }, [filters.dateType, scopeTokens, setFilter]);

  const metrics = useMemo<ReadonlyArray<EditorialMetricItem>>(() => {
    if (!result) return [];
    const pcts = computeHareNiemeyerPercentages([
      result.summary.currentSubjects,
      result.summary.expiredSubjects,
    ]);
    return [
      {
        id: "totalSubjects",
        label: "Dotación Histórica",
        value: result.summary.totalSubjects,
        subtitle: "Registros en directorio",
        tone: "neutral",
      },
      {
        id: "currentSubjects",
        label: "Sujetos Vigentes (%)",
        value: `${pcts[0] ?? 0}%`,
        subtitle: `${result.summary.currentSubjects} activos`,
        tone: "success",
      },
      {
        id: "expiredSubjects",
        label: "Cesados / No Vigentes",
        value: result.summary.expiredSubjects,
        subtitle: `${pcts[1] ?? 0}% del total`,
        tone: "neutral",
      },
      {
        id: "uniquePositions",
        label: "Cargos Únicos",
        value: result.summary.uniquePositions,
        subtitle: "Nomenclatura institucional",
        tone: "info",
      },
    ];
  }, [result]);

  const hasDetail = Boolean(selected);

  const columns = useMemo<ReadonlyArray<EditorialColumnDef<SujetoPasivoListItem>>>(
    () => [
      {
        id: "name",
        header: "Nombre / RUN",
        renderCell: (row) => (
          <div className="min-w-0 space-y-1">
            <button
              className="block w-full truncate text-left font-medium text-primary hover:underline focus-visible:underline focus-visible:outline-none"
              onClick={(event) => {
                event.stopPropagation();
                detailTrigger.current = event.currentTarget;
                setSelected(row);
              }}
              title={row.name}
              type="button"
            >
              {row.name}
            </button>
            <div className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground">
              <span>{row.rut ?? "—"}</span>
              {row.rut ? (
                <button
                  aria-label={`Copiar RUN ${row.rut}`}
                  className="rounded-sm p-0.5 text-muted-foreground hover:bg-muted hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                  onClick={(event) => {
                    event.stopPropagation();
                    void handleCopyRut(row);
                  }}
                  title={copiedId === row.id ? "Copiado" : "Copiar RUN"}
                  type="button"
                >
                  {copiedId === row.id ? (
                    <Check aria-hidden="true" className="size-3 text-success" />
                  ) : (
                    <Copy aria-hidden="true" className="size-3" />
                  )}
                </button>
              ) : null}
            </div>
          </div>
        ),
      },
      {
        id: "position",
        header: "Cargo / Tipo",
        renderCell: (row) => (
          <div className="min-w-0 space-y-1">
            <TruncatedText className="truncate font-medium text-foreground" text={row.position} />
            {row.type ? (
              <TruncatedText className="truncate text-muted-foreground" text={row.type} />
            ) : null}
          </div>
        ),
      },
      {
        id: "period",
        header: "Periodo",
        mono: true,
        widthClass: !hasDetail ? "w-28" : "hidden xl:table-cell xl:w-28",
        renderCell: (row) => (
          <div className="space-y-1">
            <div className="truncate">{formatSubjectDate(row.incorporatedAt)}</div>
            <div
              className={
                isIndefiniteDate(row.endedAt)
                  ? "truncate text-muted-foreground"
                  : "truncate text-foreground"
              }
            >
              → {formatSubjectDate(row.endedAt, "Indefinido")}
            </div>
          </div>
        ),
      },
      {
        id: "validity",
        header: "Vigencia",
        widthClass: "w-28",
        renderCell: (row) => (
          <StatusIndicator
            label={row.current ? "Vigente" : "No vigente"}
            tone={row.current ? "success" : "neutral"}
          />
        ),
      },
      {
        id: "audiences",
        header: "Audiencias",
        mono: true,
        widthClass: !hasDetail ? "w-24" : "hidden xl:table-cell xl:w-24",
        renderCell: (row) => (
          <div className="space-y-0.5">
            <div className="font-semibold text-foreground">{row.acceptedRequestsCount}</div>
            <div className="text-xs text-muted-foreground">{row.totalRequestsCount} sol.</div>
          </div>
        ),
      },
      {
        id: "lastScheduled",
        header: "Última agenda",
        mono: true,
        widthClass: !hasDetail ? "w-28" : "hidden 2xl:table-cell 2xl:w-28",
        renderCell: (row) => {
          const parts = splitScheduledParts(row.lastScheduledAt);
          if (!parts) return <span className="text-muted-foreground">—</span>;
          return (
            <div className="space-y-0.5">
              <div className="truncate text-foreground">{parts.date}</div>
              {parts.time ? (
                <div className="truncate text-xs text-muted-foreground">{parts.time} hrs</div>
              ) : null}
            </div>
          );
        },
      },
      {
        id: "nextScheduled",
        header: "Próxima agenda",
        mono: true,
        widthClass: !hasDetail ? "w-28" : "hidden 2xl:table-cell 2xl:w-28",
        renderCell: (row) => {
          const parts = splitScheduledParts(row.nextScheduledAt);
          if (!parts) return <span className="text-muted-foreground">—</span>;
          return (
            <div className="space-y-0.5">
              <div className="truncate font-medium text-primary">{parts.date}</div>
              {parts.time ? (
                <div className="truncate text-xs text-muted-foreground">{parts.time} hrs</div>
              ) : null}
            </div>
          );
        },
      },
      {
        id: "travels",
        header: "Viajes",
        mono: true,
        widthClass: !hasDetail ? "w-20" : "hidden 2xl:table-cell 2xl:w-20",
        renderCell: (row) => (
          <div className="space-y-0.5">
            <div className="font-medium text-foreground">{row.travelsCount}</div>
            {row.lastTravelAt ? (
              <div className="truncate text-xs text-muted-foreground">
                {formatShortDate(row.lastTravelAt)}
              </div>
            ) : null}
          </div>
        ),
      },
      {
        id: "donations",
        header: "Donativos",
        mono: true,
        widthClass: !hasDetail ? "w-20" : "hidden 2xl:table-cell 2xl:w-20",
        renderCell: (row) => (
          <div className="space-y-0.5">
            <div className="font-medium text-foreground">{row.donationsCount}</div>
            {row.lastDonationAt ? (
              <div className="truncate text-xs text-muted-foreground">
                {formatShortDate(row.lastDonationAt)}
              </div>
            ) : null}
          </div>
        ),
      },
    ],
    [copiedId, handleCopyRut, hasDetail],
  );

  const inspectorNav = useInspectorNavigation(
    result?.items ?? [],
    selected,
    setSelected,
    useCallback((item: SujetoPasivoListItem) => item.id, []),
  );

  const isInitialLoading = loading && result === null;
  const showDelayedLoading = useDelayedLoading(loading, 140);

  return (
    <div className="space-y-4">
      <UniversalMetricStrip metrics={metrics} />

      <UniversalFilterBar
        countLabel="sujetos pasivos"
        exportDisabled={exporting || !result?.items.length}
        onClearAll={clearAll}
        onSearchChange={(val) => setFilter("search", val)}
        searchPlaceholder="Nombre, RUT o Cargo..."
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
            defaultFileName: "sujetos_pasivos_lobby.xlsx",
            sheetName: "Sujetos Pasivos",
            moduleTitle: "Sujetos Pasivos",
            itemLabel: "sujetos pasivos",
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
                Nombre: item.name,
                RUN: item.rut ?? "",
                ID_Sujeto: item.lobbyId ?? item.id,
                Cargo: item.position ?? "",
                Tipo: item.type ?? "",
                Zona: item.zone ?? "",
                AsistenteTecnico: item.technicalAssistant ?? "",
                Respaldo: item.legalSupport ?? "",
                Incorporacion: formatSubjectDate(item.incorporatedAt),
                Termino: formatSubjectDate(item.endedAt, "Indefinido"),
                Vigencia: item.current ? "Vigente" : "No vigente",
                Audiencias: item.acceptedRequestsCount,
                TotalSolicitudes: item.totalRequestsCount,
                UltimaAgenda: item.lastScheduledAt ? formatShortDateTime(item.lastScheduledAt) : "",
                ProximaAgenda: item.nextScheduledAt
                  ? formatShortDateTime(item.nextScheduledAt)
                  : "",
                Viajes: item.travelsCount,
                UltimoViaje: item.lastTravelAt ? formatShortDate(item.lastTravelAt) : "",
                CostoTotalViajes: item.totalTravelCost,
                Donativos: item.donationsCount,
                UltimoDonativo: item.lastDonationAt ? formatShortDate(item.lastDonationAt) : "",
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
            defaultFileName: "reporte_sujetos_pasivos.pdf",
            moduleTitle: "Sujetos Pasivos",
            itemLabel: "sujetos pasivos",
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
                  title: "Sujetos Pasivos — Ley del Lobby",
                  subtitle: session?.representation
                    ? `Representación activa: ${session.representation.name}`
                    : "Consolidado general",
                  reportCode: null,
                  generatedAt: formatLocalIsoDate(),
                  summary: [
                    { label: "Registros exportados", value: String(exportedItems.length) },
                    {
                      label: "Dotación histórica",
                      value: String(currentResult.summary.totalSubjects),
                    },
                    { label: "Vigentes", value: String(currentResult.summary.currentSubjects) },
                    { label: "Filtros activos", value: activeSummary },
                  ],
                  sections: [
                    {
                      heading: "Nómina de sujetos pasivos",
                      columns: [
                        "Nombre / RUN",
                        "Cargo",
                        "Periodo / Vigencia",
                        "Audiencias / Agenda",
                        "Viajes / Donativos",
                      ],
                      rows: exportedItems.map((item) => [
                        joinCellLines(item.name, item.rut ? `RUN: ${item.rut}` : null),
                        joinCellLines(item.position, item.type),
                        joinCellLines(
                          `${formatSubjectDate(item.incorporatedAt)} → ${formatSubjectDate(item.endedAt, "Indefinido")}`,
                          item.current ? "Vigente" : "No vigente",
                        ),
                        joinCellLines(
                          `${item.acceptedRequestsCount} aceptadas (${item.totalRequestsCount} sol.)`,
                          item.lastScheduledAt
                            ? `Últ: ${formatShortDateTime(item.lastScheduledAt)}`
                            : null,
                          item.nextScheduledAt
                            ? `Próx: ${formatShortDateTime(item.nextScheduledAt)}`
                            : null,
                        ),
                        joinCellLines(
                          `Viajes: ${item.travelsCount}${item.lastTravelAt ? ` (${formatShortDate(item.lastTravelAt)})` : ""}`,
                          `Donativos: ${item.donationsCount}${item.lastDonationAt ? ` (${formatShortDate(item.lastDonationAt)})` : ""}`,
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
          title="Directorio no disponible"
        />
      ) : !result || result.items.length === 0 ? (
        <EmptyState
          description="No existen sujetos pasivos coincidentes con los filtros aplicados."
          title="Sin resultados"
        />
      ) : (
        <UniversalMasterDetail
          inspector={
            <UniversalInspectorLayout
              ariaLabel={selected?.name ?? "Sujeto pasivo"}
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
              headerExtra={
                selected ? (
                  <div className="space-y-1.5">
                    <div className="grid grid-cols-3 gap-1.5">
                      <Button
                        className="justify-center px-2"
                        onClick={() =>
                          void navigate(
                            `/solicitudes?tab=solicitudes&sujetoPasivo=${encodeURIComponent(selected.name)}`,
                          )
                        }
                        size="sm"
                        type="button"
                        variant="secondary"
                      >
                        <FileText aria-hidden="true" className="size-3.5 shrink-0" />
                        Solicitudes
                      </Button>
                      <Button
                        className="justify-center px-2"
                        onClick={() =>
                          void navigate(`/viajes?sujetoPasivo=${encodeURIComponent(selected.name)}`)
                        }
                        size="sm"
                        type="button"
                        variant="secondary"
                      >
                        <Briefcase aria-hidden="true" className="size-3.5 shrink-0" />
                        Viajes
                      </Button>
                      <Button
                        className="justify-center px-2"
                        onClick={() =>
                          void navigate(
                            `/donativos?sujetoPasivo=${encodeURIComponent(selected.name)}`,
                          )
                        }
                        size="sm"
                        type="button"
                        variant="secondary"
                      >
                        <Gift aria-hidden="true" className="size-3.5 shrink-0" />
                        Donativos
                      </Button>
                    </div>
                    {matchedRepresentation ? (
                      <Button
                        className="w-full justify-center"
                        disabled={switchingProfile}
                        onClick={() => void handleSwitchToSelectedProfile()}
                        size="sm"
                        type="button"
                        variant="primary"
                      >
                        <UserCheck aria-hidden="true" className="size-3.5 shrink-0" />
                        {switchingProfile ? "Cambiando perfil..." : "Ver como este perfil"}
                      </Button>
                    ) : null}
                  </div>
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
              subtitle={`ID ${selected?.lobbyId ?? selected?.id ?? "—"} · RUN ${selected?.rut ?? "Sin registro"}`}
              title={selected?.name ?? "Sujeto pasivo"}
            >
              {selected ? (
                <div className="space-y-3 text-xs">
                  <dl className="grid grid-cols-1 gap-3">
                    <div>
                      <dt className="font-mono uppercase text-muted-foreground">
                        Cargo y clasificación
                      </dt>
                      <dd className="mt-1 font-medium text-foreground">
                        {selected.position ?? "Sin cargo"}
                      </dd>
                      {selected.type ? (
                        <dd className="text-muted-foreground">{selected.type}</dd>
                      ) : null}
                    </div>
                  </dl>
                  <dl className="grid grid-cols-2 gap-3">
                    <div>
                      <dt className="font-mono uppercase text-muted-foreground">Incorporación</dt>
                      <dd className="mt-1 font-mono text-foreground">
                        {formatSubjectDate(selected.incorporatedAt)}
                      </dd>
                    </div>
                    <div>
                      <dt className="font-mono uppercase text-muted-foreground">Término</dt>
                      <dd className="mt-1 font-mono text-foreground">
                        {formatSubjectDate(selected.endedAt, "Indefinido")}
                      </dd>
                    </div>
                  </dl>
                  {selected.zone || selected.technicalAssistant || selected.legalSupport ? (
                    <dl className="space-y-2 border-t border-border/60 pt-3">
                      {selected.zone ? (
                        <div>
                          <dt className="font-mono uppercase text-muted-foreground">Zona</dt>
                          <dd className="mt-0.5 text-foreground">{selected.zone}</dd>
                        </div>
                      ) : null}
                      {selected.technicalAssistant ? (
                        <div>
                          <dt className="font-mono uppercase text-muted-foreground">
                            Asistente técnico
                          </dt>
                          <dd className="mt-0.5 text-foreground">{selected.technicalAssistant}</dd>
                        </div>
                      ) : null}
                      {selected.legalSupport ? (
                        <div>
                          <dt className="font-mono uppercase text-muted-foreground">Respaldo</dt>
                          <dd className="mt-0.5 text-foreground">{selected.legalSupport}</dd>
                        </div>
                      ) : null}
                    </dl>
                  ) : null}
                  <section className="space-y-2 border-t border-border/60 pt-3">
                    <h4 className="font-mono uppercase text-muted-foreground">
                      Actividad del cargo (por ID)
                    </h4>
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="rounded border border-border/70 bg-muted/20 p-2">
                        <div className="font-mono text-xs text-muted-foreground">
                          Audiencias aceptadas
                        </div>
                        <div className="mt-0.5 font-mono text-sm font-semibold text-foreground">
                          {selected.acceptedRequestsCount}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {selected.totalRequestsCount} solicitudes totales
                        </div>
                      </div>
                      <div className="rounded border border-border/70 bg-muted/20 p-2">
                        <div className="font-mono text-xs text-muted-foreground">
                          Viajes / Donativos
                        </div>
                        <div className="mt-0.5 font-mono text-sm font-semibold text-foreground">
                          {selected.travelsCount} / {selected.donationsCount}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {selected.totalTravelCost > 0
                            ? formatClpCurrency(selected.totalTravelCost)
                            : "Sin costo de viajes"}
                        </div>
                      </div>
                    </div>
                    <dl className="grid grid-cols-2 gap-3 pt-1">
                      <div>
                        <dt className="font-mono uppercase text-muted-foreground">Última agenda</dt>
                        <dd className="mt-0.5 font-mono text-foreground">
                          {formatShortDateTime(selected.lastScheduledAt)}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-mono uppercase text-muted-foreground">
                          Próxima agenda
                        </dt>
                        <dd className="mt-0.5 font-mono text-foreground">
                          {formatShortDateTime(selected.nextScheduledAt)}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-mono uppercase text-muted-foreground">Último viaje</dt>
                        <dd className="mt-0.5 font-mono text-foreground">
                          {selected.lastTravelAt ? formatShortDate(selected.lastTravelAt) : "—"}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-mono uppercase text-muted-foreground">
                          Último donativo
                        </dt>
                        <dd className="mt-0.5 font-mono text-foreground">
                          {selected.lastDonationAt ? formatShortDate(selected.lastDonationAt) : "—"}
                        </dd>
                      </div>
                    </dl>
                  </section>
                </div>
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
              emptyMessage="Sin sujetos pasivos registrados."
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
