import { diffIsoChileanBusinessDays } from "@lobbycontrol/contracts";
import type { SemanticTone } from "@lobbycontrol/ui";

const REQUEST_STATUS_TONES: Readonly<Record<string, SemanticTone>> = {
  Ingresada: "primary",
  Aceptada: "info",
  Rechazada: "danger",
  Suspendida: "warning",
  Cancelada: "neutral",
  Encomendada: "warning",
  Publicada: "success",
  "Pendiente de publicación": "warning",
  Resuelto: "success",
  "En Seguimiento": "warning",
  Derivado: "info",
};

/**
 * Mapea un estado textual de registro al tono semántico visual correspondiente.
 *
 * @param status - Etiqueta de estado cruda proveniente de la base de datos.
 * @returns Tono visual compatible con indicadores y chips de `@lobbycontrol/ui`.
 */
export function resolveStatusTone(status: string | null | undefined): SemanticTone {
  if (!status) return "neutral";
  const normalized = status.trim();
  return REQUEST_STATUS_TONES[normalized] ?? "neutral";
}

/**
 * Resuelve el tono visual a partir de abreviaturas o descripciones de cumplimiento temporal.
 *
 * @param compliance - Código o texto de cumplimiento (`DDP`, `RDP`, `RFP`, `FDP`, etc.).
 * @returns Tono semántico de peligro, advertencia, éxito o neutro.
 */
export function resolveComplianceTone(compliance: string | null | undefined): SemanticTone {
  if (!compliance) return "neutral";
  const upper = compliance.toUpperCase();
  if (upper.includes("FDP") || upper.includes("FUERA") || upper.includes("VENCID")) {
    return "danger";
  }
  if (upper.includes("RFP")) return "warning";
  if (
    upper.includes("DDP") ||
    upper.includes("RDP") ||
    upper.includes("EN PLAZO") ||
    upper.includes("EN_PLAZO")
  ) {
    return "success";
  }
  return "neutral";
}

function normalizeOptionalDate(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  if (!trimmed || trimmed === "-" || trimmed === "---" || trimmed.toLowerCase() === "null") {
    return null;
  }
  return trimmed;
}

/**
 * Verifica si una cadena representa una fecha utilizable descartando marcadores vacíos comunes.
 *
 * @param value - Cadena de fecha o marcador de ausencia (`"-"`, `"---"`, `"null"`).
 * @returns `true` cuando contiene una fecha no vacía válida para evaluación.
 */
export function hasValidDateValue(value: string | null | undefined): boolean {
  return normalizeOptionalDate(value) !== null;
}

/**
 * Formatea un monto numérico entero como moneda local chilena (`CLP`) sin decimales.
 *
 * @param amount - Monto numérico opcional.
 * @returns Cadena formateada con símbolo monetario o `"$ 0"` ante valores inválidos.
 */
