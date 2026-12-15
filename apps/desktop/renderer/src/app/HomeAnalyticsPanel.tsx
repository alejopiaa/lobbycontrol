import type { DashboardAnalytics } from "@lobbycontrol/contracts";
import {
  AccessibleAreaComparisonChart,
  AccessibleBarChart,
  AccessibleDonutChart,
  AccessibleGroupedBarChart,
  StatusIndicator,
  UniversalSplitLayout,
  cn,
  type DonutChartDatum,
  type SemanticTone,
} from "@lobbycontrol/ui";
import { Award, BarChart3, ChevronLeft, ChevronRight, PieChart, TrendingUp } from "lucide-react";
import { useMemo, useState } from "react";
import { resolveStatusTone } from "../shared/status-semantics";

const MONTH_ABBR = [
  "Ene",
  "Feb",
  "Mar",
  "Abr",
  "May",
  "Jun",
  "Jul",
  "Ago",
  "Sep",
  "Oct",
  "Nov",
  "Dic",
] as const;

const STATUS_DONUT_META: Readonly<
  Record<string, { readonly label: string; readonly fillVar: string }>
> = {
  Ingresada: { label: "Ingresadas", fillVar: "var(--info)" },
  Aceptada: { label: "Aceptadas", fillVar: "var(--focus)" },
  Rechazada: { label: "Rechazadas", fillVar: "var(--danger)" },
  Suspendida: { label: "Suspendidas", fillVar: "var(--chart-1)" },
  Cancelada: { label: "Canceladas", fillVar: "var(--muted-foreground)" },
  Encomendada: { label: "Encomendadas", fillVar: "var(--warning)" },
};

function formatShortMonthYear(yearMonth: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(yearMonth.trim());
  if (!match) return yearMonth;
  const monthIdx = Number.parseInt(match[2] ?? "", 10) - 1;
  const label = MONTH_ABBR[monthIdx] ?? match[2] ?? "";
  return `${label}-${(match[1] ?? "").slice(-2)}`;
}

/** Elemento resumido de participación porcentual por estado de tramitación. */
export interface StatusShareItem {
  readonly status: string;
  readonly count: number;
  readonly percentage: string;
  readonly tone?: SemanticTone | undefined;
}

interface ChartPeriodNavigatorProps {
  readonly label: string;
  readonly onPrevious: () => void;
  readonly onNext: () => void;
  readonly canPrevious: boolean;
  readonly canNext: boolean;
  readonly prevLabel: string;
  readonly nextLabel: string;
}

function ChartPeriodNavigator({
  canNext,
  canPrevious,
  label,
  nextLabel,
  onNext,
  onPrevious,
  prevLabel,
}: ChartPeriodNavigatorProps) {
  return (
    <div className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/40 px-1.5 py-0.5 font-mono text-xs text-foreground">
      <button
        aria-label={prevLabel}
        className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        disabled={!canPrevious}
        onClick={onPrevious}
        type="button"
      >
        <ChevronLeft aria-hidden="true" className="size-3.5" />
      </button>
      <span className="min-w-20 text-center text-xs font-semibold">{label}</span>
      <button
        aria-label={nextLabel}
        className="rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        disabled={!canNext}
        onClick={onNext}
        type="button"
      >
        <ChevronRight aria-hidden="true" className="size-3.5" />
      </button>
    </div>
  );
}

interface HomeAnalyticsPanelProps {
  readonly analytics: DashboardAnalytics;
  readonly analyticsLoading: boolean;
  readonly statusShares: ReadonlyArray<StatusShareItem>;
}

/**
 * Grilla de 4 gráficos ejecutivos para la pestaña Analítica del Dashboard
 * (dona por estado, evolución mensual año contra año, cumplimiento apilado RDP/RFP/FDP y Top 5).
 */
