import type {
  DashboardAnalytics,
  DashboardInboxItem,
  DashboardTodayHearing,
} from "@lobbycontrol/contracts";
import {
  Button,
  EmptyState,
  ErrorState,
  StatusIndicator,
  TableSkeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  UniversalFilterBar,
  UniversalInspectorLayout,
  UniversalMasterDetail,
  UniversalPageLayout,
  UniversalSplitLayout,
  cn,
  type EditorialMetricItem,
  type EditorialTabItem,
} from "@lobbycontrol/ui";
import { ArrowRight, ExternalLink } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useDashboard } from "../dashboard/DashboardContext";
import { useSession } from "../session/SessionContext";
import { CopyableFolio } from "../shared/CopyableFolio";
import { MateriaDetailBlock } from "../shared/MateriaDetailBlock";
import {
  formatPercentage,
  formatShortDate,
  formatShortDateTime,
  formatTimeLabel,
  resolveComplianceTone,
  resolveStatusTone,
} from "../shared/status-semantics";
import { useDelayedLoading } from "../shared/use-delayed-loading";
import { useQueryFilters } from "../shared/use-query-filters";
import { useSubjectScopeFilters } from "../shared/use-subject-scope-filters";
import { HomeAnalyticsPanel, type StatusShareItem } from "./HomeAnalyticsPanel";

type HomeTab = "operacion" | "analitica";

type AnalyticsFilterState = {
  readonly validity: string;
  readonly direction: string;
  readonly sujetoPasivo: string;
  readonly position: string;
  readonly dateFrom: string;
  readonly dateTo: string;
};

const INITIAL_ANALYTICS_FILTERS: AnalyticsFilterState = {
  validity: "",
  direction: "",
  sujetoPasivo: "",
  position: "",
  dateFrom: "",
  dateTo: "",
};

type SelectedHomeRecord =
  | { readonly kind: "request"; readonly item: DashboardInboxItem }
  | { readonly kind: "hearing"; readonly item: DashboardTodayHearing };

type PendingActionKind = "pending_response" | "suspended" | "pending_publication";

const PENDING_QUEUE_TABS: ReadonlyArray<{
  readonly id: PendingActionKind;
  readonly label: string;
  readonly emptyTitle: string;
  readonly emptyDescription: string;
  readonly linkLabel: string;
  readonly linkTarget: string;
}> = [
  {
    id: "pending_response",
    label: "Pendientes de respuesta",
    emptyTitle: "Sin pendientes de respuesta",
    emptyDescription: "No hay solicitudes en estado Ingresada para el alcance activo.",
    linkLabel: "Ver en Solicitudes",
    linkTarget: "/solicitudes?tab=solicitudes&status=Ingresada",
  },
  {
    id: "suspended",
    label: "Suspendidas",
    emptyTitle: "Sin solicitudes suspendidas",
    emptyDescription: "No hay audiencias suspendidas pendientes de reagendamiento.",
    linkLabel: "Ver en Solicitudes",
    linkTarget: "/solicitudes?tab=solicitudes&status=Suspendida",
  },
  {
    id: "pending_publication",
    label: "Pendientes de publicación",
    emptyTitle: "Sin pendientes de publicación",
    emptyDescription: "No hay audiencias anteriores pendientes de publicación.",
    linkLabel: "Ir a Por Publicar",
    linkTarget: "/solicitudes?tab=por-publicar",
  },
];

function resolvePendingKind(item: DashboardInboxItem): PendingActionKind {
  if (item.actionKind) return item.actionKind;
  return item.status?.trim().toLowerCase() === "suspendida" ? "suspended" : "pending_response";
}

function formatRemainingDeadline(daysRemaining: number, inTimePrefix = ""): string {
  if (daysRemaining < 0) return `FDP ${Math.abs(daysRemaining)}d`;
  if (daysRemaining === 0) return "Vence hoy";
  return inTimePrefix ? `${inTimePrefix} ${daysRemaining}d` : `${daysRemaining}d rest.`;
}

function resolvePendingBadge(item: DashboardInboxItem) {
  const kind = resolvePendingKind(item);
  if (kind === "pending_publication") {
    const tone =
      item.daysRemaining < 0
        ? ("danger" as const)
        : item.daysRemaining === 0
          ? ("warning" as const)
          : ("info" as const);
    return {
      stageLabel: "Por publicar",
      badgeLabel: formatRemainingDeadline(item.daysRemaining, "DDP"),
      tone,
    };
  }
  if (kind === "suspended") {
    return {
      stageLabel: "Suspendida",
      badgeLabel: "Suspendida",
      tone: "warning" as const,
    };
  }
  const tone =
    item.daysRemaining < 0
      ? ("danger" as const)
      : item.daysRemaining === 0
        ? ("warning" as const)
        : resolveComplianceTone(item.complianceStatus);
  return {
    stageLabel: "Pendiente de respuesta",
    badgeLabel: formatRemainingDeadline(item.daysRemaining),
    tone,
  };
}

