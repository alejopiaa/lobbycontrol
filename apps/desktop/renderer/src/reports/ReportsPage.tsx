import {
  AlertsApplicationService,
  ApplicationError,
  SolicitudesApplicationService,
  type AlertsGateway,
  type SolicitudesGateway,
} from "@lobbycontrol/application";
import {
  pdfDocumentModelSchema,
  type ReportSequence,
  type SolicitudListInput,
  type SolicitudListItem,
  type SolicitudListPage,
} from "@lobbycontrol/contracts";
import {
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  StatusIndicator,
  TableSkeleton,
  UniversalFilterBar,
  UniversalModalLayout,
  UniversalPageLayout,
  UniversalTableLayout,
  notify,
  semanticDotVariants,
  useForm,
  z,
  zodResolver,
  type EditorialColumnDef,
  type EditorialMetricItem,
} from "@lobbycontrol/ui";
import { Download, FileSpreadsheet, FileStack, Settings } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "../session/SessionContext";
import { CopyableFolio } from "../shared/CopyableFolio";
import {
  PDF_MAX_EXPORT_ROWS,
  collectFilteredRows,
  describeActiveFilterTokens,
} from "../shared/export-helpers";
import { useExportModal } from "../shared/ExportConfirmationModal";
import {
  formatShortDate,
  formatShortDateTime,
  hasValidDateValue,
  resolveSolicitudCompliance,
  resolveStatusTone,
} from "../shared/status-semantics";
import { useDelayedLoading } from "../shared/use-delayed-loading";
import { usePagination } from "../shared/use-pagination";
import { useQueryFilters } from "../shared/use-query-filters";
import { useSubjectScopeFilters } from "../shared/use-subject-scope-filters";
import {
  buildConsolidatedExcelRows,
  buildConsolidatedPdfDocumentModel,
  buildSubjectRapPdfDocumentModel,
  buildSubjectRapPdfFileName,
  formatLocalDateStamp,
  formatLocalIsoDate,
  groupAndAggregateReportRows,
} from "./report-export-builders";

type ReportsFilterState = {
  readonly validity: string;
  readonly direction: string;
  readonly sujetoPasivo: string;
  readonly position: string;
  readonly dateFrom: string;
  readonly dateTo: string;
};

const EMPTY_REPORTS_FILTERS: ReportsFilterState = {
  validity: "",
  direction: "",
  sujetoPasivo: "",
  position: "",
  dateFrom: "",
  dateTo: "",
};

const REPORT_STATUS_CHOICES = [
  { id: "Ingresada", label: "Ingresada", tone: "info" },
  { id: "Aceptada", label: "Aceptada", tone: "info" },
  { id: "Rechazada", label: "Rechazada", tone: "danger" },
  { id: "Suspendida", label: "Suspendida", tone: "warning" },
  { id: "Cancelada", label: "Cancelada", tone: "neutral" },
  { id: "Encomendada", label: "Encomendada", tone: "warning" },
  { id: "Pendiente de publicación", label: "Pendiente de publicación", tone: "warning" },
] as const;

type ReportStatusChoice = (typeof REPORT_STATUS_CHOICES)[number]["id"];

const REPORTS_STATUSES_STORAGE_KEY = "lobbycontrol:filters:reports-statuses";
const VALID_REPORT_STATUS_SET = new Set<string>(REPORT_STATUS_CHOICES.map((choice) => choice.id));

