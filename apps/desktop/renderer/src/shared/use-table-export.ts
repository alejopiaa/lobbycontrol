import type { PdfDocumentModel } from "@lobbycontrol/contracts";
import { useCallback } from "react";
import { sanitizePdfDocumentModel } from "./export-helpers";
import { useExportModal, type ExportScopeSelection } from "./ExportConfirmationModal";

/** Tipos primitivos válidos para celdas exportables en planillas Excel. */
export type ExcelCell = string | number | boolean | null;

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
  ) => Promise<{ readonly model: PdfDocumentModel; readonly exportedCount: number }>;
}

/**
 * Orquesta flujos estándar de exportación Excel y PDF con selección de archivo, progreso y liberación de permisos.
 *
 * @returns Estado `exporting`, nodo `exportModal` y disparadores `openExcelExport` / `openPdfExport`.
 * @example
 * ```tsx
 * const { exporting, exportModal, openExcelExport } = useTableExport();
 * ```
 */
export function useTableExport() {
  const { exporting, exportModal, openExport } = useExportModal();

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
        onRevealArtifact: (artifactId) => window.lobbyControl.desktop.revealArtifact(artifactId),
        execute: async ({ selection, updateProgress }) => {
          let grantId: string | undefined;
          try {
            updateProgress(10, "Seleccionando ubicación de guardado...");
            const targetRes = await window.lobbyControl.desktop.selectSaveTarget({
              purpose: "excel-report",
              defaultName: config.defaultFileName,
            });
            if (!targetRes.ok) {
              throw new Error(targetRes.error.message);
            }
            if (targetRes.data.cancelled || !targetRes.data.grantId) {
              return {
                fileName: config.defaultFileName,
                artifactId: null,
                exportedCount: 0,
                cancelled: true,
              };
            }
            grantId = targetRes.data.grantId;

            updateProgress(20, "Recopilando registros...");
            const rows = await config.loadRows(selection, (loaded, target) => {
              const ratio = target > 0 ? Math.min(1, loaded / target) : 1;
              updateProgress(
                20 + Math.round(ratio * 55),
                `Recopilando registros (${loaded} de ${target})...`,
              );
            });

            updateProgress(80, "Generando planilla Excel...");
            const genRes = await window.lobbyControl.desktop.generateExcel({
              grantId,
              // Respeta el tope de 31 caracteres impuesto por nombres de hoja en Excel OOXML.
              sheetName: config.sheetName.slice(0, 31),
              rows: [...rows],
            });
            if (!genRes.ok) {
              throw new Error(genRes.error.message);
            }

            return {
              fileName: targetRes.data.fileName ?? config.defaultFileName,
              artifactId: genRes.data.artifactId,
              exportedCount: rows.length,
            };
          } finally {
            // Libera siempre el grant temporal aunque falle la consulta o generación del archivo.
            if (grantId) {
              await window.lobbyControl.desktop.releaseFileGrant(grantId).catch(() => undefined);
            }
          }
        },
      });
    },
    [openExport],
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
        onRevealArtifact: (artifactId) => window.lobbyControl.desktop.revealArtifact(artifactId),
        execute: async ({ selection, updateProgress }) => {
          let grantId: string | undefined;
          try {
            updateProgress(10, "Seleccionando ubicación de guardado...");
            const targetRes = await window.lobbyControl.desktop.selectSaveTarget({
              purpose: "pdf-report",
              defaultName: config.defaultFileName,
            });
            if (!targetRes.ok) {
              throw new Error(targetRes.error.message);
            }
            if (targetRes.data.cancelled || !targetRes.data.grantId) {
              return {
                fileName: config.defaultFileName,
                artifactId: null,
                exportedCount: 0,
                cancelled: true,
              };
            }
            grantId = targetRes.data.grantId;

            updateProgress(20, "Recopilando registros...");
            const { model, exportedCount } = await config.loadDocumentModel(
              selection,
              (loaded, target) => {
                const ratio = target > 0 ? Math.min(1, loaded / target) : 1;
                updateProgress(
                  20 + Math.round(ratio * 55),
                  `Recopilando registros (${loaded} de ${target})...`,
                );
              },
            );

            updateProgress(80, "Generando documento PDF...");
            const genRes = await window.lobbyControl.desktop.generatePdf({
              targetMode: "single-file",
              grantId,
              documentModel: sanitizePdfDocumentModel(model),
            });
            if (!genRes.ok) {
              throw new Error(genRes.error.message);
            }

            return {
              fileName: targetRes.data.fileName ?? config.defaultFileName,
              artifactId: genRes.data.artifactId,
              exportedCount,
            };
          } finally {
            // Libera siempre el grant temporal aunque falle la consulta o generación del archivo.
            if (grantId) {
              await window.lobbyControl.desktop.releaseFileGrant(grantId).catch(() => undefined);
            }
          }
        },
      });
    },
    [openExport],
  );

  return {
    exporting,
    exportModal,
    openExcelExport,
    openPdfExport,
  };
}
