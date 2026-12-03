import type { PdfDocumentModelInput, PdfSectionInput } from "./document-generators.js";

type PdfFontId = "F1" | "F2" | "F3";
type RgbColor = readonly [number, number, number];

const NAVY: RgbColor = [0.06, 0.09, 0.16];
const TABLE_HEADER_BG: RgbColor = [0.12, 0.16, 0.24];
const BRAND: RgbColor = [0.31, 0.27, 0.9];
const BRAND_SOFT: RgbColor = [0.94, 0.95, 0.99];
const TEXT_DARK: RgbColor = [0.12, 0.16, 0.23];
const TEXT_MUTED: RgbColor = [0.39, 0.45, 0.55];
const TEXT_LABEL: RgbColor = [0.28, 0.34, 0.44];
const BORDER: RgbColor = [0.85, 0.89, 0.93];
const ROW_SEPARATOR: RgbColor = [0.73, 0.79, 0.87];
const CARD_BG: RgbColor = [0.97, 0.98, 0.99];
const ZEBRA_BG: RgbColor = [0.955, 0.967, 0.985];
const WHITE: RgbColor = [1, 1, 1];
const SUCCESS_TEXT: RgbColor = [0.06, 0.46, 0.31];
const DANGER_TEXT: RgbColor = [0.73, 0.11, 0.11];
const WARN_TEXT: RgbColor = [0.68, 0.35, 0.04];

const WIN_ANSI_EXTENDED = new Map<number, number>([
  [0x20ac, 0x80],
  [0x201a, 0x82],
  [0x0192, 0x83],
  [0x201e, 0x84],
  [0x2026, 0x85],
  [0x2020, 0x86],
  [0x2021, 0x87],
  [0x02c6, 0x88],
  [0x2030, 0x89],
  [0x0160, 0x8a],
  [0x2039, 0x8b],
  [0x0152, 0x8c],
  [0x017d, 0x8e],
  [0x2018, 0x91],
  [0x2019, 0x92],
  [0x201c, 0x93],
  [0x201d, 0x94],
  [0x2022, 0x95],
  [0x2013, 0x96],
  [0x2014, 0x97],
  [0x02dc, 0x98],
  [0x2122, 0x99],
  [0x0161, 0x9a],
  [0x203a, 0x9b],
  [0x0153, 0x9c],
  [0x017e, 0x9e],
  [0x0178, 0x9f],
]);

const UNICODE_ASCII_FALLBACK = new Map<number, string>([
  [0x2010, "-"],
  [0x2011, "-"],
  [0x2012, "-"],
  [0x2212, "-"],
  [0x00a0, " "],
  [0x2007, " "],
  [0x2009, " "],
  [0x202f, " "],
]);

// Convierte texto UTF-8 a bytes WinAnsi (Helvetica Type1), degradando glifos sin soporte al equivalente ASCII.
function normalizeToWinAnsiBytes(raw: string): number[] {
  const cleaned = raw.normalize("NFC").replace(/[\r\n\t]+/g, " ");
  const bytes: number[] = [];
  for (const ch of cleaned) {
    const code = ch.codePointAt(0);
    if (code === undefined) continue;
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) {
      bytes.push(code);
      continue;
    }
    const ext = WIN_ANSI_EXTENDED.get(code);
    if (ext !== undefined) {
      bytes.push(ext);
      continue;
    }
    const fallback = UNICODE_ASCII_FALLBACK.get(code);
    if (fallback !== undefined) {
      bytes.push(fallback.charCodeAt(0));
      continue;
    }
    const stripped = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    if (stripped.length > 0 && stripped.charCodeAt(0) >= 0x20 && stripped.charCodeAt(0) <= 0x7e) {
      bytes.push(stripped.charCodeAt(0));
    } else {
      bytes.push(0x2d);
    }
  }
  return bytes;
}

function escapePdfText(text: string): string {
  const bytes = normalizeToWinAnsiBytes(text);
  let out = "";
  for (const byte of bytes) {
    if (byte === 0x5c || byte === 0x28 || byte === 0x29) {
      out += `\\${String.fromCharCode(byte)}`;
    } else if (byte >= 0x20 && byte <= 0x7e) {
      out += String.fromCharCode(byte);
    } else {
      out += `\\${byte.toString(8).padStart(3, "0")}`;
    }
  }
  return out;
}

