import { Button, Input, UniversalModalLayout, notify } from "@lobbycontrol/ui";
import { CheckCircle2, FileSpreadsheet, FileText, FolderOpen, AlertTriangle } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { EXCEL_MAX_EXPORT_ROWS, PDF_MAX_EXPORT_ROWS } from "./export-helpers";

/** Formato de salida admitido por el flujo unificado de exportación. */
export type ExportFormat = "excel" | "pdf";
/** Fases de la máquina de estados del modal de exportación. */
export type ExportPhase = "confirm" | "running" | "done" | "error";

/** Alcance seleccionado por el usuario antes de iniciar la exportación. */
export interface ExportScopeSelection {
  readonly scope: "page" | "custom" | "all";
  readonly maxRows: number;
}

/** Contexto entregado al ejecutor de exportación para reportar progreso y abortar. */
export interface ExportExecuteContext {
  readonly selection: ExportScopeSelection;
  /** Actualiza el porcentaje (0-100) y la descripción visible de la etapa actual. */
  readonly updateProgress: (percent: number, stageLabel: string) => void;
  /** Señal de cancelación cooperativa cuando el usuario aborta una tarea larga. */
  readonly signal: AbortSignal;
}

/** Resultado devuelto tras finalizar o cancelar una exportación. */
export interface ExportOutcome {
  readonly fileName: string;
  readonly artifactId: string | null;
  readonly exportedCount: number;
  readonly cancelled?: boolean | undefined;
  readonly summaryTitle?: string | undefined;
  readonly summaryDetail?: string | undefined;
}

/** Configuración pasada a {@link useExportModal} para preparar una exportación. */
export interface OpenExportOptions {
  readonly format: ExportFormat;
  readonly moduleTitle: string;
  /** Sustantivo en plural que describe los elementos exportados (ej. "solicitudes"). */
  readonly itemLabel: string;
  readonly totalCount: number;
  readonly currentPageCount: number;
  readonly activeFiltersSummary?: string | undefined;
  readonly defaultFileName: string;
  /** Etiqueta alternativa para el campo de archivo sugerido (ej. "Destino"). */
  readonly targetLabel?: string | undefined;
  readonly summaryNote?: string | undefined;
  /** Habilita el botón de cancelación cooperativa mientras está en fase `running`. */
  readonly allowCancelRunning?: boolean | undefined;
  /** Permite elegir entre página actual, todo o cantidad personalizada; si es `false` procesa todo. */
  readonly allowScopeSelection?: boolean | undefined;
  readonly maxRows?: number | undefined;
  /** Función asíncrona que recopila los datos y genera el archivo final. */
  readonly execute: (context: ExportExecuteContext) => Promise<ExportOutcome>;
  /** Abre el archivo o carpeta resultante en el explorador del sistema operativo. */
  readonly onRevealArtifact: (artifactId: string) => Promise<unknown>;
}

const QUICK_QUANTITIES = [50, 100, 250, 500] as const;

const SINGULAR_ITEM_LABELS: Readonly<Record<string, string>> = {
  solicitudes: "solicitud",
  audiencias: "audiencia",
  "audiencias publicadas": "audiencia publicada",
  viajes: "viaje",
  donativos: "donativo",
  "sujetos pasivos": "sujeto pasivo",
  asistencias: "asistencia",
  registros: "registro",
};

function formatNumber(value: number): string {
  return new Intl.NumberFormat("es-CL").format(value);
}

function formatItemLabel(count: number, pluralLabel: string): string {
  return count === 1 ? (SINGULAR_ITEM_LABELS[pluralLabel] ?? pluralLabel) : pluralLabel;
}

function formatRecordLabel(count: number): string {
  return count === 1 ? "registro" : "registros";
}

function scopeLabelClass(enabled: boolean): string {
  return enabled
    ? "flex cursor-pointer items-center gap-2 text-foreground"
    : "flex cursor-not-allowed items-center gap-2 text-muted-foreground opacity-60";
}