function resolveGreeting(now: Date): string {
  const hour = now.getHours();
  if (hour >= 5 && hour < 12) return "Buenos días";
  if (hour >= 12 && hour < 20) return "Buenas tardes";
  return "Buenas noches";
}

function parseLocalScheduledDateTime(value: string | null | undefined): Date | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:[\sT](\d{1,2}):(\d{2}))?/.exec(value.trim());
  if (!match) return null;
  const year = Number.parseInt(match[1] ?? "0", 10);
  const month = Number.parseInt(match[2] ?? "1", 10) - 1;
  const day = Number.parseInt(match[3] ?? "1", 10);
  if (!match[4]) return null;
  const hours = Number.parseInt(match[4], 10);
  const minutes = Number.parseInt(match[5] ?? "0", 10);
  const date = new Date(year, month, day, hours, minutes, 0, 0);
  return Number.isNaN(date.getTime()) ? null : date;
}

type HearingPhaseInfo = {
  readonly phase: "live" | "soon" | "upcoming" | "done" | "scheduled";
  readonly label: string;
  readonly tone: "success" | "warning" | "info" | "neutral";
  readonly pulse: boolean;
};

function resolveTodayHearingPhase(
  scheduledAt: string | null | undefined,
  now: Date,
): HearingPhaseInfo {
  const scheduledDate = parseLocalScheduledDateTime(scheduledAt);
  if (!scheduledDate) {
    return { phase: "scheduled", label: "Programada", tone: "info", pulse: false };
  }
  const diffMinutes = (scheduledDate.getTime() - now.getTime()) / 60_000;
  if (diffMinutes >= -45 && diffMinutes <= 0) {
    return { phase: "live", label: "En curso", tone: "success", pulse: true };
  }
  if (diffMinutes > 0 && diffMinutes <= 60) {
    return {
      phase: "soon",
      label: `En ${Math.max(1, Math.ceil(diffMinutes))} min`,
      tone: "warning",
      pulse: true,
    };
  }
  if (diffMinutes > 60) {
    return { phase: "upcoming", label: "Próxima", tone: "info", pulse: false };
  }
  return { phase: "done", label: "Finalizada", tone: "neutral", pulse: false };
}

/**
 * Vista principal del escritorio con pestaña operativa en vivo (colas pendientes e itinerario del día)
 * y pestaña analítica filtrable por vigencia, cargo y rango de fechas.
 */
