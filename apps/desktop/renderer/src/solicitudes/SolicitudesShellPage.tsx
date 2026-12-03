import {
  PublicadasApplicationService,
  SolicitudesApplicationService,
  type PublicadasGateway,
  type SolicitudesGateway,
} from "@lobbycontrol/application";
import type { PublicadaListInput, SolicitudTabCountsInput } from "@lobbycontrol/contracts";
import { UniversalPageLayout, type EditorialTabItem } from "@lobbycontrol/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useOptionalDashboard } from "../dashboard/DashboardContext";
import { PublicadasTabContent } from "../publicadas/PublicadasPage";
import { useSession } from "../session/SessionContext";
import { useQueryFilters } from "../shared/use-query-filters";
import { SolicitudesBoardTab } from "./SolicitudesBoardTab";
import { SolicitudesTabContent } from "./SolicitudesPage";
import { EMPTY_SOLICITUDES_FILTERS, type SolicitudesFilterState } from "./solicitudes-filters";

type SolicitudesTab = "solicitudes" | "por-publicar" | "publicadas" | "tablero";

function defaultSolicitudesService(): SolicitudesApplicationService {
  const gateway: SolicitudesGateway = {
    ...window.lobbyControl.solicitudes,
    selectSaveTarget: window.lobbyControl.desktop.selectSaveTarget,
    generateExcel: window.lobbyControl.desktop.generateExcel,
    generatePdf: window.lobbyControl.desktop.generatePdf,
    revealArtifact: window.lobbyControl.desktop.revealArtifact,
  };
  return new SolicitudesApplicationService(gateway);
}

function defaultPublicadasService(): PublicadasApplicationService {
  const gateway: PublicadasGateway = window.lobbyControl.publicadas;
  return new PublicadasApplicationService(gateway);
}

function parseTabParam(raw: string | null, defaultTab: SolicitudesTab): SolicitudesTab {
  if (
    raw === "por-publicar" ||
    raw === "publicadas" ||
    raw === "solicitudes" ||
    raw === "tablero"
  ) {
    return raw;
  }
  return defaultTab;
}

/**
 * Contenedor unificado con pestañas compartidas (Solicitudes, Por Publicar, Publicadas y Tablero).
 *
 * @param props - Pestaña inicial y servicios inyectables opcionales.
 * @param props.defaultTab - Pestaña seleccionada cuando la URL no define `tab`.
 * @param props.solicitudesService - Servicio opcional para solicitudes y tablero.
 * @param props.publicadasService - Servicio opcional para audiencias publicadas.
 */
