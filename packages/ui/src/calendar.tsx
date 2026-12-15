import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { useMemo, useState } from "react";
import { DayPicker, type DayPickerProps } from "react-day-picker";
import { es } from "react-day-picker/locale";
import { cn } from "./utils.js";

type CalendarView = "days" | "months" | "years";

function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function monthKey(year: number, monthIndex: number): number {
  return year * 12 + monthIndex;
}

function clampMonth(candidate: Date, startMonth?: Date, endMonth?: Date): Date {
  let next = startOfMonth(candidate);
  if (startMonth) {
    const min = startOfMonth(startMonth);
    if (
      monthKey(next.getFullYear(), next.getMonth()) < monthKey(min.getFullYear(), min.getMonth())
    ) {
      next = min;
    }
  }
  if (endMonth) {
    const max = startOfMonth(endMonth);
    if (
      monthKey(next.getFullYear(), next.getMonth()) > monthKey(max.getFullYear(), max.getMonth())
    ) {
      next = max;
    }
  }
  return next;
}

function resolveInitialMonth(props: DayPickerProps): Date {
  if (props.month) return clampMonth(props.month, props.startMonth, props.endMonth);
  if (props.defaultMonth) return clampMonth(props.defaultMonth, props.startMonth, props.endMonth);
  if ("selected" in props && props.selected) {
    if (props.selected instanceof Date) {
      return clampMonth(props.selected, props.startMonth, props.endMonth);
    }
    if (Array.isArray(props.selected) && props.selected[0] instanceof Date) {
      return clampMonth(props.selected[0], props.startMonth, props.endMonth);
    }
    if (
      typeof props.selected === "object" &&
      "from" in props.selected &&
      props.selected.from instanceof Date
    ) {
      return clampMonth(props.selected.from, props.startMonth, props.endMonth);
    }
  }
  return clampMonth(new Date(), props.startMonth, props.endMonth);
}

function getLocalizedShortMonths(localeCode: string): readonly string[] {
  const formatter = new Intl.DateTimeFormat(localeCode, { month: "short" });
  return Array.from({ length: 12 }, (_, monthIndex) => {
    const raw = formatter.format(new Date(2024, monthIndex, 1)).replace(/\.$/, "");
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  });
}

function isMonthOutOfRange(
  year: number,
  monthIndex: number,
  startMonth?: Date,
  endMonth?: Date,
): boolean {
  const target = monthKey(year, monthIndex);
  if (startMonth && target < monthKey(startMonth.getFullYear(), startMonth.getMonth())) {
    return true;
  }
  if (endMonth && target > monthKey(endMonth.getFullYear(), endMonth.getMonth())) {
    return true;
  }
  return false;
}

function isYearOutOfRange(year: number, startMonth?: Date, endMonth?: Date): boolean {
  if (startMonth && year < startMonth.getFullYear()) return true;
  if (endMonth && year > endMonth.getFullYear()) return true;
  return false;
}

/**
 * Calendario selector de fechas sobre `react-day-picker` con navegación multinivel (días, meses y décadas).
 *
 * @param props - Propiedades completas de `DayPicker` (modo simple/rango, selección y clases).
 * @example
 * ```tsx
 * <Calendar mode="single" selected={date} onSelect={setDate} />
 * ```
 */
