import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "./utils.js";

/** Definición de columna tipada para {@link UniversalTableLayout}. */
export interface EditorialColumnDef<T> {
  /** Identificador único de la columna y clave enviada al ordenamiento externo. */
  readonly id: string;
  /** Título principal de la cabecera. */
  readonly header: string;
  /** Subtítulo opcional mostrado debajo de la cabecera. */
  readonly subHeader?: string | undefined;
  /** Clave del objeto fila asociada a la columna. */
  readonly accessorKey?: (keyof T & string) | undefined;
  /** Habilita el ciclo de ordenamiento al pulsar la cabecera cuando hay `onSortingChange`. */
  readonly sortable?: boolean | undefined;
  /** Clases de ancho (por ejemplo `w-40`); fuerza `table-fixed` automático si está presente. */
  readonly widthClass?: string | undefined;
  /** Alineación horizontal del contenido de cabecera y celdas. */
  readonly align?: "left" | "center" | "right" | undefined;
  /** Aplica fuente monoespaciada a las celdas de la columna. */
  readonly mono?: boolean | undefined;
  /** Renderizador personalizado del contenido de cada celda. */
  readonly renderCell: (row: T, index: number) => ReactNode;
}

/** Estado de ordenamiento activo controlado externamente por la tabla. */
export interface TableSortState {
  /** Identificador de la columna ordenada. */
  readonly id: string;
  /** `true` para orden descendente; `false` para ascendente. */
  readonly desc: boolean;
}

/** Propiedades de configuración para el componente de tabla {@link UniversalTableLayout}. */
export interface UniversalTableLayoutProps<T> {
  /** Columnas visibles en orden de renderizado. */
  readonly columns: ReadonlyArray<EditorialColumnDef<T>>;
  /** Filas de la página actual. */
  readonly rows: ReadonlyArray<T>;
  /** Selector estable de identificador por fila. */
  readonly getRowKey: (row: T, index: number) => string;
  /** Clave de la fila resaltada actualmente, si aplica. */
  readonly selectedRowKey?: string | null | undefined;
  /** Sobrescribe la detección automática de `table-fixed`. */
  readonly fixedLayout?: boolean | undefined;
  /** Manejador opcional de selección al hacer clic o activar la fila con teclado. */
  readonly onRowClick?: ((row: T) => void) | undefined;
  /** Mensaje centrado mostrado cuando `rows` está vacío. */
  readonly emptyMessage: string;
  /** Estado actual de ordenamiento aplicado. */
  readonly sorting?: TableSortState | undefined;
  /** Callback invocado en el ciclo ascendente -> descendente -> sin orden. */
  readonly onSortingChange?: ((next: TableSortState | undefined) => void) | undefined;
  /** Número de página actual (base 1). */
  readonly page?: number | undefined;
  /** Cantidad máxima de registros por página. */
  readonly pageSize?: number | undefined;
  /** Total global de elementos para calcular páginas y rango visible. */
  readonly totalItems?: number | undefined;
  /** Callback ejecutado al navegar entre páginas. */
  readonly onPageChange?: ((nextPage: number) => void) | undefined;
  /** Clases CSS adicionales para el contenedor de la tabla. */
  readonly className?: string | undefined;
}

/**
 * Tabla tabular de diseño editorial con ordenamiento controlado y paginación integrada.
 *
 * @example
 * ```tsx
 * <UniversalTableLayout
 *   columns={[{ id: "folio", header: "Folio", renderCell: (r) => r.folio }]}
 *   emptyMessage="Sin registros"
 *   getRowKey={(r) => r.id}
 *   rows={rows}
 * />
 * ```
 */
