import type { PdfSectionInput } from "../document-generators.js";
import { CONTENT_WIDTH, MARGIN_X, type PdfRenderContext } from "./canvas.js";
import {
  DANGER_TEXT,
  NAVY,
  SUCCESS_TEXT,
  TABLE_HEADER_BG,
  TEXT_DARK,
  TEXT_MUTED,
  WARN_TEXT,
  WHITE,
  alignedX,
  measureTextWidth,
  truncateToWidth,
  wrapText,
  type PdfFontId,
  type RgbColor,
  type StructNode,
} from "./primitives.js";

export const CELL_PAD_X = 6;
export const CELL_PAD_Y = 5;
export const HEADER_HEIGHT = 22;
export const DETAIL_LABEL_FONT: PdfFontId = "F2";
export const DETAIL_LABEL_SIZE = 7.4;
export const DETAIL_PRIMARY_FONT: PdfFontId = "F2";
export const DETAIL_PRIMARY_SIZE = 8.1;
export const DETAIL_PRIMARY_LEADING = 10.4;
export const DETAIL_SECONDARY_FONT: PdfFontId = "F1";
export const DETAIL_SECONDARY_SIZE = 7.6;
export const DETAIL_SECONDARY_LEADING = 9.4;
export const DETAIL_PAD_TOP = 2;
export const DETAIL_PAD_BOTTOM = 6.5;
export const DETAIL_INDENT_X = 4;

export interface PreparedSecondaryEntry {
  readonly font: PdfFontId;
  readonly size: number;
  readonly color: RgbColor;
  readonly leading: number;
  readonly lines: string[];
}

export interface PreparedCell {
  readonly primarySize: number;
  readonly primaryLeading: number;
  readonly primaryLines: string[];
  readonly primaryFont: PdfFontId;
  readonly semanticColor: RgbColor;
  readonly secondaryEntries: PreparedSecondaryEntry[];
  readonly visualHeight: number;
  readonly isUniform: boolean;
}

export interface PreparedDetailEntry {
  readonly label: string;
  readonly labelWidth: number;
  readonly lines: string[];
  readonly valueFont: PdfFontId;
  readonly valueSize: number;
  readonly valueColor: RgbColor;
  readonly leading: number;
}

export interface PreparedRow {
  readonly rowIdx: number;
  readonly isTotalsRow: boolean;
  readonly preparedCells: PreparedCell[];
  readonly detailEntries: PreparedDetailEntry[];
  readonly hasDetailBand: boolean;
  readonly mainBandHeight: number;
  readonly totalRowHeight: number;
}

function resolveSemanticColor(header: string, value: string): RgbColor {
  const headerTrimmed = header.trim();
  const trimmedValue = value.trim();
  if (/^en\s+plazo$/i.test(headerTrimmed) && /^\d+$/.test(trimmedValue)) {
    return Number.parseInt(trimmedValue, 10) > 0 ? SUCCESS_TEXT : TEXT_MUTED;
  }
  if (/^(?:f\.|fuera).*plazo$/i.test(headerTrimmed) && /^\d+$/.test(trimmedValue)) {
    return Number.parseInt(trimmedValue, 10) > 0 ? DANGER_TEXT : TEXT_MUTED;
  }
  if (!/estado|cumplimiento|plazo|vigencia/i.test(header)) {
    return TEXT_DARK;
  }
  const lower = trimmedValue.toLowerCase();
  if (/\bfdp\b|\brfp\b|fuera|vencid|rechazad|no vigente|cancelad/.test(lower)) {
    return DANGER_TEXT;
  }
  if (/\bddp\b|\brdp\b|en plazo|dentro|aceptad|\bvigente\b|resuelt|publicad/.test(lower)) {
    return SUCCESS_TEXT;
  }
  if (/ingresad|suspendid|pendient|encomendad|abiert|en proceso/.test(lower)) {
    return WARN_TEXT;
  }
  return TEXT_DARK;
}

function resolveSecondaryLineStyle(
  colHeader: string,
  segment: string,
): { readonly font: PdfFontId; readonly color: RgbColor; readonly size: number } {
  if (/estado/i.test(colHeader)) {
    const trimmed = segment.trim();
    if (/^(DDP|RDP)\b/i.test(trimmed)) {
      return { font: "F2", color: SUCCESS_TEXT, size: 6.6 };
    }
    if (/^(FDP|RFP)\b/i.test(trimmed)) {
      return { font: "F2", color: DANGER_TEXT, size: 6.6 };
    }
  }
  return { font: "F1", color: TEXT_MUTED, size: 6.7 };
}

