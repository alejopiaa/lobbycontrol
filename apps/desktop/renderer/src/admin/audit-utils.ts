import type { AdminReadResult } from "@lobbycontrol/contracts";

/** Estado controlado del formulario de creación o edición de controles semanales. */
export interface AuditFormState {
  /** Identificador del registro en edición o `null` cuando es nuevo. */
  readonly id: string | null;
  /** ETag optimista vigente del registro al abrir el formulario de edición. */
  readonly expectedEtag: string | null;
  /** Estado original persistido antes de editar (usado para evaluar si ya estaba `Cerrado`). */
  readonly initialStatus?: string | null;
  /** Fecha de corte original persistida antes de editar la fecha en el formulario. */
  readonly initialOccurredAt?: string | null;
  /** Fecha y hora de corte editada en el formulario. */
  readonly occurredAt: string;
  /** Conteo digitado para solicitudes en estado ingresada. */
  readonly entered: number | null;
  /** Conteo digitado para solicitudes en estado aceptada. */
  readonly accepted: number | null;
  /** Conteo digitado para solicitudes en estado rechazada. */
  readonly rejected: number | null;
  /** Conteo digitado para solicitudes en estado suspendida. */
  readonly suspended: number | null;
  /** Conteo digitado para solicitudes en estado cancelada. */
  readonly cancelled: number | null;
  /** Conteo digitado para solicitudes en estado encomendada. */
  readonly delegated: number | null;
  /** Conteo digitado para audiencias publicadas. */
  readonly published: number | null;
  /** Estado seleccionado para guardar el control (`Cerrado`, `En revisión` o `Abierto`). */
  readonly status: string;
}

/** Campos de solicitudes evaluados para calcular el total y la comparación contra el sistema. */
export const AUDIT_REQUEST_FIELDS = [
  ["entered", "Ingresadas"],
  ["accepted", "Aceptadas"],
  ["rejected", "Rechazadas"],
  ["suspended", "Suspendidas"],
  ["cancelled", "Canceladas"],
  ["delegated", "Encomendadas"],
] as const;

/** Conjunto completo de campos numéricos del control semanal, incluyendo publicadas. */
export const AUDIT_NUMERIC_FIELDS = [...AUDIT_REQUEST_FIELDS, ["published", "Publicadas"]] as const;

/** Clave válida de campo numérico dentro de `AuditFormState`. */
export type AuditNumericFieldKey = (typeof AUDIT_NUMERIC_FIELDS)[number][0];

/** Instantánea de conteos actuales del sistema usada para contrastar el control semanal. */
export type AuditSnapshot = AdminReadResult["auditSnapshot"];

/** Extrae la fecha `YYYY-MM-DD` desde cadenas ISO o `DD/MM/YYYY`. */
export function extractAuditYmd(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  const dmyMatch = /^(\d{2})[/-](\d{2})[/-](\d{4})/.exec(trimmed);
  if (dmyMatch) return `${dmyMatch[3]}-${dmyMatch[2]}-${dmyMatch[1]}`;
  return null;
}

/** Obtiene la fecha calendario local actual en formato `YYYY-MM-DD`. */
export function getLocalTodayYmd(now: Date = new Date()): string {
  const y = String(now.getFullYear());
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Indica si el registro existente corresponde a una fecha anterior al día de referencia. */
export function isAuditPriorDateEdit(
  form: Pick<AuditFormState, "id" | "occurredAt" | "initialOccurredAt">,
  todayYmd: string = getLocalTodayYmd(),
): boolean {
  if (!form.id) return false;
  const recordYmd = extractAuditYmd(form.initialOccurredAt ?? form.occurredAt);
  return Boolean(recordYmd && recordYmd < todayYmd);
}

/** Indica si corresponde validar el formulario contra el snapshot actual del sistema. */
export function isAuditLiveCheckActive(
  form: Pick<AuditFormState, "id" | "initialStatus" | "occurredAt" | "initialOccurredAt">,
  todayYmd: string = getLocalTodayYmd(),
): boolean {
  if (!form.id) return true;
  if (form.initialStatus === "Cerrado") return false;
  return !isAuditPriorDateEdit(form, todayYmd);
}

/** Calcula la diferencia entre el valor digitado y el conteo del sistema. */
export function getAuditFieldDelta(value: number, systemValue: number): number {
  return Math.max(0, Math.trunc(value)) - Math.max(0, Math.trunc(systemValue));
}

/** Indica si algún contador obligatorio permanece vacío. */
export function hasAuditIncompleteFields(
  form: Pick<AuditFormState, AuditNumericFieldKey>,
): boolean {
  return AUDIT_NUMERIC_FIELDS.some(([fieldKey]) => form[fieldKey] === null);
}

/** Detecta si algún contador completado difiere del snapshot actual del sistema. */
export function hasAuditSnapshotDiscrepancy(
  form: Pick<AuditFormState, AuditNumericFieldKey>,
  snapshot: AuditSnapshot | null | undefined,
): boolean {
  if (!snapshot) return false;
  return AUDIT_NUMERIC_FIELDS.some(([fieldKey]) => {
    const val = form[fieldKey];
    if (val === null) return false;
    return getAuditFieldDelta(val, snapshot[fieldKey]) !== 0;
  });
}
