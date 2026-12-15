import type { PdfSectionInput } from "../document-generators.js";
import { BOTTOM_LIMIT_Y, CONTENT_WIDTH, MARGIN_X, type PdfRenderContext } from "./canvas.js";
import {
  BORDER,
  BRAND,
  ROW_SEPARATOR,
  TABLE_HEADER_BG,
  TEXT_LABEL,
  WHITE,
  ZEBRA_BG,
  type StructNode,
  type TextRun,
} from "./primitives.js";
import {
  DETAIL_INDENT_X,
  DETAIL_LABEL_FONT,
  DETAIL_LABEL_SIZE,
  DETAIL_PAD_BOTTOM,
  DETAIL_PAD_TOP,
  DETAIL_SECONDARY_LEADING,
  drawTableHeaderVisual,
  type PreparedRow,
} from "./table-layout.js";

/** Dibuja la banda de detalle extendido de una fila, paginando línea a línea si excede la altura útil. */
export function renderRowDetailBand(params: {
  readonly ctx: PdfRenderContext;
  readonly mainSection: PdfSectionInput;
  readonly colWidths: readonly number[];
  readonly numericCols: readonly boolean[];
  readonly tbodyNode: StructNode;
  readonly preparedRow: PreparedRow;
  readonly mainBandBottomY: number;
  readonly rowBottomY: number;
  readonly splitDetailAcrossPages: boolean;
  readonly sectionPadX: number;
  readonly sectionHeaderSize: number;
}): number {
  const {
    colWidths,
    ctx,
    mainBandBottomY,
    mainSection,
    numericCols,
    preparedRow,
    rowBottomY,
    sectionHeaderSize,
    sectionPadX,
    splitDetailAcrossPages,
    tbodyNode,
  } = params;
  const { detailEntries, isTotalsRow, rowIdx } = preparedRow;

  if (!splitDetailAcrossPages) {
    const detailTr = ctx.createStructNode("TR", tbodyNode);
    const detailX = MARGIN_X + sectionPadX + DETAIL_INDENT_X;
    let dy = mainBandBottomY - DETAIL_PAD_TOP - 6.8;
    const detailRuns: TextRun[] = [];
    for (const entry of detailEntries) {
      entry.lines.forEach((dLine, lineIdx) => {
        if (lineIdx === 0) {
          detailRuns.push({
            text: entry.label,
            font: DETAIL_LABEL_FONT,
            size: DETAIL_LABEL_SIZE,
            color: isTotalsRow ? WHITE : TEXT_LABEL,
            x: detailX,
            y: dy,
          });
          if (dLine) {
            detailRuns.push({
              text: dLine,
              font: entry.valueFont,
              size: entry.valueSize,
              color: isTotalsRow ? WHITE : entry.valueColor,
              x: detailX + entry.labelWidth,
              y: dy,
            });
          }
        } else {
          detailRuns.push({
            text: dLine,
            font: entry.valueFont,
            size: entry.valueSize,
            color: isTotalsRow ? WHITE : entry.valueColor,
            x: detailX,
            y: dy,
          });
        }
        dy -= entry.leading;
      });
    }
    ctx.emitTaggedText("TD", detailTr, detailRuns, { colSpan: mainSection.columns.length });
    return rowBottomY;
  }

  // Pagina bloques de detalle altos por líneas para evitar coordenadas negativas al pie de página.
  interface DetailVisualLine {
    readonly leading: number;
    readonly parts: readonly Omit<TextRun, "y">[];
  }
  const detailX = MARGIN_X + sectionPadX + DETAIL_INDENT_X;
  const visualLines: DetailVisualLine[] = [];
  for (const entry of detailEntries) {
    entry.lines.forEach((dLine, lineIdx) => {
      const parts: Omit<TextRun, "y">[] = [];
      if (lineIdx === 0) {
        parts.push({
          text: entry.label,
          font: DETAIL_LABEL_FONT,
          size: DETAIL_LABEL_SIZE,
          color: isTotalsRow ? WHITE : TEXT_LABEL,
          x: detailX,
        });
        if (dLine) {
          parts.push({
            text: dLine,
            font: entry.valueFont,
            size: entry.valueSize,
            color: isTotalsRow ? WHITE : entry.valueColor,
            x: detailX + entry.labelWidth,
          });
        }
      } else {
        parts.push({
          text: dLine,
          font: entry.valueFont,
          size: entry.valueSize,
          color: isTotalsRow ? WHITE : entry.valueColor,
          x: detailX,
        });
      }
      visualLines.push({ leading: entry.leading, parts });
    });
  }

  let cursor = 0;
  let currentTopY = mainBandBottomY;
  while (cursor < visualLines.length) {
    const padTop = cursor === 0 ? DETAIL_PAD_TOP : 4;
    const firstLineLeading = visualLines[cursor]?.leading ?? DETAIL_SECONDARY_LEADING;
    if (currentTopY - padTop - firstLineLeading - DETAIL_PAD_BOTTOM < BOTTOM_LIMIT_Y) {
      currentTopY = ctx.startContinuationPage();
      currentTopY = drawTableHeaderVisual(
        ctx,
        mainSection.columns,
        colWidths,
        numericCols,
        currentTopY,
        null,
        sectionPadX,
        sectionHeaderSize,
      );
    }
    const effectivePadTop = cursor === 0 ? DETAIL_PAD_TOP : 4;
    let dy = currentTopY - effectivePadTop - 6.8;
    let usedContentHeight = 0;
    const chunkRuns: TextRun[] = [];
    while (cursor < visualLines.length) {
      const line = visualLines[cursor]!;
      const nextHeight = usedContentHeight + line.leading;
      const reserveBottom = cursor === visualLines.length - 1 ? DETAIL_PAD_BOTTOM : 4;
      if (
        chunkRuns.length > 0 &&
        currentTopY - (effectivePadTop + nextHeight + reserveBottom) < BOTTOM_LIMIT_Y
      ) {
        break;
      }
      for (const part of line.parts) {
        chunkRuns.push({ ...part, y: dy });
      }
      dy -= line.leading;
      usedContentHeight = nextHeight;
      cursor += 1;
    }
    const isFinalChunk = cursor >= visualLines.length;
    const chunkHeight =
      effectivePadTop + usedContentHeight + (isFinalChunk ? DETAIL_PAD_BOTTOM - 1.5 : 4);
    const chunkBottomY = currentTopY - chunkHeight;

    const page = ctx.currentPage;
    page.beginArtifact();
    if (isTotalsRow) {
      page.fillRect(MARGIN_X, chunkBottomY, CONTENT_WIDTH, chunkHeight, TABLE_HEADER_BG);
    } else if (rowIdx % 2 === 1) {
      page.fillRect(MARGIN_X, chunkBottomY, CONTENT_WIDTH, chunkHeight, ZEBRA_BG);
    } else {
      page.fillRect(MARGIN_X, chunkBottomY, CONTENT_WIDTH, chunkHeight, WHITE);
    }
    page.line(MARGIN_X, chunkBottomY, MARGIN_X, currentTopY, BORDER, 0.5);
    page.line(
      MARGIN_X + CONTENT_WIDTH,
      chunkBottomY,
      MARGIN_X + CONTENT_WIDTH,
      currentTopY,
      BORDER,
      0.5,
    );
    if (!isTotalsRow) {
      page.fillRect(MARGIN_X, chunkBottomY + 0.9, 2.4, chunkHeight - 1.8, BRAND);
    }
    if (isFinalChunk) {
      page.line(
        MARGIN_X,
        chunkBottomY,
        MARGIN_X + CONTENT_WIDTH,
        chunkBottomY,
        !isTotalsRow ? ROW_SEPARATOR : BORDER,
        !isTotalsRow ? 0.9 : 0.5,
      );
    }
    page.endArtifact();

    const detailChunkTr = ctx.createStructNode("TR", tbodyNode);
    ctx.emitTaggedText("TD", detailChunkTr, chunkRuns, { colSpan: mainSection.columns.length });
    currentTopY = chunkBottomY;
  }

  return currentTopY;
}
