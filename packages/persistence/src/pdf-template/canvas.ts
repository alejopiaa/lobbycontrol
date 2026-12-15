import type { PdfDocumentModelInput } from "../document-generators.js";
import {
  BORDER,
  BRAND,
  NAVY,
  TEXT_MUTED,
  escapePdfText,
  fmt,
  measureTextWidth,
  rgbFill,
  rgbStroke,
  truncateToWidth,
  type PdfFontId,
  type RgbColor,
  type StructNode,
  type TextRun,
} from "./primitives.js";

export const PAGE_WIDTH = 612;
export const PAGE_HEIGHT = 792;
export const MARGIN_X = 28;
export const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2;
export const TOP_START_Y = 762;
export const CONTINUATION_TOP_Y = 728;
export const BOTTOM_LIMIT_Y = 58;
export const STRUCT_TREE_ROOT_PLACEHOLDER_ID = -1;

/** Lienzo de primitivas gráficas y bloques etiquetados `/MCID` por página PDF. */
export class PageCanvas {
  public readonly ops: string[] = [];
  private mcidCounter = 0;

  public constructor(public readonly pageIndex: number) {}

  public nextMcid(): number {
    const id = this.mcidCounter;
    this.mcidCounter += 1;
    return id;
  }

  public beginArtifact(): void {
    this.ops.push("/Artifact BMC");
  }

  public endArtifact(): void {
    this.ops.push("EMC");
  }

  public fillRect(
    x: number,
    bottomY: number,
    width: number,
    height: number,
    color: RgbColor,
  ): void {
    this.ops.push(`${rgbFill(color)}\n${fmt(x)} ${fmt(bottomY)} ${fmt(width)} ${fmt(height)} re f`);
  }

  public strokeRect(
    x: number,
    bottomY: number,
    width: number,
    height: number,
    color: RgbColor,
    lineWidth = 0.6,
  ): void {
    this.ops.push(
      `${fmt(lineWidth)} w ${rgbStroke(color)}\n${fmt(x)} ${fmt(bottomY)} ${fmt(width)} ${fmt(height)} re S`,
    );
  }

  public line(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    color: RgbColor,
    lineWidth = 0.6,
  ): void {
    this.ops.push(
      `${fmt(lineWidth)} w ${rgbStroke(color)}\n${fmt(x1)} ${fmt(y1)} m ${fmt(x2)} ${fmt(y2)} l S`,
    );
  }

  public text(
    text: string,
    x: number,
    y: number,
    font: PdfFontId,
    size: number,
    color: RgbColor,
    align: "left" | "right" | "center" = "left",
    boxWidth = 0,
  ): void {
    if (!text) return;
    let drawX = x;
    if (align === "right") {
      drawX = x + boxWidth - measureTextWidth(text, font, size);
    } else if (align === "center") {
      drawX = x + (boxWidth - measureTextWidth(text, font, size)) / 2;
    }
    this.ops.push(
      `BT\n${rgbFill(color)}\n/${font} ${fmt(size)} Tf\n1 0 0 1 ${fmt(drawX)} ${fmt(y)} Tm\n(${escapePdfText(text)}) Tj\nET`,
    );
  }

  public taggedTextBlock(tag: string, mcid: number, runs: readonly TextRun[]): void {
    this.ops.push(`/${tag} << /MCID ${mcid} >> BDC`);
    if (runs.length === 0) {
      this.ops.push("BT\n() Tj\nET\nEMC");
      return;
    }
    const lines: string[] = ["BT"];
    let prevX = 0;
    let prevY = 0;
    let prevFont = "";
    let prevColor = "";

    runs.forEach((run, idx) => {
      if (idx === 0) {
        lines.push(`1 0 0 1 ${fmt(run.x)} ${fmt(run.y)} Tm`);
      } else {
        const dx = run.x - prevX;
        const dy = run.y - prevY;
        lines.push(`${fmt(dx)} ${fmt(dy)} Td`);
      }
      prevX = run.x;
      prevY = run.y;

      const colorKey = rgbFill(run.color);
      if (colorKey !== prevColor) {
        lines.push(colorKey);
        prevColor = colorKey;
      }
      const fontKey = `/${run.font} ${fmt(run.size)} Tf`;
      if (fontKey !== prevFont) {
        lines.push(fontKey);
        prevFont = fontKey;
      }
      lines.push(`(${escapePdfText(run.text)}) Tj`);
    });

    lines.push("ET", "EMC");
    this.ops.push(lines.join("\n"));
  }
}

