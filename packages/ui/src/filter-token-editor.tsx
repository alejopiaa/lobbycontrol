import { cva } from "class-variance-authority";
import { X } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { DateRange, Matcher } from "react-day-picker";
import { Calendar } from "./calendar.js";
import { ComboboxList, type ComboboxOption } from "./command.js";
import { Popover, PopoverContent, PopoverTrigger } from "./overlays.js";
import {
  RadixSelect,
  RadixSelectContent,
  RadixSelectItem,
  RadixSelectTrigger,
  RadixSelectValue,
} from "./select.js";
import { cn } from "./utils.js";

/** Variantes visuales de un chip de filtro según estado activo o inactivo. */
export const filterTokenVariants = cva(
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

/** Acceso rápido predefinido para seleccionar un periodo en filtros de fecha. */
export interface FilterDatePreset {
  readonly id: string;
  readonly label: string;
  readonly onSelect: () => void;
}

/** Opción individual para filtros de tipo `select` o `combobox` en `UniversalFilterBar`. */
export interface FilterTokenSelectOption {
  readonly value: string;
  readonly label: string;
  readonly hint?: string | undefined;
  readonly keywords?: string | undefined;
}

/** Definición declarativa de un control de filtro soportado por `UniversalFilterBar`. */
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
  readonly datePresets?: ReadonlyArray<FilterDatePreset> | undefined;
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

/** Determina si un token de filtro tiene un valor o rango activo seleccionado. */
export function isFilterTokenActive(token: FilterTokenDef): boolean {
  const isRangeDate = token.kind === "date" && Boolean(token.onDateRangeChange);
  return isRangeDate ? Boolean(token.dateFrom || token.dateTo) : token.value.trim().length > 0;
}

/** Resuelve el valor legible activo de un token (rango de fechas, etiqueta de opción o texto). */
export function getFilterTokenActiveText(token: FilterTokenDef): string {
  const isRangeDate = token.kind === "date" && Boolean(token.onDateRangeChange);
  return (
    token.displayValue ??
    (isRangeDate
      ? `${token.dateFrom || "..."} → ${token.dateTo || "..."}`
      : (token.options?.find((opt) => opt.value === token.value)?.label ?? token.value))
  );
}

/** Construye el texto completo mostrado dentro del chip cuando el token está activo. */
export function getFilterTokenChipText(token: FilterTokenDef): string {
  const activeText = getFilterTokenActiveText(token);
  if (token.activeLabel === false) return activeText;
  const prefix =
    typeof token.activeLabel === "string" && token.activeLabel.trim().length > 0
      ? token.activeLabel.trim()
      : token.label;
  return `${prefix}: ${activeText}`;
}

/** Editor contextual para modificar el valor de un {@link FilterTokenDef} dentro de un popover o acordeón. */
export function FilterTokenEditor({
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
  const [visibleMonth, setVisibleMonth] = useState<Date>(
    () => selectedDateObj ?? minDateObj ?? maxDateObj ?? new Date(),
  );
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
    const parsedNext = parseIsoDate(nextValue);
    if (parsedNext) {
      setVisibleMonth(parsedNext);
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
          aria-label={token.label}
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
          {token.datePresets && token.datePresets.length > 0 ? (
            <div className="flex flex-wrap gap-1">
              {token.datePresets.map((preset) => (
                <button
                  className="rounded-sm border border-border bg-muted/40 px-2 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                  key={preset.id}
                  onClick={() => {
                    setDateError(null);
                    preset.onSelect();
                    onClose?.();
                  }}
                  type="button"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          ) : null}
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
            {...(minDateObj ? { startMonth: minDateObj } : {})}
            {...(maxDateObj ? { endMonth: maxDateObj } : {})}
            {...(disabledMatchers.length > 0 ? { disabled: disabledMatchers } : {})}
            mode="single"
            month={visibleMonth}
            onMonthChange={setVisibleMonth}
            onSelect={(day) => applyDateValue(day ? isoFromDate(day) : "", true)}
            selected={selectedDateObj}
          />
        </div>
      ) : null}

      {token.kind === "custom" ? token.customContent : null}
    </div>
  );
}

/** Chip individual clicable con popover para editar o limpiar un {@link FilterTokenDef}. */
export function FilterTokenControl({ token }: { readonly token: FilterTokenDef }) {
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
