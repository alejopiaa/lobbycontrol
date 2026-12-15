import type { PdfDocumentModel } from "@lobbycontrol/contracts";
import { useCallback, useMemo } from "react";
import { sanitizePdfDocumentModel } from "./export-helpers";
import { useExportModal, type ExportScopeSelection } from "./ExportConfirmationModal";

/** Tipos primitivos válidos para celdas exportables en planillas Excel. */
export type ExcelCell = string | number | boolean | null;

/** Adaptador de servicios de exportación (IPC directo por defecto o servicio de aplicación inyectable). */
export interface TableExportService {
  readonly selectSaveTarget: (input: {
    readonly purpose: "excel-report" | "pdf-report";
    readonly defaultName: string;
  }) => Promise<{
    readonly cancelled: boolean;
    readonly grantId?: string | undefined;
    readonly fileName?: string | undefined;
  }>;
  readonly generateExcel: (input: {
    readonly grantId: string;
    readonly sheetName: string;
    readonly rows: Record<string, ExcelCell>[];
  }) => Promise<{ readonly artifactId: string }>;
  readonly generatePdf: (input: {
    readonly targetMode: "single-file";
    readonly grantId: string;
    readonly documentModel: PdfDocumentModel;
  }) => Promise<{ readonly artifactId: string }>;
  readonly revealArtifact: (artifactId: string) => Promise<unknown>;
  readonly releaseFileGrant?: ((grantId: string) => Promise<unknown>) | undefined;
}

/** Configuración requerida para lanzar una exportación tabular a Excel. */
export interface ExportExcelConfig {
  readonly defaultFileName: string;
  readonly sheetName: string;
  readonly moduleTitle: string;
  readonly itemLabel: string;
  readonly totalCount: number;
  readonly currentPageCount: number;
  readonly activeFiltersSummary?: string | undefined;
  /** Obtiene y proyecta las filas según el alcance elegido en el modal. */
  readonly loadRows: (
    selection: ExportScopeSelection,
    onProgress: (loaded: number, target: number) => void,
    signal: AbortSignal,
  ) => Promise<ReadonlyArray<Record<string, ExcelCell>>>;
}

/** Configuración requerida para lanzar una exportación tabular a documento PDF. */
export interface ExportPdfConfig {
  readonly defaultFileName: string;
  readonly moduleTitle: string;
  readonly itemLabel: string;
  readonly totalCount: number;
  readonly currentPageCount: number;
  readonly activeFiltersSummary?: string | undefined;
  /** Construye el modelo PDF paginado/sanitizado junto al total real exportado. */
  readonly loadDocumentModel: (
    selection: ExportScopeSelection,
    onProgress: (loaded: number, target: number) => void,
    signal: AbortSignal,
  ) => Promise<{ readonly model: PdfDocumentModel; readonly exportedCount: number }>;
}

function defaultTableExportService(): TableExportService {
  return {
    selectSaveTarget: async (input) => {
      const res = await window.lobbyControl.desktop.selectSaveTarget(input);
      if (!res.ok) throw new Error(res.error.message);
      return res.data;
    },
    generateExcel: async (input) => {
      const res = await window.lobbyControl.desktop.generateExcel({
        grantId: input.grantId,
        sheetName: input.sheetName,
        rows: [...input.rows],
      });
      if (!res.ok) throw new Error(res.error.message);
      return res.data;
    },
    generatePdf: async (input) => {
      const res = await window.lobbyControl.desktop.generatePdf(input);
      if (!res.ok) throw new Error(res.error.message);
      return res.data;
    },
    revealArtifact: (artifactId) => window.lobbyControl.desktop.revealArtifact(artifactId),
    releaseFileGrant: (grantId) => window.lobbyControl.desktop.releaseFileGrant(grantId),
  };
}

/**
 * Orquesta flujos estándar de exportación Excel y PDF con selección de archivo, progreso y liberación de permisos.
 *
 * @param service - Adaptador opcional de exportación (permite inyectar servicios de aplicación o mocks de prueba).
 * @returns Estado `exporting`, nodo `exportModal` y disparadores `openExcelExport` / `openPdfExport`.
 * @example
 * ```tsx
 * const { exporting, exportModal, openExcelExport } = useTableExport();
 * ```
 */
