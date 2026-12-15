import { useId, useMemo, type ReactNode } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cn } from "./utils.js";

export const CHART_TOOLTIP_STYLE = {
  backgroundColor: "var(--surface)",
  borderColor: "var(--border)",
  borderRadius: "8px",
  fontSize: "12px",
  color: "var(--foreground)",
  boxShadow: "0 4px 12px rgba(15, 23, 42, 0.08)",
} as const;

/** Segmento individual para gráficos de dona accesibles. */
export interface DonutChartDatum {
  /** Etiqueta legible del segmento. */
  readonly label: string;
  /** Valor numérico absoluto. */
  readonly value: number;
  /** Variable CSS o color de relleno asignado al segmento. */
  readonly fillVar: string;
}

/** Propiedades de configuración para {@link AccessibleDonutChart}. */
export interface AccessibleDonutChartProps {
  /** Segmentos que componen la dona. */
  readonly data: readonly DonutChartDatum[];
  /** Título visible y encabezado del gráfico. */
  readonly title: string;
  /** Resumen semántico expuesto en subtítulo y tabla accesible. */
  readonly summary: string;
  /** Etiqueta superior del centro de la dona (p. ej. "Total"). */
  readonly centerLabel?: string | undefined;
  /** Valor destacado en el centro de la dona. */
  readonly centerValue?: string | number | undefined;
  /** Ícono decorativo opcional junto al título. */
  readonly headerIcon?: ReactNode | undefined;
  /** Acción o selector opcional alineado a la derecha del encabezado. */
  readonly headerAction?: ReactNode | undefined;
  /** Clases CSS adicionales para el contenedor externo. */
  readonly className?: string | undefined;
}

/**
 * Gráfico tipo dona con total central, leyenda lateral y tabla `sr-only` equivalente para lectores de pantalla.
 *
 * @example
 * ```tsx
 * <AccessibleDonutChart
 *   centerLabel="Total"
 *   centerValue="120"
 *   data={[{ label: "Aceptadas", value: 90, fillVar: "var(--focus)" }]}
 *   summary="Distribución de estados"
 *   title="Distribución por Estado"
 * />
 * ```
 */