// Métricas heurísticas en milésimas de em para estimar anchos de Helvetica sin rasterizador externo.
function charWidthThousandths(ch: string, bold: boolean): number {
  const base = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const c = base[0] ?? " ";
  if (c === " " || c === "'" || c === "`") return 278;
  if ("ilj!|.,:;".includes(c)) return bold ? 278 : 250;
  if (c === "I") return 278;
  if ("ftr()[]{}".includes(c)) return bold ? 333 : 300;
  if ('sckvxyzJ-?/\\"'.includes(c)) return bold ? 540 : 500;
  if ("mw%".includes(c)) return bold ? 833 : 740;
  if ("MW@".includes(c)) return bold ? 944 : 889;
  if (c === "—") return 1000;
  if (c === "–" || c === "•") return 556;
  if (c === "…") return 1000;
  if (c >= "0" && c <= "9") return 556;
  if (c >= "A" && c <= "Z") return bold ? 722 : 680;
  return bold ? 580 : 540;
}

function measureTextWidth(text: string, font: PdfFontId, size: number): number {
  const bold = font === "F2";
  let sum = 0;
  for (const ch of text) {
    sum += charWidthThousandths(ch, bold);
  }
  return (sum / 1000) * size;
}

function truncateToWidth(text: string, font: PdfFontId, size: number, maxWidth: number): string {
  if (measureTextWidth(text, font, size) <= maxWidth) return text;
  const ellipsis = "...";
  const ellipsisWidth = measureTextWidth(ellipsis, font, size);
  let out = "";
  let width = 0;
  for (const ch of text) {
    const cw = (charWidthThousandths(ch, font === "F2") / 1000) * size;
    if (width + cw + ellipsisWidth > maxWidth) break;
    out += ch;
    width += cw;
  }
  return `${out.trimEnd()}${ellipsis}`;
}

function wrapText(
  rawText: string,
  font: PdfFontId,
  size: number,
  maxWidth: number,
  maxLines: number = Number.POSITIVE_INFINITY,
  firstLineIndent = 0,
): string[] {
  const safeWidth = Math.max(12, maxWidth * 0.96);
  const paragraphs = rawText.split(/\r?\n/);
  const lines: string[] = [];
  let truncated = false;
  const currentLimit = () =>
    lines.length === 0 ? Math.max(24, safeWidth - firstLineIndent) : safeWidth;

  for (const rawParagraph of paragraphs) {
    if (lines.length >= maxLines) {
      truncated = true;
      break;
    }
    const paragraph = rawParagraph.replace(/\t+/g, " ").trim();
    if (!paragraph) {
      if (paragraphs.length > 1) lines.push("");
      continue;
    }
    const words = paragraph.split(/\s+/);
    let current = "";

    const pushWrappedToken = (token: string) => {
      let chunk = "";
      for (const ch of token) {
        const candidate = `${chunk}${ch}`;
        if (chunk && measureTextWidth(candidate, font, size) > currentLimit()) {
          lines.push(chunk);
          chunk = ch;
          if (lines.length >= maxLines) {
            truncated = true;
            return;
          }
        } else {
          chunk = candidate;
        }
      }
      if (lines.length < maxLines) {
        current = chunk;
      } else if (chunk) {
        truncated = true;
      }
    };

    for (const word of words) {
      if (lines.length >= maxLines) {
        truncated = true;
        break;
      }
      const candidate = current ? `${current} ${word}` : word;
      if (measureTextWidth(candidate, font, size) <= currentLimit()) {
        current = candidate;
        continue;
      }
      if (current) {
        lines.push(current);
        current = "";
        if (lines.length >= maxLines) {
          truncated = true;
          break;
        }
      }
      if (measureTextWidth(word, font, size) <= currentLimit()) {
        current = word;
      } else {
        pushWrappedToken(word);
        if (truncated) break;
      }
    }

    if (current) {
      if (lines.length < maxLines) {
        lines.push(current);
      } else {
        truncated = true;
      }
    }
  }

  if (Number.isFinite(maxLines) && truncated && lines.length === maxLines) {
    const lastLimit = maxLines === 1 ? Math.max(24, safeWidth - firstLineIndent) : safeWidth;
    lines[maxLines - 1] = truncateToWidth(lines[maxLines - 1] ?? "", font, size, lastLimit);
  }
  return lines.length > 0 ? lines : [""];
}

function fmt(n: number): string {
  return n.toFixed(2).replace(/\.00$/, "");
}

function rgbFill(color: RgbColor): string {
  return `${color[0].toFixed(3)} ${color[1].toFixed(3)} ${color[2].toFixed(3)} rg`;
}