export function HomeAnalyticsPanel({
  analytics,
  analyticsLoading,
  statusShares,
}: HomeAnalyticsPanelProps) {
  const [yearOverride, setYearOverride] = useState<number | null>(null);
  const [complianceOffset, setComplianceOffset] = useState(0);

  const donutData: DonutChartDatum[] = useMemo(
    () =>
      analytics.statusBreakdown
        .filter((item) => item.status !== "Publicada")
        .map((item) => {
          const meta = STATUS_DONUT_META[item.status] ?? {
            label: item.status,
            fillVar: "var(--chart-2)",
          };
          return {
            label: meta.label,
            value: item.count,
            fillVar: meta.fillVar,
          };
        }),
    [analytics.statusBreakdown],
  );

  const monthlyVolumeMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const point of analytics.monthlyEvolution ?? []) {
      map.set(point.month, point.solicitudes);
    }
    return map;
  }, [analytics.monthlyEvolution]);

  const availableYears = useMemo(() => {
    const years = new Set<number>();
    for (const point of analytics.monthlyEvolution ?? []) {
      const yr = Number.parseInt(point.month.slice(0, 4), 10);
      if (Number.isSafeInteger(yr)) years.add(yr);
    }
    if (years.size === 0) {
      for (const point of analytics.yearlyEvolution) {
        const yr = Number.parseInt(point.year.slice(0, 4), 10);
        if (Number.isSafeInteger(yr)) years.add(yr);
      }
    }
    if (years.size === 0) {
      years.add(new Date().getFullYear());
    }
    return [...years].sort((a, b) => a - b);
  }, [analytics.monthlyEvolution, analytics.yearlyEvolution]);

  const latestYear = availableYears.at(-1) ?? new Date().getFullYear();
  const selectedYear =
    yearOverride !== null && availableYears.includes(yearOverride) ? yearOverride : latestYear;
  const selectedYearIdx = availableYears.indexOf(selectedYear);

  const comparisonData = useMemo(
    () =>
      MONTH_ABBR.map((label, idx) => {
        const mm = String(idx + 1).padStart(2, "0");
        return {
          month: label,
          current: monthlyVolumeMap.get(`${selectedYear}-${mm}`) ?? 0,
          previous: monthlyVolumeMap.get(`${selectedYear - 1}-${mm}`) ?? 0,
        };
      }),
    [monthlyVolumeMap, selectedYear],
  );

  const maxComplianceOffset = Math.max(0, analytics.monthlyCompliance.length - 12);
  const clampedOffset = Math.min(complianceOffset, maxComplianceOffset);

  const complianceWindow = useMemo(() => {
    const total = analytics.monthlyCompliance.length;
    const end = Math.max(0, total - clampedOffset);
    const start = Math.max(0, end - 12);
    return analytics.monthlyCompliance.slice(start, end);
  }, [analytics.monthlyCompliance, clampedOffset]);

  const complianceChartData = useMemo(
    () =>
      complianceWindow.map((point) => ({
        month: formatShortMonthYear(point.month),
        inTime: point.inTime,
        respondedOverdue: point.respondedOverdue ?? point.overdue,
        pendingOverdue: point.pendingOverdue ?? 0,
      })),
    [complianceWindow],
  );

  const complianceRangeLabel = useMemo(() => {
    const first = complianceWindow[0];
    const last = complianceWindow.at(-1);
    if (!first || !last) return "Sin período";
    const firstText = formatShortMonthYear(first.month);
    const lastText = formatShortMonthYear(last.month);
    return firstText === lastText ? firstText : `${firstText} - ${lastText}`;
  }, [complianceWindow]);

  return (
    <div
      className={cn(
        "space-y-4",
        analyticsLoading
          ? "opacity-65 transition-opacity duration-150 motion-reduce:transition-none"
          : "lc-view-enter",
      )}
    >
      <section
        aria-label="Desglose de estados"
        className="grid grid-cols-2 divide-x divide-border border-b border-border py-2 sm:grid-cols-4 lg:grid-cols-7"
      >
        {statusShares.map((entry) => (
          <div className="px-3 py-1 first:pl-0" key={entry.status}>
            <StatusIndicator
              label={entry.status}
              tone={entry.tone ?? resolveStatusTone(entry.status)}
            />
            <div className="mt-1 flex items-baseline gap-1.5 font-mono">
              <span className="text-sm font-bold text-foreground">{entry.count}</span>
              <span className="text-xs text-muted-foreground">{entry.percentage}</span>
            </div>
          </div>
        ))}
      </section>

      <UniversalSplitLayout
        left={
          <AccessibleDonutChart
            centerLabel="Total"
            centerValue={analytics.total.toLocaleString("es-CL")}
            data={donutData}
            headerIcon={<PieChart className="size-3.5" />}
            summary="Proporción acumulada por estado de tramitación."
            title="Distribución por Estado"
          />
        }
        ratio="6-6"
        right={
          <AccessibleAreaComparisonChart
            categoryKey="month"
            data={comparisonData}
            headerAction={
              <ChartPeriodNavigator
                canNext={selectedYearIdx >= 0 && selectedYearIdx < availableYears.length - 1}
                canPrevious={selectedYearIdx > 0}
                label={`${selectedYear} vs ${selectedYear - 1}`}
                nextLabel="Año siguiente"
                onNext={() => {
                  const next = availableYears[selectedYearIdx + 1];
                  if (next !== undefined) setYearOverride(next);
                }}
                onPrevious={() => {
                  const prev = availableYears[selectedYearIdx - 1];
                  if (prev !== undefined) setYearOverride(prev);
                }}
                prevLabel="Año anterior"
              />
            }
            headerIcon={<TrendingUp className="size-3.5" />}
            series={[
              { key: "current", label: `Año ${selectedYear}`, strokeVar: "var(--chart-1)" },
              {
                key: "previous",
                label: `Año ${selectedYear - 1}`,
                strokeVar: "var(--chart-2)",
              },
            ]}
            summary="Comparativa mensual año contra año (Ene–Dic)."
            title="Evolución Interanual"
          />
        }
      />

      <UniversalSplitLayout
        left={
          <AccessibleGroupedBarChart
            barSize={18}
            categoryKey="month"
            data={complianceChartData}
            headerAction={
              <ChartPeriodNavigator
                canNext={clampedOffset > 0}
                canPrevious={clampedOffset < maxComplianceOffset}
                label={complianceRangeLabel}
                nextLabel="Período siguiente"
                onNext={() => setComplianceOffset(Math.max(0, clampedOffset - 6))}
                onPrevious={() =>
                  setComplianceOffset(Math.min(maxComplianceOffset, clampedOffset + 6))
                }
                prevLabel="Período anterior"
              />
            }
            headerIcon={<BarChart3 className="size-3.5" />}
            series={[
              { key: "inTime", label: "En Plazo (RDP)", fillVar: "var(--focus)" },
              {
                key: "respondedOverdue",
                label: "Fuera de Plazo (RFP)",
                fillVar: "var(--warning)",
              },
              {
                key: "pendingOverdue",
                label: "Vencidas sin Responder (FDP)",
                fillVar: "var(--danger)",
              },
            ]}
            stacked
            summary="Cumplimiento mensual de plazos legales (RDP, RFP y FDP)."
            title="Cumplimiento de Plazos (Mensual)"
            xAxisAngle={-35}
          />
        }
        ratio="6-6"
        right={
          <AccessibleBarChart
            barSize={16}
            data={analytics.topSujetosPasivos.map((item) => ({
              label: item.name,
              value: item.count,
            }))}
            fillVar="var(--chart-1)"
            headerIcon={<Award className="size-3.5" />}
            maxLabelLength={26}
            orientation="horizontal"
            summary="Autoridades con mayor volumen de solicitudes en el alcance."
            title="Top 5 Sujetos Pasivos"
          />
        }
      />
    </div>
  );
}