function readStoredReportStatuses(): ReadonlyArray<ReportStatusChoice> {
  if (typeof window === "undefined" || !window.sessionStorage) return [];
  try {
    const raw = window.sessionStorage.getItem(REPORTS_STATUSES_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<ReportStatusChoice>();
    for (const candidate of parsed) {
      if (typeof candidate === "string" && VALID_REPORT_STATUS_SET.has(candidate)) {
        seen.add(candidate as ReportStatusChoice);
      }
    }
    return [...seen];
  } catch {
    return [];
  }
}

function persistReportStatuses(statuses: ReadonlyArray<ReportStatusChoice>): void {
  if (typeof window === "undefined" || !window.sessionStorage) return;
  try {
    if (statuses.length === 0) {
      window.sessionStorage.removeItem(REPORTS_STATUSES_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(REPORTS_STATUSES_STORAGE_KEY, JSON.stringify(statuses));
    }
  } catch {
    // Ignora restricciones de almacenamiento de sesión.
  }
}

type ReportRow = SolicitudListItem & { readonly rowNumber: number };

const setSequenceSchema = z.object({
  value: z
    .number("Ingresa un número válido.")
    .int("Ingresa un número entero.")
    .min(1, "El correlativo debe ser mayor o igual a 1.")
    .max(999999, "El correlativo no puede superar 999999."),
});
type SetSequenceValues = z.infer<typeof setSequenceSchema>;

function defaultSolicitudesService(): SolicitudesApplicationService {
  const gateway: SolicitudesGateway = {
    ...window.lobbyControl.solicitudes,
    selectDirectory: window.lobbyControl.desktop.selectDirectory,
    selectSaveTarget: window.lobbyControl.desktop.selectSaveTarget,
    releaseFileGrant: window.lobbyControl.desktop.releaseFileGrant,
    generateExcel: window.lobbyControl.desktop.generateExcel,
    generatePdf: window.lobbyControl.desktop.generatePdf,
    revealArtifact: window.lobbyControl.desktop.revealArtifact,
  };
  return new SolicitudesApplicationService(gateway);
}

function defaultAlertsGateway(): AlertsGateway {
  return {
    list: () => window.lobbyControl.alerts.list(),
    manage: (input) => window.lobbyControl.alerts.manage(input),
    getSequence: () => window.lobbyControl.reports.getSequence(),
    consumeSequence: (input) => window.lobbyControl.reports.consumeSequence(input),
    setSequence: (input) => window.lobbyControl.reports.setSequence(input),
  };
}

function failure(caught: unknown): ApplicationError {
  return caught instanceof ApplicationError
    ? caught
    : new ApplicationError(
        "REPORTS_UNAVAILABLE",
        "No fue posible generar la vista de reportes.",
        true,
        crypto.randomUUID(),
      );
}

function resolveReportRowCompliance(row: SolicitudListItem, isPendingPublication: boolean) {
  return resolveSolicitudCompliance(row, {
    mode: isPendingPublication ? "por-publicar" : "solicitudes",
  });
}

function isOverdueReportRow(row: SolicitudListItem, isPendingPublication: boolean): boolean {
  const plazo = resolveReportRowCompliance(row, isPendingPublication);
  return plazo.code === "FDP" || plazo.code === "RFP";
}

function resolveCountTone(
  count: number | null,
  positiveTone: "warning" | "info" | "danger",
  zeroTone: "success" | "neutral",
): "neutral" | "warning" | "info" | "danger" | "success" {
  if (count === null) return "neutral";
  return count > 0 ? positiveTone : zeroTone;
}

/**
 * Página de generación de reportes RAP tabulares y consolidados en PDF o Excel.
 *
 * @param props - Dependencias opcionales inyectables para consulta y correlativos.
 * @param props.solicitudesService - Servicio de solicitudes usado en consultas y exportaciones.
 * @param props.alertsGateway - Gateway usado para consultar y administrar la secuencia RAP.
 */
export function ReportsPage({
  alertsGateway,
  solicitudesService: suppliedSolicitudesService,
}: {
  readonly solicitudesService?: SolicitudesApplicationService | undefined;
  readonly alertsGateway?: AlertsGateway | undefined;
}) {
  const { session } = useSession();
  const isAdmin = session?.role === "Administrador" && !session.representation;
  const solicitudesService = useMemo(
    () => suppliedSolicitudesService ?? defaultSolicitudesService(),
    [suppliedSolicitudesService],
  );
  const alertsService = useMemo(
    () => new AlertsApplicationService(alertsGateway ?? defaultAlertsGateway()),
    [alertsGateway],
  );

  const { page, pageSize, resetPage, setPage } = usePagination(10);
  const { clearAll, filters, patchFilters } = useQueryFilters<ReportsFilterState>({
    initialFilters: EMPTY_REPORTS_FILTERS,
    storageKey: "reports",
    onFiltersResetPage: resetPage,
  });

  const [selectedStatuses, setSelectedStatuses] =
    useState<ReadonlyArray<ReportStatusChoice>>(readStoredReportStatuses);
  const [result, setResult] = useState<SolicitudListPage | null>(null);
  const [sequence, setSequence] = useState<ReportSequence | null>(null);
  const [sequenceOpen, setSequenceOpen] = useState(false);
  const [sequenceSaving, setSequenceSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ApplicationError | null>(null);
  const { exporting, exportModal, openExport } = useExportModal();

  const requestVersion = useRef(0);
  const lastExcludedNoticeKeyRef = useRef<string | null>(null);
  const configTriggerRef = useRef<HTMLButtonElement | null>(null);

  const setForm = useForm<SetSequenceValues>({
    resolver: zodResolver(setSequenceSchema),
    defaultValues: { value: 1 },
  });

  const hasActiveFilter = useMemo(
    () =>
      Boolean(
        filters.validity ||
        filters.direction ||
        filters.sujetoPasivo ||
        filters.position ||
        filters.dateFrom ||
        filters.dateTo ||
        selectedStatuses.length > 0,
      ),
    [filters, selectedStatuses.length],
  );

  const loadSequence = useCallback(async () => {
    try {
      const next = await alertsService.getSequence();
      setSequence(next);
      setForm.reset({ value: next.current });
    } catch {
      setSequence(null);
    }
  }, [alertsService, setForm]);

  useEffect(() => {
    // Difiere la lectura inicial del correlativo y la re-sincroniza si cambia la representación activa.
    const timer = window.setTimeout(() => void loadSequence(), 0);
    return () => window.clearTimeout(timer);
  }, [loadSequence, session?.representation?.rut]);

  const singlePendingOnly =
    selectedStatuses.length === 1 && selectedStatuses[0] === "Pendiente de publicación";

  const isRowPendingPublication = useCallback(
    (row: SolicitudListItem): boolean => row.pendingPublication ?? singlePendingOnly,
    [singlePendingOnly],
  );

  const reportQuery = useMemo<SolicitudListInput>(() => {
    const validity =
      filters.validity === "vigentes"
        ? "current"
        : filters.validity === "no_vigentes"
          ? "expired"
          : "all";
    const regularStatuses = selectedStatuses.filter(
      (choice) => choice !== "Pendiente de publicación",
    );
    const includesPendingPub = selectedStatuses.includes("Pendiente de publicación");
    const multiStatusMode =
      regularStatuses.length > 1 || (regularStatuses.length > 0 && includesPendingPub);

    return {
      page,
      limit: pageSize,
      folio: "",
      sujetoPasivo: filters.sujetoPasivo,
      sujetoActivo: "",
      materia: "",
      status: regularStatuses.length === 1 && !includesPendingPub ? (regularStatuses[0] ?? "") : "",
      ...(multiStatusMode ? { statuses: [...regularStatuses] } : {}),
      ...(includesPendingPub ? { pendingPublication: true } : {}),
      // Evalúa el rango de fechas contra el vencimiento propio del estado de cada fila.
      pendingPublicationDateMode: "by_status_deadline",
      validity,
      dateFrom: filters.dateFrom,
      dateTo: filters.dateTo,
      includeSummary: true,
      ...(filters.direction ? { direction: filters.direction } : {}),
      ...(filters.position ? { position: filters.position } : {}),
    };
  }, [filters, page, pageSize, selectedStatuses]);

  const fetchFilteredSolicitudes = useCallback(async () => {
    const version = ++requestVersion.current;

    if (
      !hasActiveFilter ||
      (filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo)
    ) {
      setResult(null);
      setLoading(false);
      setError(null);
      lastExcludedNoticeKeyRef.current = null;
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const next = await solicitudesService.list(reportQuery);
      if (requestVersion.current === version) {
        setResult(next);
        const missingCount = next.excludedWithoutDateCount ?? 0;
        if (missingCount > 0) {
          const noticeKey = JSON.stringify([
            filters.dateFrom,
            filters.dateTo,
            filters.validity,
            filters.sujetoPasivo,
            filters.direction,
            filters.position,
            selectedStatuses,
            missingCount,
          ]);
          if (lastExcludedNoticeKeyRef.current !== noticeKey) {
            // Evita repetir el toast informativo mientras no cambien los filtros ni el total omitido.
            lastExcludedNoticeKeyRef.current = noticeKey;
            notify.info(
              missingCount === 1
                ? "Se omitió 1 solicitud por no tener la fecha requerida registrada para su estado."
                : `Se omitieron ${missingCount} solicitudes por no tener la fecha requerida registrada para su estado.`,
            );
          }
        } else {
          lastExcludedNoticeKeyRef.current = null;
        }
      }
    } catch (caught) {
      if (requestVersion.current === version) {
        setResult(null);
        setError(failure(caught));
      }
    } finally {
      if (requestVersion.current === version) setLoading(false);
    }
  }, [
    filters.dateFrom,
    filters.dateTo,
    filters.direction,
    filters.position,
    filters.sujetoPasivo,
    filters.validity,
    hasActiveFilter,
    reportQuery,
    selectedStatuses,
    solicitudesService,
  ]);

  useEffect(() => {
    // Ejecuta la consulta en una microtareas y avanza requestVersion al desmontar para cancelar lecturas en curso.
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void fetchFilteredSolicitudes();
    });
    return () => {
      active = false;
      requestVersion.current += 1;
    };
  }, [fetchFilteredSolicitudes, session?.representation?.rut]);

  const toggleStatus = (choice: ReportStatusChoice) => {
    resetPage();
    const next = selectedStatuses.includes(choice)
      ? selectedStatuses.filter((item) => item !== choice)
      : [...selectedStatuses, choice];
    setSelectedStatuses(next);
    persistReportStatuses(next);
  };

  const handleClearAll = () => {
    clearAll();
    setSelectedStatuses([]);
    persistReportStatuses([]);
    resetPage();
  };

  const scopeTokens = useSubjectScopeFilters({
    state: filters,
    onChange: patchFilters,
    dateRangeLabel: "Fecha",
  });

  const buildReportFilterSummary = useCallback(
    () => describeActiveFilterTokens(scopeTokens, [["Estados", selectedStatuses.join(", ")]]),
    [scopeTokens, selectedStatuses],
  );

  const collectExportItems = async (
    currentResult: SolicitudListPage,
    selection: { readonly scope: "page" | "custom" | "all"; readonly maxRows: number },
    updateProgress: (percent: number, stageLabel: string) => void,
    progressMaxPercent: number,
    signal?: AbortSignal,
  ): Promise<readonly SolicitudListItem[]> => {
    if (selection.scope === "page") return currentResult.items;
    const basePercent = 20;
    const span = Math.max(10, progressMaxPercent - basePercent);
    const collected = await collectFilteredRows({
      currentItems: currentResult.items,
      currentPage: page,
      total: currentResult.total,
      maxRows: selection.maxRows,
      signal,
      onProgress: (loaded, total) => {
        const ratio = total > 0 ? Math.min(1, loaded / total) : 1;
        updateProgress(
          basePercent + Math.round(ratio * span),
          `Recopilando registros (${loaded} de ${total})...`,
        );
      },
      fetchPage: async (pageNum, limit) =>
        (
          await solicitudesService.list({
            ...reportQuery,
            includeSummary: false,
            page: pageNum,
            limit,
          })
        ).items,
    });
    return collected.items;
  };

  const handleBulkGeneratePdf = () => {
    if (!result?.items.length) return;
    const currentResult = result;
    const activeSummary = buildReportFilterSummary();

    openExport({
      format: "pdf",
      moduleTitle: "Generación Masiva de Reportes RAP",
      itemLabel: "solicitudes",
      totalCount: currentResult.total,
      currentPageCount: currentResult.items.length,
      activeFiltersSummary: activeSummary,
      targetLabel: "Destino",
      defaultFileName: "Carpeta seleccionada (1 PDF por Sujeto Pasivo)",
      allowScopeSelection: false,
      allowCancelRunning: true,
      maxRows: PDF_MAX_EXPORT_ROWS,
      summaryNote:
        "Genera 1 archivo PDF por cada Sujeto Pasivo y Cargo en la carpeta elegida, asignando 1 folio RAP por archivo.",
      onRevealArtifact: (artifactId) => solicitudesService.revealArtifact(artifactId),
      execute: async ({ selection, updateProgress, signal }) => {
        updateProgress(10, "Seleccionando carpeta de destino...");
        const dirTarget = await solicitudesService.selectDirectory({ purpose: "bulk-pdf" });
        if (dirTarget.cancelled || !dirTarget.grantId) {
          return { fileName: "", artifactId: null, exportedCount: 0, cancelled: true };
        }
        const directoryGrantId = dirTarget.grantId;

        try {
          const exportedItems = await collectExportItems(
            currentResult,
            selection,
            updateProgress,
            35,
            signal,
          );
          if (signal.aborted) {
            return { fileName: "", artifactId: null, exportedCount: 0, cancelled: true };
          }

          const consolidated = groupAndAggregateReportRows(exportedItems, isRowPendingPublication);
          const groups = consolidated.groups;
          if (groups.length === 0) {
            throw new ApplicationError(
              "EXPORT_EMPTY",
              "No existen solicitudes coincidentes para generar reportes.",
              false,
              crypto.randomUUID(),
            );
          }

          const generatedAt = formatLocalIsoDate();
          const previewRapCode = sequence?.formattedNext ?? "RAP000000-001";
          let firstCode: string | null = null;
          let lastCode: string | null = null;
          let lastArtifactId: string | null = null;
          let generatedFiles = 0;
          let generatedRequests = 0;
          let wasCancelled = false;

          for (let idx = 0; idx < groups.length; idx += 1) {
            if (signal.aborted) {
              wasCancelled = true;
              break;
            }
            const group = groups[idx]!;
            const percent = 35 + Math.round((idx / groups.length) * 60);
            updateProgress(percent, `Generando ${group.name} (${idx + 1} de ${groups.length})...`);

            // Valida el esquema del documento antes de consumir un folio RAP para no desperdiciar correlativos si falla.
            const previewModel = buildSubjectRapPdfDocumentModel({
              group,
              rapCode: previewRapCode,
              activeFiltersSummary: activeSummary,
              generatedAt,
              isPendingPublication: isRowPendingPublication,
            });
            pdfDocumentModelSchema.parse(previewModel);

            const reserved = await alertsService.consumeSequence({ count: 1 });
            const rapCode = reserved.firstCode;
            const fileName = buildSubjectRapPdfFileName(
              rapCode,
              group.position,
              group.name,
              group.rows[0]?.procurementCode,
            );
            const documentModel = buildSubjectRapPdfDocumentModel({
              group,
              rapCode,
              activeFiltersSummary: activeSummary,
              generatedAt,
              isPendingPublication: isRowPendingPublication,
            });
            const generated = await solicitudesService.generatePdf({
              targetMode: "bulk-directory",
              grantId: directoryGrantId,
              fileName,
              documentModel,
            });

            if (!firstCode) firstCode = rapCode;
            lastCode = rapCode;
            lastArtifactId = generated.artifactId;
            generatedFiles += 1;
            generatedRequests += group.rows.length;
          }

          if (wasCancelled && generatedFiles === 0) {
            return { fileName: "", artifactId: null, exportedCount: 0, cancelled: true };
          }

          const codeRange =
            generatedFiles === 1 ? (firstCode ?? "") : `${firstCode ?? ""} a ${lastCode ?? ""}`;
          return {
            fileName: `${generatedFiles} archivos PDF`,
            artifactId: lastArtifactId,
            exportedCount: generatedRequests,
            summaryTitle: wasCancelled
              ? "Generación masiva detenida"
              : "Generación masiva completada",
            summaryDetail:
              generatedFiles === 1
                ? `Se generó 1 archivo PDF (${codeRange}) con ${generatedRequests} ${generatedRequests === 1 ? "solicitud" : "solicitudes"} en la carpeta seleccionada.`
                : `Se generaron ${generatedFiles} archivos PDF (${codeRange}) con ${generatedRequests} solicitudes en la carpeta seleccionada.`,
          };
        } finally {
          // Libera siempre el permiso temporal del directorio y sincroniza el próximo correlativo disponible.
          await solicitudesService.releaseFileGrant(directoryGrantId).catch(() => undefined);
          await loadSequence();
        }
      },
    });
  };

  const handleConsolidatedPdf = () => {
    if (!result?.items.length) return;
    const currentResult = result;
    const activeSummary = buildReportFilterSummary();
    const defaultName = `MU163-RAPEJECUTIVO_${formatLocalDateStamp()}.pdf`;

    openExport({
      format: "pdf",
      moduleTitle: "Consolidado PDF RAP",
      itemLabel: "solicitudes",
      totalCount: currentResult.total,
      currentPageCount: currentResult.items.length,
      activeFiltersSummary: activeSummary,
      defaultFileName: defaultName,
      allowScopeSelection: false,
      maxRows: PDF_MAX_EXPORT_ROWS,
      summaryNote:
        "Resume el criterio filtrado en formato vertical por Sujeto Pasivo y Cargo, con desglose por estado y cumplimiento. No consume folios RAP.",
      onRevealArtifact: (artifactId) => solicitudesService.revealArtifact(artifactId),
      execute: async ({ selection, signal, updateProgress }) => {
        updateProgress(10, "Seleccionando ubicación de guardado...");
        const target = await solicitudesService.selectSaveTarget({
          purpose: "pdf-report",
          defaultName,
        });
        if (target.cancelled || !target.grantId) {
          return { fileName: defaultName, artifactId: null, exportedCount: 0, cancelled: true };
        }

        const grantId = target.grantId;
        try {
          const exportedItems = await collectExportItems(
            currentResult,
            selection,
            updateProgress,
            70,
            signal,
          );
          if (signal.aborted) {
            return { fileName: defaultName, artifactId: null, exportedCount: 0, cancelled: true };
          }
          const consolidated = groupAndAggregateReportRows(exportedItems, isRowPendingPublication);
          updateProgress(85, `Generando Consolidado PDF (${consolidated.groups.length} grupos)...`);
          const generated = await solicitudesService.generatePdf({
            targetMode: "single-file",
            grantId,
            documentModel: buildConsolidatedPdfDocumentModel({
              consolidated,
              activeFiltersSummary: activeSummary,
              generatedAt: formatLocalIsoDate(),
            }),
          });
          return {
            fileName: target.fileName ?? defaultName,
            artifactId: generated.artifactId,
            exportedCount: exportedItems.length,
            summaryDetail: `Se consolidaron ${consolidated.groups.length} sujetos pasivos / cargos (${exportedItems.length} solicitudes).`,
          };
        } finally {
          await solicitudesService.releaseFileGrant(grantId).catch(() => undefined);
        }
      },
    });
  };

  const handleConsolidatedExcel = () => {
    if (!result?.items.length) return;
    const currentResult = result;
    const activeSummary = buildReportFilterSummary();
    const defaultName = `MU163-RAPEJECUTIVO_${formatLocalDateStamp()}.xlsx`;

    openExport({
      format: "excel",
      moduleTitle: "Consolidado Excel RAP",
      itemLabel: "solicitudes",
      totalCount: currentResult.total,
      currentPageCount: currentResult.items.length,
      activeFiltersSummary: activeSummary,
      defaultFileName: defaultName,
      allowScopeSelection: false,
      maxRows: 100_000,
      summaryNote:
        "Genera una planilla Excel con la hoja Consolidado agrupada por Sujeto Pasivo, Cargo, estados y cumplimiento. No consume folios RAP.",
      onRevealArtifact: (artifactId) => solicitudesService.revealArtifact(artifactId),
      execute: async ({ selection, signal, updateProgress }) => {
        updateProgress(10, "Seleccionando ubicación de guardado...");
        const target = await solicitudesService.selectSaveTarget({
          purpose: "excel-report",
          defaultName,
        });
        if (target.cancelled || !target.grantId) {
          return { fileName: defaultName, artifactId: null, exportedCount: 0, cancelled: true };
        }

        const grantId = target.grantId;
        try {
          const exportedItems = await collectExportItems(
            currentResult,
            selection,
            updateProgress,
            70,
            signal,
          );
          if (signal.aborted) {
            return { fileName: defaultName, artifactId: null, exportedCount: 0, cancelled: true };
          }
          const consolidated = groupAndAggregateReportRows(exportedItems, isRowPendingPublication);
          const rows = buildConsolidatedExcelRows(consolidated);
          updateProgress(
            85,
            `Generando Consolidado Excel (${consolidated.groups.length} grupos)...`,
          );
          const generated = await solicitudesService.generateExcel({
            grantId,
            sheetName: "Consolidado",
            rows: [...rows],
          });
          return {
            fileName: target.fileName ?? defaultName,
            artifactId: generated.artifactId,
            exportedCount: exportedItems.length,
            summaryDetail: `Se consolidaron ${consolidated.groups.length} sujetos pasivos / cargos (${exportedItems.length} solicitudes) en la hoja Consolidado.`,
          };
        } finally {
          await solicitudesService.releaseFileGrant(grantId).catch(() => undefined);
        }
      },
    });
  };

  const metrics = useMemo<ReadonlyArray<EditorialMetricItem>>(() => {
    const active = hasActiveFilter && result !== null;
    const total = active ? (result.summary?.total ?? result.total) : "—";
    const withoutResponse = active
      ? (result.summary?.withoutResponse ??
        result.items.filter((row) => !hasValidDateValue(row.responseDate)).length)
      : null;
    const pendingPub = active
      ? (result.summary?.pendingPublication ??
        result.items.filter((row) => isRowPendingPublication(row)).length)
      : null;
    const overdue = active
      ? (result.summary?.overdue ??
        result.items.filter((row) => isOverdueReportRow(row, isRowPendingPublication(row))).length)
      : null;

    return [
      {
        id: "totalFiltered",
        label: "Total Filtrado",
        value: total,
        subtitle: "Solicitudes en el criterio",
        tone: "neutral",
      },
      {
        id: "withoutResponse",
        label: "Sin Respuesta",
        value: withoutResponse ?? "—",
        subtitle: "Pendientes de oficio",
        tone: resolveCountTone(withoutResponse, "warning", "success"),
      },
      {
        id: "pendingPub",
        label: "Por Publicar",
        value: pendingPub ?? "—",
        subtitle: "Pendientes de publicar",
        tone: resolveCountTone(pendingPub, "info", "neutral"),
      },
      {
        id: "overdueFdp",
        label: "Fuera de Plazo FDP",
        value: overdue ?? "—",
        subtitle: "Exceden plazo vigente",
        tone: resolveCountTone(overdue, "danger", "success"),
      },
    ];
  }, [hasActiveFilter, isRowPendingPublication, result]);

  const pagedRows = useMemo<readonly ReportRow[]>(() => {
    const start = (page - 1) * pageSize;
    return (result?.items ?? []).map((item, idx) => ({
      ...item,
      rowNumber: start + idx + 1,
    }));
  }, [page, pageSize, result]);

  const columns = useMemo<ReadonlyArray<EditorialColumnDef<ReportRow>>>(
    () => [
      {
        id: "index",
        header: "#",
        mono: true,
        widthClass: "w-10",
        renderCell: (row) => <span className="text-muted-foreground">{row.rowNumber}</span>,
      },
      {
        id: "folio",
        header: "Folio",
        mono: true,
        widthClass: "w-32",
        renderCell: (row) => <CopyableFolio folio={row.folio ?? row.lobbyId ?? row.id} />,
      },
      {
        id: "sujetoPasivo",
        header: "Sujeto Pasivo / Cargo",
        renderCell: (row) => (
          <div className="min-w-0">
            <div className="truncate font-medium text-foreground">{row.sujetoPasivo ?? "—"}</div>
            <div className="truncate text-muted-foreground">
              {row.cleanPosition ?? row.position ?? "—"}
            </div>
          </div>
        ),
      },
      {
        id: "entryDeadline",
        header: "Ingreso / Plazo Resp.",
        mono: true,
        widthClass: "w-36",
        renderCell: (row) => (
          <div>
            <div className="truncate">{formatShortDate(row.entryDate)}</div>
            <div className="truncate text-muted-foreground">
              {row.responseDeadline ? `DDL ${formatShortDate(row.responseDeadline)}` : "—"}
            </div>
            {row.responseDate ? (
              <div className="truncate text-muted-foreground">
                Resp. {formatShortDate(row.responseDate)}
              </div>
            ) : null}
          </div>
        ),
      },
      {
        id: "schedulePub",
        header: "Agenda / Plazo Pub.",
        mono: true,
        widthClass: "w-36",
        renderCell: (row) => (
          <div>
            <div className="truncate">{formatShortDateTime(row.scheduledDate)}</div>
            <div className="truncate text-muted-foreground">
              {row.publicationDeadline ? `Pub. ${formatShortDate(row.publicationDeadline)}` : "—"}
            </div>
          </div>
        ),
      },
      {
        id: "status",
        header: "Estado",
        widthClass: "w-32",
        renderCell: (row) => (
          <div className="space-y-1">
            <StatusIndicator label={row.status ?? "—"} tone={resolveStatusTone(row.status)} />
            {isRowPendingPublication(row) ? (
              <div className="truncate text-muted-foreground">Pendiente de publicación</div>
            ) : null}
          </div>
        ),
      },
      {
        id: "compliance",
        header: "Plazo / Retraso",
        widthClass: "w-32",
        renderCell: (row) => {
          const plazo = resolveReportRowCompliance(row, isRowPendingPublication(row));
          return (
            <div className="space-y-1" title={plazo.tooltip}>
              <StatusIndicator label={plazo.code} tone={plazo.tone} />
              <div className="truncate font-mono text-muted-foreground">{plazo.detail}</div>
            </div>
          );
        },
      },
    ],
    [isRowPendingPublication],
  );

  const applySequenceValue = useCallback(
    async (nextValue: number) => {
      if (sequenceSaving) return;
      setSequenceSaving(true);
      try {
        const updated = await alertsService.setSequence({ value: nextValue });
        setSequence({ current: updated.current, formattedNext: updated.formattedNext });
        setForm.reset({ value: updated.current });
        setSequenceOpen(false);
        notify.success(
          nextValue === 1
            ? `Correlativo reiniciado a ${updated.formattedNext}.`
            : `Próximo correlativo actualizado a ${updated.formattedNext}.`,
        );
      } catch (caught) {
        notify.error(failure(caught).message);
      } finally {
        setSequenceSaving(false);
      }
    },
    [alertsService, sequenceSaving, setForm],
  );

  const handleSetSubmit = setForm.handleSubmit(async (values) => {
    await applySequenceValue(values.value);
  });

  const handleResetSequence = () => {
    void applySequenceValue(1);
  };

  const isInitialReportLoading = hasActiveFilter && loading && result === null;
  const showDelayedLoading = useDelayedLoading(loading, 140);

  return (
    <UniversalPageLayout
      loading={showDelayedLoading}
      metrics={metrics}
      title="Generador de Reportes RAP"
      filterBar={
        <UniversalFilterBar
          countLabel="solicitudes"
          exportDisabled={exporting || !result?.items.length}
          hasActiveFilters={hasActiveFilter}
          onClearAll={handleClearAll}
          tokens={scopeTokens}
          totalCount={hasActiveFilter ? (result?.total ?? null) : 0}
          extraActions={
            <div className="flex flex-wrap items-center gap-3">
              <button
                aria-label="Configurar correlativo RAP"
                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded border border-primary/40 bg-primary/5 px-2 py-0.5 font-mono text-xs text-foreground transition-colors hover:border-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                onClick={(event) => {
                  configTriggerRef.current = event.currentTarget;
                  setForm.reset({ value: sequence?.current ?? 1 });
                  setSequenceOpen(true);
                }}
                title="Cambiar o reiniciar el próximo folio RAP"
                type="button"
              >
                <span>
                  Próximo Folio:{" "}
                  <strong className="text-primary">{sequence?.formattedNext ?? "—"}</strong>
                </span>
                <Settings aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
              </button>
              <button
                className="inline-flex items-center gap-1 whitespace-nowrap text-primary underline hover:text-primary-hover disabled:pointer-events-none disabled:opacity-40"
                disabled={exporting || !result?.items.length}
                onClick={handleBulkGeneratePdf}
                type="button"
              >
                <FileStack aria-hidden="true" className="size-3.5 shrink-0" />
                <span>Generación Masiva</span>
              </button>
              <button
                className="inline-flex items-center gap-1 whitespace-nowrap text-primary underline hover:text-primary-hover disabled:pointer-events-none disabled:opacity-40"
                disabled={exporting || !result?.items.length}
                onClick={handleConsolidatedPdf}
                type="button"
              >
                <Download aria-hidden="true" className="size-3.5 shrink-0" />
                <span>Consolidado PDF</span>
              </button>
              <button
                className="inline-flex items-center gap-1 whitespace-nowrap text-primary underline hover:text-primary-hover disabled:pointer-events-none disabled:opacity-40"
                disabled={exporting || !result?.items.length}
                onClick={handleConsolidatedExcel}
                type="button"
              >
                <FileSpreadsheet aria-hidden="true" className="size-3.5 shrink-0" />
                <span>Consolidado Excel</span>
              </button>
            </div>
          }
          secondaryRow={
            <div
              aria-label="Selectores de estado para el reporte"
              className="flex flex-wrap items-center gap-1.5"
              role="group"
            >
              <span className="mr-1 font-mono text-xs text-muted-foreground">Estados:</span>
              {REPORT_STATUS_CHOICES.map((choice) => {
                const active = selectedStatuses.includes(choice.id);
                return (
                  <button
                    aria-pressed={active}
                    className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus ${
                      active
                        ? "border-foreground bg-surface font-medium text-foreground"
                        : "border-dashed border-border text-muted-foreground hover:text-foreground"
                    }`}
                    key={choice.id}
                    onClick={() => toggleStatus(choice.id)}
                    type="button"
                  >
                    <span
                      aria-hidden="true"
                      className={semanticDotVariants({ tone: choice.tone })}
                    />
                    <span>{choice.label}</span>
                  </button>
                );
              })}
            </div>
          }
        />
      }
    >
      <div className="space-y-3 pt-3">
        {!hasActiveFilter ? (
          <EmptyState
            description="Selecciona vigencia, sujeto pasivo, cargo, rango de fechas o al menos un estado para generar la nómina de reporte RAP."
            title="Configura el alcance del reporte"
          />
        ) : isInitialReportLoading ? (
          <TableSkeleton visible={showDelayedLoading} />
        ) : error && !result ? (
          <ErrorState
            action={
              <Button onClick={() => void fetchFilteredSolicitudes()} size="sm" variant="secondary">
                Reintentar
              </Button>
            }
            description={error.message}
            title="Reporte no disponible"
          />
        ) : !result?.items.length ? (
          <EmptyState
            description="No existen solicitudes que cumplan con los filtros seleccionados."
            title="Sin resultados para el reporte"
          />
        ) : (
          <div
            className={
              loading
                ? "opacity-65 transition-opacity duration-150 motion-reduce:transition-none"
                : "lc-view-enter"
            }
          >
            <UniversalTableLayout
              columns={columns}
              emptyMessage="Sin registros para el reporte."
              getRowKey={(row) => row.id}
              onPageChange={setPage}
              page={page}
              pageSize={pageSize}
              rows={pagedRows}
              totalItems={result.total}
            />
          </div>
        )}
      </div>

      <UniversalModalLayout
        open={sequenceOpen}
        onOpenChange={setSequenceOpen}
        returnFocusRef={configTriggerRef}
        size="md"
        subtitle="Ajusta o reinicia el próximo correlativo usado por Generación Masiva."
        title="Correlativo de Reportes RAP"
        footer={
          <Button onClick={() => setSequenceOpen(false)} size="sm" variant="secondary">
            Cerrar
          </Button>
        }
      >
        <div className="space-y-4">
          <div className="rounded border border-border bg-muted/30 p-3">
            <div className="text-xs text-muted-foreground">Próximo folio disponible</div>
            <div className="mt-1 font-mono text-lg font-bold text-foreground">
              {sequence?.formattedNext ?? "—"}
            </div>
          </div>

          {isAdmin ? (
            <form
              className="space-y-3 border-t border-border pt-4"
              noValidate
              onSubmit={(e) => void handleSetSubmit(e)}
            >
              <Field
                error={setForm.formState.errors.value?.message}
                htmlFor="rap-set-value"
                label="Nuevo correlativo RAP"
              >
                <Input
                  id="rap-set-value"
                  max={999999}
                  min={1}
                  type="number"
                  {...setForm.register("value", { valueAsNumber: true })}
                />
              </Field>
              <div className="flex flex-wrap items-center gap-2">
                <Button disabled={sequenceSaving} size="sm" type="submit">
                  {sequenceSaving ? "Guardando..." : "Actualizar correlativo"}
                </Button>
                <Button
                  disabled={sequenceSaving || sequence?.current === 1}
                  onClick={handleResetSequence}
                  size="sm"
                  type="button"
                  variant="secondary"
                >
                  Reiniciar a 1
                </Button>
              </div>
            </form>
          ) : (
            <p className="text-xs text-muted-foreground">
              Solo el rol Administrador puede modificar o reiniciar el correlativo RAP.
            </p>
          )}
        </div>
      </UniversalModalLayout>
      {exportModal}
    </UniversalPageLayout>
  );
}