export function Calendar(props: DayPickerProps) {
  const {
    captionLayout = "label",
    className,
    classNames,
    components,
    disableNavigation,
    endMonth,
    labels,
    locale = es,
    month,
    navLayout = "around",
    numberOfMonths,
    onMonthChange,
    startMonth,
  } = props;

  const [view, setView] = useState<CalendarView>("days");
  const [uncontrolledMonth, setUncontrolledMonth] = useState<Date>(() =>
    resolveInitialMonth(props),
  );
  const displayedMonth = month ?? uncontrolledMonth;
  const canDrillUp = (numberOfMonths ?? 1) === 1 && !disableNavigation;
  const activeYear = displayedMonth.getFullYear();
  const activeMonthIndex = displayedMonth.getMonth();
  const currentToday = props.today ?? new Date();
  const shortMonths = useMemo(() => getLocalizedShortMonths(locale.code ?? "es"), [locale.code]);

  const updateMonth = (nextDate: Date) => {
    const clamped = clampMonth(nextDate, startMonth, endMonth);
    if (month === undefined) {
      setUncontrolledMonth(clamped);
    }
    onMonthChange?.(clamped);
  };

  if (view === "months") {
    const canGoPrevYear = !startMonth || activeYear > startMonth.getFullYear();
    const canGoNextYear = !endMonth || activeYear < endMonth.getFullYear();

    return (
      <div className={cn("w-fit rounded-xl border border-border bg-surface p-3", className)}>
        <div className="w-63 space-y-3">
          <div className="relative flex h-8 items-center justify-center">
            <button
              aria-label="Año anterior"
              className="absolute left-0 top-0 inline-flex size-8 items-center justify-center rounded-md text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:pointer-events-none disabled:opacity-35"
              disabled={!canGoPrevYear}
              onClick={() => updateMonth(new Date(activeYear - 1, activeMonthIndex, 1))}
              type="button"
            >
              <ChevronLeft aria-hidden="true" className="size-4" />
            </button>
            <button
              aria-label="Seleccionar década o año"
              className="inline-flex h-7 items-center rounded-md px-2.5 text-sm font-semibold tabular-nums text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              onClick={() => setView("years")}
              type="button"
            >
              {activeYear}
            </button>
            <button
              aria-label="Año siguiente"
              className="absolute right-0 top-0 inline-flex size-8 items-center justify-center rounded-md text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:pointer-events-none disabled:opacity-35"
              disabled={!canGoNextYear}
              onClick={() => updateMonth(new Date(activeYear + 1, activeMonthIndex, 1))}
              type="button"
            >
              <ChevronRight aria-hidden="true" className="size-4" />
            </button>
          </div>

          <div
            aria-label={`Meses de ${activeYear}`}
            className="grid grid-cols-4 gap-1.5"
            role="group"
          >
            {shortMonths.map((label, monthIndex) => {
              const outOfRange = isMonthOutOfRange(activeYear, monthIndex, startMonth, endMonth);
              const isSelected = monthIndex === activeMonthIndex;
              const isCurrentMonth =
                activeYear === currentToday.getFullYear() && monthIndex === currentToday.getMonth();

              return (
                <button
                  aria-current={isCurrentMonth ? "date" : undefined}
                  aria-pressed={isSelected}
                  className={cn(
                    "flex h-10 items-center justify-center rounded-md text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:pointer-events-none disabled:opacity-35",
                    isSelected
                      ? "bg-primary font-semibold text-primary-foreground hover:bg-primary-hover"
                      : isCurrentMonth
                        ? "font-bold text-primary hover:bg-muted"
                        : "text-foreground hover:bg-muted",
                  )}
                  disabled={outOfRange}
                  key={label}
                  onClick={() => {
                    updateMonth(new Date(activeYear, monthIndex, 1));
                    setView("days");
                  }}
                  type="button"
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  if (view === "years") {
    const decadeStart = Math.floor(activeYear / 10) * 10;
    const decadeEnd = decadeStart + 9;
    const decadeYears = Array.from({ length: 12 }, (_, idx) => decadeStart - 1 + idx);
    const canGoPrevDecade = !startMonth || decadeStart > startMonth.getFullYear();
    const canGoNextDecade = !endMonth || decadeEnd < endMonth.getFullYear();

    return (
      <div className={cn("w-fit rounded-xl border border-border bg-surface p-3", className)}>
        <div className="w-63 space-y-3">
          <div className="relative flex h-8 items-center justify-center">
            <button
              aria-label="Década anterior"
              className="absolute left-0 top-0 inline-flex size-8 items-center justify-center rounded-md text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:pointer-events-none disabled:opacity-35"
              disabled={!canGoPrevDecade}
              onClick={() => updateMonth(new Date(activeYear - 10, activeMonthIndex, 1))}
              type="button"
            >
              <ChevronLeft aria-hidden="true" className="size-4" />
            </button>
            <button
              aria-label="Volver al calendario de días"
              className="inline-flex h-7 items-center rounded-md px-2.5 text-sm font-semibold tabular-nums text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
              onClick={() => setView("days")}
              type="button"
            >
              {decadeStart}–{decadeEnd}
            </button>
            <button
              aria-label="Década siguiente"
              className="absolute right-0 top-0 inline-flex size-8 items-center justify-center rounded-md text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:pointer-events-none disabled:opacity-35"
              disabled={!canGoNextDecade}
              onClick={() => updateMonth(new Date(activeYear + 10, activeMonthIndex, 1))}
              type="button"
            >
              <ChevronRight aria-hidden="true" className="size-4" />
            </button>
          </div>

          <div
            aria-label={`Años ${decadeStart} a ${decadeEnd}`}
            className="grid grid-cols-4 gap-1.5"
            role="group"
          >
            {decadeYears.map((candidateYear) => {
              const outOfRange = isYearOutOfRange(candidateYear, startMonth, endMonth);
              const isSelected = candidateYear === activeYear;
              const isOutsideDecade = candidateYear < decadeStart || candidateYear > decadeEnd;
              const isCurrentYear = candidateYear === currentToday.getFullYear();

              return (
                <button
                  aria-current={isCurrentYear ? "date" : undefined}
                  aria-pressed={isSelected}
                  className={cn(
                    "flex h-10 items-center justify-center rounded-md text-xs font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:pointer-events-none disabled:opacity-35",
                    isSelected
                      ? "bg-primary font-semibold text-primary-foreground hover:bg-primary-hover"
                      : isCurrentYear
                        ? "font-bold text-primary hover:bg-muted"
                        : isOutsideDecade
                          ? "text-muted-foreground opacity-65 hover:bg-muted"
                          : "text-foreground hover:bg-muted",
                  )}
                  disabled={outOfRange}
                  key={candidateYear}
                  onClick={() => {
                    updateMonth(new Date(candidateYear, activeMonthIndex, 1));
                    setView("months");
                  }}
                  type="button"
                >
                  {candidateYear}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  return (
    <DayPicker
      {...props}
      captionLayout={captionLayout}
      className={cn("w-fit rounded-xl border border-border bg-surface p-3", className)}
      classNames={{
        months: "flex flex-col gap-4 sm:flex-row",
        month: "relative space-y-3",
        month_caption: "relative mx-9 flex h-8 items-center justify-center",
        caption_label: "text-sm font-semibold text-foreground",
        button_previous:
          "absolute left-0 top-0 inline-flex size-8 items-center justify-center rounded-md text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus aria-disabled:pointer-events-none aria-disabled:opacity-35",
        button_next:
          "absolute right-0 top-0 inline-flex size-8 items-center justify-center rounded-md text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus aria-disabled:pointer-events-none aria-disabled:opacity-35",
        month_grid: "w-full border-collapse",
        weekdays: "flex",
        weekday: "w-9 text-center text-xs font-medium text-muted-foreground",
        week: "mt-2 flex w-full",
        day: "relative size-9 p-0 text-center text-sm",
        day_button:
          "size-9 rounded-md hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
        selected: "rounded-md bg-primary text-primary-foreground hover:bg-primary-hover",
        today: "font-bold text-primary",
        outside: "text-muted-foreground opacity-50",
        disabled: "text-muted-foreground opacity-40",
        range_middle: "rounded-none bg-primary/10",
        range_start: "rounded-l-md bg-primary text-primary-foreground",
        range_end: "rounded-r-md bg-primary text-primary-foreground",
        ...classNames,
      }}
      components={{
        CaptionLabel: ({ children, className: labelClass, ...labelProps }) => {
          const text =
            typeof children === "string"
              ? children.charAt(0).toUpperCase() + children.slice(1)
              : children;
          return (
            <span className={labelClass} {...labelProps}>
              {canDrillUp ? (
                <button
                  aria-label="Cambiar mes o año"
                  className="inline-flex h-7 items-center rounded-md px-2 text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                  onClick={() => setView("months")}
                  type="button"
                >
                  {text}
                </button>
              ) : (
                text
              )}
            </span>
          );
        },
        Chevron: ({ className: iconClass, orientation }) => {
          const Icon =
            orientation === "left"
              ? ChevronLeft
              : orientation === "right"
                ? ChevronRight
                : orientation === "up"
                  ? ChevronUp
                  : ChevronDown;
          return <Icon aria-hidden="true" className={cn("size-4", iconClass)} />;
        },
        ...components,
      }}
      labels={{
        labelMonthDropdown: () => "Seleccionar mes",
        labelYearDropdown: () => "Seleccionar año",
        labelPrevious: () => "Mes anterior",
        labelNext: () => "Mes siguiente",
        ...labels,
      }}
      locale={locale}
      month={displayedMonth}
      navLayout={navLayout}
      onMonthChange={updateMonth}
    />
  );
}
