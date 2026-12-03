import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cn } from "./utils.js";

/** Punto de datos individual para gráficos de barras simples. */
export interface ChartDatum {
  /** Etiqueta categórica mostrada en el eje. */
  readonly label: string;
  /** Valor numérico asociado a la categoría. */
  readonly value: number;
}

/** Propiedades de configuración para {@link AccessibleBarChart}. */
export interface AccessibleBarChartProps {
  /** Serie de datos a graficar. */
  readonly data: readonly ChartDatum[];
  /** Título visible y encabezado del resumen accesible. */
  readonly title: string;
  /** Descripción tabular incorporada como `<caption>` en la tabla oculta para lectores de pantalla. */
  readonly summary: string;
  /** Clases CSS adicionales para el contenedor externo. */
  readonly className?: string | undefined;
  /** Variable CSS usada como color de relleno de las barras. */
  readonly fillVar?: string | undefined;
  /** Orientación del trazado de barras (`vertical` u `horizontal`). */
  readonly orientation?: "vertical" | "horizontal" | undefined;
}

/** Definición de una serie para gráficos de barras agrupadas. */
export interface ChartSeriesDef {
  /** Clave de propiedad numérica dentro de cada fila de datos. */
  readonly key: string;
  /** Nombre legible de la serie mostrado en leyenda y cabecera tabular. */
  readonly label: string;
  /** Variable CSS que define el color de la serie. */
  readonly fillVar: string;
}

/** Propiedades de configuración para {@link AccessibleGroupedBarChart}. */
export interface AccessibleGroupedBarChartProps {
  /** Filas con una clave de categoría y valores numéricos por cada serie. */
  readonly data: ReadonlyArray<Readonly<Record<string, string | number>>>;
  /** Clave de propiedad que identifica la categoría principal de cada fila. */
  readonly categoryKey: string;
  /** Lista de series a comparar en paralelo por categoría. */
  readonly series: ReadonlyArray<ChartSeriesDef>;
  /** Título visible y encabezado del gráfico. */
  readonly title: string;
  /** Resumen semántico expuesto en el `<caption>` de la tabla accesible. */
  readonly summary: string;
  /** Clases CSS adicionales para el contenedor externo. */
  readonly className?: string | undefined;
}

/**
 * Gráfico de barras responsivo que empareja el lienzo SVG con una tabla `sr-only` para lectores de pantalla.
 *
 * @example
 * ```tsx
 * <AccessibleBarChart
 *   data={[{ label: "Ene", value: 12 }]}
 *   summary="Distribución mensual de registros"
 *   title="Registros por mes"
 * />
 * ```
 */
export function AccessibleBarChart({
  className,
  data,
  fillVar = "var(--chart-1)",
  orientation = "vertical",
  summary,
  title,
}: AccessibleBarChartProps) {
  const isHorizontal = orientation === "horizontal";

  return (
    <figure
      className={cn(
        "min-w-0 overflow-hidden rounded-lg border border-border bg-surface p-4",
        className,
      )}
    >
      <figcaption className="mb-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">{title}</h3>
        <p className="text-xs text-muted-foreground">{summary}</p>
      </figcaption>
      {/* SVG oculto para lectores de pantalla; initialDimension y minWidth=0 evitan avisos en SSR y desbordes flex */}
      <div aria-hidden="true" className="h-60 w-full min-w-0">
        <ResponsiveContainer
          height="100%"
          initialDimension={{ width: 640, height: 240 }}
          minHeight={200}
          minWidth={0}
          width="100%"
        >
          <BarChart
            data={[...data]}
            layout={isHorizontal ? "vertical" : "horizontal"}
            margin={isHorizontal ? { left: 8, right: 16 } : { left: 0, right: 0 }}
          >
            <CartesianGrid
              horizontal={!isHorizontal}
              stroke="var(--border)"
              strokeDasharray="3 3"
              vertical={isHorizontal}
            />
            {isHorizontal ? (
              <>
                <XAxis
                  allowDecimals={false}
                  fontSize={11}
                  stroke="var(--muted-foreground)"
                  tickLine={false}
                  type="number"
                />
                <YAxis
                  dataKey="label"
                  fontSize={11}
                  interval={0}
                  stroke="var(--muted-foreground)"
                  tickLine={false}
                  type="category"
                  width={190}
                />
              </>
            ) : (
              <>
                <XAxis
                  dataKey="label"
                  fontSize={11}
                  interval={0}
                  stroke="var(--muted-foreground)"
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  fontSize={11}
                  stroke="var(--muted-foreground)"
                  tickLine={false}
                />
              </>
            )}
            <Tooltip cursor={{ fill: "var(--muted)" }} />
            <Bar
              dataKey="value"
              fill={fillVar}
              radius={isHorizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]}
            />
          </BarChart>
        </ResponsiveContainer>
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
          {data.map((item) => (
            <tr key={item.label}>
              <th scope="row">{item.label}</th>
              <td>{item.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/**
 * Gráfico de barras agrupadas multi-serie con tabla `sr-only` equivalente para accesibilidad.
 *
 * @example
 * ```tsx
 * <AccessibleGroupedBarChart
 *   categoryKey="area"
 *   data={[{ area: "A", activas: 4, cerradas: 2 }]}
 *   series={[
 *     { key: "activas", label: "Activas", fillVar: "var(--accent)" },
 *     { key: "cerradas", label: "Cerradas", fillVar: "var(--muted)" },
 *   ]}
 *   summary="Comparativa por área"
 *   title="Estado comparativo"
 * />
 * ```
 */
export function AccessibleGroupedBarChart({
  categoryKey,
  className,
  data,
  series,
  summary,
  title,
}: AccessibleGroupedBarChartProps) {
  return (
    <figure
      className={cn(
        "min-w-0 overflow-hidden rounded-lg border border-border bg-surface p-4",
        className,
      )}
    >
      <figcaption className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">{title}</h3>
          <p className="text-xs text-muted-foreground">{summary}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-muted-foreground">
          {series.map((item) => (
            <span className="inline-flex items-center gap-1.5" key={item.key}>
              <svg aria-hidden="true" className="size-2 shrink-0" viewBox="0 0 8 8">
                <circle cx="4" cy="4" fill={item.fillVar} r="4" />
              </svg>
              <span>{item.label}</span>
            </span>
          ))}
        </div>
      </figcaption>
      {/* SVG oculto para lectores de pantalla; initialDimension y minWidth=0 evitan avisos en SSR y desbordes flex */}
      <div aria-hidden="true" className="h-60 w-full min-w-0">
        <ResponsiveContainer
          height="100%"
          initialDimension={{ width: 640, height: 240 }}
          minHeight={200}
          minWidth={0}
          width="100%"
        >
          <BarChart data={data.map((row) => ({ ...row }))}>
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
            <Tooltip cursor={{ fill: "var(--muted)" }} />
            {series.map((item) => (
              <Bar
                dataKey={item.key}
                fill={item.fillVar}
                key={item.key}
                name={item.label}
                radius={[4, 4, 0, 0]}
              />
            ))}
          </BarChart>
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
