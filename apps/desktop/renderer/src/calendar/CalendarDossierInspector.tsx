import { Button, StatusIndicator, UniversalInspectorLayout, cn } from "@lobbycontrol/ui";
import { AlertTriangle, ChevronLeft, ChevronRight, ExternalLink } from "lucide-react";
import { CopyableFolio } from "../shared/CopyableFolio";
import {
  openExternalPlatformRecord,
  resolveExternalPlatformRecordId,
} from "../shared/external-platform-link";
import { MateriaDetailBlock } from "../shared/MateriaDetailBlock";
import { formatShortDate, hasValidDateValue } from "../shared/status-semantics";
import {
  extractCalendarTime,
  resolvePublicationDisplay,
  type CalendarEventView,
} from "./calendar-conflicts";

/** Modo de visualización activo en la agenda. */
export type AgendaTab = "mes" | "semana" | "dia";

/** Indicador circular de color según estado de vigencia o conflicto horario de la audiencia. */
export function EventStatusDot({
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

function EventDossierFields({
  event,
  todayIso,
}: {
  readonly event: CalendarEventView;
  readonly todayIso: string;
}) {
  const publication = resolvePublicationDisplay(event, todayIso);
  return (
    <div className="space-y-4 text-xs">
      {event.conflict ? (
        <div className="flex items-start gap-2 rounded border border-warning/40 bg-warning-soft p-3 text-xs text-foreground">
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>
            <strong>Choque horario:</strong> {event.conflict}
          </span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 border-b border-border pb-3">
        <div>
          <div className="font-mono text-xs uppercase text-muted-foreground">Sujeto Pasivo</div>
          <div className="mt-0.5 font-semibold text-foreground">
            {event.sujetoPasivo ?? "Sin sujeto pasivo"}
          </div>
          <div className="text-muted-foreground">
            {event.cleanPosition ?? event.position ?? "Sin cargo"}
          </div>
        </div>

        <div>
          <div className="font-mono text-xs uppercase text-muted-foreground">
            Sujeto Activo / Representado
          </div>
          <div className="mt-0.5 font-semibold text-foreground">
            {event.sujetoActivo ?? "Sin lobbista"}
            {event.sujetoActivoRut ? ` (${event.sujetoActivoRut})` : ""}
          </div>
          <div className="text-muted-foreground">{event.represented ?? "Particular"}</div>
        </div>

        <div className="grid gap-3 border-t border-border/60 pt-2.5 sm:grid-cols-2">
          <div>
            <div className="font-mono text-xs uppercase text-muted-foreground">Agenda</div>
            <div className="mt-0.5 font-mono font-medium text-foreground">
              {formatShortDate(event.scheduledAt)} · {extractCalendarTime(event.scheduledAt)} hrs
            </div>
          </div>
          <div>
            <div className="font-mono text-xs uppercase text-muted-foreground">
              Fecha de respuesta
            </div>
            <div className="mt-0.5 font-mono font-medium text-foreground">
              {hasValidDateValue(event.responseDate) ? formatShortDate(event.responseDate) : "—"}
            </div>
          </div>
          <div className="sm:col-span-2">
            <div className="font-mono text-xs uppercase text-muted-foreground">
              {publication.dateLabel}
            </div>
            <div className="mt-0.5 font-mono font-medium text-foreground">
              {publication.dateValue ?? "—"}
            </div>
          </div>
        </div>
      </div>

      <MateriaDetailBlock detalleMateria={event.detalleMateria} materia={event.materia} />
    </div>
  );
}

interface CalendarDossierInspectorProps {
  readonly tab: AgendaTab;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly className: string;
  readonly activeEvent: CalendarEventView | null;
  readonly effectiveDayIso: string;
  readonly effectiveDayEvents: readonly CalendarEventView[];
  readonly activeDayIndex: number;
  readonly inspectorDayFocus: boolean;
  readonly todayIso: string;
  readonly onSelectEvent: (event: CalendarEventView) => void;
  readonly onStepDayEvent: (delta: -1 | 1) => void;
}

/**
 * Panel lateral unificado para la Agenda de Audiencias.
 * Prioriza folio en cabecera, datos de sujetos y fechas arriba y materia al final.
 */
export function CalendarDossierInspector({
  activeDayIndex,
  activeEvent,
  className,
  effectiveDayEvents,
  effectiveDayIso,
  inspectorDayFocus,
  onOpenChange,
  onSelectEvent,
  onStepDayEvent,
  open,
  tab,
  todayIso,
}: CalendarDossierInspectorProps) {
  const showCompactPager = tab === "dia" && effectiveDayEvents.length > 1;
  const showHeaderList = tab !== "dia" && effectiveDayEvents.length > 1;
  const externalId = resolveExternalPlatformRecordId(activeEvent?.lobbyId);
  const publication = activeEvent ? resolvePublicationDisplay(activeEvent, todayIso) : null;
  const subtitleText = activeEvent
    ? `${formatShortDate(activeEvent.scheduledAt)} · ${extractCalendarTime(activeEvent.scheduledAt)} hrs${
        publication?.detail ? ` · ${publication.detail}` : ""
      }`
    : undefined;

  return (
    <UniversalInspectorLayout
      ariaLabel="Dossier de audiencia"
      className={cn(className, "lg:static lg:h-full lg:min-h-0 lg:w-full max-h-none")}
      headerActions={
        activeEvent?.folio ? <CopyableFolio folio={activeEvent.folio} iconOnly /> : undefined
      }
      onOpenChange={onOpenChange}
      open={open}
      title={
        activeEvent
          ? (activeEvent.folio ?? "Sin folio")
          : `Agenda del ${formatShortDate(effectiveDayIso)}`
      }
      {...(externalId
        ? {
            footer: (
              <Button
                onClick={() => {
                  void openExternalPlatformRecord("solicitud", externalId);
                }}
                size="sm"
                variant="secondary"
              >
                <ExternalLink aria-hidden="true" className="mr-1.5 size-3.5" />
                Ver en PLDL
              </Button>
            ),
          }
        : {})}
      {...(subtitleText ? { subtitle: subtitleText } : {})}
      {...(activeEvent && publication?.badgeLabel
        ? {
            headerBadge: <StatusIndicator label={publication.badgeLabel} tone={publication.tone} />,
          }
        : {})}
      {...(showCompactPager
        ? {
            positionLabel: `${activeDayIndex + 1} / ${effectiveDayEvents.length}`,
            hasPrevious: activeDayIndex > 0,
            hasNext: activeDayIndex >= 0 && activeDayIndex < effectiveDayEvents.length - 1,
            onPrevious: () => onStepDayEvent(-1),
            onNext: () => onStepDayEvent(1),
          }
        : {})}
      {...(showHeaderList
        ? {
            headerExtra: (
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
                      onClick={() => onStepDayEvent(-1)}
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
                      onClick={() => onStepDayEvent(1)}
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
                        onClick={() => onSelectEvent(ev)}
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
                            {extractCalendarTime(ev.scheduledAt)}
                          </span>
                          <span className="truncate">{ev.sujetoPasivo ?? "Sin sujeto pasivo"}</span>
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
            ),
          }
        : {})}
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
  );
}
