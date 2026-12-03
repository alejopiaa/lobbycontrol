import {
  ApplicationError,
  CalendarApplicationService,
  type CalendarGateway,
} from "@lobbycontrol/application";
import type { CalendarEventsInput } from "@lobbycontrol/contracts";
import {
  Button,
  EmptyState,
  ErrorState,
  StatusIndicator,
  TableSkeleton,
  UniversalFilterBar,
  UniversalInspectorLayout,
  UniversalPageLayout,
  cn,
  type EditorialTabItem,
  type FilterTokenDef,
  type SemanticTone,
} from "@lobbycontrol/ui";
import {
  AlertTriangle,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  PanelRightClose,
  PanelRightOpen,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useSession } from "../session/SessionContext";
import { CopyableFolio } from "../shared/CopyableFolio";
import { MateriaDetailBlock } from "../shared/MateriaDetailBlock";
import { formatShortDate } from "../shared/status-semantics";
import { useDelayedLoading } from "../shared/use-delayed-loading";
import { markCalendarConflicts, type CalendarEventView } from "./calendar-conflicts";

type AgendaTab = "mes" | "semana" | "dia";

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
  const [date] = value.trim().split(" ");
  const [year, month, day] = (date ?? "").split("-").map(Number);
  return new Date(year || 1970, (month || 1) - 1, day || 1, 12);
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
    return { startDate: localDate(monday), endDate: localDate(addDays(monday, 6)) };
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

