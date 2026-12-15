import { cva } from "class-variance-authority";
import { useEffect, useMemo, useRef, useState } from "react";
import { semanticDotVariants, type SemanticTone } from "./status-indicator.js";
import { cn } from "./utils.js";

/** Elemento informativo secundario bajo una tarjeta métrica. */
export interface EditorialMetricSubtitleItem {
  readonly label: string;
  readonly tone?: SemanticTone | undefined;
}

/** Segmento proporcional dentro de la barra de distribución de {@link EditorialMetricItem}. */
export interface EditorialMetricProgressSegment {
  readonly value: number;
  readonly tone: SemanticTone;
}

/** Tarjeta KPI individual renderizada dentro de {@link UniversalMetricStrip}. */
export interface EditorialMetricItem {
  readonly id: string;
  readonly label: string;
  readonly value: string | number;
  /** Valor secundario opcional alineado junto al KPI principal (p. ej. porcentaje). */
  readonly secondaryValue?: string | undefined;
  readonly subtitle?: string | undefined;
  readonly subtitleItems?: ReadonlyArray<EditorialMetricSubtitleItem> | undefined;
  readonly progressSegments?: ReadonlyArray<EditorialMetricProgressSegment> | undefined;
  readonly tone?: SemanticTone | undefined;
  readonly onClick?: (() => void) | undefined;
  readonly actionLabel?: string | undefined;
}

const PROGRESS_FILL_CLASS: Readonly<Record<SemanticTone, string>> = {
  neutral: "fill-muted-foreground/50",
  primary: "fill-primary",
  success: "fill-success",
  warning: "fill-warning",
  danger: "fill-danger",
  info: "fill-info",
};

function isVitestEnvironment(): boolean {
  if (typeof globalThis !== "object" || globalThis === null || !("process" in globalThis)) {
    return false;
  }
  const proc = (
    globalThis as { readonly process?: { readonly env?: Record<string, string | undefined> } }
  ).process;
  return Boolean(proc?.env?.["VITEST"]);
}

function parseAnimatedTarget(value: string | number): {
  readonly target: number;
  readonly suffix: string;
} | null {
  if (typeof value === "number") {
    return Number.isFinite(value) && value >= 0 ? { target: value, suffix: "" } : null;
  }
  const match = /^(\d+)(%?)$/.exec(value.trim());
  if (!match?.[1]) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) ? { target: parsed, suffix: match[2] ?? "" } : null;
}

function AnimatedMetricValue({ value }: { readonly value: string | number }) {
  const parsed = useMemo(() => parseAnimatedTarget(value), [value]);
  const [displayValue, setDisplayValue] = useState<string | number>(value);
  const previousRef = useRef<number | null>(null);

  useEffect(() => {
    if (!parsed) {
      const timer = window.setTimeout(() => {
        setDisplayValue(value);
      }, 0);
      previousRef.current = null;
      return () => window.clearTimeout(timer);
    }
    const reducedMotion =
      typeof window !== "undefined" &&
      Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches);
    // Evita bucles de requestAnimationFrame en pruebas Vitest o cuando el usuario prefiere movimiento reducido
    if (
      isVitestEnvironment() ||
      reducedMotion ||
      typeof window === "undefined" ||
      typeof window.requestAnimationFrame !== "function"
    ) {
      previousRef.current = parsed.target;
      const timer = window.setTimeout(() => {
        setDisplayValue(value);
      }, 0);
      return () => window.clearTimeout(timer);
    }

    const startValue = previousRef.current ?? 0;
    const targetValue = parsed.target;
    previousRef.current = targetValue;
    if (startValue === targetValue) {
      const timer = window.setTimeout(() => {
        setDisplayValue(value);
      }, 0);
      return () => window.clearTimeout(timer);
    }

    const durationMs = 300;
    const startTime = performance.now();
    let frameId = 0;

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = Math.round(startValue + (targetValue - startValue) * eased);
      setDisplayValue(parsed.suffix ? `${current}${parsed.suffix}` : current);
      if (progress < 1) {
        frameId = window.requestAnimationFrame(tick);
      } else {
        setDisplayValue(value);
      }
    };

    frameId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frameId);
  }, [parsed, value]);

  return <>{displayValue}</>;
}

/** Variantes de columnas para la grilla de tarjetas KPI y su esqueleto de carga. */
export const metricGridVariants = cva("grid border-b border-border py-4", {
  variants: {
    columns: {
      1: "grid-cols-1",
      2: "grid-cols-1 sm:grid-cols-2",
      3: "grid-cols-1 sm:grid-cols-3",
      4: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4",
    },
  },
  defaultVariants: {
    columns: 4,
  },
});

/** Calcula los separadores responsivos de una celda según la cantidad total de columnas métricas. */
export function resolveMetricCellClasses(columns: 1 | 2 | 3 | 4, index: number): string {
  if (columns === 1) return "py-2";
  if (columns === 2) {
    return index === 0
      ? "pb-3 sm:pb-0 sm:pr-5"
      : "border-t border-border pt-3 sm:border-t-0 sm:border-l sm:pl-5 sm:pt-0";
  }
  if (columns === 3) {
    return cn(
      index === 0
        ? "pb-3 sm:pb-0 sm:pr-5"
        : "border-t border-border pt-3 sm:border-t-0 sm:border-l sm:pl-5 sm:pt-0",
      index === 1 && "pb-3 sm:pb-0 sm:pr-5",
    );
  }
  if (index === 0) return "pb-3 sm:pb-4 sm:pr-5 lg:pb-0";
  if (index === 1) {
    return "border-t border-border py-3 sm:border-t-0 sm:border-l sm:pb-4 sm:pl-5 sm:pt-0 lg:py-0 lg:pr-5";
  }
  if (index === 2) {
    return "border-t border-border py-3 sm:pb-0 sm:pr-5 sm:pt-4 lg:border-t-0 lg:border-l lg:py-0 lg:pl-5";
  }
  return "border-t border-border pt-3 sm:border-l sm:pl-5 sm:pt-4 lg:border-t-0 lg:py-0";
}