function formatExportErrorMessage(caught: unknown): string {
  if (caught instanceof Error && caught.message) {
    // Evita mostrar arreglos JSON crudos de Zod directamente al usuario en la alerta de error.
    if (caught.name === "ZodError" || /^\s*\[\s*\{/.test(caught.message)) {
      return "Los datos del reporte no cumplen el formato esperado para generar el archivo.";
    }
    return caught.message;
  }
  return "No fue posible completar la exportación.";
}

/** Propiedades controladas del componente {@link ExportConfirmationModal}. */
export interface ExportConfirmationModalProps {
  readonly open: boolean;
  readonly options: OpenExportOptions | null;
  readonly phase: ExportPhase;
  readonly progress: number;
  readonly stageLabel: string;
  readonly cancelling?: boolean | undefined;
  readonly outcome: ExportOutcome | null;
  readonly errorMessage: string | null;
  readonly scope: "page" | "custom" | "all";
  readonly customInput: string;
  readonly onScopeChange: (next: "page" | "custom" | "all") => void;
  readonly onCustomInputChange: (next: string) => void;
  readonly onConfirm: () => void;
  readonly onCancelRunning?: (() => void) | undefined;
  readonly onRetry: () => void;
  readonly onClose: () => void;
}

/**
 * Modal multipaso para confirmar alcance, monitorear progreso y abrir archivos exportados en Excel o PDF.
 *
 * @param props - Estado de fase actual, alcance seleccionado y manejadores del flujo.
 * @example
 * ```tsx
 * <ExportConfirmationModal open={open} options={opts} phase={phase} ... />
 * ```
 */
export function ExportConfirmationModal({
  cancelling = false,
  customInput,
  errorMessage,
  onCancelRunning,
  onClose,
  onConfirm,
  onCustomInputChange,
  onRetry,
  onScopeChange,
  open,
  options,
  outcome,
  phase,
  progress,
  scope,
  stageLabel,
}: ExportConfirmationModalProps) {
  const customInputId = useId();
  const effectiveMax = options
    ? (options.maxRows ?? (options.format === "pdf" ? PDF_MAX_EXPORT_ROWS : EXCEL_MAX_EXPORT_ROWS))
    : PDF_MAX_EXPORT_ROWS;
  const maxSelectable = options ? Math.max(1, Math.min(options.totalCount, effectiveMax)) : 1;
  const allowScope = options ? options.allowScopeSelection !== false : true;
  const canUsePageScope = Boolean(
    options &&
    allowScope &&
    options.currentPageCount > 0 &&
    options.currentPageCount <= effectiveMax,
  );
  const canUseAllScope = Boolean(
    options && options.totalCount > 0 && options.totalCount <= effectiveMax,
  );
  const canUseCustomScope = Boolean(options && allowScope && maxSelectable > 1);
  const trimmedCustom = customInput.trim();
  const isCustomDigits = /^\d+$/.test(trimmedCustom);
  const parsedCustom = isCustomDigits ? Number.parseInt(trimmedCustom, 10) : Number.NaN;
  const isCustomValid =
    isCustomDigits &&
    Number.isFinite(parsedCustom) &&
    parsedCustom >= 1 &&
    parsedCustom <= maxSelectable;
  const canConfirm = scope !== "custom" || isCustomValid;
  const plannedCount = !options
    ? 0
    : scope === "page"
      ? Math.min(options.currentPageCount, effectiveMax)
      : scope === "all"
        ? Math.min(options.totalCount, effectiveMax)
        : isCustomValid
          ? parsedCustom
          : 0;
  const formatShortName = options?.format === "pdf" ? "PDF" : "Excel";

  const formatLabel = options?.format === "pdf" ? "Documento PDF (.pdf)" : "Planilla Excel (.xlsx)";
  const modalTitle =
    options?.format === "pdf" ? "Confirmar exportación a PDF" : "Confirmar exportación a Excel";

  let footer: ReactNode = null;
  if (options) {
    if (phase === "confirm") {
      footer = (
        <>
          <Button onClick={onClose} size="sm" variant="secondary">
            Cancelar
          </Button>
          <Button disabled={!canConfirm} onClick={onConfirm} size="sm" variant="primary">
            Confirmar exportación
          </Button>
        </>
      );
    } else if (phase === "running") {
      footer =
        options.allowCancelRunning && onCancelRunning ? (
          <>
            <span className="font-mono text-xs text-muted-foreground">
              Operación en curso, espera un momento...
            </span>
            <Button disabled={cancelling} onClick={onCancelRunning} size="sm" variant="secondary">
              {cancelling ? "Cancelando..." : "Cancelar"}
            </Button>
          </>
        ) : (
          <span className="font-mono text-xs text-muted-foreground">
            Operación en curso, espera un momento...
          </span>
        );
    } else if (phase === "done") {
      const artifactId = outcome?.artifactId;
      footer = (
        <>
          <div>
            {artifactId ? (
              <Button
                onClick={async () => {
                  try {
                    await options.onRevealArtifact(artifactId);
                  } catch {
                    notify.error("No fue posible abrir la carpeta del archivo exportado.");
                  }
                }}
                size="sm"
                variant="secondary"
              >
                <FolderOpen aria-hidden="true" className="mr-1.5 size-3.5" />
                Mostrar en carpeta
              </Button>
            ) : null}
          </div>
          <Button onClick={onClose} size="sm" variant="primary">
            Cerrar
          </Button>
        </>
      );
    } else {
      footer = (
        <>
          <Button onClick={onClose} size="sm" variant="secondary">
            Cerrar
          </Button>
          <Button onClick={onRetry} size="sm" variant="primary">
            Volver a intentar
          </Button>
        </>
      );
    }
  }

  return (
    <UniversalModalLayout
      footer={footer}
      onOpenChange={(nextOpen) => {
        // Bloquea cierre por clic externo o Escape mientras hay una generación en curso.
        if (!nextOpen && phase !== "running") {
          onClose();
        }
      }}
      open={open}
      size="md"
      subtitle={options ? `${options.moduleTitle} · ${formatLabel}` : undefined}
      title={modalTitle}
    >
      {options ? (
        phase === "confirm" ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-2 rounded-lg border border-border bg-muted/20 p-3 sm:grid-cols-2">
              <div>
                <div className="font-mono text-xs uppercase text-muted-foreground">Formato</div>
                <div className="mt-0.5 flex items-center gap-1.5 font-medium text-foreground">
                  {options.format === "pdf" ? (
                    <FileText aria-hidden="true" className="size-3.5 text-primary" />
                  ) : (
                    <FileSpreadsheet aria-hidden="true" className="size-3.5 text-primary" />
                  )}
                  <span>{formatLabel}</span>
                </div>
              </div>
              <div>
                <div className="font-mono text-xs uppercase text-muted-foreground">
                  {options.targetLabel ?? "Archivo sugerido"}
                </div>
                <div
                  className="mt-0.5 truncate font-mono text-foreground"
                  title={options.defaultFileName}
                >
                  {options.defaultFileName}
                </div>
              </div>
              <div>
                <div className="font-mono text-xs uppercase text-muted-foreground">
                  Disponibles en filtro
                </div>
                <div className="mt-0.5 font-medium text-foreground">
                  {formatNumber(options.totalCount)}{" "}
                  {formatItemLabel(options.totalCount, options.itemLabel)} (
                  {formatNumber(options.currentPageCount)} en página)
                </div>
              </div>
              <div>
                <div className="font-mono text-xs uppercase text-muted-foreground">
                  Filtros activos
                </div>
                <div className="mt-0.5 text-foreground">
                  {options.activeFiltersSummary ?? "Sin filtros"}
                </div>
              </div>
            </div>

            {allowScope ? (
              <fieldset className="space-y-2.5 rounded-lg border border-border p-3">
                <legend className="px-1 font-mono text-xs font-semibold uppercase text-muted-foreground">
                  Alcance de exportación
                </legend>

                <label className={scopeLabelClass(canUsePageScope)}>
                  <input
                    checked={scope === "page"}
                    disabled={!canUsePageScope}
                    name="export-scope"
                    onChange={() => onScopeChange("page")}
                    type="radio"
                    value="page"
                  />
                  <span>
                    Página actual ({formatNumber(options.currentPageCount)}{" "}
                    {formatRecordLabel(options.currentPageCount)})
                  </span>
                </label>

                <label className={scopeLabelClass(canUseAllScope)}>
                  <input
                    checked={scope === "all"}
                    disabled={!canUseAllScope}
                    name="export-scope"
                    onChange={() => onScopeChange("all")}
                    type="radio"
                    value="all"
                  />
                  <span>
                    {canUseAllScope
                      ? `Todo el listado filtrado (${formatNumber(options.totalCount)} ${formatRecordLabel(options.totalCount)})`
                      : `Todo el listado filtrado (${formatNumber(options.totalCount)} — supera el máximo de ${formatNumber(effectiveMax)} en ${formatShortName})`}
                  </span>
                </label>

                <div className="space-y-2">
                  <label className={scopeLabelClass(canUseCustomScope)}>
                    <input
                      checked={scope === "custom"}
                      disabled={!canUseCustomScope}
                      name="export-scope"
                      onChange={() => onScopeChange("custom")}
                      type="radio"
                      value="custom"
                    />
                    <span>
                      Cantidad personalizada (máximo {formatNumber(maxSelectable)}{" "}
                      {formatRecordLabel(maxSelectable)})
                    </span>
                  </label>

                  <div className="flex flex-wrap items-center gap-2 pl-6">
                    <div className="w-36">
                      <Input
                        aria-label="Cantidad de registros a exportar"
                        disabled={!canUseCustomScope || scope !== "custom"}
                        id={customInputId}
                        max={maxSelectable}
                        min={1}
                        onChange={(event) => {
                          if (scope !== "custom") onScopeChange("custom");
                          onCustomInputChange(event.target.value);
                        }}
                        type="number"
                        value={customInput}
                      />
                    </div>
                    {QUICK_QUANTITIES.map((preset) => {
                      const chipDisabled = !canUseCustomScope || preset > maxSelectable;
                      return (
                        <button
                          className={`rounded border px-2 py-1 font-mono text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:pointer-events-none disabled:opacity-40 ${
                            !chipDisabled && scope === "custom" && parsedCustom === preset
                              ? "border-primary bg-primary/10 font-semibold text-primary"
                              : "border-border text-muted-foreground hover:border-foreground hover:text-foreground"
                          }`}
                          disabled={chipDisabled}
                          key={preset}
                          onClick={() => {
                            onScopeChange("custom");
                            onCustomInputChange(String(preset));
                          }}
                          type="button"
                        >
                          {preset}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {scope === "custom" && !isCustomValid ? (
                  <p
                    className="rounded border border-danger/40 bg-danger-soft px-2.5 py-2 text-xs text-danger-strong"
                    role="alert"
                  >
                    Ingresa un número entre 1 y {formatNumber(maxSelectable)}.
                  </p>
                ) : (
                  <p className="rounded border border-border bg-muted/30 px-2.5 py-2 text-xs text-muted-foreground">
                    {plannedCount === 1 ? "Se exportará" : "Se exportarán"}{" "}
                    <strong className="text-foreground">{formatNumber(plannedCount)}</strong> de{" "}
                    {formatNumber(options.totalCount)}{" "}
                    {formatItemLabel(options.totalCount, options.itemLabel)} · Máximo en{" "}
                    {formatShortName}: {formatNumber(effectiveMax)}.
                  </p>
                )}
              </fieldset>
            ) : (
              <div className="space-y-2 rounded-lg border border-border p-3 text-xs">
                <div className="font-mono font-semibold uppercase text-muted-foreground">
                  Alcance de exportación
                </div>
                <p className="text-foreground">
                  Se procesarán <strong>{formatNumber(plannedCount)}</strong>{" "}
                  {formatItemLabel(plannedCount, options.itemLabel)} del criterio filtrado.
                </p>
                {options.summaryNote ? (
                  <p className="text-muted-foreground">{options.summaryNote}</p>
                ) : null}
              </div>
            )}
          </div>
        ) : phase === "running" ? (
          <div className="space-y-3 py-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-foreground">{stageLabel}</span>
              <span className="font-mono text-muted-foreground">{Math.round(progress)}%</span>
            </div>
            <progress
              aria-label="Progreso de exportación"
              className="h-2.5 w-full overflow-hidden rounded-full accent-primary"
              max={100}
              value={Math.min(100, Math.max(0, Math.round(progress)))}
            />
          </div>
        ) : phase === "done" && outcome ? (
          <div
            className="flex items-start gap-2.5 rounded-lg border border-success/40 bg-success-soft p-3 text-xs text-success-strong"
            role="status"
          >
            <CheckCircle2 aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <div className="space-y-1">
              <p className="font-semibold">
                {outcome.summaryTitle ??
                  (options.format === "pdf"
                    ? `Reporte PDF generado (${outcome.fileName}).`
                    : `Planilla Excel generada (${outcome.fileName}).`)}
              </p>
              <p>
                {outcome.summaryDetail ??
                  `${outcome.exportedCount === 1 ? "Se exportó" : "Se exportaron"} ${formatNumber(outcome.exportedCount)} ${formatItemLabel(outcome.exportedCount, options.itemLabel)}.`}
              </p>
            </div>
          </div>
        ) : (
          <div
            className="flex items-start gap-2.5 rounded-lg border border-danger/40 bg-danger-soft p-3 text-xs text-danger-strong"
            role="alert"
          >
            <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <div className="space-y-1">
              <p className="font-semibold">No se pudo completar la exportación</p>
              <p>{errorMessage ?? "Ocurrió un error inesperado al generar el archivo."}</p>
            </div>
          </div>
        )
      ) : null}
    </UniversalModalLayout>
  );
}

/**
 * Hook que administra estado, cancelación e interfaz del modal de exportación reutilizable.
 *
 * @returns Bandera `exporting`, disparador `openExport` y nodo JSX `exportModal`.
 * @example
 * ```tsx
 * const { exporting, openExport, exportModal } = useExportModal();
 * ```
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useExportModal() {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<OpenExportOptions | null>(null);
  const [phase, setPhase] = useState<ExportPhase>("confirm");
  const [progress, setProgress] = useState(0);
  const [stageLabel, setStageLabel] = useState("");
  const [outcome, setOutcome] = useState<ExportOutcome | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [scope, setScope] = useState<"page" | "custom" | "all">("all");
  const [customInput, setCustomInput] = useState("100");
  const [cancelling, setCancelling] = useState(false);
  const activeRunId = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      activeRunId.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
    };
  }, []);

  const openExport = useCallback((nextOptions: OpenExportOptions) => {
    const effectiveMax =
      nextOptions.maxRows ??
      (nextOptions.format === "pdf" ? PDF_MAX_EXPORT_ROWS : EXCEL_MAX_EXPORT_ROWS);
    const maxSelectable = Math.max(1, Math.min(nextOptions.totalCount, effectiveMax));

    setCustomInput(String(Math.min(100, maxSelectable)));
    if (nextOptions.allowScopeSelection === false || nextOptions.totalCount <= effectiveMax) {
      setScope("all");
    } else if (maxSelectable > 1) {
      setScope("custom");
    } else {
      setScope("page");
    }

    abortControllerRef.current = null;
    setCancelling(false);
    setOptions(nextOptions);
    setPhase("confirm");
    setProgress(0);
    setStageLabel("");
    setOutcome(null);
    setErrorMessage(null);
    setOpen(true);
  }, []);

  const closeModal = useCallback(() => {
    if (phase === "running") return;
    // Invalida ejecuciones previas pendientes antes de ocultar el modal.
    activeRunId.current += 1;
    abortControllerRef.current = null;
    setCancelling(false);
    setOpen(false);
  }, [phase]);

  const handleCancelRunning = useCallback(() => {
    if (phase !== "running") return;
    setCancelling(true);
    setStageLabel("Cancelando exportación...");
    abortControllerRef.current?.abort();
  }, [phase]);

  const handleConfirm = useCallback(async () => {
    if (!options) return;
    const effectiveMax =
      options.maxRows ?? (options.format === "pdf" ? PDF_MAX_EXPORT_ROWS : EXCEL_MAX_EXPORT_ROWS);
    const maxSelectable = Math.max(1, Math.min(options.totalCount, effectiveMax));

    let selection: ExportScopeSelection;
    if (scope === "page") {
      selection = {
        scope: "page",
        maxRows: Math.min(options.currentPageCount, effectiveMax),
      };
    } else if (scope === "all") {
      selection = {
        scope: "all",
        maxRows: Math.min(options.totalCount, effectiveMax),
      };
    } else {
      const trimmed = customInput.trim();
      const parsed = /^\d+$/.test(trimmed) ? Number.parseInt(trimmed, 10) : Number.NaN;
      const bounded = Math.min(maxSelectable, Math.max(1, Number.isFinite(parsed) ? parsed : 1));
      selection = { scope: "custom", maxRows: bounded };
    }

    const runId = ++activeRunId.current;
    const controller = new AbortController();
    abortControllerRef.current = controller;
    setCancelling(false);
    setPhase("running");
    setProgress(10);
    setStageLabel("Seleccionando destino del archivo...");
    setErrorMessage(null);

    try {
      const result = await options.execute({
        selection,
        signal: controller.signal,
        updateProgress: (pct, label) => {
          if (activeRunId.current !== runId) return;
          setProgress(pct);
          setStageLabel(label);
        },
      });
      if (activeRunId.current !== runId) return;
      if (result.cancelled) {
        setPhase("confirm");
        setProgress(0);
        setStageLabel("");
        return;
      }
      setProgress(100);
      setOutcome(result);
      setPhase("done");
    } catch (caught) {
      if (activeRunId.current !== runId) return;
      setErrorMessage(formatExportErrorMessage(caught));
      setPhase("error");
    } finally {
      if (activeRunId.current === runId) {
        abortControllerRef.current = null;
        setCancelling(false);
      }
    }
  }, [customInput, options, scope]);

  const modal = (
    <ExportConfirmationModal
      cancelling={cancelling}
      customInput={customInput}
      errorMessage={errorMessage}
      onCancelRunning={handleCancelRunning}
      onClose={closeModal}
      onConfirm={() => void handleConfirm()}
      onCustomInputChange={setCustomInput}
      onRetry={() => setPhase("confirm")}
      onScopeChange={setScope}
      open={open}
      options={options}
      outcome={outcome}
      phase={phase}
      progress={progress}
      scope={scope}
      stageLabel={stageLabel}
    />
  );

  return {
    exporting: open && phase === "running",
    openExport,
    exportModal: modal,
  };
}