function formatInspectorDaySubtitle(iso: string): string {
  const label = new Intl.DateTimeFormat("es-CL", {
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(parseDate(iso));
  return `${label.charAt(0).toUpperCase() + label.slice(1)} · Detalle sin salir del calendario`;
}

function timeOf(value: string): string {
  return value.split(" ")[1]?.slice(0, 5) ?? "00:00";
}

function eventRowLabel(event: CalendarEventView): string {
  return `${timeOf(event.scheduledAt)} · ${event.folio ?? "S/F"} · ${
    event.sujetoPasivo ?? "Sin sujeto pasivo"
  }`;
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

function EventStatusDot({
  event,
}: {
  readonly event: Pick<CalendarEventView, "conflict" | "current">;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block size-2 shrink-0 rounded-full",
        event.conflict ? "bg-warning" : event.current ? "bg-success" : "bg-muted-foreground/55",
      )}
    />
  );
}

function resolvePublicationDisplay(
  event: CalendarEventView,
  todayIso: string,
): {
  readonly label: string;
  readonly tone: SemanticTone;
  readonly detail: string | null;
} {
  if (event.published) {
    const publishedDate = event.publishedAt?.trim();
    return {
      label: "Publicada",
      tone: "success",
      detail:
        publishedDate && publishedDate !== "-"
          ? `Publicada el ${formatShortDate(publishedDate)}`
          : null,
    };
  }
  const rawDeadline = event.publicationDeadline?.trim() ?? "";
  const deadline = rawDeadline && rawDeadline !== "-" ? rawDeadline : null;
  if (event.scheduledAt.slice(0, 10) > todayIso) {
    return {
      label: "Pendiente de publicación",
      tone: "info",
      detail: deadline ? `Lím. ${formatShortDate(deadline)}` : "Audiencia por realizarse",
    };
  }
  if (deadline && deadline.slice(0, 10) < todayIso) {
    return {
      label: "Pendiente de publicación",
      tone: "danger",
      detail: `Fuera de plazo · Lím. ${formatShortDate(deadline)}`,
    };
  }
  return {
    label: "Pendiente de publicación",
    tone: "warning",
    detail: deadline ? `Lím. ${formatShortDate(deadline)}` : null,
  };
}

function EventDossierFields({
  event,
  todayIso,
}: {
  readonly event: CalendarEventView;
  readonly todayIso: string;
}) {
  const publication = resolvePublicationDisplay(event, todayIso);
  return (
    <>
      <dl className="grid gap-4 text-xs sm:grid-cols-2">
        <div>
          <dt className="font-mono uppercase text-muted-foreground">Fecha y hora de agenda</dt>
          <dd className="mt-1 font-mono font-medium text-foreground">
            {formatShortDate(event.scheduledAt)} · {timeOf(event.scheduledAt)} hrs
          </dd>
        </div>
        <div>
          <dt className="font-mono uppercase text-muted-foreground">Publicación</dt>
          <dd className="mt-1">
            <StatusIndicator label={publication.label} tone={publication.tone} />
          </dd>
          {publication.detail ? (
            <dd className="mt-0.5 font-mono text-muted-foreground">{publication.detail}</dd>
          ) : null}
        </div>
        <div className="sm:col-span-2">
          <dt className="font-mono uppercase text-muted-foreground">Sujeto pasivo</dt>
          <dd className="mt-1 font-medium text-foreground">{event.sujetoPasivo ?? "Sin nombre"}</dd>
          <dd className="text-muted-foreground">
            {event.cleanPosition ?? event.position ?? "Sin cargo"}
          </dd>
        </div>
        <div>
          <dt className="font-mono uppercase text-muted-foreground">Sujeto activo</dt>
          <dd className="mt-1 text-foreground">{event.sujetoActivo ?? "Sin lobbista"}</dd>
          {event.sujetoActivoRut ? (
            <dd className="font-mono text-muted-foreground">RUN {event.sujetoActivoRut}</dd>
          ) : null}
        </div>
        <div>
          <dt className="font-mono uppercase text-muted-foreground">Representado</dt>
          <dd className="mt-1 text-foreground">{event.represented ?? "Particular"}</dd>
        </div>
        <MateriaDetailBlock
          asDefinitionList
          detalleMateria={event.detalleMateria}
          materia={event.materia}
        />
      </dl>

      {event.conflict ? (
        <div className="flex items-start gap-2 rounded border border-warning/40 bg-warning-soft p-3 text-xs text-foreground">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>
            <strong>Choque horario:</strong> {event.conflict}
          </span>
        </div>
      ) : null}
    </>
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
    return sorted.find((item) => item.scheduledAt.slice(0, 10) >= todayIso) ?? sorted[0] ?? null;
  }, [items, todayIso]);

  const jumpToNextMeeting = () => {
    if (!nextUpcomingEvent) return;
    const targetDate = parseDate(nextUpcomingEvent.scheduledAt);
    setActiveDate(targetDate);
    setSelectedDate(targetDate);
    setSelectedEventId(nextUpcomingEvent.id);
    setInspectorDayFocus(false);
    setInspectorOpen(true);
    setTab("dia");
  };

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
      : "col-span-12 min-w-0 xl:col-span-8";
  const sideColClass =
    tab === "dia"
      ? "col-span-12 min-w-0 lg:sticky lg:top-2 lg:col-span-5"
      : "col-span-12 min-w-0 xl:sticky xl:top-2 xl:col-span-4";

  const isInitialLoading = loading && !hasLoaded;
  const showDelayedLoading = useDelayedLoading(loading, 140);

  return (
    <UniversalPageLayout
      activeTab={tab}
      loading={showDelayedLoading}
      onTabChange={(next) => {
        setInspectorDayFocus(false);
        setTab(next);
      }}
      tabs={AGENDA_TABS}
      title="Agenda de Audiencias (Lunes a Viernes)"
      headerAccessory={
        <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block size-2 rounded-full bg-success" />
            <span>Vigente</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block size-2 rounded-full bg-muted-foreground/55"
            />
            <span>Histórica / No vigente</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block size-2 rounded-full bg-warning" />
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
      }
      filterBar={
        <UniversalFilterBar
          countLabel="audiencias"
          onSearchChange={setSearchDraft}
          searchPlaceholder="Folio, Sujeto Pasivo o Solicitante"
          searchSuggestions={searchSuggestions}
          searchValue={searchDraft}
          tokens={tokens}
          totalCount={hasLoaded ? items.length : null}
          onClearAll={() => {
            setSearchDraft("");
            setSearch("");
            setValidity("all");
          }}
          extraActions={
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="inline-flex items-center overflow-hidden rounded border border-border bg-surface">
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
              <span className="font-sans text-xs font-semibold text-foreground">
                {periodTitle(activeDate, tab)}
              </span>
              <button
                className="inline-flex items-center gap-1 text-primary underline hover:text-primary-hover disabled:pointer-events-none disabled:opacity-40"
                disabled={!nextUpcomingEvent}
                onClick={jumpToNextMeeting}
                type="button"
              >
                <span>Próxima Reunión</span>
                <ArrowRight aria-hidden="true" className="size-3" />
              </button>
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
          }
        />
      }
    >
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
        <div
          className={cn(
            "grid grid-cols-12 items-start gap-5 pt-2",
            loading
              ? "opacity-65 transition-opacity duration-150 motion-reduce:transition-none"
              : "lc-view-enter",
          )}
        >
          <div className={mainColClass}>
            {tab === "mes" ? (
              <section
                aria-label="Calendario mensual de lunes a viernes"
                className="overflow-hidden rounded-lg border border-border bg-surface"
              >
                <div className="grid grid-cols-5 border-b border-border bg-muted/40 py-2 text-xs font-semibold text-foreground">
                  {WEEKDAY_HEADERS.map((weekday) => (
                    <div className="px-2.5" key={weekday}>
                      {weekday}
                    </div>
                  ))}
                </div>
                <div className="divide-y divide-border">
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
                                "flex min-h-36 flex-col justify-between gap-1.5 p-2 transition-colors",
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
                                    "inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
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

                              <div className="flex flex-1 flex-col gap-1.5">
                                {visibleSlice.map((ev) => {
                                  const isSelected = activeEvent?.id === ev.id && inspectorOpen;
                                  return (
                                    <button
                                      aria-label={eventRowLabel(ev)}
                                      aria-pressed={isSelected}
                                      className={cn(
                                        "w-full rounded border px-2 py-1 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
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
                                      <div className="flex items-center justify-between gap-1 font-mono text-xs">
                                        <span
                                          className={cn(
                                            "inline-flex shrink-0 items-center gap-1 font-semibold",
                                            isSelected ? "text-primary" : "text-foreground",
                                          )}
                                        >
                                          <EventStatusDot event={ev} />
                                          <span>{timeOf(ev.scheduledAt)}</span>
                                        </span>
                                        <span className="truncate text-muted-foreground">
                                          {ev.folio ?? "S/F"}
                                        </span>
                                      </div>
                                      <div className="mt-0.5 truncate font-medium text-foreground">
                                        {ev.sujetoPasivo ?? "Sin sujeto pasivo"}
                                      </div>
                                    </button>
                                  );
                                })}
                                {hiddenCount > 0 ? (
                                  <button
                                    className="mt-auto pt-0.5 text-left font-mono text-xs font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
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
                className="grid grid-cols-1 divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface md:grid-cols-5 md:divide-x md:divide-y-0"
              >
                {weekDays.map((day) => {
                  const iso = localDate(day);
                  const isToday = iso === todayIso;
                  const dayList = byDate.get(iso) ?? [];
                  const { dayMonth, weekday } = weekdayColumnLabel(day);

                  return (
                    <div className="flex min-h-96 flex-col" key={iso}>
                      <div
                        className={cn(
                          "flex items-center justify-between border-b border-border px-3 py-2.5",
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

                      <div className="flex flex-1 flex-col gap-2 p-2">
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
                                    <span>{timeOf(ev.scheduledAt)}</span>
                                  </span>
                                  {ev.conflict ? (
                                    <span className="rounded bg-warning-soft px-1.5 py-0.5 text-xs font-semibold text-warning-strong">
                                      ⚠ &lt;30m
                                    </span>
                                  ) : null}
                                </div>
                                <div className="truncate font-mono text-xs text-muted-foreground">
                                  {ev.folio ?? "Sin folio"}
                                </div>
                                <div className="text-xs font-semibold leading-snug text-foreground">
                                  {ev.sujetoPasivo ?? "Sin sujeto pasivo"}
                                </div>
                                <div className="truncate text-xs text-muted-foreground">
                                  {ev.cleanPosition ?? ev.position ?? "Sin cargo"}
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
                <EmptyState
                  description="No hay audiencias programadas para esta fecha y filtros."
                  title="Día sin audiencias"
                />
              ) : (
                <div className="overflow-hidden rounded-lg border border-border bg-surface">
                  <div className="flex items-center justify-between border-b border-border bg-muted/35 px-4 py-2.5 text-xs font-semibold text-muted-foreground">
                    <span>Agenda cronológica del día ({effectiveDayEvents.length})</span>
                    <span className="font-mono">Hora · Sujeto Pasivo / Solicitante</span>
                  </div>
                  <ol aria-label="Audiencias del día" className="divide-y divide-border">
                    {effectiveDayEvents.map((ev) => {
                      const isSelected = activeEvent?.id === ev.id && inspectorOpen;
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
                                  "font-mono text-xs font-bold",
                                  isSelected ? "text-primary" : "text-foreground",
                                )}
                              >
                                {timeOf(ev.scheduledAt)}
                              </div>
                              <div className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                                <EventStatusDot event={ev} />
                                <span>{ev.current ? "Vigente" : "Hist."}</span>
                              </div>
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-sm font-semibold text-foreground">
                                  {ev.sujetoPasivo ?? "Sin sujeto pasivo"}
                                </span>
                                <span className="font-mono text-xs text-muted-foreground">
                                  {ev.folio ?? "Sin folio"}
                                </span>
                              </div>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {ev.cleanPosition ?? ev.position ?? "Sin cargo"}
                              </p>
                              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                                <span>
                                  Solicitante:{" "}
                                  <strong className="font-medium text-foreground">
                                    {ev.sujetoActivo ?? "Sin lobbista"}
                                  </strong>{" "}
                                  ({ev.represented ?? "Particular"})
                                </span>
                                {ev.conflict ? (
                                  <span className="rounded bg-warning-soft px-1.5 py-0.5 font-mono font-semibold text-warning-strong">
                                    ⚠ Choque &lt;30m
                                  </span>
                                ) : null}
                              </div>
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

          <UniversalInspectorLayout
            ariaLabel="Dossier de audiencia"
            className={cn(sideColClass, "lg:w-full max-h-none")}
            headerActions={
              activeEvent?.folio ? <CopyableFolio folio={activeEvent.folio} iconOnly /> : undefined
            }
            headerBadge={
              effectiveDayEvents.length > 0 ? (
                <span className="rounded-full border border-border bg-surface px-2 py-0.5 font-mono text-xs text-muted-foreground">
                  {effectiveDayEvents.length} en el día
                </span>
              ) : undefined
            }
            headerExtra={
              effectiveDayEvents.length > 1 ? (
                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-muted-foreground">
                      {inspectorDayFocus
                        ? "Todas las audiencias del día"
                        : `Audiencias del día (${activeDayIndex + 1} de ${effectiveDayEvents.length})`}
                    </span>
                    <div className="inline-flex items-center gap-1">
                      <button
                        aria-label="Audiencia anterior del día"
                        className="rounded border border-border bg-surface p-1 text-foreground transition-colors hover:bg-muted/50 disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                        disabled={activeDayIndex <= 0}
                        onClick={() => stepDayEvent(-1)}
                        title="Anterior"
                        type="button"
                      >
                        <ChevronLeft aria-hidden="true" className="size-3.5" />
                      </button>
                      <button
                        aria-label="Siguiente audiencia del día"
                        className="rounded border border-border bg-surface p-1 text-foreground transition-colors hover:bg-muted/50 disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                        disabled={
                          activeDayIndex < 0 || activeDayIndex >= effectiveDayEvents.length - 1
                        }
                        onClick={() => stepDayEvent(1)}
                        title="Siguiente"
                        type="button"
                      >
                        <ChevronRight aria-hidden="true" className="size-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="max-h-40 space-y-1 overflow-y-auto pr-0.5">
                    {effectiveDayEvents.map((ev) => {
                      const isSelected = activeEvent?.id === ev.id;
                      return (
                        <button
                          aria-pressed={isSelected}
                          className={cn(
                            "flex w-full items-center justify-between gap-2 rounded px-2 py-1.5 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
                            isSelected
                              ? "border border-primary bg-primary/10 font-semibold text-foreground"
                              : "border border-transparent text-foreground hover:border-border hover:bg-surface",
                          )}
                          key={ev.id}
                          onClick={() => selectEvent(ev)}
                          type="button"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <EventStatusDot event={ev} />
                            <span
                              className={cn(
                                "shrink-0 font-mono",
                                isSelected ? "font-bold text-primary" : "text-muted-foreground",
                              )}
                            >
                              {timeOf(ev.scheduledAt)}
                            </span>
                            <span className="truncate">
                              {ev.sujetoPasivo ?? "Sin sujeto pasivo"}
                            </span>
                          </span>
                          {ev.conflict ? (
                            <span className="shrink-0 font-mono text-xs font-semibold text-warning-strong">
                              ⚠
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : undefined
            }
            onOpenChange={setInspectorOpen}
            open={inspectorOpen}
            subtitle={formatInspectorDaySubtitle(effectiveDayIso)}
            title={
              activeEvent
                ? `Audiencia ${activeEvent.folio ?? "sin folio"}`
                : `Agenda del ${formatShortDate(effectiveDayIso)}`
            }
          >
            {activeEvent ? (
              <EventDossierFields event={activeEvent} todayIso={todayIso} />
            ) : (
              <div className="py-6 text-center text-xs text-muted-foreground">
                <p className="font-semibold text-foreground">Día sin audiencias</p>
                <p className="mt-1">
                  Selecciona otra fecha o audiencia en el calendario para leer su detalle aquí.
                </p>
              </div>
            )}
          </UniversalInspectorLayout>
        </div>
      )}
    </UniversalPageLayout>
  );
}
