import type { PdfDocumentModel } from "@lobbycontrol/contracts";
import type { FilterTokenDef } from "@lobbycontrol/ui";
import { formatShortDate } from "./status-semantics";

/** Límite por defecto de filas exportables en reportes tabulares PDF. */
export const PDF_MAX_EXPORT_ROWS = 500;
/** Longitud máxima de texto permitida por celda en documentos PDF. */
export const MAX_PDF_CELL_LENGTH = 2_000;
/** Límite máximo de filas soportado al exportar planillas Excel. */
export const EXCEL_MAX_EXPORT_ROWS = 100_000;
/** Tamaño de página usado al recopilar registros por lotes para exportación. */
export const EXPORT_PAGE_BATCH_SIZE = 100;

/**
 * Recorta y sanea un texto para ajustarse al límite máximo de una celda o campo PDF.
 *
 * @param value - Texto original opcional.
 * @param maxLength - Longitud máxima permitida tras recortar espacios.
 * @returns Cadena recortada con puntos suspensivos si excede el tope.
 */
export function clipPdfText(
  value: string | null | undefined,
  maxLength = MAX_PDF_CELL_LENGTH,
): string {
  const clean = (value ?? "").trim();
  if (clean.length <= maxLength) return clean;
  if (maxLength <= 3) return clean.slice(0, maxLength);
  return `${clean.slice(0, maxLength - 3).trimEnd()}...`;
}

/**
 * Normaliza todos los campos textuales de un modelo PDF dentro de los límites aceptados por el contrato IPC.
 *
 * @param model - Modelo PDF sin recortar.
 * @returns Nuevo modelo con títulos, resúmenes, columnas y celdas acotados.
 */
export function sanitizePdfDocumentModel(model: PdfDocumentModel): PdfDocumentModel {
  return {
    ...model,
    title: clipPdfText(model.title, 240) || "Reporte",
    subtitle: model.subtitle !== null ? clipPdfText(model.subtitle, 2_000) : null,
    reportCode: model.reportCode !== null ? clipPdfText(model.reportCode, 64) : null,
    generatedAt: model.generatedAt !== null ? clipPdfText(model.generatedAt, 64) : null,
    summary: model.summary.map((item) => ({
      label: clipPdfText(item.label, 120) || "Dato",
      value: clipPdfText(item.value, 2_000),
    })),
    sections: model.sections.map((section) => ({
      heading: clipPdfText(section.heading, 200) || "Registros",
      columns: section.columns.map((col) => clipPdfText(col, 120) || "Columna"),
      rows: section.rows.map((row) => row.map((cell) => clipPdfText(cell, MAX_PDF_CELL_LENGTH))),
    })),
    footerNote: model.footerNote !== null ? clipPdfText(model.footerNote, 500) : null,
  };
}

/**
 * Une líneas no vacías con saltos de línea para celdas multilínea en exportaciones.
 *
 * @param parts - Fragmentos de texto opcionales.
 * @returns Cadena combinada omitiendo valores nulos o en blanco.
 */
export function joinCellLines(...parts: ReadonlyArray<string | null | undefined>): string {
  return parts
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter((part) => part.length > 0)
    .join("\n");
}

/**
 * Resume en una línea legible los pares etiqueta/valor con filtro activo.
 *
 * @param entries - Pares ordenados `[etiqueta, valor]`.
 * @returns Descripción separada por puntos medios o `"Sin filtros"`.
 */
export function describeActiveFilters(
  entries: ReadonlyArray<readonly [string, string | null | undefined]>,
): string {
  const active = entries
    .map(([label, value]) => [label.trim(), (value ?? "").trim()] as const)
    .filter(([, value]) => value.length > 0)
    .map(([label, value]) => `${label}: ${value}`);
  return active.length > 0 ? active.join(" · ") : "Sin filtros";
}

/**
 * Genera el resumen textual de filtros activos a partir de tokens de `UniversalFilterBar`.
 *
 * @param tokens - Definición de controles de filtro de la vista.
 * @param extraEntries - Filtros adicionales fuera de `tokens` (ej. selectores secundarios).
 * @returns Texto resumido para mostrar en el modal de confirmación y encabezados exportados.
 */