function rgbStroke(color: RgbColor): string {
  return `${color[0].toFixed(3)} ${color[1].toFixed(3)} ${color[2].toFixed(3)} RG`;
}

function formatFooterIsoDate(rawDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(rawDate.trim());
  if (match) {
    return `${match[3]}-${match[2]}-${match[1]}`;
  }
  return rawDate.trim();
}

interface TextRun {
  readonly text: string;
  readonly font: PdfFontId;
  readonly size: number;
  readonly color: RgbColor;
  readonly x: number;
  readonly y: number;
}

interface StructNode {
  readonly id: number;
  readonly tag: string;
  readonly parentId: number;
  readonly childrenIds: number[];
  readonly colSpan?: number | undefined;
  readonly pageIndex?: number | undefined;
  readonly mcid?: number | undefined;
}

class PageCanvas {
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

function alignedX(
  x: number,
  text: string,
  font: PdfFontId,
  size: number,
  align: "left" | "right" | "center",
  boxWidth: number,
): number {
  if (align === "right") {
    return x + boxWidth - measureTextWidth(text, font, size);
  }
  if (align === "center") {
    return x + (boxWidth - measureTextWidth(text, font, size)) / 2;
  }
  return x;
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
function splitSectionColumns(section: PdfSectionInput): {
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

function isNumericColumn(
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

function computeColumnWidths(section: PdfSectionInput, availableWidth: number): number[] {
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

/**
 * Renderiza un documento PDF 1.4 etiquetado (`/StructTreeRoot` + `/ParentTree`) a partir de un modelo tabular.
 *
 * @param model - Título, metadatos, resumen KPI y secciones tabulares sanitizadas.
 * @returns Buffer binario listo para escribir en disco con tabla xref y streams PDF válidos.
 */
export function renderStructuredPdfBuffer(model: PdfDocumentModelInput): Buffer {
  const pageWidth = 612;
  const pageHeight = 792;
  const marginX = 28;
  const contentWidth = pageWidth - marginX * 2;
  const topStartY = 762;
  const continuationTopY = 728;
  const bottomLimitY = 58;

  const pages: PageCanvas[] = [];
  let page = new PageCanvas(0);
  pages.push(page);

  // Structure tree allocation (IDs assigned after pages are finalized; reserve slots lazily)
  const structNodes: StructNode[] = [];
  const structTreeRootPlaceholderId = -1;
  const createStructNode = (
    tag: string,
    parent: StructNode | null,
    options?: {
      readonly colSpan?: number | undefined;
      readonly pageIndex?: number | undefined;
      readonly mcid?: number | undefined;
    },
  ): StructNode => {
    const node: StructNode = {
      id: structNodes.length,
      tag,
      parentId: parent ? parent.id : structTreeRootPlaceholderId,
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

  const emitTaggedText = (tag: string, parent: StructNode, runs: readonly TextRun[]): void => {
    const mcid = page.nextMcid();
    createStructNode(tag, parent, { pageIndex: page.pageIndex, mcid });
    page.taggedTextBlock(tag, mcid, runs);
  };

  const startContinuationPage = () => {
    page = new PageCanvas(pages.length);
    pages.push(page);
    page.beginArtifact();
    page.fillRect(marginX, pageHeight - 28, contentWidth, 2, BRAND);
    page.text(
      truncateToWidth(`LobbyControl  -  ${model.title}`, "F2", 8.5, contentWidth - 120),
      marginX,
      pageHeight - 44,
      "F2",
      8.5,
      NAVY,
    );
    if (model.reportCode) {
      page.text(
        `Correlativo: ${model.reportCode}`,
        marginX,
        pageHeight - 44,
        "F1",
        8,
        TEXT_MUTED,
        "right",
        contentWidth,
      );
    }
    page.line(marginX, pageHeight - 52, marginX + contentWidth, pageHeight - 52, BORDER, 0.7);
    page.endArtifact();
    return continuationTopY;
  };

  // --- First-page Masthead ---
  let y = topStartY;
  const headerTextX = MARGIN_TEXT_X(marginX);
  const metaRows: Array<{ readonly label: string; readonly value: string }> = [];
  if (model.generatedAt) metaRows.push({ label: "FECHA EMISIÓN", value: model.generatedAt });
  if (model.reportCode) metaRows.push({ label: "CORRELATIVO", value: model.reportCode });
  const metaBlockWidth = metaRows.length > 0 ? 152 : 0;
  const titleMaxWidth =
    metaBlockWidth > 0 ? contentWidth - 35 - metaBlockWidth - 10 : contentWidth - 35;

  page.beginArtifact();
  page.fillRect(marginX, y, contentWidth, 3.5, BRAND);
  y -= 10;
  const mastheadTopY = y;
  page.fillRect(marginX, y - 26, 26, 26, NAVY);
  page.fillRect(marginX, y - 26, 3, 26, BRAND);
  page.text("LC", marginX + 3, y - 17, "F2", 10.5, WHITE, "center", 23);
  page.text("SISTEMA LOBBYCONTROL  ·  REPORTE DE GESTIÓN", headerTextX, y - 7, "F2", 7.2, BRAND);
  const metaHeight = metaRows.length * 16 + 10;
  const metaBottomY = metaRows.length > 0 ? mastheadTopY - metaHeight : mastheadTopY;
  if (metaRows.length > 0) {
    const metaX = marginX + contentWidth - metaBlockWidth;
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
  emitTaggedText("H1", docNode, titleRuns);

  const afterTitleY = titleY + 4;
  const cleanSubtitle = (model.subtitle ?? "").trim();
  if (cleanSubtitle) {
    if (
      !cleanSubtitle.includes("\n") &&
      measureTextWidth(cleanSubtitle, "F1", 9.5) <= titleMaxWidth
    ) {
      emitTaggedText("P", docNode, [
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
      const subtitleFullWidth = contentWidth - 35;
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
      emitTaggedText("P", docNode, subRuns);
      y = Math.min(subStartY - subLines.length * 12 - 2, metaBottomY - 8, mastheadTopY - 34);
    }
  } else {
    y = Math.min(afterTitleY, metaBottomY - 8, mastheadTopY - 34);
  }

  page.beginArtifact();
  page.line(marginX, y, marginX + contentWidth, y, BORDER, 0.8);
  page.endArtifact();
  y -= 14;

  // --- Full-Width Filter Summary Banners & Executive KPI Cards ---
  const isFilterSummaryItem = (item: PdfDocumentModelInput["summary"][number]): boolean =>
    /^filtros?\b/i.test(item.label.trim());
  const filterSummaryItems = model.summary.filter(isFilterSummaryItem);
  const kpiSummaryItems = model.summary.filter((item) => !isFilterSummaryItem(item));

  for (const item of filterSummaryItems) {
    const filterLines = wrapText(
      item.value.trim() || "Sin filtros",
      "F1",
      8.2,
      contentWidth - 18,
      Number.POSITIVE_INFINITY,
    );
    const filterLineLeading = 10.5;
    const boxHeight = Math.max(30, 18 + filterLines.length * filterLineLeading + 4);
    if (y - boxHeight < bottomLimitY) {
      y = startContinuationPage();
    }
    const boxBottomY = y - boxHeight;

    page.beginArtifact();
    page.fillRect(marginX, boxBottomY, contentWidth, boxHeight, CARD_BG);
    page.strokeRect(marginX, boxBottomY, contentWidth, boxHeight, BORDER, 0.65);
    page.fillRect(marginX, boxBottomY, 2.5, boxHeight, BRAND);
    page.text(
      truncateToWidth(item.label.toUpperCase(), "F2", 6.5, contentWidth - 18),
      marginX + 9,
      y - 11.5,
      "F2",
      6.5,
      TEXT_MUTED,
    );
    page.endArtifact();

    const filterRuns: TextRun[] = filterLines.map((fLine, idx) => ({
      text: fLine,
      font: "F1",
      size: 8.2,
      color: TEXT_DARK,
      x: marginX + 9,
      y: y - 22.5 - idx * filterLineLeading,
    }));
    emitTaggedText("P", docNode, filterRuns);
    y -= boxHeight + 10;
  }

  if (kpiSummaryItems.length > 0) {
    const cardsPerRow = Math.min(4, Math.max(1, kpiSummaryItems.length));
    const cardGap = 8;
    const cardWidth = (contentWidth - cardGap * (cardsPerRow - 1)) / cardsPerRow;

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

      if (y - cardHeight < bottomLimitY) {
        y = startContinuationPage();
      }

      page.beginArtifact();
      cardLayouts.forEach((layout, colIdx) => {
        const cx = marginX + colIdx * (cardWidth + cardGap);
        const cy = y - cardHeight;
        page.fillRect(cx, cy, cardWidth, cardHeight, CARD_BG);
        page.strokeRect(cx, cy, cardWidth, cardHeight, BORDER, 0.65);
        page.fillRect(cx, cy, 2.5, cardHeight, BRAND);
        page.text(
          truncateToWidth(layout.item.label.toUpperCase(), "F2", 6.6, cardWidth - 16),
          cx + 9,
          y - 13,
          "F2",
          6.6,
          TEXT_MUTED,
        );
        let valueY = layout.lines.length > 1 ? y - 27 : y - 30;
        for (const vLine of layout.lines) {
          page.text(vLine, cx + 9, valueY, "F2", layout.fontSize, NAVY);
          valueY -= 10.5;
        }
      });
      page.endArtifact();
      y -= cardHeight + 12;
    }
  }

  // --- Sections & Tagged Tables ---
  const cellPadX = 6;
  const cellPadY = 5;
  const headerHeight = 22;
  const detailLabelFont: PdfFontId = "F2";
  const detailLabelSize = 7.4;
  const detailPrimaryFont: PdfFontId = "F2";
  const detailPrimarySize = 8.1;
  const detailPrimaryLeading = 10.4;
  const detailSecondaryFont: PdfFontId = "F1";
  const detailSecondarySize = 7.6;
  const detailSecondaryLeading = 9.4;
  const detailPadTop = 2;
  const detailPadBottom = 6.5;
  const detailIndentX = 4;

  const drawTableHeaderVisual = (
    mainCols: readonly string[],
    colWidths: readonly number[],
    numericCols: readonly boolean[],
    topY: number,
    headRowNode: StructNode | null,
    padX: number,
    headerFontSize: number,
  ): number => {
    const bottomY = topY - headerHeight;
    page.beginArtifact();
    page.fillRect(marginX, bottomY, contentWidth, headerHeight, TABLE_HEADER_BG);
    if (!headRowNode) {
      let cx = marginX;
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

    let cx = marginX;
    mainCols.forEach((col, idx) => {
      const w = colWidths[idx] ?? 80;
      const label = truncateToWidth(col, "F2", headerFontSize, w - padX * 2);
      const align = numericCols[idx] ? "right" : "left";
      const thNode = createStructNode("TH", headRowNode);
      emitTaggedText("TH", thNode, [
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
  };

  for (const section of model.sections) {
    if (section.columns.length === 0) {
      if (y - 34 < bottomLimitY) {
        y = startContinuationPage();
      }
      emitTaggedText("H2", docNode, [
        {
          text: truncateToWidth(section.heading, "F2", 10.5, contentWidth - 100),
          font: "F2",
          size: 10.5,
          color: NAVY,
          x: marginX,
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
    const sectionPadX = isCompactSection ? 3.2 : cellPadX;
    const sectionHeaderSize = isCompactSection ? 6.5 : 7.6;
    const sectionPrimarySize = isCompactSection ? 6.7 : 7.5;
    const sectionSecondarySize = isCompactSection ? 6.0 : 6.7;

    const colWidths = computeColumnWidths(mainSection, contentWidth);
    const numericCols = mainSection.columns.map((h, idx) =>
      isNumericColumn(h, mainSection.rows, idx),
    );
    const detailAvailWidth = contentWidth - sectionPadX * 2 - detailIndentX;
    const preparedRows = section.rows.map((rawRow, rowIdx) => {
      const mainRow = mainSection.rows[rowIdx] ?? [];
      const isTotalsRow = /^TOTALES\b/i.test((mainRow[0] ?? "").trim());
      const preparedCells = mainSection.columns.map((colHeader, colIdx) => {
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
            primaryLines: [] as string[],
            primaryFont: "F1" as PdfFontId,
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
      const detailEntries = detailIndices.map((dIdx, entryIdx) => {
        const label = `${section.columns[dIdx] ?? ""}: `;
        const rawVal = (rawRow[dIdx] ?? "").replace(/[\r\n\t]+/g, " ").trim() || "—";
        const isPrimaryDetail = entryIdx === 0;
        const valueFont = isPrimaryDetail ? detailPrimaryFont : detailSecondaryFont;
        const valueSize = isPrimaryDetail ? detailPrimarySize : detailSecondarySize;
        const valueColor = isPrimaryDetail ? NAVY : TEXT_DARK;
        const leading = isPrimaryDetail ? detailPrimaryLeading : detailSecondaryLeading;
        const labelWidth = measureTextWidth(label, detailLabelFont, detailLabelSize) + 4.5;
        const lines = wrapText(
          rawVal,
          valueFont,
          valueSize,
          detailAvailWidth,
          Number.POSITIVE_INFINITY,
          labelWidth,
        );
        return {
          label,
          labelWidth,
          lines,
          valueFont,
          valueSize,
          valueColor,
          leading,
        };
      });
      const hasDetailBand = detailEntries.length > 0;
      const mainBandHeight = Math.max(
        hasDetailBand ? 18 : 20,
        cellPadY * 2 + maxVisualHeight - 1.5 - (hasDetailBand ? 2 : 0),
      );
      const detailContentHeight = detailEntries.reduce(
        (sum, entry) => sum + entry.lines.length * entry.leading,
        0,
      );
      const detailBandHeight = hasDetailBand
        ? detailPadTop + detailPadBottom + detailContentHeight - 1.5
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

    const firstItemHeight = preparedRows[0]?.totalRowHeight ?? 26;
    const neededSectionIntroHeight =
      20 + headerHeight + Math.min(firstItemHeight, continuationTopY - bottomLimitY - 44);
    if (y < continuationTopY && y - neededSectionIntroHeight < bottomLimitY) {
      y = startContinuationPage();
    } else if (y - 64 < bottomLimitY) {
      y = startContinuationPage();
    }

    // Section heading + row badge
    emitTaggedText("H2", docNode, [
      {
        text: truncateToWidth(section.heading, "F2", 10.5, contentWidth - 100),
        font: "F2",
        size: 10.5,
        color: NAVY,
        x: marginX,
        y: y - 10,
      },
    ]);
    page.beginArtifact();
    const dataRowCount = section.rows.filter(
      (row) => !/^TOTALES\b/i.test((row[0] ?? "").trim()),
    ).length;
    const countLabel = `${dataRowCount} ${dataRowCount === 1 ? "registro" : "registros"}`;
    const badgeW = Math.max(58, measureTextWidth(countLabel, "F2", 7.2) + 14);
    const badgeX = marginX + contentWidth - badgeW;
    page.fillRect(badgeX, y - 14, badgeW, 15, BRAND_SOFT);
    page.text(countLabel, badgeX, y - 9.2, "F2", 7.2, BRAND, "center", badgeW);
    page.endArtifact();
    y -= 20;

    const tableNode = createStructNode("Table", docNode);
    const theadNode = createStructNode("THead", tableNode);
    const headTrNode = createStructNode("TR", theadNode);
    y = drawTableHeaderVisual(
      mainSection.columns,
      colWidths,
      numericCols,
      y,
      headTrNode,
      sectionPadX,
      sectionHeaderSize,
    );
    const tbodyNode = createStructNode("TBody", tableNode);

    if (preparedRows.length === 0) {
      const emptyH = 26;
      if (y - emptyH < bottomLimitY) {
        y = startContinuationPage();
        y = drawTableHeaderVisual(
          mainSection.columns,
          colWidths,
          numericCols,
          y,
          null,
          sectionPadX,
          sectionHeaderSize,
        );
      }
      page.beginArtifact();
      page.fillRect(marginX, y - emptyH, contentWidth, emptyH, ZEBRA_BG);
      page.strokeRect(marginX, y - emptyH, contentWidth, emptyH, BORDER, 0.6);
      page.endArtifact();

      const emptyTr = createStructNode("TR", tbodyNode);
      const emptyTd = createStructNode("TD", emptyTr, { colSpan: mainSection.columns.length });
      const msg = "Sin registros disponibles para mostrar.";
      emitTaggedText("TD", emptyTd, [
        {
          text: msg,
          font: "F3",
          size: 8.5,
          color: TEXT_MUTED,
          x: alignedX(marginX, msg, "F3", 8.5, "center", contentWidth),
          y: y - 16,
        },
      ]);
      y -= emptyH + 14;
      continue;
    }

    for (const preparedRow of preparedRows) {
      const {
        rowIdx,
        isTotalsRow,
        preparedCells,
        detailEntries,
        hasDetailBand,
        mainBandHeight,
        totalRowHeight,
      } = preparedRow;

      if (y - totalRowHeight < bottomLimitY) {
        y = startContinuationPage();
        y = drawTableHeaderVisual(
          mainSection.columns,
          colWidths,
          numericCols,
          y,
          null,
          sectionPadX,
          sectionHeaderSize,
        );
      }

      const rowBottomY = y - totalRowHeight;
      const mainBandBottomY = y - mainBandHeight;

      // Draw all backgrounds and grid lines as Artifact before tagged cell text
      page.beginArtifact();
      if (isTotalsRow) {
        page.fillRect(marginX, rowBottomY, contentWidth, totalRowHeight, TABLE_HEADER_BG);
        let bgX = marginX;
        mainSection.columns.forEach((colHeader, colIdx) => {
          const bw = colWidths[colIdx] ?? 80;
          if (/^en\s+plazo$/i.test(colHeader.trim())) {
            page.fillRect(bgX, rowBottomY, bw, totalRowHeight, [0.09, 0.4, 0.2]);
          } else if (/^(?:f\.|fuera).*plazo$/i.test(colHeader.trim())) {
            page.fillRect(bgX, rowBottomY, bw, totalRowHeight, [0.75, 0.07, 0.24]);
          }
          bgX += bw;
        });
      } else if (rowIdx % 2 === 1) {
        page.fillRect(marginX, rowBottomY, contentWidth, totalRowHeight, ZEBRA_BG);
      } else {
        page.fillRect(marginX, rowBottomY, contentWidth, totalRowHeight, WHITE);
      }
      if (!isTotalsRow) {
        const gridBottomY = hasDetailBand ? mainBandBottomY + 2 : mainBandBottomY;
        let gridX = marginX;
        mainSection.columns.forEach((_colHeader, colIdx) => {
          if (colIdx > 0) {
            page.line(gridX, gridBottomY, gridX, y, [0.91, 0.93, 0.96], 0.4);
          }
          gridX += colWidths[colIdx] ?? 80;
        });
      }
      page.line(marginX, rowBottomY, marginX, y, BORDER, 0.5);
      page.line(marginX + contentWidth, rowBottomY, marginX + contentWidth, y, BORDER, 0.5);
      if (hasDetailBand && !isTotalsRow) {
        page.fillRect(marginX, rowBottomY + 0.9, 2.4, totalRowHeight - 1.8, BRAND);
      }
      page.line(
        marginX,
        rowBottomY,
        marginX + contentWidth,
        rowBottomY,
        hasDetailBand && !isTotalsRow ? ROW_SEPARATOR : BORDER,
        hasDetailBand && !isTotalsRow ? 0.9 : 0.5,
      );
      page.endArtifact();

      // Emit one /TD with one BT...ET block per cell in strict left-to-right order
      const trNode = createStructNode("TR", tbodyNode);
      let cx = marginX;
      mainSection.columns.forEach((_colHeader, colIdx) => {
        const colW = colWidths[colIdx] ?? 80;
        const cell = preparedCells[colIdx]!;
        const align = numericCols[colIdx] ? "right" : "left";
        const cellRuns: TextRun[] = [];
        let lineY = y - cellPadY - 6.8;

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

        const tdNode = createStructNode("TD", trNode);
        emitTaggedText("TD", tdNode, cellRuns);
        cx += colW;
      });

      if (hasDetailBand) {
        const detailTr = createStructNode("TR", tbodyNode);
        const detailTd = createStructNode("TD", detailTr, {
          colSpan: mainSection.columns.length,
        });
        const detailX = marginX + sectionPadX + detailIndentX;
        let dy = mainBandBottomY - detailPadTop - 6.8;
        const detailRuns: TextRun[] = [];
        for (const entry of detailEntries) {
          entry.lines.forEach((dLine, lineIdx) => {
            if (lineIdx === 0) {
              detailRuns.push({
                text: entry.label,
                font: detailLabelFont,
                size: detailLabelSize,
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
        emitTaggedText("TD", detailTd, detailRuns);
      }

      y = rowBottomY;
    }

    y -= 16;
  }

  // --- Footers on all pages (Artifact) ---
  const totalPages = pages.length;
  const footerLeft =
    model.footerNote ??
    (model.generatedAt
      ? `LobbyControl  ·  Reporte generado el ${formatFooterIsoDate(model.generatedAt)}`
      : "LobbyControl  ·  Documento generado localmente");

  pages.forEach((p, idx) => {
    p.beginArtifact();
    p.line(marginX, 44, marginX + contentWidth, 44, BORDER, 0.7);
    p.text(
      truncateToWidth(footerLeft, "F1", 7.5, contentWidth - 95),
      marginX,
      31,
      "F1",
      7.5,
      TEXT_MUTED,
    );
    p.text(
      `Página ${idx + 1} de ${totalPages}`,
      marginX,
      31,
      "F2",
      7.5,
      NAVY,
      "right",
      contentWidth,
    );
    p.endArtifact();
  });

  // --- Serialize Tagged PDF 1.4 ---
  const fixedObjectCount = 5;
  const pageObjIds: number[] = [];
  const contentObjIds: number[] = [];
  let cursorId = fixedObjectCount + 1;
  for (let i = 0; i < pages.length; i += 1) {
    pageObjIds.push(cursorId++);
    contentObjIds.push(cursorId++);
  }

  const structTreeRootObjId = cursorId++;
  const parentTreeObjId = cursorId++;
  const structObjIdForIndex = (idx: number): number => cursorId + idx;
  cursorId += structNodes.length;

  // Assign page Mcid -> StructElem objectId mapping for ParentTree
  const pageParentMaps = pages.map(() => new Map<number, number>());
  for (const node of structNodes) {
    if (node.pageIndex !== undefined && node.mcid !== undefined) {
      pageParentMaps[node.pageIndex]?.set(node.mcid, structObjIdForIndex(node.id));
    }
  }

  const objects: string[] = [];
  // 1: Catalog
  objects.push(
    `1 0 obj\n<< /Type /Catalog /Pages 2 0 R /MarkInfo << /Marked true >> /StructTreeRoot ${structTreeRootObjId} 0 R >>\nendobj`,
  );
  // 2: Pages
  objects.push(
    `2 0 obj\n<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageObjIds.length} >>\nendobj`,
  );
  // 3..5: Fonts
  objects.push(
    `3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj`,
  );
  objects.push(
    `4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj`,
  );
  objects.push(
    `5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>\nendobj`,
  );

  // Pages & Content Streams
  for (let i = 0; i < pages.length; i += 1) {
    const pObjId = pageObjIds[i]!;
    const cObjId = contentObjIds[i]!;
    const stream = pages[i]!.ops.join("\n");
    objects.push(
      `${pObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /StructParents ${i} /Tabs /S /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${cObjId} 0 R >>\nendobj`,
    );
    const streamByteLength = Buffer.byteLength(stream, "latin1");
    objects.push(
      `${cObjId} 0 obj\n<< /Length ${streamByteLength} >>\nstream\n${stream}\nendstream\nendobj`,
    );
  }

  // StructTreeRoot
  const docObjId = structObjIdForIndex(docNode.id);
  objects.push(
    `${structTreeRootObjId} 0 obj\n<< /Type /StructTreeRoot /K [${docObjId} 0 R] /ParentTree ${parentTreeObjId} 0 R /ParentTreeNextKey ${pages.length} >>\nendobj`,
  );

  // ParentTree
  const numsEntries = pageParentMaps.map((mcidMap, pageIdx) => {
    const maxMcid = mcidMap.size > 0 ? Math.max(...mcidMap.keys()) : -1;
    const refs: string[] = [];
    for (let m = 0; m <= maxMcid; m += 1) {
      const ownerId = mcidMap.get(m);
      refs.push(ownerId !== undefined ? `${ownerId} 0 R` : "null");
    }
    return `${pageIdx} [${refs.join(" ")}]`;
  });
  objects.push(`${parentTreeObjId} 0 obj\n<< /Nums [${numsEntries.join(" ")}] >>\nendobj`);

  // StructElem nodes in ascending ID order
  for (const node of structNodes) {
    const objId = structObjIdForIndex(node.id);
    const parentObjId =
      node.parentId === structTreeRootPlaceholderId
        ? structTreeRootObjId
        : structObjIdForIndex(node.parentId);
    const parts: string[] = [`/Type /StructElem`, `/S /${node.tag}`, `/P ${parentObjId} 0 R`];
    if (node.colSpan && node.colSpan > 1) {
      parts.push(`/A << /O /Table /ColSpan ${node.colSpan} >>`);
    }
    if (node.pageIndex !== undefined && node.mcid !== undefined) {
      parts.push(`/Pg ${pageObjIds[node.pageIndex]!} 0 R`);
      parts.push(`/K ${node.mcid}`);
    } else if (node.childrenIds.length > 0) {
      parts.push(
        `/K [${node.childrenIds.map((cid) => `${structObjIdForIndex(cid)} 0 R`).join(" ")}]`,
      );
    }
    objects.push(`${objId} 0 obj\n<< ${parts.join(" ")} >>\nendobj`);
  }

  let pdfBody = "%PDF-1.4\n";
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdfBody, "latin1"));
    pdfBody += `${obj}\n`;
  }

  const xrefOffset = Buffer.byteLength(pdfBody, "latin1");
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i += 1) {
    xref += `${String(offsets[i]!).padStart(10, "0")} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdfBody + xref + trailer, "latin1");
}

function MARGIN_TEXT_X(marginX: number): number {
  return marginX + 35;
}