/** Estado compartido entre los bloques de renderizado del documento PDF. */
export interface PdfRenderContext {
  readonly model: PdfDocumentModelInput;
  readonly pages: PageCanvas[];
  readonly structNodes: StructNode[];
  readonly docNode: StructNode;
  currentPage: PageCanvas;
  createStructNode: (
    tag: string,
    parent: StructNode | null,
    options?: {
      readonly colSpan?: number | undefined;
      readonly pageIndex?: number | undefined;
      readonly mcid?: number | undefined;
    },
  ) => StructNode;
  emitTaggedText: (
    tag: string,
    parent: StructNode,
    runs: readonly TextRun[],
    options?: { readonly colSpan?: number | undefined },
  ) => void;
  startContinuationPage: () => number;
}

export function createPdfRenderContext(model: PdfDocumentModelInput): PdfRenderContext {
  const pages: PageCanvas[] = [new PageCanvas(0)];
  const structNodes: StructNode[] = [];

  const createStructNode: PdfRenderContext["createStructNode"] = (tag, parent, options) => {
    const node: StructNode = {
      id: structNodes.length,
      tag,
      parentId: parent ? parent.id : STRUCT_TREE_ROOT_PLACEHOLDER_ID,
      childrenIds: [],
      ...(options?.colSpan !== undefined ? { colSpan: options.colSpan } : {}),
      ...(options?.pageIndex !== undefined ? { pageIndex: options.pageIndex } : {}),
      ...(options?.mcid !== undefined ? { mcid: options.mcid } : {}),
    };
    structNodes.push(node);
    if (parent) {
      parent.childrenIds.push(node.id);
    }
    return node;
  };

  const docNode = createStructNode("Document", null);

  const ctx: PdfRenderContext = {
    model,
    pages,
    structNodes,
    docNode,
    currentPage: pages[0]!,
    createStructNode,
    emitTaggedText: (tag, parent, runs, options) => {
      const page = ctx.currentPage;
      const mcid = page.nextMcid();
      createStructNode(tag, parent, {
        pageIndex: page.pageIndex,
        mcid,
        ...(options?.colSpan !== undefined ? { colSpan: options.colSpan } : {}),
      });
      page.taggedTextBlock(tag, mcid, runs);
    },
    startContinuationPage: () => {
      const nextPage = new PageCanvas(pages.length);
      pages.push(nextPage);
      ctx.currentPage = nextPage;
      nextPage.beginArtifact();
      nextPage.fillRect(MARGIN_X, PAGE_HEIGHT - 28, CONTENT_WIDTH, 2, BRAND);
      nextPage.text(
        truncateToWidth(`LobbyControl  -  ${model.title}`, "F2", 8.5, CONTENT_WIDTH - 120),
        MARGIN_X,
        PAGE_HEIGHT - 44,
        "F2",
        8.5,
        NAVY,
      );
      if (model.reportCode) {
        nextPage.text(
          `Correlativo: ${model.reportCode}`,
          MARGIN_X,
          PAGE_HEIGHT - 44,
          "F1",
          8,
          TEXT_MUTED,
          "right",
          CONTENT_WIDTH,
        );
      }
      nextPage.line(
        MARGIN_X,
        PAGE_HEIGHT - 52,
        MARGIN_X + CONTENT_WIDTH,
        PAGE_HEIGHT - 52,
        BORDER,
        0.7,
      );
      nextPage.endArtifact();
      return CONTINUATION_TOP_Y;
    },
  };

  return ctx;
}
