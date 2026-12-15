import {
  Calendar as CalendarIcon,
  Download,
  FileSpreadsheet,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import {
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  FilterTokenControl,
  FilterTokenEditor,
  filterTokenVariants,
  getFilterTokenActiveText,
  getFilterTokenChipText,
  isFilterTokenActive,
  type FilterTokenDef,
} from "./filter-token-editor.js";
import { Popover, PopoverContent, PopoverTrigger } from "./overlays.js";
import { cn } from "./utils.js";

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
                    className="min-w-0 flex-1 truncate text-left text-xs font-medium text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-40"
                    disabled={token.disabled}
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
                      className="inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                      disabled={token.disabled}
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
  /** Oculta el bloque de conteo de registros cuando el módulo muestra el total en otra zona. */
  readonly hideCount?: boolean | undefined;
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
  hideCount = false,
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
  const hasFilterActive =
    hasActiveFilters || searchValue.trim().length > 0 || tokens.some(isFilterTokenActive);

  return (
    <section
      aria-label="Filtros y acciones"
      className="shrink-0 border-b border-border py-3 text-xs"
    >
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
              isMultiRowBar ? "h-[54px]" : "min-h-6",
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
          {!hideCount ? (
            <span className="whitespace-nowrap text-muted-foreground tabular-nums">
              <strong className="text-foreground">
                {totalCount === null || totalCount === undefined ? "—" : totalCount}
              </strong>{" "}
              {countLabel}
            </span>
          ) : null}
          {extraActions}
          {onClearAll || onExportExcel || onExportPdf ? (
            <div
              className={cn(
                "inline-flex shrink-0 items-center gap-3 whitespace-nowrap",
                !hideCount || Boolean(extraActions) ? "border-l border-border pl-3" : undefined,
              )}
            >
              {onClearAll ? (
                <button
                  className="inline-flex items-center gap-1 whitespace-nowrap text-muted-foreground underline hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
                  disabled={!hasFilterActive}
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

export { CalendarIcon };
