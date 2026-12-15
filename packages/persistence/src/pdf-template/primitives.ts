export type PdfFontId = "F1" | "F2" | "F3";
export type RgbColor = readonly [number, number, number];

export const NAVY: RgbColor = [0.06, 0.09, 0.16];
export const TABLE_HEADER_BG: RgbColor = [0.12, 0.16, 0.24];
export const BRAND: RgbColor = [0.31, 0.27, 0.9];
export const BRAND_SOFT: RgbColor = [0.94, 0.95, 0.99];
export const TEXT_DARK: RgbColor = [0.12, 0.16, 0.23];
export const TEXT_MUTED: RgbColor = [0.39, 0.45, 0.55];
export const TEXT_LABEL: RgbColor = [0.28, 0.34, 0.44];
export const BORDER: RgbColor = [0.85, 0.89, 0.93];
export const ROW_SEPARATOR: RgbColor = [0.73, 0.79, 0.87];
export const CARD_BG: RgbColor = [0.97, 0.98, 0.99];
export const ZEBRA_BG: RgbColor = [0.955, 0.967, 0.985];
export const WHITE: RgbColor = [1, 1, 1];
export const SUCCESS_TEXT: RgbColor = [0.06, 0.46, 0.31];
export const DANGER_TEXT: RgbColor = [0.73, 0.11, 0.11];
export const WARN_TEXT: RgbColor = [0.68, 0.35, 0.04];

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

export interface TextRun {
  readonly text: string;
  readonly font: PdfFontId;
  readonly size: number;
  readonly color: RgbColor;
  readonly x: number;
  readonly y: number;
}

export interface StructNode {
  readonly id: number;
  readonly tag: string;
  readonly parentId: number;
  readonly childrenIds: number[];
  readonly colSpan?: number | undefined;
  readonly pageIndex?: number | undefined;
  readonly mcid?: number | undefined;
}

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

export function escapePdfText(text: string): string {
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

export function measureTextWidth(text: string, font: PdfFontId, size: number): number {
  const bold = font === "F2";
  let sum = 0;
  for (const ch of text) {
    sum += charWidthThousandths(ch, bold);
  }
  return (sum / 1000) * size;
}

export function truncateToWidth(
  text: string,
  font: PdfFontId,
  size: number,
  maxWidth: number,
): string {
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

export function wrapText(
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

export function fmt(n: number): string {
  return n.toFixed(2).replace(/\.00$/, "");
}

export function rgbFill(color: RgbColor): string {
  return `${color[0].toFixed(3)} ${color[1].toFixed(3)} ${color[2].toFixed(3)} rg`;
}

export function rgbStroke(color: RgbColor): string {
  return `${color[0].toFixed(3)} ${color[1].toFixed(3)} ${color[2].toFixed(3)} RG`;
}

export function formatFooterIsoDate(rawDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(rawDate.trim());
  if (match) {
    return `${match[3]}-${match[2]}-${match[1]}`;
  }
  return rawDate.trim();
}

export function alignedX(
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