/** Esqueleto reservado para la franja métrica mientras cargan los indicadores del módulo. */
export function MetricStripSkeleton({
  columns,
  visible,
}: {
  readonly columns: 1 | 2 | 3 | 4;
  readonly visible: boolean;
}) {
  return (
    <section
      aria-busy="true"
      aria-label="Cargando indicadores"
      className={cn(metricGridVariants({ columns }), !visible && "opacity-0")}
    >
      {Array.from({ length: columns }, (_, index) => (
        <div
          className={cn(
            "min-w-0",
            resolveMetricCellClasses(columns, index),
            visible && "animate-pulse motion-reduce:animate-none",
          )}
          key={index}
        >
          <div className="h-3.5 w-24 rounded bg-muted" />
          <div className="mt-1.5 h-7 w-14 rounded bg-muted" />
          <div className="mt-1.5 h-3 w-32 rounded bg-muted/75" />
        </div>
      ))}
    </section>
  );
}

/**
 * Franja responsiva de tarjetas KPI con animación numérica progresiva y barra opcional de distribución.
 *
 * @example
 * ```tsx
 * <UniversalMetricStrip
 *   metrics={[{ id: "total", label: "Total", value: 42 }]}
 * />
 * ```
 */
export function UniversalMetricStrip({
  metrics,
}: {
  readonly metrics: ReadonlyArray<EditorialMetricItem>;
}) {
  if (metrics.length === 0) return null;
  const columns = metrics.length <= 1 ? 1 : metrics.length === 2 ? 2 : metrics.length === 3 ? 3 : 4;

  return (
    <section aria-label="Indicadores clave" className={metricGridVariants({ columns })}>
      {metrics.map((item, index) => {
        const tone = item.tone ?? "neutral";
        const positiveSegments = (item.progressSegments ?? []).filter((seg) => seg.value > 0);
        const segmentTotal = positiveSegments.reduce((sum, seg) => sum + seg.value, 0);
        let segmentCursor = 0;
        const placedSegments =
          segmentTotal > 0
            ? positiveSegments.map((seg) => {
                const width = (seg.value / segmentTotal) * 100;
                const x = segmentCursor;
                segmentCursor += width;
                return { x, width, tone: seg.tone };
              })
            : [];

        return (
          <div
            className={cn(
              "min-w-0",
              resolveMetricCellClasses(columns, index),
              item.onClick &&
                "cursor-pointer rounded-md px-2 -mx-2 transition-all duration-200 hover:-translate-y-0.5 hover:bg-muted/35 active:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus motion-reduce:transition-none motion-reduce:hover:translate-y-0",
            )}
            key={item.id}
            onClick={item.onClick}
            onKeyDown={
              item.onClick
                ? (event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      item.onClick?.();
                    }
                  }
                : undefined
            }
            role={item.onClick ? "button" : undefined}
            tabIndex={item.onClick ? 0 : undefined}
          >
            <div className="truncate text-xs text-muted-foreground">{item.label}</div>
            <div className="mt-0.5 flex items-baseline gap-2 font-mono tracking-tight tabular-nums">
              <span className="text-2xl font-light text-foreground">
                <AnimatedMetricValue value={item.value} />
              </span>
              {item.secondaryValue ? (
                <span className="text-sm font-normal text-muted-foreground">
                  {item.secondaryValue}
                </span>
              ) : null}
            </div>
            {(item.subtitleItems && item.subtitleItems.length > 0) ||
            item.subtitle ||
            item.actionLabel ? (
              <div className="mt-0.5 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                {item.subtitleItems && item.subtitleItems.length > 0 ? (
                  <span className="inline-flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
                    {item.subtitleItems.map((sub) => (
                      <span
                        className="inline-flex items-center gap-1.5 whitespace-nowrap"
                        key={sub.label}
                      >
                        <span
                          aria-hidden="true"
                          className={semanticDotVariants({ tone: sub.tone ?? "neutral" })}
                        />
                        <span>{sub.label}</span>
                      </span>
                    ))}
                  </span>
                ) : item.subtitle ? (
                  <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                    <span aria-hidden="true" className={semanticDotVariants({ tone })} />
                    <span className="truncate">{item.subtitle}</span>
                  </span>
                ) : (
                  <span />
                )}
                {item.actionLabel ? (
                  <span className="shrink-0 font-mono text-xs font-medium text-primary underline">
                    {item.actionLabel}
                  </span>
                ) : null}
              </div>
            ) : null}
            {placedSegments.length > 0 ? (
              <svg
                aria-hidden="true"
                className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted/80"
                preserveAspectRatio="none"
                viewBox="0 0 100 4"
              >
                {placedSegments.map((seg, segIdx) => (
                  <rect
                    className={cn(
                      PROGRESS_FILL_CLASS[seg.tone],
                      "transition-all duration-500 ease-out motion-reduce:transition-none",
                    )}
                    height="4"
                    key={`${seg.tone}-${segIdx}`}
                    width={seg.width}
                    x={seg.x}
                    y="0"
                  />
                ))}
              </svg>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}