export function formatClpCurrency(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return "$ 0";
  return new Intl.NumberFormat("es-CL", {
    style: "currency",
    currency: "CLP",
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Convierte fechas ISO (`YYYY-MM-DD`) al formato corto `DD-MM-YYYY`.
 *
 * @param value - Cadena de fecha original.
 * @returns Fecha reformateada o `"—"` si está vacía.
 */
export function formatShortDate(value: string | null | undefined): string {
  if (!value) return "—";
  const trimmed = value.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoMatch) {
    return `${isoMatch[3]}-${isoMatch[2]}-${isoMatch[1]}`;
  }
  return trimmed;
}

/**
 * Formatea fecha y hora (`DD-MM-YYYY HH:mm`), agregando `(s/h)` si no incluye componente horario.
 *
 * @param value - Marca temporal o fecha ISO opcional.
 * @returns Fecha y hora legible para celdas y paneles de detalle.
 */
export function formatShortDateTime(value: string | null | undefined): string {
  if (!value || !value.trim()) return "—";
  const trimmed = value.trim();
  const datePart = formatShortDate(trimmed);
  const timeMatch = /(?:\s|T)(\d{1,2}):(\d{2})/.exec(trimmed);
  if (timeMatch) {
    return `${datePart} ${timeMatch[1]!.padStart(2, "0")}:${timeMatch[2]}`;
  }
  return `${datePart} (s/h)`;
}

/**
 * Extrae y devuelve únicamente la hora `HH:mm` desde una cadena temporal.
 *
 * @param value - Cadena con marca horaria o fecha-hora completa.
 * @returns Hora `HH:mm` o `"—"` si está ausente.
 */
export function formatTimeLabel(value: string | null | undefined): string {
  if (!value) return "—";
  const timeMatch = /(?:^|[\sT])(\d{1,2}):(\d{2})/.exec(value.trim());
  if (!timeMatch) return "—";
  return `${timeMatch[1]!.padStart(2, "0")}:${timeMatch[2]}`;
}

/**
 * Calcula porcentajes enteros cuya suma exacta es 100 usando el método Hare-Niemeyer (resto mayor).
 *
 * @param counts - Conteos numéricos no negativos por categoría.
 * @returns Arreglo paralelo de porcentajes enteros ajustados al 100 % total.
 */
export function computeHareNiemeyerPercentages(counts: ReadonlyArray<number>): number[] {
  const total = counts.reduce((sum, n) => sum + Math.max(0, n), 0);
  if (total <= 0) return counts.map(() => 0);

  const exact = counts.map((count, index) => {
    const raw = (Math.max(0, count) * 100) / total;
    const floorVal = Math.floor(raw);
    return { index, floorVal, remainder: raw - floorVal };
  });

  let remaining = 100 - exact.reduce((sum, entry) => sum + entry.floorVal, 0);
  // Asigna los puntos residuales por truncamiento entero empezando por los restos decimales más altos.
  const byRemainder = [...exact].sort((a, b) => b.remainder - a.remainder);
  for (const item of byRemainder) {
    if (remaining <= 0) break;
    item.floorVal += 1;
    remaining -= 1;
  }

  return exact.map((item) => item.floorVal);
}

/**
 * Formatea una proporción en porcentaje conservando al menos dos decimales cuando no es exacta.
 *
 * @param count - Cantidad parcial evaluada.
 * @param total - Total base de comparación.
 * @returns Porcentaje formateado con sufijo `%` (entero si es exacto o decimal con coma).
 */
export function formatPercentage(count: number, total: number): string {
  if (!Number.isFinite(count) || !Number.isFinite(total) || total <= 0 || count <= 0) {
    return "0%";
  }
  const raw = (count * 100) / total;
  if (
    (Number.isInteger(count) && Number.isInteger(total) && (count * 100) % total === 0) ||
    Number.isInteger(raw)
  ) {
    return `${Math.round(raw)}%`;
  }

  let fractionDigits = 2;
  if (count > 0 && Math.round(raw * 100) === 0) {
    fractionDigits = Math.min(4, Math.max(2, Math.ceil(-Math.log10(raw))));
  } else if (count < total && Math.round(raw * 100) === 10000) {
    fractionDigits = Math.min(4, Math.max(2, Math.ceil(-Math.log10(100 - raw))));
  }

  const formatted = new Intl.NumberFormat("es-CL", {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(raw);
  return `${formatted}%`;
}

const COMMON_FOLIO_PREFIX_PATTERN = /^MU163AW/i;

/**
 * Formatea un folio para visualización en listados removiendo el prefijo común `MU163AW`.
 *
 * @param folio - Folio original del registro.
 * @param fallback - Texto mostrado cuando no existe un folio válido.
 * @returns Código compacto cuando inicia con `MU163AW`, o el valor limpio completo en caso contrario.
 */
export function formatDisplayFolio(
  folio: string | null | undefined,
  fallback = "Sin folio",
): string {
  const clean = folio?.trim() ?? "";
  if (!clean) return fallback;
  const withoutPrefix = clean.replace(COMMON_FOLIO_PREFIX_PATTERN, "").trim();
  return withoutPrefix.length > 0 ? withoutPrefix : clean;
}

/** Códigos estandarizados de cumplimiento temporal de solicitudes y publicaciones. */
export type SolicitudComplianceCode = "DDP" | "FDP" | "RDP" | "RFP";

/** Resultado formateado de cumplimiento temporal listo para tabla y tooltip. */
export interface SolicitudComplianceDisplay {
  readonly code: SolicitudComplianceCode;
  /** Fecha de referencia acompañada del delta en días hábiles. */
  readonly detail: string;
  /** Explicación extendida con fecha límite y margen o atraso en días hábiles. */
  readonly tooltip: string;
  readonly tone: SemanticTone;
}

/** Campos mínimos requeridos para calcular el cumplimiento de una solicitud. */
export interface SolicitudComplianceInput {
  readonly status?: string | null | undefined;
  readonly complianceStatus?: string | null | undefined;
  readonly responseDate?: string | null | undefined;
  readonly responseDeadline?: string | null | undefined;
  readonly publicationDeadline?: string | null | undefined;
  /** Días hábiles precalculados cuando falta una de las fechas para recalcular en cliente. */
  readonly businessDaysToRespond?: number | null | undefined;
}

/**
 * Formatea una fecha ISO (`YYYY-MM-DD`) en versión compacta `DD-MM-YY` para celdas estrechas.
 *
 * @param value - Cadena de fecha original.
 * @returns Fecha abreviada con año de dos dígitos o `"—"`.
 */
export function formatCompactShortDate(value: string | null | undefined): string {
  if (!value) return "—";
  const trimmed = value.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoMatch) {
    return `${isoMatch[3]}-${isoMatch[2]}-${(isoMatch[1] ?? "").slice(2)}`;
  }
  return trimmed;
}

/**
 * Convierte una instancia `Date` en fecha ISO local (`YYYY-MM-DD`) sin desfase horario UTC.
 *
 * @param date - Fecha a formatear (por defecto la fecha local actual).
 * @returns Fecha local en formato `YYYY-MM-DD`.
 */
export function formatLocalIsoDate(date: Date = new Date()): string {
  const year = String(date.getFullYear());
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Convierte una instancia `Date` en fecha y hora local `YYYY-MM-DD HH:mm`.
 *
 * @param date - Fecha a formatear (por defecto la hora local actual).
 * @returns Marca temporal local sin zona horaria.
 */
export function formatLocalDateTime(date: Date = new Date()): string {
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${formatLocalIsoDate(date)} ${hours}:${minutes}`;
}

function getLocalTodayIso(): string {
  return formatLocalIsoDate();
}

function formatBusinessDeltaLabel(days: number): string {
  if (days > 0) return `(+${days}d)`;
  if (days === 0) return "(0d)";
  return `(-${Math.abs(days)}d)`;
}

function describeBusinessDaysTooltip(
  prefix: string,
  deadline: string | null | undefined,
  diffDays: number | null,
): string {
  const deadlineText = deadline ? formatShortDate(deadline) : "sin límite";
  if (diffDays === null) return `${prefix} · Límite ${deadlineText}`;
  if (diffDays === 0) return `${prefix} · En el día límite (${deadlineText})`;
  const absDays = Math.abs(diffDays);
  const unit = absDays === 1 ? "día hábil" : "días hábiles";
  return diffDays > 0
    ? `${prefix} · ${absDays} ${unit} de margen (límite ${deadlineText})`
    : `${prefix} · ${absDays} ${unit} fuera de plazo (límite ${deadlineText})`;
}

/**
 * Evalúa código, tono, detalle y tooltip de cumplimiento temporal según estado y fecha límite.
 *
 * @param input - Datos de fechas, estado y cumplimiento previo de la solicitud.
 * @param options - Modo de evaluación (`solicitudes` o `por-publicar`) y fecha actual opcional.
 * @returns Descriptor completo para renderizar badge y detalle de plazo.
 */
export function resolveSolicitudCompliance(
  input: SolicitudComplianceInput,
  options?: {
    readonly mode?: "solicitudes" | "por-publicar" | undefined;
    readonly todayIso?: string | undefined;
  },
): SolicitudComplianceDisplay {
  const normalizedStatus = input.status?.trim().toLowerCase() ?? "";
  const isIngresada = normalizedStatus === "ingresada";
  const upperCompliance = (input.complianceStatus ?? "").toUpperCase();
  const hasLateComplianceFlag =
    upperCompliance.includes("FDP") ||
    upperCompliance.includes("RFP") ||
    upperCompliance.includes("FUERA") ||
    upperCompliance.includes("VENCID");
  const mode = options?.mode ?? "solicitudes";
  const todayIso = options?.todayIso ?? getLocalTodayIso();

  if (mode === "por-publicar") {
    // El plazo de publicación se evalúa estrictamente contra `publicationDeadline`, independiente del cumplimiento previo de respuesta.
    const pubDeadline = normalizeOptionalDate(input.publicationDeadline);
    const diffDays = pubDeadline ? diffIsoChileanBusinessDays(todayIso, pubDeadline) : null;
    const isOverdue = diffDays !== null && diffDays < 0;
    const code: SolicitudComplianceCode = isOverdue ? "FDP" : "DDP";
    const tone: SemanticTone = isOverdue ? "danger" : "success";
    const datePart = pubDeadline ? formatCompactShortDate(pubDeadline) : null;
    const deltaPart = diffDays !== null ? formatBusinessDeltaLabel(diffDays) : null;
    const detail =
      datePart && deltaPart
        ? `${datePart} ${deltaPart}`
        : (datePart ?? deltaPart ?? (isOverdue ? "Fuera de plazo" : "Dentro de plazo"));
    const tooltip = describeBusinessDaysTooltip("Publicación pendiente", pubDeadline, diffDays);
    return { code, detail, tooltip, tone };
  }

  const deadline = normalizeOptionalDate(input.responseDeadline);

  if (isIngresada) {
    const diffDays = deadline ? diffIsoChileanBusinessDays(todayIso, deadline) : null;
    const isOverdue = hasLateComplianceFlag || (diffDays !== null && diffDays < 0);
    const code: SolicitudComplianceCode = isOverdue ? "FDP" : "DDP";
    const tone: SemanticTone = isOverdue ? "danger" : "success";
    const datePart = deadline ? formatCompactShortDate(deadline) : null;
    const deltaPart = diffDays !== null ? formatBusinessDeltaLabel(diffDays) : null;
    const detail =
      datePart && deltaPart
        ? `${datePart} ${deltaPart}`
        : (datePart ?? deltaPart ?? (isOverdue ? "Fuera de plazo" : "Dentro de plazo"));
    const tooltip = describeBusinessDaysTooltip("Solicitud pendiente", deadline, diffDays);
    return { code, detail, tooltip, tone };
  }

  const referenceIso = normalizeOptionalDate(input.responseDate);
  const diffDays =
    referenceIso && deadline ? diffIsoChileanBusinessDays(referenceIso, deadline) : null;
  // Invierte el signo cuando falta la fecha límite explícita: un retraso positivo representa margen negativo.
  const fallbackMargin =
    diffDays === null &&
    input.businessDaysToRespond !== null &&
    input.businessDaysToRespond !== undefined
      ? -input.businessDaysToRespond
      : null;
  const effectiveDelta = diffDays ?? fallbackMargin;
  const isLateResponse = hasLateComplianceFlag || (effectiveDelta !== null && effectiveDelta < 0);
  const code: SolicitudComplianceCode = isLateResponse ? "RFP" : "RDP";
  const tone: SemanticTone = isLateResponse ? "warning" : "success";
  const respPart = referenceIso ? formatCompactShortDate(referenceIso) : null;
  const deltaPart = effectiveDelta !== null ? formatBusinessDeltaLabel(effectiveDelta) : null;
  const detail =
    respPart && deltaPart
      ? `${respPart} ${deltaPart}`
      : (respPart ?? deltaPart ?? (isLateResponse ? "Fuera de plazo" : "Dentro de plazo"));
  const tooltipPrefix = referenceIso
    ? `Respondida el ${formatShortDate(referenceIso)}`
    : "Sin fecha de respuesta";
  const tooltip = describeBusinessDaysTooltip(tooltipPrefix, deadline, effectiveDelta);
  return { code, detail, tooltip, tone };
}