export function UniversalTableLayout<T>({
  className,
  columns,
  emptyMessage,
  fixedLayout,
  getRowKey,
  onPageChange,
  onRowClick,
  onSortingChange,
  page,
  pageSize,
  rows,
  selectedRowKey,
  sorting,
  totalItems,
}: UniversalTableLayoutProps<T>) {
  const handleSortToggle = (column: EditorialColumnDef<T>) => {
    if (!column.sortable || !onSortingChange) return;
    if (!sorting || sorting.id !== column.id) {
      onSortingChange({ id: column.id, desc: false });
      return;
    }
    if (!sorting.desc) {
      onSortingChange({ id: column.id, desc: true });
      return;
    }
    onSortingChange(undefined);
  };

  const hasPagination =
    typeof page === "number" &&
    typeof pageSize === "number" &&
    typeof totalItems === "number" &&
    Boolean(onPageChange);
  const safeTotal = totalItems ?? rows.length;
  const safePageSize = pageSize ?? Math.max(rows.length, 1);
  const totalPages = Math.max(1, Math.ceil(safeTotal / safePageSize));
  const safePage = Math.min(totalPages, Math.max(1, page ?? 1));
  const rangeStart = safeTotal === 0 ? 0 : (safePage - 1) * safePageSize + 1;
  const rangeEnd = Math.min(safeTotal, safePage * safePageSize);
  // Impone table-fixed por defecto para garantizar que ninguna tabla genere desplazamiento horizontal.
  const useFixedTable = fixedLayout ?? true;

  return (
    <div className={cn("w-full min-w-0", className)}>
      <div className="w-full min-w-0 overflow-x-hidden">
        <table
          className={cn("w-full border-collapse text-left text-xs", useFixedTable && "table-fixed")}
        >
          <thead>
            <tr className="border-b border-border font-mono text-xs uppercase tracking-wider text-muted-foreground">
              {columns.map((col) => {
                const isSorted = sorting?.id === col.id;
                const ariaSort: "ascending" | "descending" | "none" | undefined =
                  col.sortable && onSortingChange
                    ? isSorted
                      ? sorting?.desc
                        ? "descending"
                        : "ascending"
                      : "none"
                    : undefined;
                const alignClass =
                  col.align === "right"
                    ? "text-right"
                    : col.align === "center"
                      ? "text-center"
                      : "text-left";
                return (
                  <th
                    aria-sort={ariaSort}
                    className={cn(
                      "min-w-0 overflow-hidden px-3.5 py-3 font-semibold whitespace-nowrap first:pl-0 last:pr-0",
                      alignClass,
                      col.widthClass,
                    )}
                    key={col.id}
                    scope="col"
                    title={col.header}
                  >
                    {col.sortable && onSortingChange ? (
                      <button
                        className="inline-flex max-w-full min-w-0 items-center gap-1 uppercase hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                        onClick={() => handleSortToggle(col)}
                        type="button"
                      >
                        <span className="truncate">{col.header}</span>
                        {isSorted ? (
                          sorting?.desc ? (
                            <ArrowDown aria-hidden="true" className="size-3 shrink-0" />
                          ) : (
                            <ArrowUp aria-hidden="true" className="size-3 shrink-0" />
                          )
                        ) : (
                          <ArrowUpDown aria-hidden="true" className="size-3 shrink-0 opacity-50" />
                        )}
                      </button>
                    ) : (
                      <div className="min-w-0">
                        <span className="block truncate">{col.header}</span>
                        {col.subHeader ? (
                          <div className="truncate font-sans text-xs font-normal normal-case tracking-normal text-muted-foreground">
                            {col.subHeader}
                          </div>
                        ) : null}
                      </div>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {rows.length === 0 ? (
              <tr>
                <td
                  className="py-8 text-center text-xs font-medium text-muted-foreground"
                  colSpan={columns.length}
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              rows.map((row, rowIndex) => {
                const rowKey = getRowKey(row, rowIndex);
                const isSelected =
                  selectedRowKey !== null &&
                  selectedRowKey !== undefined &&
                  rowKey === selectedRowKey;
                return (
                  <tr
                    className={cn(
                      "group/row transition-colors",
                      isSelected ? "bg-primary/10 hover:bg-primary/15" : "hover:bg-muted/40",
                      onRowClick &&
                        "cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus",
                    )}
                    data-selected={isSelected ? "true" : undefined}
                    key={rowKey}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    onKeyDown={
                      onRowClick
                        ? (event) => {
                            if (event.target !== event.currentTarget) return;
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              onRowClick(row);
                              return;
                            }
                            if (event.key === "ArrowDown" && rowIndex < rows.length - 1) {
                              event.preventDefault();
                              const nextRow = rows[rowIndex + 1];
                              if (nextRow) {
                                onRowClick(nextRow);
                                const nextEl = event.currentTarget
                                  .nextElementSibling as HTMLElement | null;
                                nextEl?.focus();
                                nextEl?.scrollIntoView?.({ block: "nearest" });
                              }
                              return;
                            }
                            if (event.key === "ArrowUp" && rowIndex > 0) {
                              event.preventDefault();
                              const prevRow = rows[rowIndex - 1];
                              if (prevRow) {
                                onRowClick(prevRow);
                                const prevEl = event.currentTarget
                                  .previousElementSibling as HTMLElement | null;
                                prevEl?.focus();
                                prevEl?.scrollIntoView?.({ block: "nearest" });
                              }
                            }
                          }
                        : undefined
                    }
                    tabIndex={onRowClick ? 0 : undefined}
                  >
                    {columns.map((col) => {
                      const alignClass =
                        col.align === "right"
                          ? "text-right"
                          : col.align === "center"
                            ? "text-center"
                            : "text-left";
                      return (
                        <td
                          className={cn(
                            "min-w-0 overflow-hidden px-3.5 py-3.5 align-top leading-relaxed first:pl-0 last:pr-0",
                            isSelected && "first:border-l-2 first:border-l-primary first:pl-2",
                            alignClass,
                            col.mono && "font-mono tabular-nums",
                            col.widthClass,
                          )}
                          key={`${rowKey}-${col.id}`}
                        >
                          {col.renderCell(row, rowIndex)}
                        </td>
                      );
                    })}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {hasPagination ? (
        <nav
          aria-label="Paginación de tabla"
          className="flex flex-wrap items-center justify-between gap-2 border-t border-border py-3.5 font-mono text-xs text-muted-foreground"
        >
          <span>
            Mostrando <strong className="text-foreground">{rangeStart}</strong>–
            <strong className="text-foreground">{rangeEnd}</strong> de{" "}
            <strong className="text-foreground">{safeTotal}</strong>
          </span>
          <div className="flex items-center gap-1">
            <button
              aria-label="Primera página"
              className="inline-flex size-7 items-center justify-center rounded border border-border hover:bg-muted disabled:pointer-events-none disabled:opacity-40"
              disabled={safePage <= 1}
              onClick={() => onPageChange?.(1)}
              type="button"
            >
              <ChevronsLeft aria-hidden="true" className="size-3.5" />
            </button>
            <button
              aria-label="Página anterior"
              className="inline-flex size-7 items-center justify-center rounded border border-border hover:bg-muted disabled:pointer-events-none disabled:opacity-40"
              disabled={safePage <= 1}
              onClick={() => onPageChange?.(safePage - 1)}
              type="button"
            >
              <ChevronLeft aria-hidden="true" className="size-3.5" />
            </button>
            <span className="px-2 text-foreground">
              {safePage} / {totalPages}
            </span>
            <button
              aria-label="Página siguiente"
              className="inline-flex size-7 items-center justify-center rounded border border-border hover:bg-muted disabled:pointer-events-none disabled:opacity-40"
              disabled={safePage >= totalPages}
              onClick={() => onPageChange?.(safePage + 1)}
              type="button"
            >
              <ChevronRight aria-hidden="true" className="size-3.5" />
            </button>
            <button
              aria-label="Última página"
              className="inline-flex size-7 items-center justify-center rounded border border-border hover:bg-muted disabled:pointer-events-none disabled:opacity-40"
              disabled={safePage >= totalPages}
              onClick={() => onPageChange?.(totalPages)}
              type="button"
            >
              <ChevronsRight aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        </nav>
      ) : null}
    </div>
  );
}