export function AccessibleDonutChart({
  centerLabel,
  centerValue,
  className,
  data,
  headerAction,
  headerIcon,
  summary,
  title,
}: AccessibleDonutChartProps) {
  const nonZeroSlices = useMemo(() => data.filter((item) => item.value > 0), [data]);
  const totalValue = useMemo(
    () => data.reduce((sum, item) => sum + Math.max(0, item.value), 0),
    [data],
  );
  const displayCenterValue =
    centerValue !== undefined ? centerValue : totalValue.toLocaleString("es-CL");

  return (
    <figure
      className={cn(
        "min-w-0 overflow-hidden rounded-lg border border-border bg-surface p-4",
        className,
      )}
    >
      <figcaption className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            {headerIcon ? (
              <span aria-hidden="true" className="text-muted-foreground">
                {headerIcon}
              </span>
            ) : null}
            <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">{title}</h3>
          </div>
          <p className="text-xs text-muted-foreground">{summary}</p>
        </div>
        {headerAction ? <div className="shrink-0">{headerAction}</div> : null}
      </figcaption>

      <div aria-hidden="true" className="grid items-center gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="relative h-60 w-full min-w-0">
          <ResponsiveContainer
            height="100%"
            initialDimension={{ width: 320, height: 240 }}
            minHeight={200}
            minWidth={0}
            width="100%"
          >
            <PieChart>
              <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
              <Pie
                cornerRadius={4}
                data={
                  nonZeroSlices.length > 0
                    ? nonZeroSlices
                    : [{ label: "Sin datos", value: 1, fillVar: "var(--muted)" }]
                }
                dataKey="value"
                innerRadius="60%"
                nameKey="label"
                outerRadius="88%"
                paddingAngle={nonZeroSlices.length > 1 ? 3 : 0}
                stroke="var(--surface)"
                strokeWidth={2}
              >
                {(nonZeroSlices.length > 0
                  ? nonZeroSlices
                  : [{ label: "Sin datos", value: 1, fillVar: "var(--muted)" }]
                ).map((entry, idx) => (
                  <Cell fill={entry.fillVar} key={`${entry.label}-${idx}`} />
                ))}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            {centerLabel ? (
              <span className="text-xs font-medium text-muted-foreground">{centerLabel}</span>
            ) : null}
            <span className="font-mono text-lg font-extrabold tracking-tight text-foreground">
              {displayCenterValue}
            </span>
          </div>
        </div>

        <ul className="space-y-1.5 pr-2 text-xs">
          {data.map((item) => (
            <li className="flex items-center justify-between gap-4" key={item.label}>
              <span className="inline-flex items-center gap-2 text-foreground">
                <svg aria-hidden="true" className="size-2.5 shrink-0" viewBox="0 0 10 10">
                  <circle cx="5" cy="5" fill={item.fillVar} r="5" />
                </svg>
                <span>{item.label}</span>
              </span>
              <span className="font-mono font-semibold text-muted-foreground">
                {item.value.toLocaleString("es-CL")}
              </span>
            </li>
          ))}
        </ul>
      </div>

      {/* Alternativa semántica oculta visualmente para preservar equivalencia en tecnologías asistivas */}
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Categoría</th>
            <th scope="col">Valor</th>
          </tr>
        </thead>
        <tbody>
          {data.map((item, itemIndex) => (
            <tr key={`${item.label}-${itemIndex}`}>
              <th scope="row">{item.label}</th>
              <td>{item.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** Definición de una serie para gráficos de área o línea comparativa. */
export interface AreaSeriesDef {
  /** Clave de propiedad numérica dentro de cada fila. */
  readonly key: string;
  /** Etiqueta legible de la serie. */
  readonly label: string;
  /** Variable CSS usada como trazo y gradiente de área. */
  readonly strokeVar: string;
}

/** Propiedades de configuración para {@link AccessibleAreaComparisonChart}. */
export interface AccessibleAreaComparisonChartProps {
  /** Filas ordenadas con etiqueta de categoría y métricas numéricas. */
  readonly data: ReadonlyArray<Readonly<Record<string, string | number>>>;
  /** Clave de propiedad usada como eje X. */
  readonly categoryKey: string;
  /** Series comparadas en el gráfico. */
  readonly series: ReadonlyArray<AreaSeriesDef>;
  /** Título visible y encabezado del gráfico. */
  readonly title: string;
  /** Resumen semántico expuesto en subtítulo y tabla accesible. */
  readonly summary: string;
  /** Ícono decorativo opcional junto al título. */
  readonly headerIcon?: ReactNode | undefined;
  /** Control o selector opcional alineado a la derecha del encabezado. */
  readonly headerAction?: ReactNode | undefined;
  /** Clases CSS adicionales para el contenedor externo. */
  readonly className?: string | undefined;
}

/**
 * Gráfico comparativo de curvas suaves con área degradada y tabla `sr-only` equivalente.
 *
 * @example
 * ```tsx
 * <AccessibleAreaComparisonChart
 *   categoryKey="month"
 *   data={[{ month: "Ene", current: 150, previous: 120 }]}
 *   series={[
 *     { key: "current", label: "Año 2026", strokeVar: "var(--chart-1)" },
 *     { key: "previous", label: "Año 2025", strokeVar: "var(--chart-2)" },
 *   ]}
 *   summary="Comparativa mensual año contra año"
 *   title="Evolución Interanual"
 * />
 * ```
 */
export function AccessibleAreaComparisonChart({
  categoryKey,
  className,
  data,
  headerAction,
  headerIcon,
  series,
  summary,
  title,
}: AccessibleAreaComparisonChartProps) {
  const baseId = useId().replace(/:/g, "");
  const chartData = useMemo(() => data.map((row) => ({ ...row })), [data]);

  return (
    <figure
      className={cn(
        "min-w-0 overflow-hidden rounded-lg border border-border bg-surface p-4",
        className,
      )}
    >
      <figcaption className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            {headerIcon ? (
              <span aria-hidden="true" className="text-muted-foreground">
                {headerIcon}
              </span>
            ) : null}
            <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">{title}</h3>
          </div>
          <p className="text-xs text-muted-foreground">{summary}</p>
        </div>
        {headerAction ? <div className="shrink-0">{headerAction}</div> : null}
      </figcaption>

      <div className="mb-2 flex flex-wrap items-center gap-4 font-mono text-xs text-muted-foreground">
        {series.map((item) => (
          <span className="inline-flex items-center gap-1.5" key={item.key}>
            <svg aria-hidden="true" className="size-2.5 shrink-0" viewBox="0 0 10 10">
              <circle cx="5" cy="5" fill={item.strokeVar} r="5" />
            </svg>
            <span>{item.label}</span>
          </span>
        ))}
      </div>

      {/* SVG oculto para lectores de pantalla; initialDimension y minWidth=0 evitan avisos en SSR y desbordes flex */}
      <div aria-hidden="true" className="h-56 w-full min-w-0">
        <ResponsiveContainer
          height="100%"
          initialDimension={{ width: 640, height: 224 }}
          minHeight={200}
          minWidth={0}
          width="100%"
        >
          <AreaChart data={chartData} margin={{ top: 6, right: 12, left: -12, bottom: 0 }}>
            <defs>
              {series.map((item, idx) => (
                <linearGradient
                  id={`${baseId}-grad-${idx}`}
                  key={item.key}
                  x1="0"
                  x2="0"
                  y1="0"
                  y2="1"
                >
                  <stop offset="5%" stopColor={item.strokeVar} stopOpacity={0.22} />
                  <stop offset="95%" stopColor={item.strokeVar} stopOpacity={0.02} />
                </linearGradient>
              ))}
            </defs>
            <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey={categoryKey}
              fontSize={11}
              stroke="var(--muted-foreground)"
              tickLine={false}
            />
            <YAxis
              allowDecimals={false}
              fontSize={11}
              stroke="var(--muted-foreground)"
              tickLine={false}
            />
            <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
            {series.map((item, idx) => (
              <Area
                activeDot={{ r: 4 }}
                dataKey={item.key}
                fill={`url(#${baseId}-grad-${idx})`}
                key={item.key}
                name={item.label}
                stroke={item.strokeVar}
                strokeWidth={2}
                type="monotone"
              />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>

      {/* Alternativa semántica oculta visualmente para preservar equivalencia en tecnologías asistivas */}
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">Categoría</th>
            {series.map((item) => (
              <th key={item.key} scope="col">
                {item.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map((row, rowIndex) => (
            <tr key={`${String(row[categoryKey] ?? "")}-${rowIndex}`}>
              <th scope="row">{String(row[categoryKey] ?? "")}</th>
              {series.map((item) => (
                <td key={item.key}>{String(row[item.key] ?? 0)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