export function describeActiveFilterTokens(
  tokens: ReadonlyArray<FilterTokenDef>,
  extraEntries: ReadonlyArray<readonly [string, string | null | undefined]> = [],
): string {
  const active: string[] = [];

  for (const [label, value] of extraEntries) {
    const cleanValue = (value ?? "").trim();
    if (cleanValue.length > 0) {
      active.push(`${label.trim()}: ${cleanValue}`);
    }
  }

  for (const token of tokens) {
    if (token.kind === "date" && token.onDateRangeChange) {
      const from = (token.dateFrom ?? "").trim();
      const to = (token.dateTo ?? "").trim();
      if (from && to) {
        active.push(`${token.label}: ${formatShortDate(from)} a ${formatShortDate(to)}`);
      } else if (from) {
        active.push(`${token.label}: desde ${formatShortDate(from)}`);
      } else if (to) {
        active.push(`${token.label}: hasta ${formatShortDate(to)}`);
      }
      continue;
    }

    const raw = token.value.trim();
    if (!raw) continue;

    if (token.kind === "date") {
      active.push(`${token.label}: ${formatShortDate(raw)}`);
      continue;
    }

    const matched = token.options?.find((opt) => opt.value === raw);
    const display = (token.displayValue ?? "").trim() || matched?.label || raw;
    active.push(`${token.label}: ${display}`);
  }

  return active.length > 0 ? active.join(" · ") : "Sin filtros";
}

/**
 * Recopila filas paginadas desde el backend hasta completar el máximo solicitado para exportar.
 *
 * @param options - Estado actual de paginación, tope de filas, callback de progreso y lector por página.
 * @returns Colección recortada al máximo efectivo y bandera que indica si hubo truncamiento.
 */
export async function collectFilteredRows<T>(options: {
  readonly currentItems: readonly T[];
  readonly currentPage: number;
  readonly total: number;
  readonly maxRows?: number | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly onProgress?: ((loaded: number, target: number) => void) | undefined;
  readonly fetchPage: (page: number, limit: number) => Promise<readonly T[]>;
}): Promise<{ readonly items: readonly T[]; readonly truncated: boolean }> {
  const effectiveMax = options.maxRows ?? PDF_MAX_EXPORT_ROWS;
  if (options.signal?.aborted) {
    throw new DOMException("Exportación cancelada por el usuario.", "AbortError");
  }
  if (options.total <= options.currentItems.length && options.currentPage === 1) {
    const truncated = options.currentItems.length > effectiveMax;
    const items = truncated ? options.currentItems.slice(0, effectiveMax) : options.currentItems;
    options.onProgress?.(items.length, items.length);
    return { items, truncated };
  }

  const targetCount = Math.min(options.total, effectiveMax);
  if (targetCount <= 0) {
    options.onProgress?.(0, 0);
    return { items: [], truncated: false };
  }

  options.onProgress?.(0, targetCount);
  const totalPages = Math.max(1, Math.ceil(targetCount / EXPORT_PAGE_BATCH_SIZE));
  const collected: T[] = [];

  // Solicita lotes de 4 páginas en paralelo para acelerar cargas grandes sin saturar IPC ni SQLite.
  for (let startPage = 1; startPage <= totalPages; startPage += 4) {
    if (options.signal?.aborted) {
      throw new DOMException("Exportación cancelada por el usuario.", "AbortError");
    }
    const batchPages: number[] = [];
    for (let p = startPage; p < startPage + 4 && p <= totalPages; p += 1) {
      batchPages.push(p);
    }
    const batchResults = await Promise.all(
      batchPages.map((page) => options.fetchPage(page, EXPORT_PAGE_BATCH_SIZE)),
    );
    if (options.signal?.aborted) {
      throw new DOMException("Exportación cancelada por el usuario.", "AbortError");
    }
    let receivedRows = 0;
    for (const pageItems of batchResults) {
      receivedRows += pageItems.length;
      collected.push(...pageItems);
    }
    options.onProgress?.(Math.min(collected.length, targetCount), targetCount);
    if (collected.length >= targetCount || receivedRows === 0) break;
  }

  return {
    items: collected.slice(0, targetCount),
    truncated: options.total > targetCount,
  };
}
