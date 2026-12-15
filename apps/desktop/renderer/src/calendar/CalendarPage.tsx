import {
  ApplicationError,
  CalendarApplicationService,
  type CalendarGateway,
} from "@lobbycontrol/application";
import type { CalendarEventsInput } from "@lobbycontrol/contracts";
import {
  Button,
  ErrorState,
  StatusIndicator,
  TableSkeleton,
  UniversalFilterBar,
  UniversalPageLayout,
  cn,
  type EditorialTabItem,
  type FilterTokenDef,
} from "@lobbycontrol/ui";
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Inbox,
  PanelRightClose,
  PanelRightOpen,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useSession } from "../session/SessionContext";
import { formatDisplayFolio, formatShortDate } from "../shared/status-semantics";
import { useDelayedLoading } from "../shared/use-delayed-loading";
import {
  CalendarDossierInspector,
  EventStatusDot,
  type AgendaTab,
} from "./CalendarDossierInspector";
import {
  extractCalendarTime,
  markCalendarConflicts,
  resolvePublicationDisplay,
  type CalendarEventView,
} from "./calendar-conflicts";

const WEEKDAY_HEADERS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes"] as const;
const MAX_VISIBLE_MONTH_EVENTS = 3;

const AGENDA_TABS: ReadonlyArray<EditorialTabItem<AgendaTab>> = [
  { id: "mes", label: "Mes (L–V)" },
  { id: "semana", label: "Semana (L–V)" },
  { id: "dia", label: "Día" },
];

function defaultService(): CalendarApplicationService {
  const gateway: CalendarGateway = window.lobbyControl.calendar;
  return new CalendarApplicationService(gateway);
}

function localDate(value: Date): string {
  return [
    value.getFullYear(),
    String(value.getMonth() + 1).padStart(2, "0"),
    String(value.getDate()).padStart(2, "0"),
  ].join("-");
}

function parseDate(value: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (!match) return new Date(1970, 0, 1, 12);
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
}

function addDays(value: Date, days: number): Date {
  const next = new Date(value);
  next.setDate(next.getDate() + days);
  return next;
}

function mondayOfWeek(value: Date): Date {
  return addDays(value, value.getDay() === 0 ? -6 : 1 - value.getDay());
}

function periodRange(
  active: Date,
  tab: AgendaTab,
): Pick<CalendarEventsInput, "startDate" | "endDate"> {
  if (tab === "dia") {
    const date = localDate(active);
    return { startDate: date, endDate: date };
  }
  if (tab === "semana") {
    const monday = mondayOfWeek(active);
    return { startDate: localDate(monday), endDate: localDate(addDays(monday, 4)) };
  }
  const first = new Date(active.getFullYear(), active.getMonth(), 1, 12);
  const last = new Date(active.getFullYear(), active.getMonth() + 1, 0, 12);
  const start = mondayOfWeek(first);
  const end = addDays(last, last.getDay() === 0 ? 0 : 7 - last.getDay());
  return { startDate: localDate(start), endDate: localDate(end) };
}

function monthWeekdayWeeks(active: Date): ReadonlyArray<ReadonlyArray<Date>> {
  const { startDate, endDate } = periodRange(active, "mes");
  const weeks: Date[][] = [];
  let cursor = parseDate(startDate);
  const stop = parseDate(endDate);
  while (cursor <= stop) {
    const monday = mondayOfWeek(cursor);
    weeks.push([0, 1, 2, 3, 4].map((offset) => addDays(monday, offset)));
    cursor = addDays(monday, 7);
  }
  return weeks;
}

function weekWorkdays(active: Date): ReadonlyArray<Date> {
  const monday = mondayOfWeek(active);
  return [0, 1, 2, 3, 4].map((offset) => addDays(monday, offset));
}

function periodTitle(active: Date, tab: AgendaTab): string {
  if (tab === "mes") {
    const label = new Intl.DateTimeFormat("es-CL", { month: "long", year: "numeric" }).format(
      active,
    );
    return label.charAt(0).toUpperCase() + label.slice(1);
  }
  if (tab === "dia") {
    const label = new Intl.DateTimeFormat("es-CL", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    }).format(active);
    return label.charAt(0).toUpperCase() + label.slice(1);
  }
  const days = weekWorkdays(active);
  return `${formatShortDate(localDate(days[0] ?? active))} al ${formatShortDate(
    localDate(days[4] ?? active),
  )}`;
}

function weekdayColumnLabel(date: Date): { readonly weekday: string; readonly dayMonth: string } {
  const weekday = new Intl.DateTimeFormat("es-CL", { weekday: "long" }).format(date);
  const dayMonth = new Intl.DateTimeFormat("es-CL", { day: "numeric", month: "short" }).format(
    date,
  );
  return {
    weekday: weekday.charAt(0).toUpperCase() + weekday.slice(1),
    dayMonth,
  };
}

