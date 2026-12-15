import type {
  AdminUserCreateInput,
  DataImportResult,
  InternalRole,
  SujetoPasivoSearchOption,
} from "@lobbycontrol/contracts";
import { Button, Input, Select, UniversalModalLayout } from "@lobbycontrol/ui";
import { AlertTriangle, CheckCircle2, FileSpreadsheet } from "lucide-react";
import type { FormEvent } from "react";
import {
  AUDIT_REQUEST_FIELDS,
  extractAuditYmd,
  getAuditFieldDelta,
  hasAuditIncompleteFields,
  hasAuditSnapshotDiscrepancy,
  isAuditLiveCheckActive,
  isAuditPriorDateEdit,
} from "./audit-utils";
import type { AuditFormState, AuditNumericFieldKey, AuditSnapshot } from "./audit-utils";

export type { AuditFormState, AuditNumericFieldKey, AuditSnapshot } from "./audit-utils";

/** Etapa visual del flujo modal de importación de libros Excel. */
export type ExcelImportPhase = "confirm" | "running" | "done" | "error";

/** Estado y callbacks del modal genérico de confirmación para acciones administrativas. */
export interface AdminConfirmModalState {
  /** Controla la visibilidad del diálogo de confirmación. */
  readonly open: boolean;
  /** Título mostrado en la cabecera del diálogo. */
  readonly title: string;
  /** Mensaje descriptivo de la acción a confirmar. */
  readonly description: string;
  /** Texto del botón de confirmación. */
  readonly confirmLabel: string;
  /** Cuando es `true`, estiliza la acción y el botón con variante destructiva. */
  readonly destructive?: boolean;
  /** Manejador invocado al confirmar la acción. */
  readonly onConfirm: () => void;
}

/** Estado del modal multipaso para seleccionar, validar e importar libros `.xlsx`. */
export interface ExcelImportModalState {
  /** Controla la visibilidad del modal de importación. */
  readonly open: boolean;
  /** Fase actual del asistente (`confirm`, `running`, `done` o `error`). */
  readonly phase: ExcelImportPhase;
  /** Nombre del archivo `.xlsx` seleccionado por el usuario. */
  readonly fileName: string | null;
  /** Identificador temporal (`fg_...`) autorizado por diálogo nativo para leer el archivo. */
  readonly grantId: string | null;
  /** Porcentaje numérico de avance mostrado durante `running`. */
  readonly progress: number;
  /** Etiqueta textual de la etapa de importación en curso. */
  readonly stageLabel: string;
  /** Resumen de registros insertados/actualizados y generación instalada al completar. */
  readonly result: DataImportResult | null;
  /** Mensaje de error mostrado cuando la fase pasa a `error`. */
  readonly errorMessage: string | null;
}

interface AdminModalsProps {
  readonly auditModalOpen: boolean;
  readonly onAuditModalChange: (open: boolean) => void;
  readonly auditForm: AuditFormState;
  readonly auditSnapshot: AuditSnapshot | null;
  readonly onAuditFormChange: (next: AuditFormState) => void;
  readonly onSubmitAudit: (event: FormEvent) => void;
  readonly auditSubmitting: boolean;
  readonly userModalOpen: boolean;
  readonly onUserModalChange: (open: boolean) => void;
  readonly userEditingId: string | null;
  readonly userForm: AdminUserCreateInput;
  readonly onUserFormChange: (next: AdminUserCreateInput) => void;
  readonly subjectQuery: string;
  readonly onSubjectQueryChange: (q: string) => void;
  readonly subjectMatches: readonly SujetoPasivoSearchOption[];
  readonly onSubmitUser: (event: FormEvent) => void;
  readonly userSubmitting: boolean;
  readonly excelImportState: ExcelImportModalState;
  readonly mutationErrorText?: string | null | undefined;
  readonly onCloseExcelImport: () => void;
  readonly onSelectExcelImportFile: () => void;
  readonly onConfirmExcelImport: () => void;
  readonly onRetryExcelImport: () => void;
  readonly confirmState: AdminConfirmModalState | null;
  readonly confirmSubmitting: boolean;
  readonly onCloseConfirm: () => void;
}

