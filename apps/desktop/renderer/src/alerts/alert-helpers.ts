import type { AlertItem, AlertType } from "@lobbycontrol/contracts";
import type { SemanticTone } from "@lobbycontrol/ui";

/** Nombre del evento personalizado usado para sincronizar el estado de alertas entre la vista completa y el popover. */
export const ALERTS_UPDATED_EVENT = "lobbycontrol:alerts-updated";

/** Origen que emitió una actualización local de alertas para evitar recargas redundantes del propio emisor. */
export type AlertsUpdatedSource = "page" | "popover";

/** Carga útil emitida junto al evento {@link ALERTS_UPDATED_EVENT}. */
export interface AlertsUpdatedEventDetail {
  readonly source: AlertsUpdatedSource;
}

/**
 * Notifica al resto de los componentes del renderer que el listado de alertas cambió tras una mutación local.
 *
 * @param source - Origen que originó la mutación.
 */
export function dispatchAlertsUpdated(source: AlertsUpdatedSource): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<AlertsUpdatedEventDetail>(ALERTS_UPDATED_EVENT, {
      detail: { source },
    }),
  );
}

/**
 * Devuelve la etiqueta legible en español para el tipo de alerta.
 *
 * @param type - Tipo de alerta recibido desde el contrato IPC.
 * @returns Nombre de categoría para mostrar en insignias o filtros.
 */
export function categoryLabel(type: AlertType): string {
  switch (type) {
    case "solicitud":
      return "Solicitud";
    case "publicacion":
      return "Publicación";
    case "agenda":
      return "Agenda";
  }
}

/**
 * Traduce la severidad de una alerta a etiqueta y tono semántico compatible con `StatusIndicator`.
 *
 * @param item - Elemento con severidad de alerta.
 * @returns Etiqueta visible y tono visual asociado.
 */
export function severityBadge(item: Pick<AlertItem, "severity">): {
  readonly label: string;
  readonly tone: SemanticTone;
} {
  if (item.severity === "danger") return { label: "VENCIDA", tone: "danger" };
  if (item.severity === "warning") return { label: "POR VENCER", tone: "warning" };
  return { label: "INFORMATIVA", tone: "info" };
}

/**
 * Formatea los días restantes o de atraso en una etiqueta compacta.
 *
 * @param daysRemaining - Días hasta el vencimiento (negativo cuando está vencido).
 * @returns Descripción breve del estado del plazo.
 */
export function daysStatusLabel(daysRemaining: number): string {
  if (daysRemaining < 0) return `Atraso de ${Math.abs(daysRemaining)}d`;
  if (daysRemaining === 0) return "Vence hoy";
  return `En ${daysRemaining}d`;
}

/**
 * Construye la ruta de destino dentro del router para navegar al registro asociado a una alerta.
 *
 * @param item - Alerta con tipo y folio opcional.
 * @returns Ruta relativa lista para pasar a `navigate`.
 */
export function getAlertRecordPath(item: Pick<AlertItem, "type" | "folio">): string {
  if (item.type === "agenda") return "/calendario";
  const targetTab = item.type === "publicacion" ? "por-publicar" : "solicitudes";
  const folioParam = item.folio ? `&folio=${encodeURIComponent(item.folio)}` : "";
  return `/solicitudes?tab=${targetTab}${folioParam}`;
}

const SEVERITY_RANK: Readonly<Record<AlertItem["severity"], number>> = {
  danger: 0,
  warning: 1,
  info: 2,
};

/**
 * Ordena las alertas priorizando severidad (`danger` primero) y luego menor cantidad de días restantes.
 *
 * @param items - Colección de alertas a ordenar sin mutar el arreglo original.
 * @returns Nuevo arreglo ordenado por urgencia.
 */
export function sortAlertsByUrgency(items: ReadonlyArray<AlertItem>): AlertItem[] {
  return [...items].sort((left, right) => {
    const severityDiff = SEVERITY_RANK[left.severity] - SEVERITY_RANK[right.severity];
    if (severityDiff !== 0) return severityDiff;
    return left.daysRemaining - right.daysRemaining;
  });
}