function eventRowLabel(event: CalendarEventView): string {
  return `${extractCalendarTime(event.scheduledAt)} · ${event.folio ?? "S/F"} · ${
    event.sujetoPasivo ?? "Sin sujeto pasivo"
  }`;
}

function resolveMatterPreview(event: CalendarEventView): string | null {
  const detail = event.detalleMateria?.trim();
  if (detail) return detail;
  const matter = event.materia?.trim();
  return matter || null;
}

function publicFailure(caught: unknown): ApplicationError {
  return caught instanceof ApplicationError
    ? caught
    : new ApplicationError(
        "CALENDAR_UNAVAILABLE",
        "No fue posible cargar el calendario.",
        true,
        crypto.randomUUID(),
      );
}

/**
 * Vista de agenda operativa con modos mes, semana (lunes a viernes) y día,
 * detección de solapamientos horarios y panel inspector sincronizado por selección.
 *
 * @param props - Propiedades opcionales de configuración inicial.
 * @param props.service - Servicio de aplicación inyectable para pruebas o fuentes alternativas.
 * @param props.initialDate - Fecha inicial de apertura en lugar de la fecha actual.
 */
export function CalendarPage({
  initialDate,
  service: suppliedService,
}: {
  readonly service?: CalendarApplicationService | undefined;
  readonly initialDate?: Date | undefined;
}) {
  const { session } = useSession();
  const service = useMemo(() => suppliedService ?? defaultService(), [suppliedService]);
  const [searchParams, setSearchParams] = useSearchParams();
  const urlTab = searchParams.get("tab");
  const tab: AgendaTab =
    urlTab === "dia" || urlTab === "semana" || urlTab === "mes" ? urlTab : "mes";

  const setTab = useCallback(
    (next: AgendaTab) => {
      setSearchParams(
        (prev) => {
          const updated = new URLSearchParams(prev);
          if (next === "mes") {
            updated.delete("tab");
          } else {
            updated.set("tab", next);
          }
          return updated;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  const [activeDate, setActiveDate] = useState(() => initialDate ?? new Date());
  const [selectedDate, setSelectedDate] = useState(() => initialDate ?? new Date());
  const [searchDraft, setSearchDraft] = useState("");
  const [search, setSearch] = useState("");
  const [validity, setValidity] = useState<CalendarEventsInput["validity"]>("all");
  const [items, setItems] = useState<readonly CalendarEventView[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [inspectorDayFocus, setInspectorDayFocus] = useState(false);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<ApplicationError | null>(null);
  const requestVersion = useRef(0);
  const todayIso = localDate(new Date());

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch((prev) => {
        const trimmed = searchDraft.trim();
        return prev === trimmed ? prev : trimmed;
      });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchDraft]);

  const range = useMemo(() => periodRange(activeDate, tab), [activeDate, tab]);
  const query = useMemo<CalendarEventsInput>(
    () => ({ ...range, search, validity }),
    [range, search, validity],
  );

  const load = useCallback(async () => {
    // Descarta respuestas obsoletas si el usuario cambia de rango, vista o búsqueda antes de resolver IPC.
    const version = ++requestVersion.current;
    setLoading(true);
    setError(null);
    try {
      const result = await service.list(query);
      if (requestVersion.current === version) {
        setItems(markCalendarConflicts(result.items));
        setHasLoaded(true);
      }
    } catch (caught) {
      if (requestVersion.current === version) {
        setItems([]);
        setError(publicFailure(caught));
      }
    } finally {
      if (requestVersion.current === version) setLoading(false);
    }
  }, [query, service]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
      requestVersion.current += 1;
    };
  }, [load, session?.representation?.rut]);

  const byDate = useMemo(() => {
    const grouped = new Map<string, CalendarEventView[]>();
    for (const item of items) {
      const key = item.scheduledAt.slice(0, 10);
      const bucket = grouped.get(key);
      if (bucket) bucket.push(item);
      else grouped.set(key, [item]);
    }
    for (const bucket of grouped.values()) {
      bucket.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
    }
    return grouped;
  }, [items]);

  const searchSuggestions = useMemo(() => {
    const unique = new Set<string>();
    for (const item of items) {
      if (item.sujetoPasivo) unique.add(item.sujetoPasivo);
      if (item.folio) unique.add(item.folio);
      if (item.sujetoActivo) unique.add(item.sujetoActivo);
    }
    return [...unique].slice(0, 40);
  }, [items]);

  const tokens = useMemo<ReadonlyArray<FilterTokenDef>>(
    () => [
      {
        id: "validity",
        label: "Vigencia",
        activeLabel: false,
        kind: "select",
        value: validity === "all" ? "" : validity,
        options: [
          { value: "current", label: "Vigentes" },
          { value: "expired", label: "No vigentes" },
        ],
        onChange: (next) => setValidity((next || "all") as CalendarEventsInput["validity"]),
        onClear: () => setValidity("all"),
      },
    ],
    [validity],
  );

  const navigate = (direction: -1 | 1) => {
    const next = new Date(activeDate);
    if (tab === "mes") next.setMonth(next.getMonth() + direction, 1);
    else next.setDate(next.getDate() + direction * (tab === "semana" ? 7 : 1));
    setActiveDate(next);
    setSelectedDate(next);
    setSelectedEventId(null);
    setInspectorDayFocus(false);
  };

  const goToday = () => {
    const today = new Date();
    setActiveDate(today);
    setSelectedDate(today);
    setSelectedEventId(null);
    setInspectorDayFocus(false);
  };

  const nextUpcomingEvent = useMemo(() => {
    if (items.length === 0) return null;
    const sorted = [...items].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
    return sorted.find((item) => item.scheduledAt.slice(0, 10) >= todayIso) ?? null;
  }, [items, todayIso]);

  const selectEvent = (ev: CalendarEventView) => {
    setSelectedDate(parseDate(ev.scheduledAt));
    setSelectedEventId(ev.id);
    setInspectorDayFocus(false);
    setInspectorOpen(true);
  };

  const selectDayInInspector = (day: Date) => {
    const iso = localDate(day);
    const list = byDate.get(iso) ?? [];
    setSelectedDate(day);
    setSelectedEventId(list[0]?.id ?? null);
    setInspectorDayFocus(true);
    setInspectorOpen(true);
  };

  const selectedDateIso = localDate(selectedDate);
  // Resuelve el evento activo con fallback al siguiente evento futuro cuando no hay selección manual.
  const effectiveInspectorTarget = useMemo(() => {
    if (tab === "dia") {
      const dayEvents = byDate.get(selectedDateIso) ?? [];
      const active =
        (selectedEventId ? dayEvents.find((e) => e.id === selectedEventId) : undefined) ??
        dayEvents[0] ??
        null;
      return { dayIso: selectedDateIso, dayEvents, activeEvent: active };
    }

    const matchedById = selectedEventId
      ? items.find((item) => item.id === selectedEventId)
      : undefined;
    if (matchedById) {
      const dayIso = matchedById.scheduledAt.slice(0, 10);
      return { dayIso, dayEvents: byDate.get(dayIso) ?? [], activeEvent: matchedById };
    }

    const currentDayEvents = byDate.get(selectedDateIso) ?? [];
    if (currentDayEvents.length > 0 || inspectorDayFocus) {
      return {
        dayIso: selectedDateIso,
        dayEvents: currentDayEvents,
        activeEvent: currentDayEvents[0] ?? null,
      };
    }

    const fallback = nextUpcomingEvent ?? items[0] ?? null;
    if (fallback) {
      const dayIso = fallback.scheduledAt.slice(0, 10);
      return { dayIso, dayEvents: byDate.get(dayIso) ?? [], activeEvent: fallback };
    }

    return {
      dayIso: selectedDateIso,
      dayEvents: [] as readonly CalendarEventView[],
      activeEvent: null as CalendarEventView | null,
    };
  }, [byDate, inspectorDayFocus, items, nextUpcomingEvent, selectedDateIso, selectedEventId, tab]);

  const {
    activeEvent,
    dayEvents: effectiveDayEvents,
    dayIso: effectiveDayIso,
  } = effectiveInspectorTarget;

  const previewScopeKey = `${todayIso}|${validity}|${search}|${session?.representation?.rut ?? ""}`;
  const shouldLookupNextMeeting =
    tab === "dia" &&
    selectedDateIso === todayIso &&
    hasLoaded &&
    !loading &&
    !error &&
    effectiveDayEvents.length === 0;
  const [nextMeetingState, setNextMeetingState] = useState<{
    readonly key: string;
    readonly event: CalendarEventView | null;
  } | null>(null);

  // Busca la próxima reunión futura solo cuando el día de hoy está vacío en vista Día.
  useEffect(() => {
    if (!shouldLookupNextMeeting) return;
    let active = true;
    const lookaheadStart = localDate(addDays(parseDate(todayIso), 1));
    const lookaheadEnd = localDate(addDays(parseDate(todayIso), 180));

    void service
      .list({
        startDate: lookaheadStart,
        endDate: lookaheadEnd,
        validity,
        search,
      })
      .then((res) => {
        if (!active) return;
        const nextFuture =
          [...markCalendarConflicts(res.items)]
            .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
            .find((ev) => ev.scheduledAt.slice(0, 10) > todayIso) ?? null;
        setNextMeetingState({ key: previewScopeKey, event: nextFuture });
      })
      .catch(() => {
        if (!active) return;
        setNextMeetingState({ key: previewScopeKey, event: null });
      });

    return () => {
      active = false;
    };
  }, [previewScopeKey, search, service, shouldLookupNextMeeting, todayIso, validity]);

  const nextMeetingPreview =
    shouldLookupNextMeeting && nextMeetingState?.key === previewScopeKey
      ? nextMeetingState.event
      : null;

  const openNextMeetingPreview = () => {
    if (!nextMeetingPreview) return;
    const targetDate = parseDate(nextMeetingPreview.scheduledAt);
    setActiveDate(targetDate);
    setSelectedDate(targetDate);
    setSelectedEventId(nextMeetingPreview.id);
    setInspectorDayFocus(false);
    setInspectorOpen(true);
    setTab("dia");
  };

  const stepDayEvent = (delta: -1 | 1) => {
    if (effectiveDayEvents.length === 0) return;
    const currentIndex = activeEvent
      ? effectiveDayEvents.findIndex((item) => item.id === activeEvent.id)
      : -1;
    const target = effectiveDayEvents[currentIndex === -1 ? 0 : currentIndex + delta];
    if (!target) return;
    setSelectedEventId(target.id);
    setSelectedDate(parseDate(target.scheduledAt));
  };

  const activeDayIndex = activeEvent
    ? effectiveDayEvents.findIndex((item) => item.id === activeEvent.id)
    : -1;

  const monthWeeks = useMemo(() => monthWeekdayWeeks(activeDate), [activeDate]);
  const weekDays = useMemo(() => weekWorkdays(activeDate), [activeDate]);

  const mainColClass = !inspectorOpen
    ? "col-span-12 min-w-0"
    : tab === "dia"
      ? "col-span-12 min-w-0 lg:col-span-7"
      : "col-span-12 min-w-0 lg:col-span-8";
  const sideColClass =
    tab === "dia" ? "col-span-12 min-w-0 lg:col-span-5" : "col-span-12 min-w-0 lg:col-span-4";

  const isInitialLoading = loading && !hasLoaded;
  const showDelayedLoading = useDelayedLoading(loading, 140);

  return (
    <UniversalPageLayout
      activeTab={tab}
      fillViewport
      loading={showDelayedLoading}
      onTabChange={(next) => {
        setInspectorDayFocus(false);
        setTab(next);
      }}
      tabs={AGENDA_TABS}
      title="Agenda de Audiencias"
      {...(tab !== "dia"
        ? {
            headerAccessory: (
              <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="inline-block size-2 rounded-full bg-success"
                  />
                  <span>Vigente</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="inline-block size-2 rounded-full bg-muted-foreground/55"
                  />
                  <span>Histórica</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="inline-block size-2 rounded-full bg-warning"
                  />
                  <span>Choque &lt;30m</span>
                </span>
                <span className="inline-flex items-center gap-1.5 border-l border-border pl-3">
                  <span
                    aria-hidden="true"
                    className="inline-block size-2.5 rounded-sm border border-primary bg-primary/10"
                  />
                  <span>Hoy / Seleccionada</span>
                </span>
              </div>
            ),
          }
        : {})}
      filterBar={
        <UniversalFilterBar
          hideCount
          onClearAll={() => {
            setSearchDraft("");
            setSearch("");
            setValidity("all");
          }}
          onSearchChange={setSearchDraft}
          searchPlaceholder="Folio, Sujeto Pasivo o Solicitante"
          searchSuggestions={searchSuggestions}
          searchValue={searchDraft}
          tokens={tokens}
          totalCount={null}
        />
      }
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-border/70 pb-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-base font-bold tracking-tight text-foreground">
            {periodTitle(activeDate, tab)}
          </h2>
          {hasLoaded ? (
            <span className="rounded-full border border-border bg-muted/40 px-2.5 py-0.5 font-mono text-xs font-medium text-muted-foreground">
              {items.length} {items.length === 1 ? "audiencia" : "audiencias"}
            </span>
          ) : null}
          <div className="inline-flex items-center overflow-hidden rounded border border-border bg-surface text-xs">
            <button
              aria-label="Período anterior"
              className="px-2 py-1 text-foreground transition-colors hover:bg-muted/50"
              onClick={() => navigate(-1)}
              type="button"
            >
              <ChevronLeft aria-hidden="true" className="size-3.5" />
            </button>
            <button
              className="border-x border-border px-2.5 py-1 text-foreground transition-colors hover:bg-muted/50"
              onClick={goToday}
              type="button"
            >
              Hoy
            </button>
            <button
              aria-label="Siguiente período"
              className="px-2 py-1 text-foreground transition-colors hover:bg-muted/50"
              onClick={() => navigate(1)}
              type="button"
            >
              <ChevronRight aria-hidden="true" className="size-3.5" />
            </button>
          </div>
        </div>
        <button
          aria-pressed={inspectorOpen}
          className={cn(
            "inline-flex items-center gap-1.5 rounded border px-2.5 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
            inspectorOpen
              ? "border-border bg-surface text-muted-foreground hover:text-foreground"
              : "border-primary/40 bg-primary/5 font-medium text-primary hover:bg-primary/10",
          )}
          onClick={() => setInspectorOpen((prev) => !prev)}
          type="button"
        >
          {inspectorOpen ? (
            <>
              <PanelRightClose aria-hidden="true" className="size-3.5" />
              <span>Ocultar panel</span>
            </>
          ) : (
            <>
              <PanelRightOpen aria-hidden="true" className="size-3.5" />
              <span>Mostrar panel</span>
            </>
          )}
        </button>
      </div>
      {error && !hasLoaded ? (
        <div className="pt-4">
          <ErrorState
            action={
              <Button onClick={() => void load()} size="sm" variant="secondary">
                Reintentar
              </Button>
            }
            description={error.message}
            title="Calendario no disponible"
          />
        </div>
      ) : isInitialLoading ? (
        <div className="pt-4">
          <TableSkeleton visible={showDelayedLoading} />
        </div>
      ) : (
        <>
          {error ? (
            <div
              className="mt-2 flex shrink-0 items-center justify-between gap-3 rounded-lg border border-danger/40 bg-danger-soft px-3 py-2 text-xs text-danger-strong"
              role="alert"
            >
              <span>{error.message}</span>
              <Button onClick={() => void load()} size="sm" variant="secondary">
                Reintentar
              </Button>
            </div>
          ) : null}
          <div
            className={cn(
              "grid grid-cols-12 gap-5 pt-2 lg:min-h-0 lg:flex-1 lg:grid-rows-1",
              loading
                ? "opacity-65 transition-opacity duration-150 motion-reduce:transition-none"
                : "lc-view-enter",
            )}
          >
            <div className={cn(mainColClass, "min-h-0 lg:flex lg:h-full lg:flex-col")}>
              {tab === "mes" ? (
                <section
                  aria-label="Calendario mensual de lunes a viernes"
                  className="flex flex-col overflow-hidden rounded-lg border border-border bg-surface lg:h-full lg:min-h-0"
                >
                  <div className="grid shrink-0 grid-cols-5 border-b border-border bg-muted/40 py-1.5 text-xs font-semibold text-foreground">
                    {WEEKDAY_HEADERS.map((weekday) => (
                      <div className="px-2.5" key={weekday}>
                        {weekday}
                      </div>
                    ))}
                  </div>
                  <div className="divide-y divide-border lg:grid lg:min-h-0 lg:flex-1 lg:auto-rows-fr lg:overflow-y-auto">
                    {monthWeeks.map((week) => {
                      const firstDay = week[0];
                      return (
                        <div
                          className="grid grid-cols-5 divide-x divide-border"
                          key={firstDay ? localDate(firstDay) : "week"}
                        >
                          {week.map((day) => {
                            const iso = localDate(day);
                            const isToday = iso === todayIso;
                            const isSelectedDay = iso === effectiveDayIso && inspectorOpen;
                            const dayList = byDate.get(iso) ?? [];
                            const inActiveMonth = day.getMonth() === activeDate.getMonth();
                            const visibleSlice = dayList.slice(0, MAX_VISIBLE_MONTH_EVENTS);
                            const hiddenCount = dayList.length - visibleSlice.length;
                            const hasConflict = dayList.some((ev) => Boolean(ev.conflict));

                            return (
                              <div
                                className={cn(
                                  "flex min-h-24 min-w-0 flex-col justify-between gap-1 p-1.5 transition-colors",
                                  isToday
                                    ? "bg-primary/5"
                                    : isSelectedDay
                                      ? "bg-muted/35"
                                      : !inActiveMonth
                                        ? "bg-muted/20 opacity-75"
                                        : "bg-surface",
                                )}
                                key={iso}
                              >
                                <div className="flex items-center justify-between gap-1">
                                  <button
                                    aria-label={`Ver día ${formatShortDate(iso)}`}
                                    className={cn(
                                      "inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
                                      isToday
                                        ? "bg-primary font-bold text-primary-foreground"
                                        : isSelectedDay
                                          ? "border border-primary font-bold text-primary"
                                          : inActiveMonth
                                            ? "font-semibold text-foreground hover:underline"
                                            : "text-muted-foreground hover:underline",
                                    )}
                                    onClick={() => selectDayInInspector(day)}
                                    type="button"
                                  >
                                    <span>{day.getDate()}</span>
                                    {isToday ? <span className="font-sans">· Hoy</span> : null}
                                  </button>
                                  {hasConflict ? (
                                    <span
                                      className="rounded bg-warning-soft px-1.5 py-0.5 font-mono text-xs font-semibold text-warning-strong"
                                      title="Choque horario menor a 30 minutos"
                                    >
                                      ⚠ &lt;30m
                                    </span>
                                  ) : dayList.length > 0 ? (
                                    <span className="font-mono text-xs text-muted-foreground">
                                      {dayList.length}
                                    </span>
                                  ) : null}
                                </div>

                                <div className="flex flex-1 flex-col gap-1">
                                  {visibleSlice.map((ev) => {
                                    const isSelected = activeEvent?.id === ev.id && inspectorOpen;
                                    return (
                                      <button
                                        aria-label={eventRowLabel(ev)}
                                        aria-pressed={isSelected}
                                        className={cn(
                                          "flex w-full items-center gap-1.5 rounded border px-1.5 py-0.5 text-left text-xs leading-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
                                          isSelected
                                            ? "border-primary bg-primary/10 ring-1 ring-primary"
                                            : ev.conflict
                                              ? "border-border border-l-4 border-l-warning bg-surface hover:bg-warning-soft/40"
                                              : "border-border bg-surface hover:border-primary/50 hover:bg-muted/25",
                                        )}
                                        key={ev.id}
                                        onClick={() => selectEvent(ev)}
                                        title={eventRowLabel(ev)}
                                        type="button"
                                      >
                                        <EventStatusDot event={ev} />
                                        <span
                                          className={cn(
                                            "shrink-0 font-mono font-semibold tabular-nums",
                                            isSelected ? "text-primary" : "text-foreground",
                                          )}
                                        >
                                          {extractCalendarTime(ev.scheduledAt)}
                                        </span>
                                        <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                                          {ev.sujetoPasivo ?? "Sin sujeto pasivo"}
                                        </span>
                                        {ev.conflict ? (
                                          <span className="shrink-0 font-mono text-xs font-semibold text-warning-strong">
                                            ⚠
                                          </span>
                                        ) : null}
                                      </button>
                                    );
                                  })}
                                  {hiddenCount > 0 ? (
                                    <button
                                      className="mt-auto text-left font-mono text-xs font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                                      onClick={() => selectDayInInspector(day)}
                                      type="button"
                                    >
                                      +{hiddenCount} más en panel →
                                    </button>
                                  ) : null}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {tab === "semana" ? (
                <section
                  aria-label="Agenda semanal de lunes a viernes"
                  className="grid grid-cols-1 divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface md:grid-cols-5 md:divide-x md:divide-y-0 lg:h-full lg:min-h-0"
                >
                  {weekDays.map((day) => {
                    const iso = localDate(day);
                    const isToday = iso === todayIso;
                    const dayList = byDate.get(iso) ?? [];
                    const { dayMonth, weekday } = weekdayColumnLabel(day);

                    return (
                      <div
                        className="flex min-h-64 min-w-0 flex-col lg:h-full lg:min-h-0"
                        key={iso}
                      >
                        <div
                          className={cn(
                            "flex shrink-0 items-center justify-between border-b border-border px-3 py-2.5",
                            isToday ? "bg-primary/5" : "bg-muted/35",
                          )}
                        >
                          <button
                            className="text-left hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                            onClick={() => selectDayInInspector(day)}
                            type="button"
                          >
                            <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                              <span>{weekday}</span>
                              {isToday ? (
                                <span className="rounded-full bg-primary px-1.5 py-0.5 font-mono text-xs text-primary-foreground">
                                  Hoy
                                </span>
                              ) : null}
                            </div>
                            <div
                              className={cn(
                                "font-mono text-xs",
                                isToday ? "font-bold text-primary" : "text-muted-foreground",
                              )}
                            >
                              {dayMonth}
                            </div>
                          </button>
                          <span className="rounded-full border border-border bg-surface px-2 py-0.5 font-mono text-xs font-semibold text-muted-foreground">
                            {dayList.length}
                          </span>
                        </div>

                        <div className="flex flex-1 flex-col gap-2 p-2 lg:min-h-0 lg:overflow-y-auto">
                          {dayList.length === 0 ? (
                            <div className="flex flex-1 items-center justify-center p-4 text-center text-xs text-muted-foreground">
                              Sin audiencias
                            </div>
                          ) : (
                            dayList.map((ev) => {
                              const isSelected = activeEvent?.id === ev.id && inspectorOpen;
                              return (
                                <button
                                  aria-label={eventRowLabel(ev)}
                                  aria-pressed={isSelected}
                                  className={cn(
                                    "flex flex-col gap-1 rounded-md border p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
                                    isSelected
                                      ? "border-primary bg-primary/10 ring-1 ring-primary"
                                      : ev.conflict
                                        ? "border-border border-l-4 border-l-warning bg-warning-soft/35 hover:bg-warning-soft/60"
                                        : "border-border bg-surface hover:border-primary/50 hover:bg-muted/25",
                                  )}
                                  key={ev.id}
                                  onClick={() => selectEvent(ev)}
                                  title={eventRowLabel(ev)}
                                  type="button"
                                >
                                  <div className="flex items-center justify-between gap-1.5 font-mono text-xs">
                                    <span
                                      className={cn(
                                        "inline-flex items-center gap-1.5 font-bold",
                                        isSelected ? "text-primary" : "text-foreground",
                                      )}
                                    >
                                      <EventStatusDot event={ev} />
                                      <span>{extractCalendarTime(ev.scheduledAt)}</span>
                                    </span>
                                    {ev.conflict ? (
                                      <span className="rounded bg-warning-soft px-1.5 py-0.5 text-xs font-semibold text-warning-strong">
                                        ⚠ &lt;30m
                                      </span>
                                    ) : null}
                                  </div>
                                  <div className="text-xs font-semibold leading-snug text-foreground">
                                    {ev.sujetoPasivo ?? "Sin sujeto pasivo"}
                                  </div>
                                  <div className="truncate text-xs text-muted-foreground">
                                    {ev.cleanPosition ?? ev.position ?? "Sin cargo"}
                                  </div>
                                  <div
                                    className="whitespace-nowrap font-mono text-xs text-muted-foreground/80"
                                    title={ev.folio ?? undefined}
                                  >
                                    {formatDisplayFolio(ev.folio)}
                                  </div>
                                </button>
                              );
                            })
                          )}
                        </div>
                      </div>
                    );
                  })}
                </section>
              ) : null}

              {tab === "dia" ? (
                effectiveDayEvents.length === 0 ? (
                  <div className="flex w-full flex-1 flex-col items-center justify-center gap-6 rounded-lg border border-border bg-surface p-8 text-center lg:h-full lg:min-h-0">
                    <div className="grid max-w-md justify-items-center gap-3">
                      <Inbox aria-hidden="true" className="size-8 text-muted-foreground" />
                      <h3 className="font-semibold text-foreground">Día sin audiencias</h3>
                      <p className="text-sm text-muted-foreground">
                        No hay audiencias programadas para esta fecha y filtros.
                      </p>
                    </div>
                    {nextMeetingPreview ? (
                      <section
                        aria-label="Próxima reunión programada"
                        className="w-full max-w-lg rounded-xl border border-dashed border-primary/45 bg-muted/25 p-4 text-left text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2.5">
                          <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold uppercase tracking-wider text-primary">
                            <Calendar aria-hidden="true" className="size-3.5 shrink-0" />
                            <span>Próxima reunión programada</span>
                          </span>
                          <span className="rounded-full border border-border bg-surface px-2.5 py-0.5 font-mono font-semibold text-foreground">
                            {weekdayColumnLabel(parseDate(nextMeetingPreview.scheduledAt)).weekday}{" "}
                            {formatShortDate(nextMeetingPreview.scheduledAt)} ·{" "}
                            {extractCalendarTime(nextMeetingPreview.scheduledAt)} hrs
                          </span>
                        </div>
                        <div className="mt-3 space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span
                              className="whitespace-nowrap font-mono font-bold text-foreground"
                              title={nextMeetingPreview.folio ?? undefined}
                            >
                              {formatDisplayFolio(nextMeetingPreview.folio)}
                            </span>
                            <span className="text-muted-foreground">
                              {nextMeetingPreview.current ? "Vigente" : "Histórica"}
                            </span>
                          </div>
                          <p className="text-sm font-semibold text-foreground">
                            {nextMeetingPreview.sujetoPasivo ?? "Sin sujeto pasivo"}
                          </p>
                          <p className="truncate text-muted-foreground">
                            {nextMeetingPreview.cleanPosition ??
                              nextMeetingPreview.position ??
                              "Sin cargo"}
                          </p>
                          <p className="truncate text-muted-foreground">
                            <span className="font-medium text-foreground">
                              {nextMeetingPreview.sujetoActivo ?? "Sin lobbista"}
                            </span>
                            {nextMeetingPreview.represented
                              ? ` · ${nextMeetingPreview.represented}`
                              : " · Particular"}
                          </p>
                        </div>
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2.5">
                          <span className="text-muted-foreground">
                            Corresponde a otra fecha distinta a la consultada.
                          </span>
                          <Button onClick={openNextMeetingPreview} size="sm" variant="secondary">
                            Ir a próxima reunión
                          </Button>
                        </div>
                      </section>
                    ) : null}
                  </div>
                ) : (
                  <div className="flex flex-col overflow-hidden rounded-lg border border-border bg-surface lg:h-full lg:min-h-0">
                    <ol
                      aria-label="Audiencias del día"
                      className="divide-y divide-border lg:min-h-0 lg:flex-1 lg:overflow-y-auto"
                    >
                      {effectiveDayEvents.map((ev) => {
                        const isSelected = activeEvent?.id === ev.id && inspectorOpen;
                        const publication = resolvePublicationDisplay(ev, todayIso);
                        const matterPreview = resolveMatterPreview(ev);
                        return (
                          <li key={ev.id}>
                            <button
                              aria-label={eventRowLabel(ev)}
                              aria-pressed={isSelected}
                              className={cn(
                                "flex w-full items-start gap-4 border-l-4 px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
                                isSelected
                                  ? "border-l-primary bg-primary/8"
                                  : ev.conflict
                                    ? "border-l-warning bg-warning-soft/30 hover:bg-warning-soft/50"
                                    : "border-l-transparent hover:bg-muted/30",
                              )}
                              onClick={() => selectEvent(ev)}
                              type="button"
                            >
                              <div className="w-16 shrink-0 pt-0.5">
                                <div
                                  className={cn(
                                    "flex items-center gap-1.5 font-mono text-sm font-bold",
                                    isSelected ? "text-primary" : "text-foreground",
                                  )}
                                >
                                  <EventStatusDot event={ev} />
                                  <span>{extractCalendarTime(ev.scheduledAt)}</span>
                                </div>
                                {!ev.current ? (
                                  <div className="mt-1 text-xs text-muted-foreground">
                                    Histórica
                                  </div>
                                ) : null}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm font-semibold text-foreground">
                                    {ev.sujetoPasivo ?? "Sin sujeto pasivo"}
                                  </span>
                                  {ev.conflict ? (
                                    <span className="rounded bg-warning-soft px-1.5 py-0.5 font-mono text-xs font-semibold text-warning-strong">
                                      ⚠ Choque &lt;30m
                                    </span>
                                  ) : null}
                                </div>
                                <p className="mt-0.5 truncate text-xs text-muted-foreground">
                                  {ev.cleanPosition ?? ev.position ?? "Sin cargo"}
                                </p>
                                <p className="mt-1 truncate text-xs text-muted-foreground">
                                  <span className="font-medium text-foreground">
                                    {ev.sujetoActivo ?? "Sin lobbista"}
                                  </span>
                                  {ev.represented ? ` · ${ev.represented}` : " · Particular"}
                                </p>
                                {matterPreview ? (
                                  <p className="mt-1 truncate text-xs text-muted-foreground/90">
                                    {matterPreview}
                                  </p>
                                ) : null}
                              </div>
                              <div className="flex shrink-0 flex-col items-end gap-1.5 pt-0.5 text-right">
                                <span
                                  className="whitespace-nowrap font-mono text-xs text-muted-foreground"
                                  title={ev.folio ?? undefined}
                                >
                                  {formatDisplayFolio(ev.folio)}
                                </span>
                                {publication.shortBadgeLabel ? (
                                  <StatusIndicator
                                    label={publication.shortBadgeLabel}
                                    tone={publication.tone}
                                  />
                                ) : null}
                              </div>
                            </button>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                )
              ) : null}
            </div>

            <CalendarDossierInspector
              activeDayIndex={activeDayIndex}
              activeEvent={activeEvent}
              className={sideColClass}
              effectiveDayEvents={effectiveDayEvents}
              effectiveDayIso={effectiveDayIso}
              inspectorDayFocus={inspectorDayFocus}
              onOpenChange={setInspectorOpen}
              onSelectEvent={selectEvent}
              onStepDayEvent={stepDayEvent}
              open={inspectorOpen}
              tab={tab}
              todayIso={todayIso}
            />
          </div>
        </>
      )}
    </UniversalPageLayout>
  );
}
