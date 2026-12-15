import type { PdfSectionInput } from "../document-generators.js";
import {
  BOTTOM_LIMIT_Y,
  CONTENT_WIDTH,
  CONTINUATION_TOP_Y,
  MARGIN_X,
  type PdfRenderContext,
} from "./canvas.js";
import { renderRowDetailBand } from "./detail-block.js";
import {
  BORDER,
  BRAND,
  BRAND_SOFT,
  NAVY,
  ROW_SEPARATOR,
  TABLE_HEADER_BG,
  TEXT_MUTED,
  WHITE,
  ZEBRA_BG,
  alignedX,
  formatFooterIsoDate,
  measureTextWidth,
  truncateToWidth,
  type TextRun,
} from "./primitives.js";
import {
  CELL_PAD_X,
  CELL_PAD_Y,
  HEADER_HEIGHT,
  computeColumnWidths,
  drawTableHeaderVisual,
  isNumericColumn,
  prepareSectionRows,
  splitSectionColumns,
} from "./table-layout.js";

/** Renderiza todas las secciones tabulares del modelo PDF junto a sus bandas de detalle. */
export function renderPdfSections(ctx: PdfRenderContext, initialY: number): void {
  const { docNode, model } = ctx;
  let y = initialY;
  const maxSinglePageRowHeight = CONTINUATION_TOP_Y - HEADER_HEIGHT - BOTTOM_LIMIT_Y - 8;

  for (const section of model.sections) {
    if (section.columns.length === 0) {
      if (y - 34 < BOTTOM_LIMIT_Y) {
        y = ctx.startContinuationPage();
      }
      ctx.emitTaggedText("H2", docNode, [
        {
          text: truncateToWidth(section.heading, "F2", 10.5, CONTENT_WIDTH - 100),
          font: "F2",
          size: 10.5,
          color: NAVY,
          x: MARGIN_X,
          y: y - 10,
        },
      ]);
      y -= 30;
      continue;
    }

    const { mainIndices, detailIndices } = splitSectionColumns(section);
    const mainSection: PdfSectionInput = {
      heading: section.heading,
      columns: mainIndices.map((idx) => section.columns[idx]!),
      rows: section.rows.map((row) => mainIndices.map((idx) => row[idx] ?? "")),
    };

    const isCompactSection = mainSection.columns.length >= 8;
    const sectionPadX = isCompactSection ? 3.2 : CELL_PAD_X;
    const sectionHeaderSize = isCompactSection ? 6.5 : 7.6;
    const sectionPrimarySize = isCompactSection ? 6.7 : 7.5;
    const sectionSecondarySize = isCompactSection ? 6.0 : 6.7;

    const colWidths = computeColumnWidths(mainSection, CONTENT_WIDTH);
    const numericCols = mainSection.columns.map((h, idx) =>
      isNumericColumn(h, mainSection.rows, idx),
    );
    const preparedRows = prepareSectionRows({
      section,
      mainSection,
      detailIndices,
      colWidths,
      sectionPadX,
      isCompactSection,
      sectionPrimarySize,
      sectionSecondarySize,
    });

    const firstItemHeight = preparedRows[0]?.totalRowHeight ?? 26;
    const neededSectionIntroHeight =
      20 + HEADER_HEIGHT + Math.min(firstItemHeight, CONTINUATION_TOP_Y - BOTTOM_LIMIT_Y - 44);
    if (y < CONTINUATION_TOP_Y && y - neededSectionIntroHeight < BOTTOM_LIMIT_Y) {
      y = ctx.startContinuationPage();
    } else if (y - 64 < BOTTOM_LIMIT_Y) {
      y = ctx.startContinuationPage();
    }

    ctx.emitTaggedText("H2", docNode, [
      {
        text: truncateToWidth(section.heading, "F2", 10.5, CONTENT_WIDTH - 100),
        font: "F2",
        size: 10.5,
        color: NAVY,
        x: MARGIN_X,
        y: y - 10,
      },
    ]);
    ctx.currentPage.beginArtifact();
    const dataRowCount = section.rows.filter(
      (row) => !/^TOTALES\b/i.test((row[0] ?? "").trim()),
    ).length;
    const countLabel = `${dataRowCount} ${dataRowCount === 1 ? "registro" : "registros"}`;
    const badgeW = Math.max(58, measureTextWidth(countLabel, "F2", 7.2) + 14);
    const badgeX = MARGIN_X + CONTENT_WIDTH - badgeW;
    ctx.currentPage.fillRect(badgeX, y - 14, badgeW, 15, BRAND_SOFT);
    ctx.currentPage.text(countLabel, badgeX, y - 9.2, "F2", 7.2, BRAND, "center", badgeW);
    ctx.currentPage.endArtifact();
    y -= 20;

    const tableNode = ctx.createStructNode("Table", docNode);
    const theadNode = ctx.createStructNode("THead", tableNode);
    const headTrNode = ctx.createStructNode("TR", theadNode);
    y = drawTableHeaderVisual(
      ctx,
      mainSection.columns,
      colWidths,
      numericCols,
      y,
      headTrNode,
      sectionPadX,
      sectionHeaderSize,
    );
    const tbodyNode = ctx.createStructNode("TBody", tableNode);

    if (preparedRows.length === 0) {
      const emptyH = 26;
      if (y - emptyH < BOTTOM_LIMIT_Y) {
        y = ctx.startContinuationPage();
        y = drawTableHeaderVisual(
          ctx,
          mainSection.columns,
          colWidths,
          numericCols,
          y,
          null,
          sectionPadX,
          sectionHeaderSize,
        );
      }
      ctx.currentPage.beginArtifact();
      ctx.currentPage.fillRect(MARGIN_X, y - emptyH, CONTENT_WIDTH, emptyH, ZEBRA_BG);
      ctx.currentPage.strokeRect(MARGIN_X, y - emptyH, CONTENT_WIDTH, emptyH, BORDER, 0.6);
      ctx.currentPage.endArtifact();

      const emptyTr = ctx.createStructNode("TR", tbodyNode);
      const msg = "Sin registros disponibles para mostrar.";
      ctx.emitTaggedText(
        "TD",
        emptyTr,
        [
          {
            text: msg,
            font: "F3",
            size: 8.5,
            color: TEXT_MUTED,
            x: alignedX(MARGIN_X, msg, "F3", 8.5, "center", CONTENT_WIDTH),
            y: y - 16,
          },
        ],
        { colSpan: mainSection.columns.length },
      );
      y -= emptyH + 14;
      continue;
    }

    for (const preparedRow of preparedRows) {
      const { hasDetailBand, isTotalsRow, mainBandHeight, preparedCells, rowIdx, totalRowHeight } =
        preparedRow;

      const splitDetailAcrossPages = hasDetailBand && totalRowHeight > maxSinglePageRowHeight;

      if (splitDetailAcrossPages) {
        if (y - mainBandHeight < BOTTOM_LIMIT_Y) {
          y = ctx.startContinuationPage();
          y = drawTableHeaderVisual(
            ctx,
            mainSection.columns,
            colWidths,
            numericCols,
            y,
            null,
            sectionPadX,
            sectionHeaderSize,
          );
        }
      } else if (y - totalRowHeight < BOTTOM_LIMIT_Y) {
        y = ctx.startContinuationPage();
        y = drawTableHeaderVisual(
          ctx,
          mainSection.columns,
          colWidths,
          numericCols,
          y,
          null,
          sectionPadX,
          sectionHeaderSize,
        );
      }

      const drawnRowHeight = splitDetailAcrossPages ? mainBandHeight : totalRowHeight;
      const rowBottomY = y - drawnRowHeight;
      const mainBandBottomY = y - mainBandHeight;

      const page = ctx.currentPage;
      page.beginArtifact();
      if (isTotalsRow) {
        page.fillRect(MARGIN_X, rowBottomY, CONTENT_WIDTH, drawnRowHeight, TABLE_HEADER_BG);
        let bgX = MARGIN_X;
        mainSection.columns.forEach((colHeader, colIdx) => {
          const bw = colWidths[colIdx] ?? 80;
          if (/^en\s+plazo$/i.test(colHeader.trim())) {
            page.fillRect(bgX, rowBottomY, bw, drawnRowHeight, [0.09, 0.4, 0.2]);
          } else if (/^(?:f\.|fuera).*plazo$/i.test(colHeader.trim())) {
            page.fillRect(bgX, rowBottomY, bw, drawnRowHeight, [0.75, 0.07, 0.24]);
          }
          bgX += bw;
        });
      } else if (rowIdx % 2 === 1) {
        page.fillRect(MARGIN_X, rowBottomY, CONTENT_WIDTH, drawnRowHeight, ZEBRA_BG);
      } else {
        page.fillRect(MARGIN_X, rowBottomY, CONTENT_WIDTH, drawnRowHeight, WHITE);
      }
      if (!isTotalsRow) {
        const gridBottomY = hasDetailBand ? mainBandBottomY + 2 : mainBandBottomY;
        let gridX = MARGIN_X;
        mainSection.columns.forEach((_colHeader, colIdx) => {
          if (colIdx > 0) {
            page.line(gridX, gridBottomY, gridX, y, [0.91, 0.93, 0.96], 0.4);
          }
          gridX += colWidths[colIdx] ?? 80;
        });
      }
      page.line(MARGIN_X, rowBottomY, MARGIN_X, y, BORDER, 0.5);
      page.line(MARGIN_X + CONTENT_WIDTH, rowBottomY, MARGIN_X + CONTENT_WIDTH, y, BORDER, 0.5);
      if (hasDetailBand && !isTotalsRow) {
        page.fillRect(MARGIN_X, rowBottomY + 0.9, 2.4, drawnRowHeight - 1.8, BRAND);
      }
      if (!splitDetailAcrossPages) {
        page.line(
          MARGIN_X,
          rowBottomY,
          MARGIN_X + CONTENT_WIDTH,
          rowBottomY,
          hasDetailBand && !isTotalsRow ? ROW_SEPARATOR : BORDER,
          hasDetailBand && !isTotalsRow ? 0.9 : 0.5,
        );
      }
      page.endArtifact();

      const trNode = ctx.createStructNode("TR", tbodyNode);
      let cx = MARGIN_X;
      mainSection.columns.forEach((_colHeader, colIdx) => {
        const colW = colWidths[colIdx] ?? 80;
        const cell = preparedCells[colIdx]!;
        const align = numericCols[colIdx] ? "right" : "left";
        const cellRuns: TextRun[] = [];
        let lineY = y - CELL_PAD_Y - 6.8;

        if (!cell.isUniform) {
          for (const textLine of cell.primaryLines) {
            cellRuns.push({
              text: textLine,
              font: cell.primaryFont,
              size: cell.primarySize,
              color: cell.semanticColor,
              x: alignedX(
                cx + sectionPadX,
                textLine,
                cell.primaryFont,
                cell.primarySize,
                align,
                colW - sectionPadX * 2,
              ),
              y: lineY,
            });
            lineY -= cell.primaryLeading;
          }
          if (cell.secondaryEntries.length > 0) {
            lineY -= 1.5;
          }
        }

        for (const entry of cell.secondaryEntries) {
          for (const subLine of entry.lines) {
            cellRuns.push({
              text: subLine,
              font: entry.font,
              size: entry.size,
              color: entry.color,
              x: alignedX(
                cx + sectionPadX,
                subLine,
                entry.font,
                entry.size,
                align,
                colW - sectionPadX * 2,
              ),
              y: lineY,
            });
            lineY -= entry.leading;
          }
        }

        ctx.emitTaggedText("TD", trNode, cellRuns);
        cx += colW;
      });

      if (hasDetailBand) {
        y = renderRowDetailBand({
          ctx,
          mainSection,
          colWidths,
          numericCols,
          tbodyNode,
          preparedRow,
          mainBandBottomY,
          rowBottomY,
          splitDetailAcrossPages,
          sectionPadX,
          sectionHeaderSize,
        });
      } else {
        y = rowBottomY;
      }
    }

    y -= 16;
  }
}

/** Dibuja los pies de página marcados como artefacto con fecha de emisión y foliado total. */
export function renderPageFooters(ctx: PdfRenderContext): void {
  const { model, pages } = ctx;
  const totalPages = pages.length;
  const footerLeft =
    model.footerNote ??
    (model.generatedAt
      ? `LobbyControl  ·  Reporte generado el ${formatFooterIsoDate(model.generatedAt)}`
      : "LobbyControl  ·  Documento generado localmente");

  pages.forEach((p, idx) => {
    p.beginArtifact();
    p.line(MARGIN_X, 44, MARGIN_X + CONTENT_WIDTH, 44, BORDER, 0.7);
    p.text(
      truncateToWidth(footerLeft, "F1", 7.5, CONTENT_WIDTH - 95),
      MARGIN_X,
      31,
      "F1",
      7.5,
      TEXT_MUTED,
    );
    p.text(
      `Página ${idx + 1} de ${totalPages}`,
      MARGIN_X,
      31,
      "F2",
      7.5,
      NAVY,
      "right",
      CONTENT_WIDTH,
    );
    p.endArtifact();
  });
}
