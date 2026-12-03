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

export function resolveStatusTone(status: string | null | undefined): SemanticTone {
  if (!status) return "neutral";
  const normalized = status.trim();
  return REQUEST_STATUS_TONES[normalized] ?? "neutral";
}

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

export function hasValidDateValue(value: string | null | undefined): boolean {
  return normalizeOptionalDate(value) !== null;
}

export function formatClpCurrency(amount: number | null | undefined): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return "$ 0";
  return new Intl.NumberFormat("es-CL", {
    style: "currency",
    currency: "CLP",
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatShortDate(value: string | null | undefined): string {
  if (!value) return "—";
  const trimmed = value.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoMatch) {
    return `${isoMatch[3]}-${isoMatch[2]}-${isoMatch[1]}`;
  }
  return trimmed;
}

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

export function formatTimeLabel(value: string | null | undefined): string {
  if (!value) return "—";
  const timeMatch = /(\d{2}:\d{2})/.exec(value.trim());
  return timeMatch?.[1] ?? value.trim();
}

export function computeHareNiemeyerPercentages(counts: ReadonlyArray<number>): number[] {
  const total = counts.reduce((sum, n) => sum + Math.max(0, n), 0);
  if (total <= 0) return counts.map(() => 0);

  const exact = counts.map((count, index) => {
    const raw = (Math.max(0, count) * 100) / total;
    const floorVal = Math.floor(raw);
    return { index, floorVal, remainder: raw - floorVal };
  });

  let remaining = 100 - exact.reduce((sum, entry) => sum + entry.floorVal, 0);
  const byRemainder = [...exact].sort((a, b) => b.remainder - a.remainder);
  for (const item of byRemainder) {
    if (remaining <= 0) break;
    item.floorVal += 1;
    remaining -= 1;
  }

  return exact.map((item) => item.floorVal);
}

export type SolicitudComplianceCode = "DDP" | "FDP" | "RDP" | "RFP";

export interface SolicitudComplianceDisplay {
  readonly code: SolicitudComplianceCode;
  readonly detail: string;
  readonly tooltip: string;
  readonly tone: SemanticTone;
}

export interface SolicitudComplianceInput {
  readonly status?: string | null | undefined;
  readonly complianceStatus?: string | null | undefined;
  readonly responseDate?: string | null | undefined;
  readonly responseDeadline?: string | null | undefined;
  readonly publicationDeadline?: string | null | undefined;
  readonly businessDaysToRespond?: number | null | undefined;
}

export function formatCompactShortDate(value: string | null | undefined): string {
  if (!value) return "—";
  const trimmed = value.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoMatch) {
    return `${isoMatch[3]}-${isoMatch[2]}-${(isoMatch[1] ?? "").slice(2)}`;
  }
  return trimmed;
}

function getLocalTodayIso(): string {
  const now = new Date();
  const year = String(now.getFullYear());
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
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
  const deadline =
    mode === "por-publicar"
      ? (normalizeOptionalDate(input.publicationDeadline) ??
        normalizeOptionalDate(input.responseDeadline))
      : normalizeOptionalDate(input.responseDeadline);
  const todayIso = options?.todayIso ?? getLocalTodayIso();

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

  if (mode === "por-publicar") {
    const diffDays = deadline ? diffIsoChileanBusinessDays(todayIso, deadline) : null;
    const isLate = hasLateComplianceFlag || (diffDays !== null && diffDays < 0);
    const code: SolicitudComplianceCode = isLate ? "RFP" : "RDP";
    const tone: SemanticTone = isLate ? "warning" : "success";
    const datePart = deadline ? formatCompactShortDate(deadline) : null;
    const deltaPart = diffDays !== null ? formatBusinessDeltaLabel(diffDays) : null;
    const detail =
      datePart && deltaPart
        ? `${datePart} ${deltaPart}`
        : (datePart ?? deltaPart ?? (isLate ? "Fuera de plazo" : "Dentro de plazo"));
    const tooltip = describeBusinessDaysTooltip("Publicación pendiente", deadline, diffDays);
    return { code, detail, tooltip, tone };
  }

  const referenceIso = normalizeOptionalDate(input.responseDate);
  const diffDays =
    referenceIso && deadline ? diffIsoChileanBusinessDays(referenceIso, deadline) : null;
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
