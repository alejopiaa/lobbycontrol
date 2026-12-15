import type { CalendarEvent } from "@lobbycontrol/contracts";
import type { SemanticTone } from "@lobbycontrol/ui";
import { formatShortDate } from "../shared/status-semantics";

/** Evento de calendario enriquecido con descripción de solapamiento horario cuando aplica. */
export type CalendarEventView = CalendarEvent & Readonly<{ conflict: string | null }>;

/**
 * Extrae y normaliza la hora `HH:MM` desde una fecha agendada con espacio o separador `T`.
 *
 * @param value - Marca temporal de audiencia.
 * @returns Hora normalizada en formato 24 horas o `"00:00"` si no incluye hora válida.
 */
export function extractCalendarTime(value: string): string {
  const match = /(?:\s|T)(\d{1,2}):(\d{2})/.exec(value);
  if (!match) return "00:00";
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours > 23 || minutes > 59) {
    return "00:00";
  }
  return `${String(hours).padStart(2, "0")}:${match[2]}`;
}

function parseCalendarMinutes(value: string): number | null {
  const match = /(?:\s|T)(\d{1,2}):(\d{2})/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours > 23 || minutes > 59) {
    return null;
  }
  return hours * 60 + minutes;
}

function normalized(value: string | null): string {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/**
 * Detecta solapamientos horarios menores a 30 minutos entre audiencias del mismo día y sujeto pasivo.
 *
 * @param items - Eventos de calendario cargados para el rango visible.
 * @returns Arreglo congelado por elemento manteniendo el orden original y anotando `conflict`.
 */
export function markCalendarConflicts(
  items: readonly CalendarEvent[],
): readonly CalendarEventView[] {
  const conflicts = new Map<string, string>();
  const groups = new Map<
    string,
    Array<{ readonly item: CalendarEvent; readonly minutes: number }>
  >();
  for (const item of items) {
    const subjectKey = normalized(item.sujetoPasivo);
    const dateMatch = /^(\d{4}-\d{2}-\d{2})/.exec(item.scheduledAt.trim());
    const minutes = parseCalendarMinutes(item.scheduledAt);
    if (!subjectKey || !dateMatch || minutes === null) continue;
    const key = `${dateMatch[1]}_${subjectKey}`;
    const group = groups.get(key) ?? [];
    group.push({ item, minutes });
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    const ordered = [...group].sort((left, right) => left.minutes - right.minutes);
    for (let index = 0; index < ordered.length; index += 1) {
      for (let nextIndex = index + 1; nextIndex < ordered.length; nextIndex += 1) {
        const current = ordered[index];
        const next = ordered[nextIndex];
        if (!current || !next) continue;
        const difference = next.minutes - current.minutes;
        // Al estar ordenado cronológicamente, el resto de eventos del grupo supera los 30 minutos.
        if (difference >= 30) break;
        conflicts.set(
          current.item.id,
          `Otra audiencia con este sujeto pasivo a las ${extractCalendarTime(next.item.scheduledAt)}.`,
        );
        conflicts.set(
          next.item.id,
          `Otra audiencia con este sujeto pasivo a las ${extractCalendarTime(current.item.scheduledAt)}.`,
        );
      }
    }
  }
  return items.map((item) => Object.freeze({ ...item, conflict: conflicts.get(item.id) ?? null }));
}

/** Determina etiqueta, tono semántico y detalle de fecha para el estado de publicación de una audiencia. */
export function resolvePublicationDisplay(
  event: CalendarEventView,
  todayIso: string,
): {
  readonly badgeLabel: string | null;
  readonly shortBadgeLabel: string | null;
  readonly tone: SemanticTone;
  readonly dateLabel: string;
  readonly dateValue: string | null;
  readonly detail: string | null;
} {
  if (event.published) {
    const publishedDate = event.publishedAt?.trim();
    const formattedPublished =
      publishedDate && publishedDate !== "-" ? formatShortDate(publishedDate) : null;
    return {
      badgeLabel: "Publicada",
      shortBadgeLabel: "Publicada",
      tone: "success",
      dateLabel: "Fecha de publicación",
      dateValue: formattedPublished,
      detail: formattedPublished ? `Publicada el ${formattedPublished}` : null,
    };
  }
  const rawDeadline = event.publicationDeadline?.trim() ?? "";
  const deadline = rawDeadline && rawDeadline !== "-" ? rawDeadline : null;
  const formattedDeadline = deadline ? formatShortDate(deadline) : null;
  if (event.scheduledAt.slice(0, 10) > todayIso) {
    return {
      badgeLabel: null,
      shortBadgeLabel: null,
      tone: "neutral",
      dateLabel: "Límite de publicación",
      dateValue: formattedDeadline,
      detail: formattedDeadline ? `DDL ${formattedDeadline}` : null,
    };
  }
  if (deadline && deadline.slice(0, 10) < todayIso) {
    return {
      badgeLabel: "Publicación atrasada",
      shortBadgeLabel: "Atrasada",
      tone: "danger",
      dateLabel: "Límite de publicación",
      dateValue: formattedDeadline,
      detail: formattedDeadline ? `Fuera de plazo · DDL ${formattedDeadline}` : "Fuera de plazo",
    };
  }
  return {
    badgeLabel: "Por publicar",
    shortBadgeLabel: "Por publicar",
    tone: "warning",
    dateLabel: "Límite de publicación",
    dateValue: formattedDeadline,
    detail: formattedDeadline ? `DDL ${formattedDeadline}` : null,
  };
}