export function HomePage() {
  const navigate = useNavigate();
  const { session } = useSession();
  const { error, loadAnalytics, loading, reload, summary, syncFilterCatalog } = useDashboard();

  const [now, setNow] = useState<Date>(() => new Date());
  const [activeTab, setActiveTab] = useState<HomeTab>("operacion");
  const [pendingQueueTab, setPendingQueueTab] = useState<PendingActionKind>("pending_response");
  const [selectedRecord, setSelectedRecord] = useState<SelectedHomeRecord | null>(null);
  const [analytics, setAnalytics] = useState<DashboardAnalytics | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(true);
  const [analyticsError, setAnalyticsError] = useState<string | null>(null);
  const [operationOnlyCurrent, setOperationOnlyCurrent] = useState(true);
  // El switch de vigentes aplica solo cuando el administrador opera sin delegación sobre toda la cartera.
  const isAdminGlobal = session?.role === "Administrador" && !session.representation;
  const validityQuerySuffix = isAdminGlobal && operationOnlyCurrent ? "&validity=vigentes" : "";

  // Refresca el reloj local cada 30s solo en la pestaña operativa para actualizar audiencias en vivo.
  useEffect(() => {
    if (activeTab !== "operacion") return;
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, [activeTab]);

  // Limpia el registro seleccionado al cambiar de representación o el switch de vigencia.
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) setSelectedRecord(null);
    });
    return () => {
      active = false;
    };
  }, [operationOnlyCurrent, session?.representation?.rut]);

  const {
    clearAll: clearAnalyticsFilters,
    filters: analyticsFilters,
    patchFilters: patchAnalyticsFilters,
  } = useQueryFilters<AnalyticsFilterState>({
    initialFilters: INITIAL_ANALYTICS_FILTERS,
    storageKey: "home-analytics",
  });

  const analyticsFilterTokens = useSubjectScopeFilters({
    state: analyticsFilters,
    onChange: patchAnalyticsFilters,
    dateRangeLabel: "Fecha",
    inlineCatalog: analytics?.filterCatalog,
    autoLoadCatalog: false,
  });

  // En operación el administrador global inicia filtrado a vigentes salvo que desactive el switch.
  const effValidity =
    activeTab === "operacion"
      ? isAdminGlobal && operationOnlyCurrent
        ? ("current" as const)
        : ("all" as const)
      : analyticsFilters.validity === "vigentes"
        ? ("current" as const)
        : analyticsFilters.validity === "no_vigentes"
          ? ("expired" as const)
          : ("all" as const);
  const effDirection = activeTab === "operacion" ? "" : analyticsFilters.direction;
  const effSujetoPasivo = activeTab === "operacion" ? "" : analyticsFilters.sujetoPasivo;
  const effPosition = activeTab === "operacion" ? "" : analyticsFilters.position;
  const effDateFrom = activeTab === "operacion" ? "" : analyticsFilters.dateFrom;
  const effDateTo = activeTab === "operacion" ? "" : analyticsFilters.dateTo;

  const requestInput = useMemo(
    () => ({
      validity: effValidity,
      sujetoPasivo: effSujetoPasivo,
      position: effPosition,
      ...(effDirection ? { direction: effDirection } : {}),
      dateFrom: effDateFrom,
      dateTo: effDateTo,
    }),
    [effDateFrom, effDateTo, effDirection, effPosition, effSujetoPasivo, effValidity],
  );

  useEffect(() => {
    if (!summary) return;
    let cancelled = false;
    void (async () => {
      await Promise.resolve();
      if (cancelled) return;
      setAnalyticsLoading(true);
      setAnalyticsError(null);
      try {
        const data = await loadAnalytics(requestInput);
        if (!cancelled) {
          setAnalytics(data);
          if (data.filterCatalog) syncFilterCatalog(data.filterCatalog);
        }
      } catch (caught) {
        if (!cancelled) {
          setAnalytics(null);
          setAnalyticsError(
            caught instanceof Error && caught.message
              ? caught.message
              : "No fue posible cargar las métricas del escritorio.",
          );
        }
      } finally {
        if (!cancelled) setAnalyticsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadAnalytics, requestInput, session?.representation?.rut, summary, syncFilterCatalog]);

  const tabs: ReadonlyArray<EditorialTabItem<HomeTab>> = useMemo(
    () => [
      { id: "operacion", label: "Operación y Plazos" },
      { id: "analitica", label: "Analítica", count: summary?.solicitudes ?? 0 },
    ],
    [summary?.solicitudes],
  );

  const operationMetrics: ReadonlyArray<EditorialMetricItem> = useMemo(() => {
    if (!summary) return [];
    const pendingVal = analytics?.pending ?? summary.receivedRequests;
    const overduePending = analytics?.overduePending ?? 0;
    const inTimePending = analytics?.inTimePending ?? pendingVal;
    const suspendedVal = analytics?.suspended ?? 0;
    const pendingPub = analytics?.pendingPublication ?? 0;
    const overduePub = analytics?.overduePendingPublication ?? 0;
    const inTimePub = analytics?.inTimePendingPublication ?? 0;
    const todayCount = analytics?.todayHearings.length ?? summary.todayHearings;
    const nextDate = analytics?.nextFutureHearingDate;

    const todayHearingsList = analytics?.todayHearings ?? [];
    const liveHearingsCount = todayHearingsList.filter(
      (hearing) => resolveTodayHearingPhase(hearing.scheduledAt, now).phase === "live",
    ).length;
    const upcomingHearingsCount = todayHearingsList.filter((hearing) => {
      const phase = resolveTodayHearingPhase(hearing.scheduledAt, now).phase;
      return phase === "soon" || phase === "upcoming" || phase === "scheduled";
    }).length;
    const doneHearingsCount = todayHearingsList.filter(
      (hearing) => resolveTodayHearingPhase(hearing.scheduledAt, now).phase === "done",
    ).length;

    return [
      {
        id: "solicitudes-pendientes",
        label: "Pendientes de respuesta",
        value: pendingVal,
        subtitleItems: [
          {
            label: `${overduePending} vencidas FDP`,
            tone: overduePending > 0 ? "danger" : "neutral",
          },
          {
            label: `${inTimePending} en plazo`,
            tone: inTimePending > 0 ? "success" : "neutral",
          },
        ],
        progressSegments:
          overduePending + inTimePending > 0
            ? [
                { value: overduePending, tone: "danger" },
                { value: inTimePending, tone: "success" },
              ]
            : undefined,
        tone: overduePending > 0 ? "danger" : "neutral",
        onClick: () =>
          navigate(`/solicitudes?tab=solicitudes&status=Ingresada${validityQuerySuffix}`),
      },
      {
        id: "solicitudes-suspendidas",
        label: "Solicitudes Suspendidas",
        value: suspendedVal,
        subtitle: "Requieren reagendamiento",
        tone: suspendedVal > 0 ? "warning" : "neutral",
        onClick: () =>
          navigate(`/solicitudes?tab=solicitudes&status=Suspendida${validityQuerySuffix}`),
      },
      {
        id: "pendientes-publicacion",
        label: "Pendientes de Publicación",
        value: pendingPub,
        subtitleItems: [
          { label: `${overduePub} FDP`, tone: overduePub > 0 ? "danger" : "neutral" },
          { label: `${inTimePub} DDP`, tone: inTimePub > 0 ? "success" : "neutral" },
        ],
        progressSegments:
          overduePub + inTimePub > 0
            ? [
                { value: overduePub, tone: "danger" },
                { value: inTimePub, tone: "success" },
              ]
            : undefined,
        tone: overduePub > 0 ? "danger" : "info",
        onClick: () => navigate(`/solicitudes?tab=por-publicar${validityQuerySuffix}`),
      },
      {
        id: "audiencias-hoy",
        label: "Audiencias de Hoy",
        value: todayCount,
        subtitle:
          liveHearingsCount > 0
            ? `${liveHearingsCount} en curso ahora`
            : nextDate
              ? `Próxima: ${formatShortDateTime(nextDate)}`
              : "Sin próximas programadas",
        progressSegments:
          todayHearingsList.length > 0
            ? [
                { value: doneHearingsCount, tone: "success" },
                { value: liveHearingsCount + upcomingHearingsCount, tone: "primary" },
              ]
            : undefined,
        tone: liveHearingsCount > 0 || todayCount > 0 ? "success" : "neutral",
        onClick: () => navigate("/calendario"),
      },
    ];
  }, [analytics, navigate, now, summary, validityQuerySuffix]);

  const analyticsMetrics: ReadonlyArray<EditorialMetricItem> = useMemo(() => {
    if (!analytics) return [];
    const globalBase = analytics.globalTotal ?? summary?.solicitudes ?? analytics.total;
    const globalSharePct = formatPercentage(analytics.total, globalBase);
    const respondedPct = formatPercentage(analytics.responded, analytics.total);
    const pendingPct = formatPercentage(analytics.pending, analytics.total);
    const rdpPct = formatPercentage(analytics.respondedInTime, analytics.responded);
    const rfpPct = formatPercentage(analytics.respondedOverdue, analytics.responded);
    const fdpPct = formatPercentage(analytics.overduePending, analytics.pending);
    const ddpPct = formatPercentage(analytics.inTimePending, analytics.pending);
    return [
      {
        id: "total-recibidas",
        label: "Total Recibidas",
        value: analytics.total,
        subtitle: `${globalSharePct} del total global (${globalBase.toLocaleString("es-CL")})`,
        progressSegments:
          globalBase > 0
            ? [
                { value: Math.min(analytics.total, globalBase), tone: "primary" },
                { value: Math.max(0, globalBase - analytics.total), tone: "neutral" },
              ]
            : undefined,
        tone: "primary",
      },
      {
        id: "respondidas",
        label: "Respondidas",
        value: analytics.responded,
        secondaryValue: respondedPct,
        subtitleItems: [
          {
            label: `${analytics.respondedInTime} RDP (${rdpPct})`,
            tone: analytics.respondedInTime > 0 ? "success" : "neutral",
          },
          {
            label: `${analytics.respondedOverdue} RFP (${rfpPct})`,
            tone: analytics.respondedOverdue > 0 ? "warning" : "neutral",
          },
        ],
        progressSegments:
          analytics.respondedInTime + analytics.respondedOverdue > 0
            ? [
                { value: analytics.respondedInTime, tone: "success" },
                { value: analytics.respondedOverdue, tone: "warning" },
              ]
            : undefined,
        tone: "success",
      },
      {
        id: "pendientes-respuesta",
        label: "Pendientes de respuesta",
        value: analytics.pending,
        secondaryValue: pendingPct,
        subtitleItems: [
          {
            label: `${analytics.overduePending} FDP (${fdpPct})`,
            tone: analytics.overduePending > 0 ? "danger" : "neutral",
          },
          {
            label: `${analytics.inTimePending} DDP (${ddpPct})`,
            tone: analytics.inTimePending > 0 ? "success" : "neutral",
          },
        ],
        progressSegments:
          analytics.overduePending + analytics.inTimePending > 0
            ? [
                { value: analytics.overduePending, tone: "danger" },
                { value: analytics.inTimePending, tone: "success" },
              ]
            : undefined,
        tone: analytics.overduePending > 0 ? "danger" : "info",
      },
      {
        id: "critico-fdp",
        label: "Crítico FDP",
        value: analytics.overdueCritical,
        subtitleItems: [
          {
            label: `${analytics.overduePending} pendientes`,
            tone: analytics.overduePending > 0 ? "danger" : "neutral",
          },
          {
            label: `${analytics.respondedOverdue} fuera plazo`,
            tone: analytics.respondedOverdue > 0 ? "warning" : "neutral",
          },
        ],
        progressSegments:
          analytics.overduePending + analytics.respondedOverdue > 0
            ? [
                { value: analytics.overduePending, tone: "danger" },
                { value: analytics.respondedOverdue, tone: "warning" },
              ]
            : undefined,
        tone: analytics.overdueCritical > 0 ? "danger" : "neutral",
        actionLabel: "Ver FDP →",
        onClick: () => navigate("/solicitudes?tab=solicitudes&compliance=fuera%20de%20plazo"),
      },
    ];
  }, [analytics, navigate, summary?.solicitudes]);

  const statusShares: ReadonlyArray<StatusShareItem> = useMemo(() => {
    if (!analytics) return [];
    const respondedEntries = [
      { status: "Aceptada", count: analytics.accepted },
      { status: "Rechazada", count: analytics.rejected },
      { status: "Suspendida", count: analytics.suspended },
      { status: "Cancelada", count: analytics.cancelled },
      { status: "Encomendada", count: analytics.delegated },
    ];
    const respondedBase = respondedEntries.reduce((sum, entry) => sum + entry.count, 0);
    const acceptedBase = analytics.accepted;

    return [
      ...respondedEntries.map((entry) => ({
        status: entry.status,
        count: entry.count,
        percentage: formatPercentage(entry.count, respondedBase),
      })),
      {
        status: "Publicada",
        count: analytics.published,
        percentage: formatPercentage(analytics.published, acceptedBase),
        tone: "success",
      },
      {
        status: "Pendiente publicación",
        count: analytics.pendingPublication,
        percentage: formatPercentage(analytics.pendingPublication, acceptedBase),
        tone: "warning",
      },
    ];
  }, [analytics]);

  const dashboardReady =
    !loading && !error && !analyticsError && summary !== null && analytics !== null;
  const isWaitingForDashboard = !error && !analyticsError && !dashboardReady;
  const showDelayedLoading = useDelayedLoading(
    loading || analyticsLoading || isWaitingForDashboard,
    140,
  );

  return (
    <UniversalPageLayout
      activeTab={activeTab}
      headerAccessory={
        <div className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
          <span className="font-sans font-medium text-foreground">
            {resolveGreeting(now)}
            {session?.displayName ? `, ${session.displayName}` : ""}
          </span>
          {session?.role ? <span>· {session.role}</span> : null}
        </div>
      }
      loading={showDelayedLoading}
      metrics={
        dashboardReady
          ? activeTab === "operacion"
            ? operationMetrics
            : analyticsMetrics
          : undefined
      }
      metricsLoading={isWaitingForDashboard}
      onTabChange={(nextTab) => {
        if (nextTab === "operacion") setNow(new Date());
        setActiveTab(nextTab);
      }}
      tabs={tabs}
      title="Escritorio"
    >
      {error || analyticsError ? (
        <ErrorState
          action={
            <Button onClick={() => void reload()} size="sm" variant="secondary">
              Reintentar
            </Button>
          }
          description={error?.message ?? analyticsError ?? "No fue posible cargar el escritorio."}
          title="Resumen no disponible"
        />
      ) : !dashboardReady ? (
        <TableSkeleton visible={showDelayedLoading} />
      ) : activeTab === "operacion" ? (
        <UniversalMasterDetail
          inspector={
            <UniversalInspectorLayout
              ariaLabel={selectedRecord?.item.folio ?? "Detalle de registro"}
              footer={
                selectedRecord ? (
                  <Button
                    onClick={() => {
                      const folioParam = encodeURIComponent(selectedRecord.item.folio ?? "");
                      const isPendingPub =
                        selectedRecord.kind === "request" &&
                        resolvePendingKind(selectedRecord.item) === "pending_publication";
                      const target =
                        selectedRecord.kind === "request"
                          ? isPendingPub
                            ? `/solicitudes?tab=por-publicar&folio=${folioParam}`
                            : `/solicitudes?tab=solicitudes&folio=${folioParam}`
                          : `/calendario?tab=dia`;
                      setSelectedRecord(null);
                      navigate(target);
                    }}
                    size="sm"
                    variant="secondary"
                  >
                    <ExternalLink aria-hidden="true" className="mr-1.5 size-3.5" />
                    {selectedRecord.kind === "request"
                      ? resolvePendingKind(selectedRecord.item) === "pending_publication"
                        ? "Ir a Por Publicar"
                        : "Ver en Solicitudes"
                      : "Ir a Agenda"}
                  </Button>
                ) : undefined
              }
              headerActions={
                selectedRecord?.item.folio ? (
                  <CopyableFolio folio={selectedRecord.item.folio} iconOnly />
                ) : undefined
              }
              headerBadge={
                selectedRecord ? (
                  <StatusIndicator
                    label={
                      selectedRecord.kind === "request"
                        ? resolvePendingBadge(selectedRecord.item).stageLabel
                        : (selectedRecord.item.status ?? "Registro")
                    }
                    tone={
                      selectedRecord.kind === "request"
                        ? resolvePendingBadge(selectedRecord.item).tone
                        : resolveStatusTone(selectedRecord.item.status)
                    }
                  />
                ) : undefined
              }
              onOpenChange={(nextOpen) => {
                if (!nextOpen) setSelectedRecord(null);
              }}
              open={selectedRecord !== null}
              scrollableBody={false}
              subtitle={
                selectedRecord?.kind === "request"
                  ? resolvePendingKind(selectedRecord.item) === "pending_publication"
                    ? `Agendada: ${formatShortDate(selectedRecord.item.scheduledDate ?? selectedRecord.item.entryDate)} · Límite pub.: ${formatShortDate(selectedRecord.item.publicationDeadline)}`
                    : `Ingreso: ${formatShortDate(selectedRecord.item.entryDate)} · Límite: ${formatShortDate(selectedRecord.item.responseDeadline)}`
                  : selectedRecord?.kind === "hearing"
                    ? `Audiencia programada: ${formatShortDate(selectedRecord.item.scheduledAt)} · ${formatTimeLabel(selectedRecord.item.scheduledAt)}`
                    : undefined
              }
              title={selectedRecord?.item.folio ?? "Detalle de registro"}
            >
              {selectedRecord ? (
                <div className="flex min-h-0 flex-1 flex-col gap-3">
                  <div className="grid shrink-0 grid-cols-1 gap-3 border-b border-border pb-3">
                    <div>
                      <div className="font-mono text-xs uppercase text-muted-foreground">
                        Sujeto Pasivo
                      </div>
                      <div className="mt-0.5 font-semibold text-foreground">
                        {selectedRecord.item.sujetoPasivo ?? "—"}
                      </div>
                      <div className="text-muted-foreground">
                        {selectedRecord.item.position ?? "Cargo no informado"}
                      </div>
                    </div>
                    <div>
                      <div className="font-mono text-xs uppercase text-muted-foreground">
                        Sujeto Activo / Representado
                      </div>
                      <div className="mt-0.5 font-semibold text-foreground">
                        {selectedRecord.item.sujetoActivo ?? "—"}
                        {selectedRecord.item.sujetoActivoRut
                          ? ` (${selectedRecord.item.sujetoActivoRut})`
                          : ""}
                      </div>
                      <div className="text-muted-foreground">
                        {selectedRecord.item.represented ?? "A nombre propio"}
                      </div>
                    </div>
                  </div>
                  <MateriaDetailBlock
                    detalleMateria={selectedRecord.item.detalleMateria}
                    fillHeight
                    materia={selectedRecord.item.materia}
                  />
                </div>
              ) : null}
            </UniversalInspectorLayout>
          }
        >
          <div
            className={cn(
              "space-y-6",
              analyticsLoading
                ? "opacity-65 transition-opacity duration-150 motion-reduce:transition-none"
                : "lc-view-enter",
            )}
          >
            <UniversalSplitLayout
              left={(() => {
                const activeQueueConfig =
                  PENDING_QUEUE_TABS.find((tab) => tab.id === pendingQueueTab) ??
                  PENDING_QUEUE_TABS[0]!;
                return (
                  <section aria-labelledby="inbox-heading">
                    <Tabs
                      onValueChange={(nextValue) =>
                        setPendingQueueTab(nextValue as PendingActionKind)
                      }
                      value={pendingQueueTab}
                    >
                      <div className="space-y-2.5 border-b border-border pb-3">
                        <div className="flex items-center justify-between gap-2">
                          <h2
                            className="text-xs font-bold uppercase tracking-wider text-muted-foreground"
                            id="inbox-heading"
                          >
                            Gestión pendiente
                          </h2>
                          <button
                            className="inline-flex items-center gap-1 font-mono text-xs text-primary underline hover:text-primary-hover"
                            onClick={() =>
                              navigate(`${activeQueueConfig.linkTarget}${validityQuerySuffix}`)
                            }
                            type="button"
                          >
                            <span>{activeQueueConfig.linkLabel}</span>
                            <ArrowRight aria-hidden="true" className="size-3" />
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <TabsList aria-label="Categorías de gestión pendiente" variant="subtle">
                            {PENDING_QUEUE_TABS.map((tabOption) => (
                              <TabsTrigger key={tabOption.id} value={tabOption.id} variant="subtle">
                                {tabOption.label}
                              </TabsTrigger>
                            ))}
                          </TabsList>

                          {isAdminGlobal ? (
                            <button
                              aria-checked={operationOnlyCurrent}
                              className="inline-flex items-center gap-2 rounded-md px-1.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                              onClick={() => setOperationOnlyCurrent((prev) => !prev)}
                              role="switch"
                              type="button"
                            >
                              <span
                                aria-hidden="true"
                                className={cn(
                                  "inline-flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors",
                                  operationOnlyCurrent ? "bg-primary" : "bg-muted-foreground/35",
                                )}
                              >
                                <span
                                  className={cn(
                                    "size-3 rounded-full bg-surface shadow-xs transition-transform",
                                    operationOnlyCurrent ? "translate-x-3" : "translate-x-0",
                                  )}
                                />
                              </span>
                              <span>Solo vigentes</span>
                            </button>
                          ) : null}
                        </div>
                      </div>

                      {PENDING_QUEUE_TABS.map((tabOption) => {
                        const tabItems = !analytics
                          ? []
                          : tabOption.id === "suspended"
                            ? (analytics.suspendedInbox ?? [])
                            : tabOption.id === "pending_publication"
                              ? (analytics.pendingPublicationInbox ?? [])
                              : analytics.inbox;
                        const isActiveTab = pendingQueueTab === tabOption.id;

                        return (
                          <TabsContent
                            className="pt-1"
                            forceMount
                            hidden={!isActiveTab}
                            key={tabOption.id}
                            value={tabOption.id}
                          >
                            {/* El contenido inactivo se omite mientras forceMount mantiene registrado el panel en Radix Tabs. */}
                            {!isActiveTab ? null : tabItems.length === 0 ? (
                              <EmptyState
                                description={tabOption.emptyDescription}
                                title={tabOption.emptyTitle}
                              />
                            ) : (
                              <ul className="max-h-[min(28rem,calc(100vh-22.5rem))] divide-y divide-border overflow-y-auto pr-2">
                                {tabItems.map((item) => {
                                  const badge = resolvePendingBadge(item);
                                  const referenceDate =
                                    resolvePendingKind(item) === "pending_publication"
                                      ? (item.scheduledDate ?? item.entryDate)
                                      : item.entryDate;

                                  return (
                                    <li
                                      className="lc-stagger-item -mx-2 flex flex-wrap items-center justify-between gap-3 rounded-r-md border-l-2 border-l-transparent px-2 py-3.5 text-xs transition-all duration-150 hover:border-l-primary hover:bg-muted/45"
                                      key={item.id}
                                    >
                                      <div className="min-w-0 flex-1 space-y-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <CopyableFolio folio={item.folio} />
                                          <StatusIndicator
                                            label={badge.badgeLabel}
                                            tone={badge.tone}
                                          />
                                          <span className="truncate font-medium text-foreground">
                                            {item.position ? `${item.position} — ` : ""}
                                            {item.sujetoPasivo ?? "—"}
                                          </span>
                                        </div>
                                        <div className="truncate text-muted-foreground">
                                          {item.sujetoActivo ?? "Solicitante no informado"}
                                          {item.represented ? ` (${item.represented})` : ""}
                                        </div>
                                        {item.detalleMateria?.trim() || item.materia?.trim() ? (
                                          <div className="truncate text-muted-foreground/85">
                                            {item.detalleMateria?.trim() || item.materia?.trim()}
                                          </div>
                                        ) : null}
                                      </div>
                                      <div className="flex shrink-0 items-center gap-2.5 font-mono text-xs">
                                        <span className="text-muted-foreground">
                                          {formatShortDate(referenceDate)}
                                        </span>
                                        <button
                                          className="rounded-md px-2 py-1 font-medium text-primary transition-colors hover:bg-primary/10 hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                                          onClick={() =>
                                            setSelectedRecord({ kind: "request", item })
                                          }
                                          type="button"
                                        >
                                          Ficha
                                        </button>
                                      </div>
                                    </li>
                                  );
                                })}
                              </ul>
                            )}
                          </TabsContent>
                        );
                      })}
                    </Tabs>
                  </section>
                );
              })()}
              ratio="7-5"
              right={
                <section aria-labelledby="today-agenda-heading" className="space-y-4">
                  <div className="flex items-center justify-between border-b border-border pb-2.5">
                    <h2
                      className="text-xs font-bold uppercase tracking-wider text-muted-foreground"
                      id="today-agenda-heading"
                    >
                      Agenda de Hoy
                    </h2>
                    <button
                      className="inline-flex items-center gap-1 font-mono text-xs text-primary underline hover:text-primary-hover"
                      onClick={() => navigate("/calendario?tab=dia")}
                      type="button"
                    >
                      <span>Ir a Agenda</span>
                      <ArrowRight aria-hidden="true" className="size-3" />
                    </button>
                  </div>

                  {!analytics || analytics.todayHearings.length === 0 ? (
                    <EmptyState
                      description={
                        analytics?.nextFutureHearingDate
                          ? `Próxima audiencia programada: ${formatShortDateTime(analytics.nextFutureHearingDate)}.`
                          : "No hay audiencias agendadas para hoy."
                      }
                      title="Sin audiencias hoy"
                    />
                  ) : (
                    <ul className="max-h-96 divide-y divide-border overflow-y-auto pr-2">
                      {analytics.todayHearings.map((item) => {
                        const phaseInfo = resolveTodayHearingPhase(item.scheduledAt, now);
                        const isHighlight =
                          phaseInfo.phase === "live" || phaseInfo.phase === "soon";
                        return (
                          <li
                            className={cn(
                              "lc-stagger-item -mx-2 flex items-start justify-between gap-3 rounded-r-md border-l-2 px-2 py-3.5 text-xs transition-all duration-150 hover:border-l-primary hover:bg-muted/45",
                              isHighlight
                                ? "border-l-primary bg-primary/5"
                                : phaseInfo.phase === "done"
                                  ? "border-l-transparent opacity-70 hover:opacity-100"
                                  : "border-l-transparent",
                            )}
                            key={item.id}
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-2 font-mono">
                                <span className="font-bold text-primary">
                                  {formatTimeLabel(item.scheduledAt)}
                                </span>
                                <span className="text-muted-foreground">·</span>
                                <CopyableFolio className="font-semibold" folio={item.folio} />
                                <StatusIndicator
                                  label={phaseInfo.label}
                                  pulse={phaseInfo.pulse}
                                  tone={phaseInfo.tone}
                                />
                              </div>
                              <div className="truncate font-medium text-foreground">
                                {item.sujetoPasivo ?? "—"}
                              </div>
                              <div className="truncate text-muted-foreground">
                                {item.sujetoActivo ?? "—"}
                                {item.represented ? ` (${item.represented})` : ""}
                              </div>
                            </div>
                            <button
                              className="shrink-0 rounded-md px-2 py-1 font-mono text-xs font-medium text-primary transition-colors hover:bg-primary/10 hover:text-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                              onClick={() => setSelectedRecord({ kind: "hearing", item })}
                              type="button"
                            >
                              Abrir
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              }
            />
          </div>
        </UniversalMasterDetail>
      ) : (
        <div className="space-y-4">
          <UniversalFilterBar
            countLabel="solicitudes analizadas"
            onClearAll={clearAnalyticsFilters}
            tokens={analyticsFilterTokens}
            totalCount={analytics?.total ?? null}
          />

          {analyticsLoading && !analytics ? (
            <TableSkeleton visible={showDelayedLoading} />
          ) : !analytics ? (
            <EmptyState
              description="No fue posible calcular las series analíticas para este alcance."
              title="Sin datos analíticos"
            />
          ) : (
            <HomeAnalyticsPanel
              analytics={analytics}
              analyticsLoading={analyticsLoading}
              statusShares={statusShares}
            />
          )}
        </div>
      )}
    </UniversalPageLayout>
  );
}
