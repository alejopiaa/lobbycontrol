import type { EmailDraftOpenInput } from "@lobbycontrol/contracts";

/** Correo institucional por defecto cuando el solicitante no registra un email válido. */
export const EMAIL_DRAFT_FALLBACK_TO = "soporte@maipu.cl";

const SIMPLE_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_TICKET_CODE_PATTERN = /^[A-Za-z0-9-_]{1,64}$/;

/** Datos de entrada flexibles antes de sanitizar un borrador `.eml` para el contrato IPC. */
export interface RawEmailDraftInput {
  readonly to?: string | null | undefined;
  readonly subject?: string | null | undefined;
  readonly ticketCode?: string | null | undefined;
  readonly requesterName?: string | null | undefined;
  readonly category?: string | null | undefined;
  readonly status?: string | null | undefined;
  readonly reason?: string | null | undefined;
  readonly solution?: string | null | undefined;
}

function collapseHeaderText(value: string, maxLength: number, fallback: string): string {
  const cleaned = value
    .replace(/[\r\n]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const resolved = cleaned || fallback;
  return resolved.slice(0, maxLength).trim() || fallback.slice(0, maxLength);
}

function normalizeBoundedBody(value: string, maxLength: number, fallback: string): string {
  const trimmed = value.trim();
  const resolved = trimmed || fallback;
  return resolved.slice(0, maxLength).trim() || fallback.slice(0, maxLength);
}

/**
 * Normaliza destinatario, encabezados, código y longitudes de un borrador `.eml`
 * según las restricciones estrictas del esquema IPC `emailDraftOpenInputSchema`.
 *
 * @param input - Campos crudos provenientes de la ficha o cajón rápido de asistencia.
 * @returns Carga útil validada y acotada lista para `desktop.openEmailDraft`.
 */
export function buildNormalizedEmailDraftInput(input: RawEmailDraftInput): EmailDraftOpenInput {
  const candidateTo = (input.to ?? "").trim();
  const safeTo =
    candidateTo.length > 0 &&
    candidateTo.length <= 254 &&
    !/[\r\n]/.test(candidateTo) &&
    SIMPLE_EMAIL_PATTERN.test(candidateTo)
      ? candidateTo
      : EMAIL_DRAFT_FALLBACK_TO;

  const rawCode = (input.ticketCode ?? "").trim().replace(/[^A-Za-z0-9-_]/g, "-");
  const ticketCode = VALID_TICKET_CODE_PATTERN.test(rawCode) ? rawCode : "AST-BORRADOR";

  const category = collapseHeaderText(input.category ?? "", 120, "Consultas generales");
  const defaultSubject = `Asistencia ${ticketCode} — ${category}`;
  const subject = collapseHeaderText(input.subject ?? defaultSubject, 240, defaultSubject);
  const requesterName = collapseHeaderText(input.requesterName ?? "", 200, "Solicitante");
  const status = collapseHeaderText(input.status ?? "", 64, "pendiente");
  const reason = normalizeBoundedBody(input.reason ?? "", 4_000, "Consulta registrada.");
  const trimmedSolution = (input.solution ?? "").trim();
  const solution = trimmedSolution ? trimmedSolution.slice(0, 4_000) : null;

  return {
    to: safeTo,
    subject,
    ticketCode,
    requesterName,
    category,
    status,
    reason,
    solution,
  };
}