export function SolicitudesShellPage({
  defaultTab = "solicitudes",
  publicadasService,
  solicitudesService,
}: {
  readonly defaultTab?: SolicitudesTab | undefined;
  readonly solicitudesService?: SolicitudesApplicationService | undefined;
  readonly publicadasService?: PublicadasApplicationService | undefined;
}) {
  const { session } = useSession();
  const dashboard = useOptionalDashboard();
  const resolvedSolicitudesService = useMemo(
    () => solicitudesService ?? defaultSolicitudesService(),
    [solicitudesService],
  );
  const resolvedPublicadasService = useMemo(
    () => publicadasService ?? defaultPublicadasService(),
    [publicadasService],
  );

  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = parseTabParam(searchParams.get("tab"), defaultTab);
  const urlTabParam = searchParams.get("tab");
  const urlFolioParam = searchParams.get("folio") ?? "";
  const urlStatusParam = searchParams.get("status") ?? "";

  const [activeTab, setActiveTab] = useState<SolicitudesTab>(initialTab);
  const activeTabRef = useRef<SolicitudesTab>(initialTab);
  const countVersionRef = useRef(0);

  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);
  const [relatedFilter, setRelatedFilter] = useState("");
  const [pages, setPages] = useState<Record<SolicitudesTab, number>>({
    solicitudes: 1,
    "por-publicar": 1,
    publicadas: 1,
    tablero: 1,
  });
  const [counts, setCounts] = useState<Partial<Record<SolicitudesTab, number>>>({});

  const resetPages = useCallback(() => {
    setPages({ solicitudes: 1, "por-publicar": 1, publicadas: 1, tablero: 1 });
  }, []);

  const [initialSeed] = useState<Partial<SolicitudesFilterState>>(() => ({
    ...(urlFolioParam ? { search: urlFolioParam } : {}),
    ...(urlStatusParam ? { status: urlStatusParam } : {}),
  }));

  const filterState = useQueryFilters<SolicitudesFilterState>({
    initialFilters: EMPTY_SOLICITUDES_FILTERS,
    seedFilters: initialSeed,
    debounceKeys: ["search"],
    onFiltersResetPage: resetPages,
  });

  const lastAppliedDeepLink = useRef<string>(`${urlFolioParam}|${urlStatusParam}`);

  useEffect(() => {
    const nextTab = parseTabParam(urlTabParam, defaultTab);
    const linkSignature = `${urlFolioParam}|${urlStatusParam}`;
    // Aplica deep links de folio o estado solo cuando cambian respecto al último vínculo procesado.
    const hasNewDeepLink =
      (urlFolioParam !== "" || urlStatusParam !== "") &&
      linkSignature !== lastAppliedDeepLink.current;

    const timer = window.setTimeout(() => {
      setActiveTab(nextTab);
      if (hasNewDeepLink) {
        lastAppliedDeepLink.current = linkSignature;
        filterState.patchFilters({
          ...(urlFolioParam ? { search: urlFolioParam } : {}),
          ...(urlStatusParam ? { status: urlStatusParam } : {}),
        });
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [defaultTab, filterState, urlFolioParam, urlStatusParam, urlTabParam]);

  const handleTabChange = useCallback(
    (nextTab: SolicitudesTab) => {
      setActiveTab(nextTab);
      const nextParams = new URLSearchParams(searchParams);
      nextParams.set("tab", nextTab);
      nextParams.delete("folio");
      nextParams.delete("status");
      setSearchParams(nextParams, { replace: true });
    },
    [searchParams, setSearchParams],
  );

  const handleClearAll = useCallback(() => {
    filterState.clearAll();
    setRelatedFilter("");
    resetPages();
    if (searchParams.has("folio") || searchParams.has("status")) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.delete("folio");
      nextParams.delete("status");
      setSearchParams(nextParams, { replace: true });
    }
  }, [filterState, resetPages, searchParams, setSearchParams]);

  const setTabPage = useCallback((tabId: SolicitudesTab, nextPage: number) => {
    setPages((prev) => (prev[tabId] === nextPage ? prev : { ...prev, [tabId]: nextPage }));
  }, []);

  const hasActiveFilters = useMemo(
    () =>
      relatedFilter !== "" ||
      filterState.debouncedFilters.search.trim() !== "" ||
      filterState.debouncedFilters.sujetoPasivo !== "" ||
      filterState.debouncedFilters.direction !== "" ||
      filterState.debouncedFilters.position !== "" ||
      filterState.debouncedFilters.status !== "" ||
      filterState.debouncedFilters.compliance !== "" ||
      filterState.debouncedFilters.dateFrom !== "" ||
      filterState.debouncedFilters.dateTo !== "" ||
      filterState.debouncedFilters.validity !== "",
    [filterState.debouncedFilters, relatedFilter],
  );

  useEffect(() => {
    const df = filterState.debouncedFilters;
    if (df.dateFrom && df.dateTo && df.dateFrom > df.dateTo) return;
    const validity =
      df.validity === "vigentes" ? "current" : df.validity === "no_vigentes" ? "expired" : "all";
    const tabCountsInput: SolicitudTabCountsInput = {
      folio: "",
      sujetoPasivo: df.sujetoPasivo,
      sujetoActivo: relatedFilter,
      materia: "",
      status: df.status,
      validity,
      dateFrom: df.dateFrom,
      dateTo: df.dateTo,
      ...(df.direction ? { direction: df.direction } : {}),
      ...(df.position ? { position: df.position } : {}),
      ...(df.compliance ? { compliance: df.compliance } : {}),
      ...(df.search.trim() ? { search: df.search.trim() } : {}),
    };
    const publicadasBase: PublicadaListInput = {
      ...tabCountsInput,
      page: 1,
      limit: 1,
      status: df.compliance,
    };

    const version = ++countVersionRef.current;
    // Debounce corto para recalcular badges de pestañas inactivas sin duplicar la consulta de la pestaña visible.
    const timer = window.setTimeout(() => {
      const currentTab = activeTabRef.current;
      const jobs: Promise<void>[] = [];

      jobs.push(
        resolvedSolicitudesService
          .tabCounts(tabCountsInput)
          .then((res) => {
            if (countVersionRef.current !== version) return;
            setCounts((prev) => ({
              ...prev,
              ...(currentTab !== "solicitudes" ? { solicitudes: res.solicitudes } : {}),
              ...(currentTab !== "por-publicar" ? { "por-publicar": res.pendingPublication } : {}),
              ...(currentTab !== "tablero" ? { tablero: res.board } : {}),
            }));
          })
          .catch(() => undefined),
      );

      if (currentTab !== "publicadas") {
        jobs.push(
          resolvedPublicadasService
            .list(publicadasBase)
            .then((res) => {
              if (countVersionRef.current !== version) return;
              setCounts((prev) =>
                prev.publicadas === res.total ? prev : { ...prev, publicadas: res.total },
              );
            })
            .catch(() => undefined),
        );
      }

      void Promise.allSettled(jobs);
    }, 80);

    return () => {
      window.clearTimeout(timer);
      countVersionRef.current += 1;
    };
  }, [
    filterState.debouncedFilters,
    relatedFilter,
    resolvedPublicadasService,
    resolvedSolicitudesService,
    session?.representation?.rut,
  ]);

  const tabs: ReadonlyArray<EditorialTabItem<SolicitudesTab>> = useMemo(() => {
    const solicitudesCount =
      counts.solicitudes ?? (!hasActiveFilters ? dashboard?.summary?.solicitudes : undefined);
    const publicadasCount =
      counts.publicadas ?? (!hasActiveFilters ? dashboard?.summary?.publishedHearings : undefined);
    return [
      { id: "solicitudes", label: "Solicitudes", count: solicitudesCount },
      { id: "por-publicar", label: "Por Publicar", count: counts["por-publicar"] },
      { id: "publicadas", label: "Publicadas", count: publicadasCount },
      { id: "tablero", label: "Tablero", count: counts.tablero },
    ];
  }, [
    counts,
    dashboard?.summary?.publishedHearings,
    dashboard?.summary?.solicitudes,
    hasActiveFilters,
  ]);

  const updateCount = useCallback((tabId: SolicitudesTab, total: number) => {
    setCounts((prev) => (prev[tabId] === total ? prev : { ...prev, [tabId]: total }));
  }, []);

  return (
    <UniversalPageLayout
      activeTab={activeTab}
      contextBanner={
        relatedFilter ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              Filtrando solicitudes relacionadas con: <strong>{relatedFilter}</strong>
            </span>
            <button
              className="font-mono text-xs text-primary underline hover:text-primary-hover"
              onClick={() => setRelatedFilter("")}
              type="button"
            >
              Limpiar filtro
            </button>
          </div>
        ) : undefined
      }
      onTabChange={handleTabChange}
      tabs={tabs}
      title="Solicitudes y Audiencias"
    >
      {activeTab === "solicitudes" ? (
        <SolicitudesTabContent
          controlledPage={pages.solicitudes}
          externalFilterState={filterState}
          key="tab-solicitudes"
          mode="solicitudes"
          onClearExternalFilters={handleClearAll}
          onControlledPageChange={(nextPage) => setTabPage("solicitudes", nextPage)}
          onOpenPublicadaFolio={(folio) => {
            filterState.patchFilters({ search: folio });
            setActiveTab("publicadas");
          }}
          onSelectRelated={setRelatedFilter}
          onTotalChange={(total) => updateCount("solicitudes", total)}
          relatedFilter={relatedFilter}
          service={resolvedSolicitudesService}
        />
      ) : activeTab === "por-publicar" ? (
        <SolicitudesTabContent
          controlledPage={pages["por-publicar"]}
          externalFilterState={filterState}
          key="tab-por-publicar"
          mode="por-publicar"
          onClearExternalFilters={handleClearAll}
          onControlledPageChange={(nextPage) => setTabPage("por-publicar", nextPage)}
          onSelectRelated={setRelatedFilter}
          onTotalChange={(total) => updateCount("por-publicar", total)}
          relatedFilter={relatedFilter}
          service={resolvedSolicitudesService}
        />
      ) : activeTab === "publicadas" ? (
        <PublicadasTabContent
          controlledPage={pages.publicadas}
          externalFilterState={filterState}
          key="tab-publicadas"
          onClearExternalFilters={handleClearAll}
          onControlledPageChange={(nextPage) => setTabPage("publicadas", nextPage)}
          onOpenSolicitudFolio={(folio) => {
            filterState.patchFilters({ search: folio });
            setActiveTab("solicitudes");
          }}
          onSelectRelated={setRelatedFilter}
          onTotalChange={(total) => updateCount("publicadas", total)}
          relatedFilter={relatedFilter}
          service={resolvedPublicadasService}
        />
      ) : (
        <SolicitudesBoardTab
          externalFilterState={filterState}
          key="tab-tablero"
          onApplyStatusAndOpenSolicitudes={(nextStatus) => {
            filterState.patchFilters({ status: nextStatus });
            handleTabChange("solicitudes");
          }}
          onClearExternalFilters={handleClearAll}
          onNavigatePorPublicar={() => handleTabChange("por-publicar")}
          onOpenPublicadaFolio={(folio) => {
            filterState.patchFilters({ search: folio });
            handleTabChange("publicadas");
          }}
          onTotalChange={(total) => updateCount("tablero", total)}
          relatedFilter={relatedFilter}
          solicitudesService={resolvedSolicitudesService}
        />
      )}
    </UniversalPageLayout>
  );
}
