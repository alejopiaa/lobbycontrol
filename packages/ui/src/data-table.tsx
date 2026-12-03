import {
  flexRender,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type ColumnDef,
  type RowData,
  type SortingState,
} from "@tanstack/react-table";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { cn } from "./utils.js";

const features = tableFeatures({ rowSortingFeature });

export interface EditorialColumnDef<T> {
  readonly id: string;
  readonly header: string;
  readonly subHeader?: string | undefined;
  readonly accessorKey?: (keyof T & string) | undefined;
  readonly sortable?: boolean | undefined;
  readonly widthClass?: string | undefined;
  readonly align?: "left" | "center" | "right" | undefined;
  readonly mono?: boolean | undefined;
  readonly renderCell: (row: T, index: number) => ReactNode;
}

export interface TableSortState {
  readonly id: string;
  readonly desc: boolean;
}

export interface UniversalTableLayoutProps<T extends RowData> {
  readonly columns: ReadonlyArray<EditorialColumnDef<T>>;
  readonly rows: ReadonlyArray<T>;
  readonly getRowKey: (row: T, index: number) => string;
  readonly selectedRowKey?: string | null | undefined;
  readonly fixedLayout?: boolean | undefined;
  readonly onRowClick?: ((row: T) => void) | undefined;
  readonly emptyMessage: string;
  readonly sorting?: TableSortState | undefined;
  readonly onSortingChange?: ((next: TableSortState | undefined) => void) | undefined;
  readonly page?: number | undefined;
  readonly pageSize?: number | undefined;
  readonly totalItems?: number | undefined;
  readonly onPageChange?: ((nextPage: number) => void) | undefined;
  readonly className?: string | undefined;
}

export function UniversalTableLayout<T extends RowData>({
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
  const columnMap = useMemo(() => {
    const map = new Map<string, EditorialColumnDef<T>>();
    for (const col of columns) map.set(col.id, col);
    return map;
  }, [columns]);

  const tableColumns = useMemo<ColumnDef<typeof features, T>[]>(
    () =>
      columns.map((col) => ({
        id: col.id,
        header: () => col.header,
        cell: (ctx) => col.renderCell(ctx.row.original, ctx.row.index),
        enableSorting: Boolean(col.sortable && onSortingChange),
      })),
    [columns, onSortingChange],
  );

  const sortingState = useMemo<SortingState>(
    () => (sorting ? [{ id: sorting.id, desc: sorting.desc }] : []),
    [sorting],
  );

  const table = useTable<typeof features, T>({
    features,
    data: rows as T[],
    columns: tableColumns,
    getRowId: (originalRow, index) => getRowKey(originalRow, index),
    manualSorting: true,
    state: { sorting: sortingState },
  });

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
  const safePage = page ?? 1;
  const totalPages = Math.max(1, Math.ceil(safeTotal / safePageSize));
  const rangeStart = safeTotal === 0 ? 0 : (safePage - 1) * safePageSize + 1;
  const rangeEnd = Math.min(safeTotal, safePage * safePageSize);
  const tableRows = table.getCoreRowModel().rows;
  const useFixedTable = fixedLayout ?? columns.some((col) => Boolean(col.widthClass));

  return (
    <div className={cn("w-full", className)}>
      <div className="w-full overflow-x-auto">
        <table
          className={cn("w-full border-collapse text-left text-xs", useFixedTable && "table-fixed")}
        >
          <thead>
            {table.getHeaderGroups().map((headerGroup) => (
              <tr
                className="border-b border-border font-mono text-xs uppercase tracking-wider text-muted-foreground"
                key={headerGroup.id}
              >
                {headerGroup.headers.map((header) => {
                  const col = columnMap.get(header.column.id);
                  const isSorted = col ? sorting?.id === col.id : false;
                  const alignClass =
                    col?.align === "right"
                      ? "text-right"
                      : col?.align === "center"
                        ? "text-center"
                        : "text-left";
                  return (
                    <th
                      className={cn(
                        "px-3.5 py-3 font-semibold whitespace-nowrap first:pl-0 last:pr-0",
                        alignClass,
                        col?.widthClass,
                      )}
                      key={header.id}
                      scope="col"
                    >
                      {col?.sortable && onSortingChange ? (
                        <button
                          className="inline-flex items-center gap-1 uppercase hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                          onClick={() => handleSortToggle(col)}
                          type="button"
                        >
                          <span>{col.header}</span>
                          {isSorted ? (
                            sorting?.desc ? (
                              <ArrowDown aria-hidden="true" className="size-3" />
                            ) : (
                              <ArrowUp aria-hidden="true" className="size-3" />
                            )
                          ) : (
                            <ArrowUpDown aria-hidden="true" className="size-3 opacity-50" />
                          )}
                        </button>
                      ) : (
                        <div>
                          <span>{col?.header ?? header.column.id}</span>
                          {col?.subHeader ? (
                            <div className="font-sans text-xs font-normal normal-case tracking-normal text-muted-foreground">
                              {col.subHeader}
                            </div>
                          ) : null}
                        </div>
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody className="divide-y divide-border">
            {tableRows.length === 0 ? (
              <tr>
                <td
                  className="py-8 text-center text-xs font-medium text-muted-foreground"
                  colSpan={columns.length}
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              tableRows.map((row) => {
                const isSelected =
                  selectedRowKey !== null &&
                  selectedRowKey !== undefined &&
                  row.id === selectedRowKey;
                return (
                  <tr
                    className={cn(
                      "group/row transition-colors",
                      isSelected ? "bg-primary/10 hover:bg-primary/15" : "hover:bg-muted/40",
                      onRowClick && "cursor-pointer",
                    )}
                    data-selected={isSelected ? "true" : undefined}
                    key={row.id}
                    onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                  >
                    {row.getAllCells().map((cell) => {
                      const col = columnMap.get(cell.column.id);
                      const alignClass =
                        col?.align === "right"
                          ? "text-right"
                          : col?.align === "center"
                            ? "text-center"
                            : "text-left";
                      return (
                        <td
                          className={cn(
                            "px-3.5 py-3.5 align-top leading-relaxed first:pl-0 last:pr-0",
                            isSelected && "first:border-l-2 first:border-l-primary first:pl-2",
                            alignClass,
                            col?.mono && "font-mono tabular-nums",
                            col?.widthClass,
                          )}
                          key={cell.id}
                        >
                          {col
                            ? col.renderCell(cell.row.original, cell.row.index)
                            : flexRender(cell.column.columnDef.cell, cell.getContext())}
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
