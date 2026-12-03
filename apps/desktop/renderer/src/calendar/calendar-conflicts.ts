import type { CalendarEvent } from "@lobbycontrol/contracts";

/** Evento de calendario enriquecido con descripción de solapamiento horario cuando aplica. */
export type CalendarEventView = CalendarEvent & Readonly<{ conflict: string | null }>;

function timeOf(value: string): string {
  return value.split(" ")[1]?.slice(0, 5) ?? "00:00";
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
  const groups = new Map<string, CalendarEvent[]>();
  for (const item of items) {
    const key = `${item.scheduledAt.slice(0, 10)}_${normalized(item.sujetoPasivo)}`;
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  for (const group of groups.values()) {
    const ordered = [...group].sort((left, right) =>
      left.scheduledAt.localeCompare(right.scheduledAt),
    );
    for (let index = 0; index < ordered.length; index += 1) {
      for (let nextIndex = index + 1; nextIndex < ordered.length; nextIndex += 1) {
        const current = ordered[index];
        const next = ordered[nextIndex];
        if (!current || !next) continue;
        const [currentHour = 0, currentMinute = 0] = timeOf(current.scheduledAt)
          .split(":")
          .map(Number);
        const [nextHour = 0, nextMinute = 0] = timeOf(next.scheduledAt).split(":").map(Number);
        const difference = nextHour * 60 + nextMinute - (currentHour * 60 + currentMinute);
        // Al estar ordenado cronológicamente, el resto de eventos del grupo supera los 30 minutos.
        if (difference >= 30) break;
        conflicts.set(
          current.id,
          `Otra audiencia con este sujeto pasivo a las ${timeOf(next.scheduledAt)}.`,
        );
        conflicts.set(
          next.id,
          `Otra audiencia con este sujeto pasivo a las ${timeOf(current.scheduledAt)}.`,
        );
      }
    }
  }
  return items.map((item) => Object.freeze({ ...item, conflict: conflicts.get(item.id) ?? null }));
}