// Separa columnas de texto extenso a una fila de detalle inferior cuando la tabla supera 5 columnas.
export function splitSectionColumns(section: PdfSectionInput): {
  readonly mainIndices: readonly number[];
  readonly detailIndices: readonly number[];
} {
  if (section.columns.length <= 5) {
    return {
      mainIndices: section.columns.map((_c, idx) => idx),
      detailIndices: [],
    };
  }
  const mainIndices: number[] = [];
  const detailIndices: number[] = [];
  section.columns.forEach((col, idx) => {
    if (/^(materia|descripci[oó]n|objeto del viaje|objeto|motivo|[ií]tems)$/i.test(col.trim())) {
      detailIndices.push(idx);
    } else {
      mainIndices.push(idx);
    }
  });
  if (mainIndices.length < 3) {
    return {
      mainIndices: section.columns.map((_c, idx) => idx),
      detailIndices: [],
    };
  }
  return { mainIndices, detailIndices };
}

export function isNumericColumn(
  header: string,
  rows: readonly (readonly string[])[],
  colIndex: number,
): boolean {
  if (
    /^(?:#|costo|monto|total|ing\.?|acep\.?|rech\.?|susp\.?|canc\.?|enc\.?|p\.?\s*pub\.?|pend\.?|en\s+plazo|f\.?\s*plazo|fuera\s+plazo)$/i.test(
      header.trim(),
    )
  ) {
    return true;
  }
  if (rows.length === 0) return false;
  const sample = rows
    .slice(0, 20)
    .map((row) => (row[colIndex] ?? "").trim())
    .filter(Boolean);
  if (sample.length === 0) return false;
  return sample.every((val) => /^\$?\s*[\d.,]+%?$/.test(val));
}

export function computeColumnWidths(section: PdfSectionInput, availableWidth: number): number[] {
  const count = section.columns.length;
  if (count === 0) return [];
  if (count === 1) return [availableWidth];

  const isCompact = count >= 8;
  const padTotal = isCompact ? 9.4 : 14;
  const headerFontSize = isCompact ? 6.5 : 7.6;
  const bodyFontSize = isCompact ? 6.7 : 7.5;

  const colSpecs = section.columns.map((header, idx) => {
    const h = header.trim().toLowerCase();
    const isUniformDateCol = /^fechas$/i.test(h);
    const sampleFont: PdfFontId = idx === 0 ? "F2" : "F1";
    const sampleSize = isCompact ? bodyFontSize : idx === 0 ? 7.4 : isUniformDateCol ? 7.0 : 7.5;
    const headerWidth = measureTextWidth(header, "F2", headerFontSize) + padTotal;
    const sampleWidths = section.rows
      .slice(0, 50)
      .map((row) => {
        const lines = (row[idx] ?? "").split(/\r?\n/);
        return Math.max(
          ...lines.map(
            (line) => measureTextWidth(line.slice(0, 64), sampleFont, sampleSize) + padTotal,
          ),
        );
      })
      .sort((a, b) => a - b);
    const percentile =
      sampleWidths.length > 0
        ? sampleWidths[Math.min(sampleWidths.length - 1, Math.floor(sampleWidths.length * 0.9))]!
        : headerWidth;

    let fixed = false;
    let minW = 80;
    let maxW = 200;

    if (isCompact) {
      if (isNumericColumn(header, section.rows, idx)) {
        fixed = true;
        if (/en\s+plazo|f\.?\s*plazo|fuera\s+plazo/i.test(h)) {
          minW = 36;
          maxW = 46;
        } else if (/total|p\.?\s*pub\.?|pend/i.test(h)) {
          minW = 28;
          maxW = 38;
        } else {
          minW = 24;
          maxW = 34;
        }
      } else {
        fixed = false;
        minW = 140;
        maxW = 260;
      }
    } else if (h === "#") {
      fixed = true;
      minW = 24;
      maxW = 32;
    } else if (/folio|c[oó]digo|\brap\b/.test(h)) {
      fixed = true;
      minW = 90;
      maxW = 96;
    } else if (/^fechas$/i.test(h)) {
      fixed = true;
      minW = 100;
      maxW = 106;
    } else if (/estado/.test(h)) {
      fixed = true;
      minW = 92;
      maxW = 98;
    } else if (/fecha|ingreso|agenda|agendada|audiencia|inicio|incorporaci|t[eé]rmino/.test(h)) {
      fixed = true;
      minW = 72;
      maxW = 94;
    } else if (/costo|monto/.test(h)) {
      fixed = true;
      minW = 72;
      maxW = 86;
    } else if (/vigencia|tipo|cumplimiento|plazo/.test(h)) {
      fixed = true;
      minW = 68;
      maxW = 86;
    } else if (
      /sujeto|solicitante|procedencia|destino|financiamiento|cargo|modalidad|materia|descripci/.test(
        h,
      )
    ) {
      fixed = false;
      minW = 100;
      maxW = 220;
    }

    return {
      fixed,
      minW,
      desired: Math.min(maxW, Math.max(minW, headerWidth, percentile)),
    };
  });

  const fixedSum = colSpecs
    .filter((spec) => spec.fixed)
    .reduce((acc, spec) => acc + spec.desired, 0);
  const flexSpecs = colSpecs.filter((spec) => !spec.fixed);

  if (flexSpecs.length === 0 || fixedSum >= availableWidth - flexSpecs.length * 70) {
    const totalDesired = colSpecs.reduce((acc, spec) => acc + spec.desired, 0);
    if (totalDesired <= 0) {
      return Array.from({ length: count }, () => availableWidth / count);
    }
    const scale = availableWidth / totalDesired;
    return colSpecs.map((spec) => spec.desired * scale);
  }

  const remainingWidth = availableWidth - fixedSum;
  const flexDesiredSum = flexSpecs.reduce((acc, spec) => acc + spec.desired, 0);
  return colSpecs.map((spec) => {
    if (spec.fixed) return spec.desired;
    if (flexDesiredSum <= 0) return remainingWidth / flexSpecs.length;
    return (spec.desired / flexDesiredSum) * remainingWidth;
  });
}