const CHILEAN_RUT_PATTERN = /^\d{1,8}(?:\.\d{3})*-[0-9kK]$/i;

function parseAssistedRuts(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * Conjunto de modales administrativos: control semanal, CRUD de usuarios, importación Excel y confirmaciones.
 *
 * @param props - Estado controlado, snapshots de validación y callbacks de mutación del módulo administrativo.
 */
export function AdminModals({
  auditForm,
  auditModalOpen,
  auditSnapshot,
  auditSubmitting,
  confirmState,
  confirmSubmitting,
  excelImportState,
  mutationErrorText,
  onAuditFormChange,
  onAuditModalChange,
  onCloseConfirm,
  onCloseExcelImport,
  onConfirmExcelImport,
  onRetryExcelImport,
  onSelectExcelImportFile,
  onSubjectQueryChange,
  onSubmitAudit,
  onSubmitUser,
  onUserFormChange,
  onUserModalChange,
  subjectMatches,
  subjectQuery,
  userEditingId,
  userForm,
  userModalOpen,
  userSubmitting,
}: AdminModalsProps) {
  const toCount = (value: number | null): number =>
    value === null ? 0 : Math.max(0, Math.trunc(value));

  const auditLiveTotal =
    toCount(auditForm.entered) +
    toCount(auditForm.accepted) +
    toCount(auditForm.rejected) +
    toCount(auditForm.suspended) +
    toCount(auditForm.cancelled) +
    toCount(auditForm.delegated);

  const auditSnapshotTotal = auditSnapshot
    ? Math.max(0, Math.trunc(auditSnapshot.entered)) +
      Math.max(0, Math.trunc(auditSnapshot.accepted)) +
      Math.max(0, Math.trunc(auditSnapshot.rejected)) +
      Math.max(0, Math.trunc(auditSnapshot.suspended)) +
      Math.max(0, Math.trunc(auditSnapshot.cancelled)) +
      Math.max(0, Math.trunc(auditSnapshot.delegated))
    : 0;

  const auditPriorDateYmd = isAuditPriorDateEdit(auditForm)
    ? extractAuditYmd(auditForm.initialOccurredAt ?? auditForm.occurredAt)
    : null;
  const auditLiveCheckActive = Boolean(auditSnapshot) && isAuditLiveCheckActive(auditForm);
  const auditHasIncomplete = hasAuditIncompleteFields(auditForm);
  const hasAuditDiscrepancy =
    auditLiveCheckActive && hasAuditSnapshotDiscrepancy(auditForm, auditSnapshot);
  const closeBlockedByAudit = auditLiveCheckActive && (auditHasIncomplete || hasAuditDiscrepancy);
  const allRequestFieldsFilled = AUDIT_REQUEST_FIELDS.every(([key]) => auditForm[key] !== null);
  const auditTotalDelta = auditLiveTotal - auditSnapshotTotal;

  const handleAuditNumericChange = (fieldKey: AuditNumericFieldKey, rawValue: string) => {
    const trimmed = rawValue.trim();
    const nextValue = trimmed === "" ? null : Math.max(0, Math.trunc(Number(trimmed) || 0));
    const draftForm: AuditFormState = {
      ...auditForm,
      [fieldKey]: nextValue,
    };
    // Degrada automáticamente el estado a "En revisión" si el cambio rompe el cuadre mientras estaba "Cerrado".
    const shouldForceReview =
      auditLiveCheckActive &&
      draftForm.status === "Cerrado" &&
      (hasAuditIncompleteFields(draftForm) ||
        hasAuditSnapshotDiscrepancy(draftForm, auditSnapshot));
    onAuditFormChange(shouldForceReview ? { ...draftForm, status: "En revisión" } : draftForm);
  };

  const renderAuditNumericField = (fieldKey: AuditNumericFieldKey, label: string) => {
    const rawVal = auditForm[fieldKey];
    const systemValue = auditSnapshot ? auditSnapshot[fieldKey] : null;
    const isFilled = rawVal !== null;
    const delta =
      auditLiveCheckActive && systemValue !== null && isFilled
        ? getAuditFieldDelta(rawVal, systemValue)
        : 0;
    const fieldHasDiscrepancy = auditLiveCheckActive && isFilled && delta !== 0;
    const fieldMatches = auditLiveCheckActive && isFilled && systemValue !== null && delta === 0;

    return (
      <label className="flex flex-col gap-1 text-xs font-medium" key={fieldKey}>
        <span className="flex items-center justify-between gap-2">
          <span className="text-foreground">{label}</span>
          {auditLiveCheckActive && systemValue !== null ? (
            <span className="font-mono text-xs font-normal text-muted-foreground">
              Sis: {systemValue}
            </span>
          ) : null}
        </span>
        <Input
          className={
            fieldHasDiscrepancy
              ? "border-danger bg-danger-soft/20 font-mono focus-visible:border-danger"
              : fieldMatches
                ? "border-success/60 font-mono focus-visible:border-success"
                : "font-mono"
          }
          min={0}
          onChange={(event) => handleAuditNumericChange(fieldKey, event.target.value)}
          placeholder="0"
          required
          type="number"
          value={rawVal ?? ""}
        />
        {auditLiveCheckActive && systemValue !== null && isFilled ? (
          <span
            className={
              fieldHasDiscrepancy
                ? "text-xs font-semibold text-danger-strong"
                : "text-xs font-medium text-success-strong"
            }
          >
            {fieldHasDiscrepancy ? `Discrepancia: ${delta > 0 ? `+${delta}` : delta}` : "Coincide"}
          </span>
        ) : null}
      </label>
    );
  };

  const assistedRutList = parseAssistedRuts(userForm.assistedRuts);

  const addAssistedRut = (rut: string) => {
    const clean = rut.trim();
    if (!clean || assistedRutList.includes(clean)) return;
    onUserFormChange({
      ...userForm,
      assistedRuts: [...assistedRutList, clean].join(", "),
    });
  };

  const removeAssistedRut = (rut: string) => {
    const next = assistedRutList.filter((item) => item !== rut);
    onUserFormChange({
      ...userForm,
      assistedRuts: next.length > 0 ? next.join(", ") : null,
    });
  };

  return (
    <>
      <UniversalModalLayout
        open={auditModalOpen}
        onOpenChange={onAuditModalChange}
        size="lg"
        subtitle="Ingresa manualmente los conteos para contrastar con el sistema."
        title={auditForm.id ? "Editar control semanal" : "Registrar control semanal"}
      >
        <form className="space-y-4" onSubmit={onSubmitAudit}>
          {mutationErrorText ? (
            <div
              className="rounded border border-danger/40 bg-danger-soft px-3 py-2 text-xs text-danger-strong"
              role="alert"
            >
              {mutationErrorText}
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-medium">
              <span>Fecha de corte</span>
              <Input
                className="font-mono"
                onChange={(event) =>
                  onAuditFormChange({ ...auditForm, occurredAt: event.target.value })
                }
                placeholder="YYYY-MM-DD HH:MM"
                required
                value={auditForm.occurredAt}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium">
              <span>Estado del control</span>
              <Select
                className="w-full"
                onChange={(event) => {
                  const nextStatus = event.target.value;
                  if (closeBlockedByAudit && nextStatus === "Cerrado") return;
                  onAuditFormChange({ ...auditForm, status: nextStatus });
                }}
                value={auditForm.status}
              >
                <option disabled={closeBlockedByAudit} value="Cerrado">
                  {closeBlockedByAudit ? "Cerrado (requiere cuadre exacto)" : "Cerrado"}
                </option>
                <option value="En revisión">En revisión</option>
                <option value="Abierto">Abierto</option>
              </Select>
            </label>
          </div>

          <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Solicitudes por estado
              </span>
              {auditLiveCheckActive && auditSnapshot ? (
                <span className="font-mono text-xs text-muted-foreground">
                  Referencia sistema:{" "}
                  <strong className="text-foreground">{auditSnapshotTotal}</strong>
                </span>
              ) : null}
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {AUDIT_REQUEST_FIELDS.map(([fieldKey, label]) =>
                renderAuditNumericField(fieldKey, label),
              )}
            </div>
          </div>

          <div className="grid items-start gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-border bg-muted/20 p-3.5">
              {renderAuditNumericField("published", "Publicadas")}
            </div>
            <div className="flex flex-col justify-between gap-2 rounded-lg border border-border bg-muted/30 p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Total solicitudes</span>
                <span className="font-mono text-sm font-bold text-foreground">
                  {allRequestFieldsFilled ? auditLiveTotal : "—"}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Publicadas</span>
                <span className="font-mono font-semibold text-foreground">
                  {auditForm.published ?? "—"}
                </span>
              </div>
              {auditLiveCheckActive && auditSnapshot ? (
                <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-2">
                  <span className="text-muted-foreground">Estado de cuadre</span>
                  {auditHasIncomplete ? (
                    <span className="font-mono font-medium text-muted-foreground">
                      Completa los campos
                    </span>
                  ) : hasAuditDiscrepancy ? (
                    <span className="font-mono font-semibold text-danger-strong">
                      {auditTotalDelta === 0
                        ? "Diferencia en campos"
                        : `Diferencia: ${auditTotalDelta > 0 ? `+${auditTotalDelta}` : auditTotalDelta}`}
                    </span>
                  ) : (
                    <span className="font-mono font-semibold text-success-strong">
                      Cuadra con el sistema
                    </span>
                  )}
                </div>
              ) : null}
            </div>
          </div>

          {hasAuditDiscrepancy ? (
            <div
              className="flex items-start gap-2.5 rounded-lg border border-warning bg-warning-soft px-3 py-2.5 text-xs text-warning-strong"
              role="alert"
            >
              <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  Los valores ingresados no coinciden con el registro actual del sistema.
                </p>
                <p>
                  Puedes guardar el control como <strong>En revisión</strong> o{" "}
                  <strong>Abierto</strong>, pero no podrás guardarlo como <strong>Cerrado</strong>{" "}
                  hasta que los números coincidan.
                </p>
              </div>
            </div>
          ) : auditPriorDateYmd && auditForm.initialStatus !== "Cerrado" && auditSnapshot ? (
            <div className="rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
              <p className="font-semibold text-foreground">
                Control de fecha anterior ({auditPriorDateYmd})
              </p>
              <p>
                Los totales actuales del sistema ({auditSnapshotTotal} solicitudes ·{" "}
                {auditSnapshot.published} publicadas) corresponden a hoy y no impiden pasar este
                registro a <strong>Cerrado</strong>.
              </p>
            </div>
          ) : null}
          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button
              onClick={() => onAuditModalChange(false)}
              size="sm"
              type="button"
              variant="secondary"
            >
              Cancelar
            </Button>
            <Button
              disabled={auditSubmitting || (closeBlockedByAudit && auditForm.status === "Cerrado")}
              size="sm"
              type="submit"
            >
              Guardar control semanal
            </Button>
          </div>
        </form>
      </UniversalModalLayout>

      <UniversalModalLayout
        open={userModalOpen}
        onOpenChange={onUserModalChange}
        size="lg"
        subtitle="Gestión local de roles y asignación de representación."
        title={userEditingId ? "Editar usuario" : "Agregar usuario"}
      >
        <form className="space-y-4" onSubmit={onSubmitUser}>
          {mutationErrorText ? (
            <div
              className="rounded border border-danger/40 bg-danger-soft px-3 py-2 text-xs text-danger-strong"
              role="alert"
            >
              {mutationErrorText}
            </div>
          ) : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-medium sm:col-span-2">
              <span>Correo electrónico</span>
              <Input
                onChange={(event) => onUserFormChange({ ...userForm, email: event.target.value })}
                required
                type="email"
                value={userForm.email}
              />
            </label>
            <label className="space-y-1 text-xs font-medium">
              <span>Nombres</span>
              <Input
                onChange={(event) =>
                  onUserFormChange({ ...userForm, firstNames: event.target.value })
                }
                required
                value={userForm.firstNames}
              />
            </label>
            <label className="space-y-1 text-xs font-medium">
              <span>Apellidos</span>
              <Input
                onChange={(event) =>
                  onUserFormChange({ ...userForm, lastNames: event.target.value || null })
                }
                value={userForm.lastNames ?? ""}
              />
            </label>
            <label className="space-y-1 text-xs font-medium">
              <span>Rol</span>
              <Select
                onChange={(event) =>
                  onUserFormChange({
                    ...userForm,
                    role: event.target.value as InternalRole,
                  })
                }
                value={userForm.role}
              >
                <option value="Analista">Analista</option>
                <option value="Administrador">Administrador</option>
                <option value="Auditor">Auditor</option>
                <option value="Asistente técnico">Asistente técnico</option>
                <option value="Sujeto Pasivo">Sujeto Pasivo</option>
              </Select>
            </label>
            <label className="space-y-1 text-xs font-medium">
              <span>{userForm.role === "Sujeto Pasivo" ? "RUT" : "RUT (opcional)"}</span>
              <Input
                onChange={(event) => {
                  const val = event.target.value;
                  const trimmed = val.trim();
                  onSubjectQueryChange(val);
                  // Conserva solo RUT completos en `userForm.rut` para evitar persistir términos parciales de búsqueda.
                  onUserFormChange({
                    ...userForm,
                    rut:
                      trimmed === ""
                        ? null
                        : CHILEAN_RUT_PATTERN.test(trimmed)
                          ? trimmed
                          : userForm.rut,
                  });
                }}
                placeholder="Buscar por nombre o RUN..."
                required={userForm.role === "Sujeto Pasivo"}
                value={subjectQuery || userForm.rut || ""}
              />
            </label>
          </div>

          {subjectMatches.length > 0 ? (
            <div className="space-y-1.5 rounded border border-border bg-muted/30 p-2.5">
              <div className="font-mono text-xs text-muted-foreground">
                Sujetos pasivos coincidentes:
              </div>
              <div className="flex flex-wrap gap-1.5">
                {subjectMatches.map((match) => (
                  <div className="inline-flex items-center gap-1" key={match.rut}>
                    <button
                      className="rounded border border-border bg-surface px-2 py-1 text-xs text-foreground hover:bg-muted"
                      onClick={() => {
                        onUserFormChange({ ...userForm, rut: match.rut });
                        onSubjectQueryChange("");
                      }}
                      type="button"
                    >
                      {match.name} · {match.rut}
                    </button>
                    {userForm.role === "Asistente técnico" ? (
                      <button
                        aria-label={`Agregar ${match.rut} como asistido`}
                        className="rounded border border-primary/40 bg-primary/10 px-1.5 py-1 text-xs font-medium text-primary hover:bg-primary/20"
                        onClick={() => {
                          addAssistedRut(match.rut);
                          onSubjectQueryChange("");
                        }}
                        type="button"
                      >
                        + Asistido
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {userForm.role === "Asistente técnico" ? (
            <div className="space-y-2">
              <label className="block space-y-1 text-xs font-medium">
                <span>RUTs asistidos (separados por coma)</span>
                <Input
                  onChange={(event) =>
                    onUserFormChange({ ...userForm, assistedRuts: event.target.value || null })
                  }
                  placeholder="11-1, 22-2"
                  value={userForm.assistedRuts ?? ""}
                />
              </label>
              {assistedRutList.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {assistedRutList.map((rut) => (
                    <span
                      className="inline-flex items-center gap-1 rounded border border-border bg-muted/50 px-2 py-0.5 font-mono text-xs text-foreground"
                      key={rut}
                    >
                      {rut}
                      <button
                        aria-label={`Quitar asistido ${rut}`}
                        className="text-muted-foreground hover:text-danger"
                        onClick={() => removeAssistedRut(rut)}
                        type="button"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button
              onClick={() => onUserModalChange(false)}
              size="sm"
              type="button"
              variant="secondary"
            >
              Cancelar
            </Button>
            <Button disabled={userSubmitting} size="sm" type="submit">
              Guardar usuario
            </Button>
          </div>
        </form>
      </UniversalModalLayout>

      <UniversalModalLayout
        open={excelImportState.open}
        onOpenChange={(open) => {
          // Impide cerrar el modal mientras el proceso de importación e instalación atómica está en curso.
          if (!open && excelImportState.phase !== "running") {
            onCloseExcelImport();
          }
        }}
        size="md"
        subtitle="Libro consolidado de 6 hojas (.xlsx) · Base local data.db"
        title="Importar libro Excel"
        footer={
          excelImportState.phase === "confirm" ? (
            <div className="flex w-full items-center justify-end gap-2">
              <Button onClick={onCloseExcelImport} size="sm" variant="secondary">
                Cancelar
              </Button>
              {excelImportState.grantId ? (
                <Button onClick={onConfirmExcelImport} size="sm">
                  Confirmar importación
                </Button>
              ) : (
                <Button onClick={onSelectExcelImportFile} size="sm">
                  <FileSpreadsheet aria-hidden="true" className="mr-1.5 size-3.5" />
                  Seleccionar archivo (.xlsx)
                </Button>
              )}
            </div>
          ) : excelImportState.phase === "running" ? (
            <div className="flex w-full items-center justify-between text-xs text-muted-foreground">
              <span>No cierres esta ventana hasta finalizar la importación.</span>
            </div>
          ) : excelImportState.phase === "done" ? (
            <div className="flex w-full items-center justify-end">
              <Button onClick={onCloseExcelImport} size="sm">
                Cerrar
              </Button>
            </div>
          ) : (
            <div className="flex w-full items-center justify-end gap-2">
              <Button onClick={onCloseExcelImport} size="sm" variant="secondary">
                Cerrar
              </Button>
              <Button onClick={onRetryExcelImport} size="sm">
                Intentar nuevamente
              </Button>
            </div>
          )
        }
      >
        {excelImportState.phase === "confirm" ? (
          <div className="space-y-3 text-xs">
            <div className="space-y-1.5 rounded-lg border border-border bg-muted/30 p-3">
              <p className="font-medium text-foreground">
                Esta operación valida las 5 hojas obligatorias del libro Excel y reemplaza
                atómicamente la generación activa de <span className="font-mono">data.db</span>.
              </p>
              <p className="text-muted-foreground">
                Hojas esperadas: <strong className="font-mono">SH</strong> (Solicitudes),{" "}
                <strong className="font-mono">PH</strong> (Publicadas),{" "}
                <strong className="font-mono">SPH</strong> (Sujetos Pasivos),{" "}
                <strong className="font-mono">VH</strong> (Viajes) y{" "}
                <strong className="font-mono">DH</strong> (Donativos). Los cambios quedan solo en tu
                equipo hasta que los publiques en SharePoint.
              </p>
            </div>
            {excelImportState.fileName ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-primary/40 bg-primary/5 px-3 py-2.5">
                <div className="min-w-0">
                  <div className="font-mono text-muted-foreground">Archivo seleccionado</div>
                  <div className="truncate font-semibold text-foreground">
                    {excelImportState.fileName}
                  </div>
                </div>
                <Button onClick={onSelectExcelImportFile} size="sm" variant="secondary">
                  Cambiar archivo
                </Button>
              </div>
            ) : null}
          </div>
        ) : excelImportState.phase === "running" ? (
          <div className="space-y-3 py-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-foreground">{excelImportState.stageLabel}</span>
              <span className="font-mono text-muted-foreground">
                {Math.round(excelImportState.progress)}%
              </span>
            </div>
            <progress
              aria-label="Progreso de importación de libro Excel"
              className="h-2.5 w-full overflow-hidden rounded-full accent-primary"
              max={100}
              value={Math.min(100, Math.max(0, Math.round(excelImportState.progress)))}
            />
            {excelImportState.fileName ? (
              <p className="font-mono text-xs text-muted-foreground">
                Archivo: {excelImportState.fileName}
              </p>
            ) : null}
          </div>
        ) : excelImportState.phase === "done" && excelImportState.result ? (
          <div className="space-y-3 text-xs">
            <div
              className="flex items-start gap-2.5 rounded-lg border border-success/40 bg-success-soft p-3 text-success-strong"
              role="status"
            >
              <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              <div className="space-y-1">
                <p className="font-semibold">
                  Importación completada ({excelImportState.fileName ?? "libro.xlsx"}).
                </p>
                <p className="font-mono">
                  Generación instalada: {excelImportState.result.generationId}
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {(
                [
                  ["SH · Solicitudes", excelImportState.result.stats.sh],
                  ["PH · Publicadas", excelImportState.result.stats.ph],
                  ["SPH · Sujetos Pasivos", excelImportState.result.stats.sph],
                  ["VH · Viajes", excelImportState.result.stats.vh],
                  ["DH · Donativos", excelImportState.result.stats.dh],
                  ["SISPH · Incorporaciones", excelImportState.result.stats.sisph],
                ] as const
              ).map(([label, stat]) => (
                <div className="rounded border border-border bg-muted/20 p-2" key={label}>
                  <div className="font-medium text-foreground">{label}</div>
                  <div className="mt-0.5 font-mono text-muted-foreground">
                    +{stat.inserts} nuevos · {stat.updates} act.
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div
            className="flex items-start gap-2.5 rounded-lg border border-danger/40 bg-danger-soft p-3 text-xs text-danger-strong"
            role="alert"
          >
            <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <div className="space-y-1">
              <p className="font-semibold">No se pudo completar la importación</p>
              <p>
                {excelImportState.errorMessage ??
                  "Ocurrió un error al validar o instalar el libro Excel."}
              </p>
            </div>
          </div>
        )}
      </UniversalModalLayout>

      <UniversalModalLayout
        footer={
          <div className="flex w-full items-center justify-end gap-2">
            <Button
              disabled={confirmSubmitting}
              onClick={onCloseConfirm}
              size="sm"
              variant="secondary"
            >
              Cancelar
            </Button>
            <Button
              disabled={confirmSubmitting}
              onClick={() => confirmState?.onConfirm()}
              size="sm"
              variant={confirmState?.destructive ? "destructive" : "primary"}
            >
              {confirmState?.confirmLabel ?? "Confirmar"}
            </Button>
          </div>
        }
        onOpenChange={(open) => {
          if (!open && !confirmSubmitting) onCloseConfirm();
        }}
        open={Boolean(confirmState?.open)}
        size="md"
        title={confirmState?.title ?? "Confirmar acción"}
      >
        <div
          className={
            confirmState?.destructive
              ? "flex items-start gap-2.5 rounded-lg border border-danger/30 bg-danger-soft/60 p-3 text-xs text-danger-strong"
              : "flex items-start gap-2.5 rounded-lg border border-border bg-muted/30 p-3 text-xs text-foreground"
          }
        >
          <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <p className="leading-relaxed">{confirmState?.description ?? ""}</p>
        </div>
      </UniversalModalLayout>
    </>
  );
}
