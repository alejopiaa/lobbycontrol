import type { PdfDocumentModelInput } from "./document-generators.js";
import { createPdfRenderContext } from "./pdf-template/canvas.js";
import { renderMastheadAndSummary } from "./pdf-template/header-summary.js";
import { renderPageFooters, renderPdfSections } from "./pdf-template/sections-renderer.js";
import { serializeTaggedPdfDocument } from "./pdf-template/serializer.js";

/**
 * Renderiza un documento PDF 1.4 etiquetado (`/StructTreeRoot` + `/ParentTree`) a partir de un modelo tabular.
 *
 * @param model - Título, metadatos, resumen KPI y secciones tabulares sanitizadas.
 * @returns Buffer binario listo para escribir en disco con tabla xref y streams PDF válidos.
 */
export function renderStructuredPdfBuffer(model: PdfDocumentModelInput): Buffer {
  const ctx = createPdfRenderContext(model);
  const startY = renderMastheadAndSummary(ctx);
  renderPdfSections(ctx, startY);
  renderPageFooters(ctx);
  return serializeTaggedPdfDocument(ctx);
}