export function drawTableHeaderVisual(
  ctx: PdfRenderContext,
  mainCols: readonly string[],
  colWidths: readonly number[],
  numericCols: readonly boolean[],
  topY: number,
  headRowNode: StructNode | null,
  padX: number,
  headerFontSize: number,
): number {
  const bottomY = topY - HEADER_HEIGHT;
  const page = ctx.currentPage;
  page.beginArtifact();
  page.fillRect(MARGIN_X, bottomY, CONTENT_WIDTH, HEADER_HEIGHT, TABLE_HEADER_BG);
  if (!headRowNode) {
    let cx = MARGIN_X;
    mainCols.forEach((col, idx) => {
      const w = colWidths[idx] ?? 80;
      const label = truncateToWidth(col, "F2", headerFontSize, w - padX * 2);
      page.text(
        label,
        cx + padX,
        bottomY + 7.5,
        "F2",
        headerFontSize,
        WHITE,
        numericCols[idx] ? "right" : "left",
        w - padX * 2,
      );
      cx += w;
    });
    page.endArtifact();
    return bottomY;
  }
  page.endArtifact();

  let cx = MARGIN_X;
  mainCols.forEach((col, idx) => {
    const w = colWidths[idx] ?? 80;
    const label = truncateToWidth(col, "F2", headerFontSize, w - padX * 2);
    const align = numericCols[idx] ? "right" : "left";
    ctx.emitTaggedText("TH", headRowNode, [
      {
        text: label,
        font: "F2",
        size: headerFontSize,
        color: WHITE,
        x: alignedX(cx + padX, label, "F2", headerFontSize, align, w - padX * 2),
        y: bottomY + 7.5,
      },
    ]);
    cx += w;
  });
  return bottomY;
}

