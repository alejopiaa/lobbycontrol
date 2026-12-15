import type { ReactNode } from "react";
import {
  MetricStripSkeleton,
  UniversalMetricStrip,
  type EditorialMetricItem,
} from "./metric-strip.js";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs.js";
import { cn } from "./utils.js";

/** Descriptor de pestaña para la barra de navegación superior de {@link UniversalPageLayout}. */
export interface EditorialTabItem<T extends string = string> {
  /** Identificador estable de la pestaña. */
  readonly id: T;
  /** Texto visible del disparador. */
  readonly label: string;
  /** Contador opcional mostrado junto a la etiqueta. */
  readonly count?: number | string | undefined;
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
  /** Ajusta la página al alto disponible del contenedor en escritorio para delegar el scroll a los paneles internos. */
  readonly fillViewport?: boolean | undefined;
  readonly children: ReactNode;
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
  fillViewport = false,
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
        <div className="shrink-0 border-b border-border bg-muted/40 px-3 py-2 text-xs">
          {contextBanner}
        </div>
      ) : null}

      {metrics && metrics.length > 0 ? (
        <UniversalMetricStrip metrics={metrics} />
      ) : metricsLoading ? (
        <MetricStripSkeleton columns={clampedSkeletonCols} visible={loading} />
      ) : null}
      {filterBar}
      <div className={cn("flex-1 pt-4", fillViewport && "lg:flex lg:min-h-0 lg:flex-col")}>
        {children}
      </div>
    </>
  );

  const headerContent = (
    <header className="relative flex shrink-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-2 border-b border-border pb-4">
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
    <div
      className={cn(
        "flex w-full min-w-0 flex-col bg-background px-5 py-5 text-foreground sm:px-6 lg:px-8 lg:py-6",
        fillViewport && "lg:h-full lg:overflow-hidden",
      )}
    >
      <div
        className={cn(
          "mx-auto flex w-full min-w-0 max-w-screen-2xl flex-col",
          fillViewport && "lg:h-full lg:min-h-0",
        )}
      >
        {hasTabs && tabs && activeTab !== undefined && onTabChange ? (
          <Tabs
            className={cn(fillViewport && "lg:flex lg:min-h-0 lg:flex-1 lg:flex-col")}
            onValueChange={(nextValue) => onTabChange(nextValue as TTab)}
            value={activeTab}
          >
            {headerContent}
            {/* forceMount preserva accesibilidad de paneles Radix, mientras solo la pestaña activa monta el cuerpo real */}
            {tabs.map((tab) => (
              <TabsContent
                className={cn(
                  fillViewport &&
                    "lg:data-[state=active]:flex lg:data-[state=active]:min-h-0 lg:data-[state=active]:flex-1 lg:data-[state=active]:flex-col",
                )}
                forceMount
                hidden={tab.id !== activeTab}
                key={tab.id}
                value={tab.id}
              >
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