export function useTableExport(service?: TableExportService) {
  const { exporting, exportModal, openExport } = useExportModal();
  const resolvedService = useMemo(() => service ?? defaultTableExportService(), [service]);

  const openExcelExport = useCallback(
    (config: ExportExcelConfig) => {
      openExport({
        format: "excel",
        moduleTitle: config.moduleTitle,
        itemLabel: config.itemLabel,
        totalCount: config.totalCount,
        currentPageCount: config.currentPageCount,
        activeFiltersSummary: config.activeFiltersSummary,
        defaultFileName: config.defaultFileName,
        onRevealArtifact: (artifactId) => resolvedService.revealArtifact(artifactId),
        execute: async ({ selection, signal, updateProgress }) => {
          let grantId: string | undefined;
          try {
            updateProgress(10, "Seleccionando ubicación de guardado...");
            const target = await resolvedService.selectSaveTarget({
              purpose: "excel-report",
              defaultName: config.defaultFileName,
            });
            if (target.cancelled || !target.grantId) {
              return {
                fileName: config.defaultFileName,
                artifactId: null,
                exportedCount: 0,
                cancelled: true,
              };
            }
            grantId = target.grantId;

            updateProgress(20, "Recopilando registros...");
            const rows = await config.loadRows(
              selection,
              (loaded, targetCount) => {
                const ratio = targetCount > 0 ? Math.min(1, loaded / targetCount) : 1;
                updateProgress(
                  20 + Math.round(ratio * 55),
                  `Recopilando registros (${loaded} de ${targetCount})...`,
                );
              },
              signal,
            );

            if (signal.aborted) {
              return {
                fileName: target.fileName ?? config.defaultFileName,
                artifactId: null,
                exportedCount: 0,
                cancelled: true,
              };
            }

            updateProgress(80, "Generando planilla Excel...");
            const generated = await resolvedService.generateExcel({
              grantId,
              // Respeta el tope de 31 caracteres impuesto por nombres de hoja en Excel OOXML.
              sheetName: config.sheetName.slice(0, 31),
              rows: [...rows],
            });

            return {
              fileName: target.fileName ?? config.defaultFileName,
              artifactId: generated.artifactId,
              exportedCount: rows.length,
            };
          } finally {
            // Libera siempre el grant temporal aunque falle la consulta o generación del archivo.
            if (grantId) {
              const release =
                resolvedService.releaseFileGrant ?? window.lobbyControl?.desktop?.releaseFileGrant;
              await release?.(grantId).catch(() => undefined);
            }
          }
        },
      });
    },
    [openExport, resolvedService],
  );

  const openPdfExport = useCallback(
    (config: ExportPdfConfig) => {
      openExport({
        format: "pdf",
        moduleTitle: config.moduleTitle,
        itemLabel: config.itemLabel,
        totalCount: config.totalCount,
        currentPageCount: config.currentPageCount,
        activeFiltersSummary: config.activeFiltersSummary,
        defaultFileName: config.defaultFileName,
        onRevealArtifact: (artifactId) => resolvedService.revealArtifact(artifactId),
        execute: async ({ selection, signal, updateProgress }) => {
          let grantId: string | undefined;
          try {
            updateProgress(10, "Seleccionando ubicación de guardado...");
            const target = await resolvedService.selectSaveTarget({
              purpose: "pdf-report",
              defaultName: config.defaultFileName,
            });
            if (target.cancelled || !target.grantId) {
              return {
                fileName: config.defaultFileName,
                artifactId: null,
                exportedCount: 0,
                cancelled: true,
              };
            }
            grantId = target.grantId;

            updateProgress(20, "Recopilando registros...");
            const { model, exportedCount } = await config.loadDocumentModel(
              selection,
              (loaded, targetCount) => {
                const ratio = targetCount > 0 ? Math.min(1, loaded / targetCount) : 1;
                updateProgress(
                  20 + Math.round(ratio * 55),
                  `Recopilando registros (${loaded} de ${targetCount})...`,
                );
              },
              signal,
            );

            if (signal.aborted) {
              return {
                fileName: target.fileName ?? config.defaultFileName,
                artifactId: null,
                exportedCount: 0,
                cancelled: true,
              };
            }

            updateProgress(80, "Generando documento PDF...");
            const generated = await resolvedService.generatePdf({
              targetMode: "single-file",
              grantId,
              documentModel: sanitizePdfDocumentModel(model),
            });

            return {
              fileName: target.fileName ?? config.defaultFileName,
              artifactId: generated.artifactId,
              exportedCount,
            };
          } finally {
            // Libera siempre el grant temporal aunque falle la consulta o generación del archivo.
            if (grantId) {
              const release =
                resolvedService.releaseFileGrant ?? window.lobbyControl?.desktop?.releaseFileGrant;
              await release?.(grantId).catch(() => undefined);
            }
          }
        },
      });
    },
    [openExport, resolvedService],
  );

  return {
    exporting,
    exportModal,
    openExcelExport,
    openPdfExport,
  };
}