export function prepareSectionRows(params: {
  readonly section: PdfSectionInput;
  readonly mainSection: PdfSectionInput;
  readonly detailIndices: readonly number[];
  readonly colWidths: readonly number[];
  readonly sectionPadX: number;
  readonly isCompactSection: boolean;
  readonly sectionPrimarySize: number;
  readonly sectionSecondarySize: number;
}): PreparedRow[] {
  const {
    colWidths,
    detailIndices,
    isCompactSection,
    mainSection,
    section,
    sectionPadX,
    sectionPrimarySize,
    sectionSecondarySize,
  } = params;
  const detailAvailWidth = CONTENT_WIDTH - sectionPadX * 2 - DETAIL_INDENT_X;

  return section.rows.map((rawRow, rowIdx) => {
    const mainRow = mainSection.rows[rowIdx] ?? [];
    const isTotalsRow = /^TOTALES\b/i.test((mainRow[0] ?? "").trim());
    const preparedCells: PreparedCell[] = mainSection.columns.map((colHeader, colIdx) => {
      const rawCell = mainRow[colIdx] ?? "";
      const segments = rawCell
        .split(/\r?\n/)
        .map((part) => part.trim())
        .filter(Boolean);
      const innerW = (colWidths[colIdx] ?? 80) - sectionPadX * 2;
      const isUniformDateCol = /^fechas$/i.test(colHeader.trim());

      if (isUniformDateCol) {
        const uniformSize = 7.0;
        const uniformLeading = 8.6;
        const uniformEntries = (segments.length > 0 ? segments : ["—"]).map((seg, segIdx) => ({
          font: (isTotalsRow ? "F2" : "F1") as PdfFontId,
          size: uniformSize,
          color: isTotalsRow ? WHITE : segIdx === 0 ? TEXT_DARK : TEXT_MUTED,
          leading: uniformLeading,
          lines: wrapText(seg, isTotalsRow ? "F2" : "F1", uniformSize, innerW, 2),
        }));
        const totalLines = uniformEntries.reduce((sum, e) => sum + e.lines.length, 0);
        return {
          primarySize: uniformSize,
          primaryLeading: uniformLeading,
          primaryLines: [],
          primaryFont: "F1",
          semanticColor: TEXT_DARK,
          secondaryEntries: uniformEntries,
          visualHeight: totalLines * uniformLeading,
          isUniform: true,
        };
      }

      const primaryText = segments[0] ?? "";
      const secondarySegments = segments.slice(1);
      const semanticColor = isTotalsRow ? WHITE : resolveSemanticColor(colHeader, primaryText);
      const primaryFont: PdfFontId =
        isTotalsRow || colIdx === 0 || semanticColor !== TEXT_DARK ? "F2" : "F1";
      const primarySize = colIdx === 0 && !isCompactSection ? 7.4 : sectionPrimarySize;
      const primaryLeading = isCompactSection ? 8.4 : 9.2;
      const primaryLines = wrapText(primaryText, primaryFont, primarySize, innerW, 2);

      const secondaryEntries = secondarySegments.map((seg) => {
        const style = resolveSecondaryLineStyle(colHeader, seg);
        const effectiveSize = isCompactSection ? sectionSecondarySize : style.size;
        return {
          font: isTotalsRow ? ("F2" as PdfFontId) : style.font,
          size: effectiveSize,
          color: isTotalsRow ? WHITE : style.color,
          leading: isCompactSection ? 7.6 : 8.4,
          lines: wrapText(seg, isTotalsRow ? "F2" : style.font, effectiveSize, innerW, 2),
        };
      });
      const totalSecondaryHeight = secondaryEntries.reduce(
        (sum, entry) => sum + entry.lines.length * entry.leading,
        0,
      );
      const visualHeight =
        primaryLines.length * primaryLeading +
        (secondaryEntries.length > 0 ? 1.5 + totalSecondaryHeight : 0);

      return {
        primarySize,
        primaryLeading,
        primaryLines,
        primaryFont,
        semanticColor,
        secondaryEntries,
        visualHeight,
        isUniform: false,
      };
    });

    const maxVisualHeight = Math.max(9.4, ...preparedCells.map((cell) => cell.visualHeight));
    const detailEntries: PreparedDetailEntry[] = detailIndices.map((dIdx, entryIdx) => {
      const label = `${section.columns[dIdx] ?? ""}: `;
      const rawVal = (rawRow[dIdx] ?? "").replace(/[\r\n\t]+/g, " ").trim() || "—";
      const isPrimaryDetail = entryIdx === 0;
      const valueFont = isPrimaryDetail ? DETAIL_PRIMARY_FONT : DETAIL_SECONDARY_FONT;
      const valueSize = isPrimaryDetail ? DETAIL_PRIMARY_SIZE : DETAIL_SECONDARY_SIZE;
      const valueColor = isPrimaryDetail ? NAVY : TEXT_DARK;
      const leading = isPrimaryDetail ? DETAIL_PRIMARY_LEADING : DETAIL_SECONDARY_LEADING;
      const labelWidth = measureTextWidth(label, DETAIL_LABEL_FONT, DETAIL_LABEL_SIZE) + 4.5;
      const lines = wrapText(
        rawVal,
        valueFont,
        valueSize,
        detailAvailWidth,
        Number.POSITIVE_INFINITY,
        labelWidth,
      );
      return { label, labelWidth, lines, valueFont, valueSize, valueColor, leading };
    });

    const hasDetailBand = detailEntries.length > 0;
    const mainBandHeight = Math.max(
      hasDetailBand ? 18 : 20,
      CELL_PAD_Y * 2 + maxVisualHeight - 1.5 - (hasDetailBand ? 2 : 0),
    );
    const detailContentHeight = detailEntries.reduce(
      (sum, entry) => sum + entry.lines.length * entry.leading,
      0,
    );
    const detailBandHeight = hasDetailBand
      ? DETAIL_PAD_TOP + DETAIL_PAD_BOTTOM + detailContentHeight - 1.5
      : 0;
    const totalRowHeight = mainBandHeight + detailBandHeight;

    return {
      rowIdx,
      isTotalsRow,
      preparedCells,
      detailEntries,
      hasDetailBand,
      mainBandHeight,
      totalRowHeight,
    };
  });
}
