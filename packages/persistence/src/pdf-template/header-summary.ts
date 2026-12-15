import type { PdfDocumentModelInput } from "../document-generators.js";
import {
  BOTTOM_LIMIT_Y,
  CONTENT_WIDTH,
  MARGIN_X,
  TOP_START_Y,
  type PdfRenderContext,
} from "./canvas.js";
import {
  BORDER,
  BRAND,
  CARD_BG,
  NAVY,
  TEXT_DARK,
  TEXT_MUTED,
  WHITE,
  measureTextWidth,
  truncateToWidth,
  wrapText,
  type TextRun,
} from "./primitives.js";

/** Dibuja el encabezado institucional, banner de filtros y tarjetas KPI al inicio del documento PDF. */
export function renderMastheadAndSummary(ctx: PdfRenderContext): number {
  const { docNode, model } = ctx;
  const page = ctx.currentPage;
  let y = TOP_START_Y;
  const headerTextX = MARGIN_X + 35;
  const metaRows: Array<{ readonly label: string; readonly value: string }> = [];
  if (model.generatedAt) metaRows.push({ label: "FECHA EMISIÓN", value: model.generatedAt });
  if (model.reportCode) metaRows.push({ label: "CORRELATIVO", value: model.reportCode });
  const metaBlockWidth = metaRows.length > 0 ? 152 : 0;
  const titleMaxWidth =
    metaBlockWidth > 0 ? CONTENT_WIDTH - 35 - metaBlockWidth - 10 : CONTENT_WIDTH - 35;

  page.beginArtifact();
  page.fillRect(MARGIN_X, y, CONTENT_WIDTH, 3.5, BRAND);
  y -= 10;
  const mastheadTopY = y;
  page.fillRect(MARGIN_X, y - 26, 26, 26, NAVY);
  page.fillRect(MARGIN_X, y - 26, 3, 26, BRAND);
  page.text("LC", MARGIN_X + 3, y - 17, "F2", 10.5, WHITE, "center", 23);
  page.text("SISTEMA LOBBYCONTROL  ·  REPORTE DE GESTIÓN", headerTextX, y - 7, "F2", 7.2, BRAND);
  const metaHeight = metaRows.length * 16 + 10;
  const metaBottomY = metaRows.length > 0 ? mastheadTopY - metaHeight : mastheadTopY;
  if (metaRows.length > 0) {
    const metaX = MARGIN_X + CONTENT_WIDTH - metaBlockWidth;
    page.fillRect(metaX, metaBottomY, metaBlockWidth, metaHeight, CARD_BG);
    page.strokeRect(metaX, metaBottomY, metaBlockWidth, metaHeight, BORDER, 0.7);
    let my = y - 12;
    for (const mr of metaRows) {
      page.text(mr.label, metaX + 8, my, "F2", 6.5, TEXT_MUTED);
      page.text(
        truncateToWidth(mr.value, "F2", 8, metaBlockWidth - 68),
        metaX + 8,
        my,
        "F2",
        8,
        NAVY,
        "right",
        metaBlockWidth - 16,
      );
      my -= 15;
    }
  }
  page.endArtifact();

  const titleLines = wrapText(model.title, "F2", 14, titleMaxWidth, 2);
  let titleY = y - 22;
  const titleRuns: TextRun[] = [];
  for (const tLine of titleLines) {
    titleRuns.push({ text: tLine, font: "F2", size: 14, color: NAVY, x: headerTextX, y: titleY });
    titleY -= 16;
  }
  ctx.emitTaggedText("H1", docNode, titleRuns);

  const afterTitleY = titleY + 4;
  const cleanSubtitle = (model.subtitle ?? "").trim();
  if (cleanSubtitle) {
    if (
      !cleanSubtitle.includes("\n") &&
      measureTextWidth(cleanSubtitle, "F1", 9.5) <= titleMaxWidth
    ) {
      ctx.emitTaggedText("P", docNode, [
        {
          text: cleanSubtitle,
          font: "F1",
          size: 9.5,
          color: TEXT_MUTED,
          x: headerTextX,
          y: afterTitleY - 2,
        },
      ]);
      y = Math.min(afterTitleY - 14, metaBottomY - 8, mastheadTopY - 34);
    } else {
      const subtitleFullWidth = CONTENT_WIDTH - 35;
      const subLines = wrapText(
        cleanSubtitle,
        "F1",
        9,
        subtitleFullWidth,
        Number.POSITIVE_INFINITY,
      );
      const subStartY = Math.min(afterTitleY - 2, metaBottomY - 12);
      const subRuns: TextRun[] = subLines.map((sLine, idx) => ({
        text: sLine,
        font: "F1",
        size: 9,
        color: TEXT_MUTED,
        x: headerTextX,
        y: subStartY - idx * 12,
      }));
      ctx.emitTaggedText("P", docNode, subRuns);
      y = Math.min(subStartY - subLines.length * 12 - 2, metaBottomY - 8, mastheadTopY - 34);
    }
  } else {
    y = Math.min(afterTitleY, metaBottomY - 8, mastheadTopY - 34);
  }

  ctx.currentPage.beginArtifact();
  ctx.currentPage.line(MARGIN_X, y, MARGIN_X + CONTENT_WIDTH, y, BORDER, 0.8);
  ctx.currentPage.endArtifact();
  y -= 14;

  const isFilterSummaryItem = (item: PdfDocumentModelInput["summary"][number]): boolean =>
    /^filtros?\b/i.test(item.label.trim());
  const filterSummaryItems = model.summary.filter(isFilterSummaryItem);
  const kpiSummaryItems = model.summary.filter((item) => !isFilterSummaryItem(item));

  for (const item of filterSummaryItems) {
    const filterLines = wrapText(
      item.value.trim() || "Sin filtros",
      "F1",
      8.2,
      CONTENT_WIDTH - 18,
      Number.POSITIVE_INFINITY,
    );
    const filterLineLeading = 10.5;
    const boxHeight = Math.max(30, 18 + filterLines.length * filterLineLeading + 4);
    if (y - boxHeight < BOTTOM_LIMIT_Y) {
      y = ctx.startContinuationPage();
    }
    const boxBottomY = y - boxHeight;

    ctx.currentPage.beginArtifact();
    ctx.currentPage.fillRect(MARGIN_X, boxBottomY, CONTENT_WIDTH, boxHeight, CARD_BG);
    ctx.currentPage.strokeRect(MARGIN_X, boxBottomY, CONTENT_WIDTH, boxHeight, BORDER, 0.65);
    ctx.currentPage.fillRect(MARGIN_X, boxBottomY, 2.5, boxHeight, BRAND);
    ctx.currentPage.text(
      truncateToWidth(item.label.toUpperCase(), "F2", 6.5, CONTENT_WIDTH - 18),
      MARGIN_X + 9,
      y - 11.5,
      "F2",
      6.5,
      TEXT_MUTED,
    );
    ctx.currentPage.endArtifact();

    const filterRuns: TextRun[] = filterLines.map((fLine, idx) => ({
      text: fLine,
      font: "F1",
      size: 8.2,
      color: TEXT_DARK,
      x: MARGIN_X + 9,
      y: y - 22.5 - idx * filterLineLeading,
    }));
    ctx.emitTaggedText("P", docNode, filterRuns);
    y -= boxHeight + 10;
  }

  if (kpiSummaryItems.length > 0) {
    const cardsPerRow = Math.min(4, Math.max(1, kpiSummaryItems.length));
    const cardGap = 8;
    const cardWidth = (CONTENT_WIDTH - cardGap * (cardsPerRow - 1)) / cardsPerRow;

    for (let i = 0; i < kpiSummaryItems.length; i += cardsPerRow) {
      const chunk = kpiSummaryItems.slice(i, i + cardsPerRow);
      const cardLayouts = chunk.map((item) => {
        if (item.value.length > 22) {
          return {
            item,
            fontSize: 8.8,
            lines: wrapText(item.value, "F2", 8.8, cardWidth - 16, 2),
          };
        }
        return {
          item,
          fontSize: 11.5,
          lines: [truncateToWidth(item.value, "F2", 11.5, cardWidth - 16)],
        };
      });
      const hasMultiLineCard = cardLayouts.some((layout) => layout.lines.length > 1);
      const cardHeight = hasMultiLineCard ? 46 : 40;

      if (y - cardHeight < BOTTOM_LIMIT_Y) {
        y = ctx.startContinuationPage();
      }

      ctx.currentPage.beginArtifact();
      cardLayouts.forEach((layout, colIdx) => {
        const cx = MARGIN_X + colIdx * (cardWidth + cardGap);
        const cy = y - cardHeight;
        ctx.currentPage.fillRect(cx, cy, cardWidth, cardHeight, CARD_BG);
        ctx.currentPage.strokeRect(cx, cy, cardWidth, cardHeight, BORDER, 0.65);
        ctx.currentPage.fillRect(cx, cy, 2.5, cardHeight, BRAND);
        ctx.currentPage.text(
          truncateToWidth(layout.item.label.toUpperCase(), "F2", 6.6, cardWidth - 16),
          cx + 9,
          y - 13,
          "F2",
          6.6,
          TEXT_MUTED,
        );
        let valueY = layout.lines.length > 1 ? y - 27 : y - 30;
        for (const vLine of layout.lines) {
          ctx.currentPage.text(vLine, cx + 9, valueY, "F2", layout.fontSize, NAVY);
          valueY -= 10.5;
        }
      });
      ctx.currentPage.endArtifact();
      y -= cardHeight + 12;
    }
  }

  return y;
}
