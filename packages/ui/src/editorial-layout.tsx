import { cva } from "class-variance-authority";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import type { DateRange, Matcher } from "react-day-picker";
import { Calendar } from "./calendar.js";
import { ComboboxList, type ComboboxOption } from "./command.js";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "./overlays.js";
import {
  RadixSelect,
  RadixSelectContent,
  RadixSelectItem,
  RadixSelectTrigger,
  RadixSelectValue,
} from "./select.js";
import { semanticDotVariants, type SemanticTone } from "./status-indicator.js";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs.js";
import { cn } from "./utils.js";

// ============================================================================
// 1. UNIVERSAL PAGE LAYOUT & METRIC STRIP
// ============================================================================

/** Descriptor de pestaña para la barra de navegación superior de {@link UniversalPageLayout}. */
export interface EditorialTabItem<T extends string = string> {
  /** Identificador estable de la pestaña. */
  readonly id: T;
  /** Texto visible del disparador. */
  readonly label: string;
  /** Contador opcional mostrado junto a la etiqueta. */
  readonly count?: number | string | undefined;
}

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
      setDisplayValue(value);
      previousRef.current = null;
      return;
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
      setDisplayValue(value);
      return;
    }

    const startValue = previousRef.current ?? 0;
    const targetValue = parsed.target;
    previousRef.current = targetValue;
    if (startValue === targetValue) {
      setDisplayValue(value);
      return;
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

const metricGridVariants = cva("grid border-b border-border py-4", {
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

function resolveMetricCellClasses(columns: 1 | 2 | 3 | 4, index: number): string {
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

/**
 * Franja responsiva de tarjetas KPI con animación numérica progresiva y barra opcional de distribución.
 *
 * @example
 * ```tsx
 * <UniversalMetricStrip
 *   items={[{ id: "total", label: "Total", value: 42 }]}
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
                "cursor-pointer rounded-md px-2 -mx-2 transition-all duration-200 hover:-translate-y-0.5 hover:bg-muted/35 active:translate-y-0 motion-reduce:transition-none motion-reduce:hover:translate-y-0",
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
            <div className="mt-0.5 font-mono text-2xl font-light tracking-tight tabular-nums text-foreground">
              <AnimatedMetricValue value={item.value} />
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

/** Propiedades de diseño del marco de página estándar {@link UniversalPageLayout}. */
export interface UniversalPageLayoutProps<TTab extends string = string> {
  readonly title: string;
  readonly tabs?: ReadonlyArray<EditorialTabItem<TTab>> | undefined;
  readonly activeTab?: TTab | undefined;
  readonly onTabChange?: ((tabId: TTab) => void) | undefined;
  readonly headerAccessory?: ReactNode | undefined;
  readonly metrics?: ReadonlyArray<EditorialMetricItem> | undefined;
  readonly metricsLoading?: boolean | undefined;
  readonly metricSkeletonCount?: number | undefined;
  readonly loading?: boolean | undefined;
  readonly filterBar?: ReactNode | undefined;
  readonly contextBanner?: ReactNode | undefined;
  readonly children: ReactNode;
}

function MetricStripSkeleton({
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
 * Esqueleto animado de carga con geometría tabular para estados pendientes de {@link UniversalPageLayout}.
 *
 * @example
 * ```tsx
 * <TableSkeleton rows={6} />
 * ```
 */
export function TableSkeleton({
  rows = 6,
  visible = true,
}: {
  readonly rows?: number | undefined;
  readonly visible?: boolean | undefined;
}) {
  if (!visible) {
    return <div aria-busy="true" className="min-h-64" />;
  }

  return (
    <div
      aria-busy="true"
      aria-label="Cargando registros"
      className="min-h-64 divide-y divide-border rounded-lg border border-border/70 bg-surface"
    >
      <div className="flex items-center gap-4 border-b border-border bg-muted/30 px-4 py-2.5">
        <div className="h-3 w-20 animate-pulse rounded bg-muted motion-reduce:animate-none" />
        <div className="h-3 w-36 animate-pulse rounded bg-muted motion-reduce:animate-none" />
        <div className="h-3 w-28 animate-pulse rounded bg-muted motion-reduce:animate-none" />
        <div className="ml-auto h-3 w-16 animate-pulse rounded bg-muted motion-reduce:animate-none" />
      </div>
      {Array.from({ length: rows }, (_, idx) => (
        <div
          className="flex items-center gap-4 px-4 py-3 animate-pulse motion-reduce:animate-none"
          key={idx}
        >
          <div className="h-3.5 w-20 rounded bg-muted" />
          <div className="h-3.5 flex-1 rounded bg-muted/80" />
          <div className="h-3.5 w-24 rounded bg-muted/70" />
          <div className="h-3.5 w-14 rounded bg-muted/60" />
        </div>
      ))}
    </div>
  );
}

/**
 * Plantilla de página principal con cabecera, acciones, pestañas, franja de filtros y cuerpo con estado de carga.
 *
 * @example
 * ```tsx
 * <UniversalPageLayout
 *   filters={<div />}
 *   subtitle="Listado general"
 *   title="Registros"
 * >
 *   <div />
 * </UniversalPageLayout>
 * ```
 */
export function UniversalPageLayout<TTab extends string = string>({
  activeTab,
  children,
  contextBanner,
  filterBar,
  headerAccessory,
  loading = false,
  metricSkeletonCount = 4,
  metrics,
  metricsLoading = false,
  onTabChange,
  tabs,
  title,
}: UniversalPageLayoutProps<TTab>) {
  const hasTabs = Boolean(tabs && tabs.length > 0 && activeTab !== undefined && onTabChange);
  const clampedSkeletonCols = (
    metricSkeletonCount <= 1 ? 1 : metricSkeletonCount <= 2 ? 2 : metricSkeletonCount <= 3 ? 3 : 4
  ) as 1 | 2 | 3 | 4;

  const pageBody = (
    <>
      {contextBanner ? (
        <div className="border-b border-border bg-muted/40 px-3 py-2 text-xs">{contextBanner}</div>
      ) : null}

      {metrics && metrics.length > 0 ? (
        <UniversalMetricStrip metrics={metrics} />
      ) : metricsLoading ? (
        <MetricStripSkeleton columns={clampedSkeletonCols} visible={loading} />
      ) : null}
      {filterBar}
      <div className="flex-1 pt-4">{children}</div>
    </>
  );

  const headerContent = (
    <header className="relative flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2 border-b border-border pb-4">
      {loading ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 overflow-hidden bg-primary/15"
        >
          <div className="lc-progress-indicator h-full w-1/2 rounded-full bg-primary" />
        </div>
      ) : null}
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
        <h1 className="text-base font-black tracking-tight text-foreground">{title}</h1>
        {hasTabs && tabs ? (
          <TabsList aria-label={`Secciones de ${title}`} variant="editorial">
            {tabs.map((tab) => (
              <TabsTrigger key={tab.id} value={tab.id} variant="editorial">
                <span>{tab.label}</span>
                {tab.count !== undefined ? (
                  <span className="font-mono text-xs text-muted-foreground">({tab.count})</span>
                ) : null}
              </TabsTrigger>
            ))}
          </TabsList>
        ) : null}
      </div>
      {headerAccessory ? (
        <div className="flex flex-wrap items-center gap-3 text-xs">{headerAccessory}</div>
      ) : null}
    </header>
  );

  return (
    <div className="flex w-full min-w-0 flex-col bg-background px-5 py-5 text-foreground sm:px-6 lg:px-8 lg:py-6">
      <div className="mx-auto flex w-full min-w-0 max-w-screen-2xl flex-col">
        {hasTabs && tabs && activeTab !== undefined && onTabChange ? (
          <Tabs onValueChange={(nextValue) => onTabChange(nextValue as TTab)} value={activeTab}>
            {headerContent}
            {/* forceMount preserva accesibilidad de paneles Radix, mientras solo la pestaña activa monta el cuerpo real */}
            {tabs.map((tab) => (
              <TabsContent forceMount hidden={tab.id !== activeTab} key={tab.id} value={tab.id}>
                {tab.id === activeTab ? pageBody : null}
              </TabsContent>
            ))}
          </Tabs>
        ) : (
          <>
            {headerContent}
            {pageBody}
          </>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// 2. UNIVERSAL FILTER BAR (1-LINE TOKENS: SELECT + COMBOBOX + DATE + TEXT)
// ============================================================================

const filterTokenVariants = cva(
  "inline-flex h-6 items-center gap-1 rounded-sm px-2 text-xs leading-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-40",
  {
    variants: {
      active: {
        false: "border border-dashed border-border text-muted-foreground hover:text-foreground",
        true: "border border-solid border-foreground bg-surface font-medium text-foreground",
      },
    },
    defaultVariants: {
      active: false,
    },
  },
);

/** Opción individual para filtros de tipo `select` o `combobox` en {@link UniversalFilterBar}. */
export interface FilterTokenSelectOption {
  readonly value: string;
  readonly label: string;
  readonly hint?: string | undefined;
  readonly keywords?: string | undefined;
}

/** Definición declarativa de un control de filtro soportado por {@link UniversalFilterBar}. */
export interface FilterTokenDef {
  readonly id: string;
  readonly label: string;
  readonly activeLabel?: string | false | undefined;
  readonly kind: "select" | "combobox" | "text" | "date" | "custom";
  readonly value: string;
  readonly displayValue?: string | undefined;
  readonly placeholder?: string | undefined;
  readonly options?: ReadonlyArray<FilterTokenSelectOption> | undefined;
  readonly dateFrom?: string | undefined;
  readonly dateTo?: string | undefined;
  readonly minDate?: string | undefined;
  readonly maxDate?: string | undefined;
  readonly onDateRangeChange?: ((from: string, to: string) => void) | undefined;
  readonly customContent?: ReactNode | undefined;
  readonly disabled?: boolean | undefined;
  readonly loading?: boolean | undefined;
  readonly onChange: (nextValue: string) => void;
  readonly onClear?: (() => void) | undefined;
}

function isoFromDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatIsoDisplay(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  return match ? `${match[3]}-${match[2]}-${match[1]}` : iso;
}

function parseIsoDate(iso?: string): Date | undefined {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return undefined;
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return undefined;
  return new Date(y, m - 1, d);
}

function isFilterTokenActive(token: FilterTokenDef): boolean {
  const isRangeDate = token.kind === "date" && Boolean(token.onDateRangeChange);
  return isRangeDate ? Boolean(token.dateFrom || token.dateTo) : token.value.trim().length > 0;
}

function getFilterTokenActiveText(token: FilterTokenDef): string {
  const isRangeDate = token.kind === "date" && Boolean(token.onDateRangeChange);
  return (
    token.displayValue ??
    (isRangeDate
      ? `${token.dateFrom || "..."} → ${token.dateTo || "..."}`
      : (token.options?.find((opt) => opt.value === token.value)?.label ?? token.value))
  );
}

function getFilterTokenChipText(token: FilterTokenDef): string {
  const activeText = getFilterTokenActiveText(token);
  if (token.activeLabel === false) return activeText;
  const prefix =
    typeof token.activeLabel === "string" && token.activeLabel.trim().length > 0
      ? token.activeLabel.trim()
      : token.label;
  return `${prefix}: ${activeText}`;
}

function FilterTokenEditor({
  onClose,
  showHeader = true,
  token,
}: {
  readonly token: FilterTokenDef;
  readonly onClose?: (() => void) | undefined;
  readonly showHeader?: boolean | undefined;
}) {
  const [dateError, setDateError] = useState<string | null>(null);
  const isActive = isFilterTokenActive(token);
  const selectedRange: DateRange | undefined =
    token.dateFrom || token.dateTo
      ? {
          from: parseIsoDate(token.dateFrom),
          to: parseIsoDate(token.dateTo),
        }
      : undefined;

  const minDateObj = parseIsoDate(token.minDate);
  const maxDateObj = parseIsoDate(token.maxDate);
  const selectedDateObj = parseIsoDate(token.value);
  const calendarDefaultMonth = selectedDateObj ?? minDateObj ?? maxDateObj;
  const disabledMatchers: Matcher[] = [];
  if (minDateObj) disabledMatchers.push({ before: minDateObj });
  if (maxDateObj) disabledMatchers.push({ after: maxDateObj });

  const applyDateValue = (nextValue: string, closeOnValid: boolean) => {
    if (nextValue && token.minDate && nextValue < token.minDate) {
      setDateError(`La fecha debe ser igual o posterior al ${formatIsoDisplay(token.minDate)}.`);
      return;
    }
    if (nextValue && token.maxDate && nextValue > token.maxDate) {
      setDateError(`La fecha debe ser igual o anterior al ${formatIsoDisplay(token.maxDate)}.`);
      return;
    }
    setDateError(null);
    token.onChange(nextValue);
    if (closeOnValid) onClose?.();
  };

  return (
    <div className="space-y-2.5 text-xs">
      {showHeader ? (
        <div className="flex items-center justify-between font-semibold text-foreground">
          <span>Filtrar por {token.label}</span>
          {isActive && token.onClear ? (
            <button
              className="font-mono text-xs text-muted-foreground underline hover:text-foreground"
              onClick={() => {
                setDateError(null);
                token.onClear?.();
                onClose?.();
              }}
              type="button"
            >
              Limpiar
            </button>
          ) : null}
        </div>
      ) : null}

      {token.kind === "select" && token.options ? (
        <RadixSelect
          onValueChange={(nextValue) => {
            token.onChange(nextValue === "__all__" ? "" : nextValue);
            onClose?.();
          }}
          value={token.value === "" ? "__all__" : token.value}
        >
          <RadixSelectTrigger aria-label={token.label}>
            <RadixSelectValue placeholder={token.placeholder ?? "Seleccionar..."} />
          </RadixSelectTrigger>
          <RadixSelectContent>
            <RadixSelectItem value="__all__">Todos</RadixSelectItem>
            {token.options.map((opt) => (
              <RadixSelectItem key={opt.value} value={opt.value}>
                {opt.label}
              </RadixSelectItem>
            ))}
          </RadixSelectContent>
        </RadixSelect>
      ) : null}

      {token.kind === "combobox" && token.options ? (
        <div className="w-72 max-w-full overflow-hidden rounded-md border border-border">
          <ComboboxList
            allOptionLabel="Todos"
            autoFocus
            loading={token.loading}
            onSelectValue={(nextValue) => {
              token.onChange(nextValue);
              onClose?.();
            }}
            options={token.options as readonly ComboboxOption[]}
            searchPlaceholder={`Buscar ${token.label.toLowerCase()}...`}
            value={token.value}
          />
        </div>
      ) : null}

      {token.kind === "text" ? (
        <input
          autoFocus
          className="h-8 w-full rounded-md border border-input bg-surface px-2.5 text-xs text-foreground outline-none focus:border-focus focus:ring-2 focus:ring-focus/30"
          onChange={(event) => token.onChange(event.target.value)}
          placeholder={token.placeholder ?? `Escribir ${token.label.toLowerCase()}...`}
          type="text"
          value={token.value}
        />
      ) : null}

      {token.kind === "date" && token.onDateRangeChange ? (
        <Calendar
          mode="range"
          onSelect={(range) => {
            const nextFrom = range?.from ? isoFromDate(range.from) : "";
            const nextTo = range?.to ? isoFromDate(range.to) : "";
            token.onDateRangeChange?.(nextFrom, nextTo);
          }}
          selected={selectedRange}
        />
      ) : null}

      {token.kind === "date" && !token.onDateRangeChange ? (
        <div className="space-y-2">
          <input
            aria-label={/^fecha\b/i.test(token.label) ? token.label : `Fecha ${token.label}`}
            className="h-8 w-full rounded-md border border-input bg-surface px-2.5 font-mono text-xs text-foreground outline-none focus:border-focus focus:ring-2 focus:ring-focus/30"
            max={token.maxDate || undefined}
            min={token.minDate || undefined}
            onChange={(event) => applyDateValue(event.target.value, false)}
            type="date"
            value={token.value}
          />
          {dateError ? (
            <p
              className="rounded border border-danger/40 bg-danger-soft px-2 py-1 text-xs text-danger-strong"
              role="alert"
            >
              {dateError}
            </p>
          ) : null}
          <Calendar
            {...(calendarDefaultMonth ? { defaultMonth: calendarDefaultMonth } : {})}
            {...(disabledMatchers.length > 0 ? { disabled: disabledMatchers } : {})}
            mode="single"
            onSelect={(day) => applyDateValue(day ? isoFromDate(day) : "", true)}
            selected={selectedDateObj}
          />
        </div>
      ) : null}

      {token.kind === "custom" ? token.customContent : null}
    </div>
  );
}

function FilterTokenControl({ token }: { readonly token: FilterTokenDef }) {
  const [open, setOpen] = useState(false);
  const [editorResetKey, setEditorResetKey] = useState(0);
  const isActive = isFilterTokenActive(token);
  const activeText = getFilterTokenActiveText(token);
  const fullLabel = `${token.label}: ${activeText}`;
  const chipText = getFilterTokenChipText(token);

  return (
    <div
      className={cn(
        "inline-flex h-6 max-w-full items-center",
        isActive && "rounded-sm border border-solid border-foreground bg-surface text-foreground",
      )}
    >
      <Popover
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setEditorResetKey((key) => key + 1);
          setOpen(nextOpen);
        }}
        open={open}
      >
        <PopoverTrigger asChild>
          <button
            aria-label={isActive ? fullLabel : undefined}
            className={
              isActive
                ? cn(
                    "inline-flex h-full items-center py-0 pl-2 text-xs font-medium leading-none text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-40",
                    token.onClear ? "pr-1" : "pr-2",
                  )
                : filterTokenVariants({ active: false })
            }
            disabled={token.disabled}
            title={isActive ? fullLabel : undefined}
            type="button"
          >
            <span className={isActive ? "max-w-44 truncate" : undefined}>
              {isActive ? chipText : `+ ${token.label}`}
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-auto min-w-72 p-3">
          <FilterTokenEditor key={editorResetKey} onClose={() => setOpen(false)} token={token} />
        </PopoverContent>
      </Popover>

      {isActive && token.onClear ? (
        <button
          aria-label={`Quitar filtro ${token.label}`}
          className="inline-flex h-full w-5 shrink-0 items-center justify-center rounded-r-sm pr-0.5 text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          onClick={token.onClear}
          type="button"
        >
          <X aria-hidden="true" className="size-3" />
        </button>
      ) : null}
    </div>
  );
}

function OverflowTokensControl({
  hiddenTokens,
}: {
  readonly hiddenTokens: ReadonlyArray<FilterTokenDef>;
}) {
  const [open, setOpen] = useState(false);
  const [expandedTokenId, setExpandedTokenId] = useState<string | null>(null);
  const activeHiddenCount = hiddenTokens.filter(isFilterTokenActive).length;
  const label =
    activeHiddenCount > 0
      ? `+${hiddenTokens.length} filtros (${activeHiddenCount})`
      : `+${hiddenTokens.length} filtros`;

  return (
    <Popover
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (!nextOpen) {
          setExpandedTokenId(null);
        } else if (hiddenTokens.length === 1 && hiddenTokens[0]) {
          setExpandedTokenId(hiddenTokens[0].id);
        }
      }}
      open={open}
    >
      <PopoverTrigger asChild>
        <button
          aria-label={`Mostrar ${hiddenTokens.length} filtros adicionales`}
          className={filterTokenVariants({ active: activeHiddenCount > 0 })}
          type="button"
        >
          <span>{label}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-2 p-3">
        <div className="text-xs font-semibold text-foreground">Más filtros</div>
        <div className="space-y-1.5">
          {hiddenTokens.map((token) => {
            const isActive = isFilterTokenActive(token);
            const activeText = getFilterTokenActiveText(token);
            const fullLabel = `${token.label}: ${activeText}`;
            const chipText = getFilterTokenChipText(token);
            const isExpanded = expandedTokenId === token.id;

            return (
              <div className="rounded-md border border-border/80 bg-surface" key={token.id}>
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                  <button
                    aria-expanded={isExpanded}
                    aria-label={isActive ? fullLabel : undefined}
                    className="min-w-0 flex-1 truncate text-left text-xs font-medium text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                    onClick={() =>
                      setExpandedTokenId((current) => (current === token.id ? null : token.id))
                    }
                    title={isActive ? fullLabel : token.label}
                    type="button"
                  >
                    {isActive ? chipText : `+ ${token.label}`}
                  </button>
                  {isActive && token.onClear ? (
                    <button
                      aria-label={`Quitar filtro ${token.label}`}
                      className="inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground"
                      onClick={token.onClear}
                      type="button"
                    >
                      <X aria-hidden="true" className="size-3" />
                    </button>
                  ) : null}
                </div>
                {isExpanded ? (
                  <div className="border-t border-border/70 p-2.5">
                    <FilterTokenEditor
                      onClose={() => setExpandedTokenId(null)}
                      showHeader={false}
                      token={token}
                    />
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Propiedades de configuración para la barra responsiva de filtros {@link UniversalFilterBar}. */
export interface UniversalFilterBarProps {
  /** Valor actual de la búsqueda libre principal. */
  readonly searchValue?: string | undefined;
  /** Placeholder del campo de búsqueda principal. */
  readonly searchPlaceholder?: string | undefined;
  /** Lista opcional de sugerencias rápidas mostradas bajo el buscador. */
  readonly searchSuggestions?: readonly string[] | undefined;
  /** Callback de cambio de la búsqueda principal. */
  readonly onSearchChange?: ((value: string) => void) | undefined;
  /** Lista ordenada de tokens de filtro mostrados o movidos al popover de desborde. */
  readonly tokens: ReadonlyArray<FilterTokenDef>;
  /** Fila secundaria opcional renderizada bajo los tokens. */
  readonly secondaryRow?: ReactNode | undefined;
  /** Cantidad total filtrada mostrada junto al descriptor. */
  readonly totalCount: number | null | undefined;
  /** Sustantivo plural/singular mostrado junto a `totalCount`. */
  readonly countLabel?: string | undefined;
  /** Indica si existen filtros activos para resaltar el botón de limpieza. */
  readonly hasActiveFilters?: boolean | undefined;
  /** Acción para limpiar la búsqueda y todos los filtros activos. */
  readonly onClearAll?: (() => void) | undefined;
  /** Manejador opcional de exportación a Excel. */
  readonly onExportExcel?: (() => void) | undefined;
  /** Manejador opcional de exportación a PDF. */
  readonly onExportPdf?: (() => void) | undefined;
  /** Deshabilita los botones de exportación cuando no hay resultados o hay un proceso activo. */
  readonly exportDisabled?: boolean | undefined;
  /** Controles adicionales alineados en la zona de acciones. */
  readonly extraActions?: ReactNode | undefined;
}

/**
 * Barra de filtros adaptable en hasta dos filas con medición automática de desborde hacia un popover `Más`.
 *
 * @example
 * ```tsx
 * <UniversalFilterBar
 *   onSearchChange={setSearch}
 *   searchValue={search}
 *   tokens={[]}
 *   totalCount={0}
 * />
 * ```
 */
export function UniversalFilterBar({
  countLabel = "registros",
  exportDisabled = false,
  extraActions,
  hasActiveFilters = false,
  onClearAll,
  onExportExcel,
  onExportPdf,
  onSearchChange,
  searchPlaceholder = "Buscar...",
  searchSuggestions,
  searchValue = "",
  secondaryRow,
  tokens,
  totalCount,
}: UniversalFilterBarProps) {
  const suggestionsId = useId();
  const measureRef = useRef<HTMLDivElement | null>(null);
  const overflowMeasureRef = useRef<HTMLSpanElement | null>(null);
  const [visibleCount, setVisibleCount] = useState<number>(tokens.length);
  const isMultiRowBar = tokens.length > 3;

  const tokensLayoutKey = useMemo(
    () =>
      tokens
        .map(
          (token) =>
            `${token.id}:${token.label}:${isFilterTokenActive(token) ? getFilterTokenChipText(token) : ""}:${Boolean(token.onClear)}`,
        )
        .join("|"),
    [tokens],
  );

  const computeVisibleCount = useCallback(() => {
    const container = measureRef.current;
    if (!container || tokens.length <= 3) {
      setVisibleCount((prev) => (prev === tokens.length ? prev : tokens.length));
      return;
    }

    const containerWidth = container.clientWidth;
    if (containerWidth <= 0) {
      setVisibleCount((prev) => (prev === tokens.length ? prev : tokens.length));
      return;
    }

    const children = Array.from(container.children).slice(0, tokens.length) as HTMLElement[];
    const rows: Array<{ top: number; indices: number[] }> = [];
    for (let index = 0; index < children.length; index += 1) {
      const child = children[index];
      if (!child) continue;
      const top = child.offsetTop;
      const lastRow = rows[rows.length - 1];
      if (!lastRow || Math.abs(top - lastRow.top) > 4) {
        rows.push({ top, indices: [index] });
      } else {
        lastRow.indices.push(index);
      }
    }

    if (rows.length <= 2) {
      setVisibleCount((prev) => (prev === tokens.length ? prev : tokens.length));
      return;
    }

    const row2 = rows[1]?.indices ?? [];
    const overflowReserve = (overflowMeasureRef.current?.offsetWidth ?? 96) + 6;
    let nextVisible = rows[0]?.indices.length ?? 0;

    for (let pos = row2.length - 1; pos >= 0; pos -= 1) {
      const tokenIndex = row2[pos];
      if (tokenIndex === undefined) continue;
      const element = children[tokenIndex];
      if (!element) continue;
      if (element.offsetLeft + element.offsetWidth + overflowReserve <= containerWidth) {
        nextVisible = tokenIndex + 1;
        break;
      }
    }

    setVisibleCount((prev) => (prev === nextVisible ? prev : nextVisible));
  }, [tokens.length]);

  // Sincroniza el corte visible antes del pintado cuando cambia el ancho o la lista de tokens
  useLayoutEffect(() => {
    computeVisibleCount();
    const container = measureRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      computeVisibleCount();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [computeVisibleCount, tokensLayoutKey]);

  const clampedVisibleCount = Math.min(visibleCount, tokens.length);
  const visibleTokens = tokens.slice(0, clampedVisibleCount);
  const hiddenTokens = tokens.slice(clampedVisibleCount);
  const hasAnyActiveFilter =
    hasActiveFilters || searchValue.trim().length > 0 || tokens.some(isFilterTokenActive);

  return (
    <section aria-label="Filtros y acciones" className="border-b border-border py-3 text-xs">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between sm:gap-x-3 sm:gap-y-2 lg:flex-nowrap">
        {onSearchChange ? (
          <label className="order-1 inline-flex max-w-full shrink-0 items-center gap-2 border-b border-foreground pb-1 font-mono">
            <Search aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
            <input
              aria-label={searchPlaceholder}
              className="w-44 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground sm:w-52 lg:w-56"
              list={searchSuggestions && searchSuggestions.length > 0 ? suggestionsId : undefined}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder={searchPlaceholder}
              type="search"
              value={searchValue}
            />
            {searchSuggestions && searchSuggestions.length > 0 ? (
              <datalist id={suggestionsId}>
                {searchSuggestions.map((item) => (
                  <option key={item} value={item} />
                ))}
              </datalist>
            ) : null}
          </label>
        ) : null}

        {tokens.length > 0 ? (
          <div
            className={cn(
              "relative order-2 flex w-full min-w-0 flex-wrap content-start items-center gap-x-1.5 gap-y-1.5 sm:order-3 lg:order-2 lg:w-auto lg:flex-1",
              isMultiRowBar ? "h-[54px] overflow-hidden" : "min-h-6",
            )}
          >
            {visibleTokens.map((token) => (
              <FilterTokenControl key={token.id} token={token} />
            ))}
            {hiddenTokens.length > 0 ? <OverflowTokensControl hiddenTokens={hiddenTokens} /> : null}

            {/* Clon invisible utilizado para medir qué chips caben en el límite vertical de dos filas */}
            {isMultiRowBar ? (
              <div
                aria-hidden="true"
                className="pointer-events-none invisible absolute inset-x-0 top-0 flex flex-wrap content-start items-center gap-x-1.5 gap-y-1.5"
                ref={measureRef}
              >
                {tokens.map((token) => {
                  const active = isFilterTokenActive(token);
                  return (
                    <span
                      className={cn(
                        filterTokenVariants({ active }),
                        active && token.onClear ? "pr-6" : undefined,
                      )}
                      key={token.id}
                    >
                      <span className={active ? "max-w-44 truncate" : undefined}>
                        {active ? getFilterTokenChipText(token) : `+ ${token.label}`}
                      </span>
                    </span>
                  );
                })}
                <span className={filterTokenVariants({ active: true })} ref={overflowMeasureRef}>
                  +{tokens.length} filtros ({tokens.length})
                </span>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="order-3 flex shrink-0 flex-wrap items-center justify-end gap-x-3 gap-y-1.5 pt-0.5 font-mono text-xs sm:order-2 sm:ml-auto sm:flex-nowrap lg:order-3">
          <span className="whitespace-nowrap text-muted-foreground tabular-nums">
            <strong className="text-foreground">
              {totalCount === null || totalCount === undefined ? "—" : totalCount}
            </strong>{" "}
            {countLabel}
          </span>
          {extraActions}
          {onClearAll || onExportExcel || onExportPdf ? (
            <div className="inline-flex shrink-0 items-center gap-3 whitespace-nowrap border-l border-border pl-3">
              {onClearAll ? (
                <button
                  className="inline-flex items-center gap-1 whitespace-nowrap text-muted-foreground underline hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
                  disabled={!hasAnyActiveFilter}
                  onClick={onClearAll}
                  type="button"
                >
                  <RotateCcw aria-hidden="true" className="size-3 shrink-0" />
                  <span>Limpiar filtros</span>
                </button>
              ) : null}
              {onExportExcel ? (
                <button
                  aria-label="Exportar Excel"
                  className="inline-flex items-center gap-1 whitespace-nowrap underline hover:text-primary disabled:pointer-events-none disabled:opacity-40"
                  disabled={exportDisabled}
                  onClick={onExportExcel}
                  type="button"
                >
                  <FileSpreadsheet aria-hidden="true" className="size-3.5 shrink-0" />
                  <span>Excel</span>
                </button>
              ) : null}
              {onExportPdf ? (
                <button
                  aria-label="Exportar PDF"
                  className="inline-flex items-center gap-1 whitespace-nowrap underline hover:text-primary disabled:pointer-events-none disabled:opacity-40"
                  disabled={exportDisabled}
                  onClick={onExportPdf}
                  type="button"
                >
                  <Download aria-hidden="true" className="size-3.5 shrink-0" />
                  <span>PDF</span>
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {secondaryRow ? (
        <div className="mt-2 border-t border-border/60 pt-2">{secondaryRow}</div>
      ) : null}
    </section>
  );
}

// Re-export CalendarIcon helper for downstream views if needed
export { CalendarIcon };

// ============================================================================
// 3. UNIVERSAL SPLIT & MODAL LAYOUTS
// ============================================================================

const splitLeftVariants = cva("col-span-12 min-w-0", {
  variants: {
    ratio: {
      "7-5": "lg:col-span-7",
      "6-6": "lg:col-span-6",
      "8-4": "lg:col-span-8",
    },
  },
  defaultVariants: { ratio: "7-5" },
});

const splitRightVariants = cva("col-span-12 min-w-0 lg:border-l lg:border-border lg:pl-6", {
  variants: {
    ratio: {
      "7-5": "lg:col-span-5",
      "6-6": "lg:col-span-6",
      "8-4": "lg:col-span-4",
    },
  },
  defaultVariants: { ratio: "7-5" },
});

/**
 * Contenedor dividido en columna principal (3/5) y columna secundaria sticky (2/5) para formularios o detalle.
 *
 * @example
 * ```tsx
 * <UniversalSplitLayout main={<div />} side={<div />} />
 * ```
 */
export function UniversalSplitLayout({
  left,
  ratio = "7-5",
  right,
}: {
  readonly left: ReactNode;
  readonly right: ReactNode;
  readonly ratio?: "7-5" | "6-6" | "8-4" | undefined;
}) {
  return (
    <div className="grid grid-cols-12 gap-8 pt-4">
      <div className={splitLeftVariants({ ratio })}>{left}</div>
      <div className={splitRightVariants({ ratio })}>{right}</div>
    </div>
  );
}

/** Propiedades de configuración para el diálogo modal estándar {@link UniversalModalLayout}. */
export interface UniversalModalLayoutProps {
  /** Controla la visibilidad del diálogo. */
  readonly open: boolean;
  /** Callback invocado al abrir o cerrar el diálogo. */
  readonly onOpenChange: (open: boolean) => void;
  /** Título mostrado en la cabecera del diálogo. */
  readonly title: string;
  /** Subtítulo descriptivo opcional bajo el título. */
  readonly subtitle?: string | undefined;
  /** Insignia opcional alineada junto al título. */
  readonly headerBadge?: ReactNode | undefined;
  /** Pie opcional con botones de acción alineados. */
  readonly footer?: ReactNode | undefined;
  /** Ancho máximo del modal (`md`, `lg`, `xl`). */
  readonly size?: "md" | "lg" | "xl" | undefined;
  /** Referencia opcional al elemento que recuperará el foco al cerrar el diálogo. */
  readonly returnFocusRef?: RefObject<HTMLElement | null> | undefined;
  /** Contenido principal desplazable del modal. */
  readonly children: ReactNode;
}

const modalSizeVariants = cva("max-h-[85vh] overflow-y-auto", {
  variants: {
    size: {
      md: "max-w-lg",
      lg: "max-w-2xl",
      xl: "max-w-4xl",
    },
  },
  defaultVariants: { size: "lg" },
});

/**
 * Diálogo modal accesible con restauración explícita de foco al cerrar.
 *
 * @example
 * ```tsx
 * <UniversalModalLayout open={open} onOpenChange={setOpen} title="Confirmación">
 *   <p>Contenido del diálogo</p>
 * </UniversalModalLayout>
 * ```
 */
export function UniversalModalLayout({
  children,
  footer,
  headerBadge,
  onOpenChange,
  open,
  returnFocusRef,
  size = "lg",
  subtitle,
  title,
}: UniversalModalLayoutProps) {
  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      <DialogContent
        className={modalSizeVariants({ size })}
        onCloseAutoFocus={
          returnFocusRef
            ? (event) => {
                event.preventDefault();
                returnFocusRef.current?.focus();
              }
            : undefined
        }
      >
        <DialogHeader className="border-b border-border pb-3 pr-8">
          <div className="flex flex-wrap items-center gap-2">
            <DialogTitle className="font-mono text-base font-black tracking-tight">
              {title}
            </DialogTitle>
            {headerBadge}
          </div>
          {subtitle ? <DialogDescription>{subtitle}</DialogDescription> : null}
        </DialogHeader>
        <div className="space-y-4 py-1 text-xs">{children}</div>
        {footer ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
            {footer}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

// ============================================================================
// 5. UNIVERSAL MASTER-DETAIL & SIDE INSPECTOR LAYOUT
// ============================================================================

/** Propiedades de configuración para el esquema maestro-detalle {@link UniversalMasterDetail}. */
export interface UniversalMasterDetailProps {
  /** Panel inspector lateral renderizado junto al contenido principal. */
  readonly inspector: ReactNode;
  /** Listado o contenido maestro que conserva el ancho restante. */
  readonly children: ReactNode;
  /** Clases CSS adicionales para el contenedor flexible. */
  readonly className?: string | undefined;
}

/**
 * Disposición maestro-detalle que muestra listado e inspector lado a lado en escritorio o apilados en pantalla angosta.
 *
 * @example
 * ```tsx
 * <UniversalMasterDetail inspector={selected ? <div /> : null}>
 *   <div />
 * </UniversalMasterDetail>
 * ```
 */
export function UniversalMasterDetail({
  children,
  className,
  inspector,
}: UniversalMasterDetailProps) {
  return (
    <div className={cn("flex flex-col gap-5 lg:flex-row lg:items-start", className)}>
      <div className="min-w-0 flex-1">{children}</div>
      {inspector}
    </div>
  );
}

/** Propiedades de configuración para el panel inspector lateral {@link UniversalInspectorLayout}. */
export interface UniversalInspectorLayoutProps {
  /** Indica si el inspector debe permanecer abierto. */
  readonly open: boolean;
  /** Callback invocado al solicitar apertura o cierre del inspector. */
  readonly onOpenChange: (open: boolean) => void;
  /** Título visible de la cabecera del inspector. */
  readonly title: string;
  /** Subtítulo técnico opcional bajo el título. */
  readonly subtitle?: string | undefined;
  /** Insignia opcional junto al título. */
  readonly headerBadge?: ReactNode | undefined;
  /** Botones rápidos ubicados junto al control de cierre. */
  readonly headerActions?: ReactNode | undefined;
  /** Bloque adicional opcional bajo la cabecera. */
  readonly headerExtra?: ReactNode | undefined;
  /** Etiqueta accesible para el elemento `<aside>`. */
  readonly ariaLabel?: string | undefined;
  /** Pie fijo opcional en la parte inferior del inspector. */
  readonly footer?: ReactNode | undefined;
  /** Navega al registro anterior cuando se muestra en contexto de lista. */
  readonly onPrevious?: (() => void) | undefined;
  /** Navega al registro siguiente cuando se muestra en contexto de lista. */
  readonly onNext?: (() => void) | undefined;
  /** Habilita el botón de navegación al elemento anterior. */
  readonly hasPrevious?: boolean | undefined;
  /** Habilita el botón de navegación al elemento siguiente. */
  readonly hasNext?: boolean | undefined;
  /** Indicador textual de posición actual dentro de la lista. */
  readonly positionLabel?: string | undefined;
  /** Referencia opcional al elemento que recuperará el foco al cerrar. */
  readonly returnFocusRef?: RefObject<HTMLElement | null> | undefined;
  /** Controla si el cuerpo central incorpora desplazamiento vertical automático. */
  readonly scrollableBody?: boolean | undefined;
  /** Clases CSS adicionales para el contenedor `<aside>`. */
  readonly className?: string | undefined;
  /** Contenido principal del inspector. */
  readonly children: ReactNode;
}

/**
 * Panel lateral derecho animado con navegación entre registros, cierre por Escape y desmontaje diferido.
 *
 * @example
 * ```tsx
 * <UniversalInspectorLayout onOpenChange={setOpen} open={open} title="Detalle">
 *   <p>Información</p>
 * </UniversalInspectorLayout>
 * ```
 */
export function UniversalInspectorLayout({
  ariaLabel,
  children,
  className,
  footer,
  hasNext,
  hasPrevious,
  headerActions,
  headerBadge,
  headerExtra,
  onNext,
  onOpenChange,
  onPrevious,
  open,
  positionLabel,
  returnFocusRef,
  scrollableBody = true,
  subtitle,
  title,
}: UniversalInspectorLayoutProps) {
  const [rendered, setRendered] = useState(open);
  const asideRef = useRef<HTMLElement | null>(null);

  // Mantiene montado el nodo durante la animación de salida antes de retirarlo del DOM
  if (open && !rendered) {
    setRendered(true);
  }

  useEffect(() => {
    if (open || !rendered) return;
    const node = asideRef.current;
    const animName = node ? window.getComputedStyle(node).animationName : "";
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    if (!node || reducedMotion || !animName || animName === "none") {
      setRendered(false);
      return;
    }
    const finish = () => setRendered(false);
    node.addEventListener("animationend", finish, { once: true });
    const fallback = window.setTimeout(finish, 220);
    return () => {
      node.removeEventListener("animationend", finish);
      window.clearTimeout(fallback);
    };
  }, [open, rendered]);

  const handleClose = useCallback(() => {
    onOpenChange(false);
    window.setTimeout(() => {
      returnFocusRef?.current?.focus();
    }, 0);
  }, [onOpenChange, returnFocusRef]);

  // Cierra el inspector con Escape salvo que un portal o diálogo hijo ya haya consumido la tecla
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      handleClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleClose, open]);

  if (!rendered) return null;

  const showStepNav = Boolean(onPrevious || onNext);

  return (
    <aside
      aria-hidden={!open || undefined}
      aria-label={ariaLabel ?? title}
      className={cn(
        "lc-inspector-panel flex h-[min(43rem,calc(100vh-12.5rem))] w-full shrink-0 flex-col overflow-hidden rounded-none border border-border bg-surface lg:sticky lg:top-4 lg:w-[26rem]",
        className,
      )}
      data-state={open ? "open" : "closed"}
      ref={asideRef}
    >
      <header className="flex shrink-0 items-start justify-between gap-2 border-b border-border bg-muted/35 px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate font-mono text-sm font-black tracking-tight text-foreground">
              {title}
            </h2>
            {headerBadge}
            {headerActions}
          </div>
          {subtitle ? (
            <p className="mt-0.5 truncate text-xs text-muted-foreground">{subtitle}</p>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {showStepNav ? (
            <div className="mr-1 inline-flex items-center gap-1">
              {positionLabel ? (
                <span className="px-1 font-mono text-xs text-muted-foreground">
                  {positionLabel}
                </span>
              ) : null}
              <button
                aria-label="Registro anterior"
                className="rounded border border-border bg-surface p-1 text-foreground transition-colors hover:bg-muted/60 disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                disabled={!hasPrevious}
                onClick={onPrevious}
                title="Anterior"
                type="button"
              >
                <ChevronLeft aria-hidden="true" className="size-3.5" />
              </button>
              <button
                aria-label="Siguiente registro"
                className="rounded border border-border bg-surface p-1 text-foreground transition-colors hover:bg-muted/60 disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                disabled={!hasNext}
                onClick={onNext}
                title="Siguiente"
                type="button"
              >
                <ChevronRight aria-hidden="true" className="size-3.5" />
              </button>
            </div>
          ) : null}
          <button
            aria-label="Cerrar panel"
            className="rounded border border-border bg-surface p-1 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            onClick={handleClose}
            title="Ocultar panel"
            type="button"
          >
            <X aria-hidden="true" className="size-3.5" />
          </button>
        </div>
      </header>

      {headerExtra ? (
        <div className="shrink-0 border-b border-border bg-background/60 px-3 py-2.5">
          {headerExtra}
        </div>
      ) : null}

      <div
        className={
          scrollableBody
            ? "min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-xs"
            : "flex min-h-0 flex-1 flex-col gap-3 overflow-hidden p-4 text-xs"
        }
      >
        {children}
      </div>

      {footer ? (
        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/20 px-4 py-3">
          {footer}
        </footer>
      ) : null}
    </aside>
  );
}
