import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { renderStructuredPdfBuffer } from "./pdf-template.js";

/** Valores primitivos admitidos al serializar celdas en hojas de cálculo OOXML. */
export type ExcelCellInput = string | number | boolean | null;

/** Par etiqueta/valor incluido en la cabecera de resumen de un PDF estructurado. */
export interface PdfSummaryItemInput {
  readonly label: string;
  readonly value: string;
}

/** Sección tabular de un documento PDF con encabezado, columnas y filas de texto. */
export interface PdfSectionInput {
  readonly heading: string;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

/** Modelo de entrada utilizado para renderizar reportes PDF tabulares. */
export interface PdfDocumentModelInput {
  readonly title: string;
  readonly subtitle: string | null;
  readonly reportCode: string | null;
  readonly generatedAt: string | null;
  readonly summary: readonly PdfSummaryItemInput[];
  readonly sections: readonly PdfSectionInput[];
  readonly footerNote: string | null;
}

/**
 * Antepone apóstrofe a cadenas iniciadas con operadores de hoja de cálculo para neutralizar inyección de fórmulas.
 *
 * @param value - Valor de celda previo a serialización XML.
 * @returns Valor seguro que Excel interpreta siempre como texto literal.
 */
export function neutralizeSpreadsheetFormula(value: ExcelCellInput): ExcelCellInput {
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(value)) {
    return `'${value}`;
  }
  return value;
}

// Descarta bytes de control no válidos en XML 1.0 para evitar errores de apertura en Excel.
function stripXmlControlChars(value: string): string {
  let out = "";
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code === 0x09 || code === 0x0a || code === 0x0d || code >= 0x20) {
      out += value[i] ?? "";
    }
  }
  return out;
}

function escapeXml(value: string): string {
  return stripXmlControlChars(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function columnLetters(indexZeroBased: number): string {
  let n = indexZeroBased + 1;
  let letters = "";
  while (n > 0) {
    const remainder = (n - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

interface ZipEntry {
  readonly name: string;
  readonly data: Buffer;
}

// Empaqueta archivos XML en contenedor ZIP estándar (Store/Deflate + CRC32) sin dependencias externas.
function buildZipArchive(entries: readonly ZipEntry[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = Buffer.from(entry.name, "utf8");
    const uncompressed = entry.data;
    const compressed = zlib.deflateRawSync(uncompressed);
    const crc = zlib.crc32(uncompressed) >>> 0;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6);
    localHeader.writeUInt16LE(8, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0x21, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(uncompressed.length, 22);
    localHeader.writeUInt16LE(nameBytes.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBytes, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x21, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(uncompressed.length, 24);
    centralHeader.writeUInt16LE(nameBytes.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBytes);
    offset += localHeader.length + nameBytes.length + compressed.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(entries.length, 8);
  endRecord.writeUInt16LE(entries.length, 10);
  endRecord.writeUInt32LE(centralDirectory.length, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDirectory, endRecord]);
}

function writeFileAtomically(targetPath: string, content: Buffer): void {
  const dir = path.dirname(targetPath);
  fs.mkdirSync(dir, { recursive: true });
  const tempPath = `${targetPath}.${process.pid}.${Date.now()}.${crypto.randomBytes(6).toString("hex")}.tmp`;
  try {
    fs.writeFileSync(tempPath, content);
    fs.renameSync(tempPath, targetPath);
  } catch (error) {
    try {
      fs.rmSync(tempPath, { force: true });
    } catch {
      // Ignora errores secundarios al limpiar el archivo temporal.
    }
    throw error;
  }
}

function buildWorksheetXml(rows: readonly Record<string, ExcelCellInput>[]): string {
  const columns: string[] = [];
  const seenColumns = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!seenColumns.has(key)) {
        seenColumns.add(key);
        columns.push(key);
      }
    }
  }

  const xmlRows: string[] = [];
  if (columns.length > 0) {
    const headerCells = columns
      .map((col, colIndex) => {
        const ref = `${columnLetters(colIndex)}1`;
        const sanitized = String(neutralizeSpreadsheetFormula(col) ?? "");
        return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(sanitized)}</t></is></c>`;
      })
      .join("");
    xmlRows.push(`<row r="1">${headerCells}</row>`);

    rows.forEach((row, rowIndex) => {
      const excelRowNumber = rowIndex + 2;
      const cells = columns
        .map((col, colIndex) => {
          const ref = `${columnLetters(colIndex)}${excelRowNumber}`;
          const rawValue = neutralizeSpreadsheetFormula(row[col] ?? null);
          if (rawValue === null || rawValue === undefined) {
            return `<c r="${ref}" t="inlineStr"><is><t></t></is></c>`;
          }
          if (typeof rawValue === "number" && Number.isFinite(rawValue)) {
            return `<c r="${ref}" t="n"><v>${rawValue}</v></c>`;
          }
          if (typeof rawValue === "boolean") {
            return `<c r="${ref}" t="b"><v>${rawValue ? 1 : 0}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(String(rawValue))}</t></is></c>`;
        })
        .join("");
      xmlRows.push(`<row r="${excelRowNumber}">${cells}</row>`);
    });
  }

  const colWidthsXml =
    columns.length > 0
      ? `<cols>${columns
          .map((col, idx) => {
            let maxLen = col.length;
            for (const row of rows) {
              const len = String(row[col] ?? "").length;
              if (len > maxLen) maxLen = len;
            }
            const width = Math.min(Math.max(maxLen + 3, 10), 65);
            return `<col min="${idx + 1}" max="${idx + 1}" width="${width}" customWidth="1"/>`;
          })
          .join("")}</cols>`
      : "";

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  ${colWidthsXml}
  <sheetData>${xmlRows.join("")}</sheetData>
</worksheet>`;
}

/**
 * Genera y escribe atómicamente un libro `.xlsx` con múltiples hojas a partir de arreglos homogéneos de filas.
 *
 * @param targetPath - Ruta de destino del archivo `.xlsx`.
 * @param sheets - Mapa nombre-de-hoja a filas clave/valor.
 */
export function generateMultiSheetExcelWorkbookFile(
  targetPath: string,
  sheets: Readonly<Record<string, readonly Record<string, ExcelCellInput>[]>>,
): void {
  const entries = Object.entries(sheets);
  const sheetEntries: Array<[string, readonly Record<string, ExcelCellInput>[]]> =
    entries.length > 0 ? entries : [["Reporte Lobby", []]];

  const worksheetOverrides = sheetEntries
    .map(
      (_entry, idx) =>
        `  <Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join("\n");

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
${worksheetOverrides}
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const usedSheetNames = new Set<string>();
  const workbookSheetsXml = sheetEntries
    .map(([name], idx) => {
      // Sanea caracteres reservados, evita apóstrofes en extremos y garantiza unicidad dentro de 31 caracteres OOXML.
      const cleanBase =
        name
          .replace(/[\\/?*[\]:]/g, " ")
          .trim()
          .replace(/^'+|'+$/g, "")
          .trim() || `Hoja${idx + 1}`;
      let safeName = cleanBase.slice(0, 31).replace(/'+$/g, "").trim() || `Hoja${idx + 1}`;
      if (usedSheetNames.has(safeName.toLowerCase())) {
        let counter = 2;
        while (counter <= sheetEntries.length + 1) {
          const suffix = ` (${counter})`;
          const head = cleanBase
            .slice(0, Math.max(1, 31 - suffix.length))
            .replace(/'+$/g, "")
            .trimEnd();
          const candidate = `${head || "Hoja"}${suffix}`;
          if (!usedSheetNames.has(candidate.toLowerCase())) {
            safeName = candidate;
            break;
          }
          counter += 1;
        }
      }
      usedSheetNames.add(safeName.toLowerCase());
      return `    <sheet name="${escapeXml(safeName)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`;
    })
    .join("\n");

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
${workbookSheetsXml}
  </sheets>
</workbook>`;

  const worksheetRelsXml = sheetEntries
    .map(
      (_entry, idx) =>
        `  <Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`,
    )
    .join("\n");

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${worksheetRelsXml}
  <Relationship Id="rId${sheetEntries.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>
  <fills count="1"><fill><patternFill patternType="none"/></fill></fills>
  <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs>
</styleSheet>`;

  const zipFiles: ZipEntry[] = [
    { name: "[Content_Types].xml", data: Buffer.from(contentTypesXml, "utf8") },
    { name: "_rels/.rels", data: Buffer.from(rootRelsXml, "utf8") },
    { name: "xl/workbook.xml", data: Buffer.from(workbookXml, "utf8") },
    { name: "xl/_rels/workbook.xml.rels", data: Buffer.from(workbookRelsXml, "utf8") },
    { name: "xl/styles.xml", data: Buffer.from(stylesXml, "utf8") },
  ];

  sheetEntries.forEach(([_name, sheetRows], idx) => {
    const sheetXml = buildWorksheetXml(sheetRows);
    zipFiles.push({
      name: `xl/worksheets/sheet${idx + 1}.xml`,
      data: Buffer.from(sheetXml, "utf8"),
    });
  });

  const zipBuffer = buildZipArchive(zipFiles);
  writeFileAtomically(targetPath, zipBuffer);
}

/**
 * Genera un libro `.xlsx` de una sola hoja delegando en el constructor multi-hoja.
 *
 * @param targetPath - Ruta final del archivo en disco.
 * @param sheetName - Nombre deseado para la pestaña (sanitizado a máximo 31 caracteres).
 * @param rows - Filas tabulares a escribir.
 */
export function generateExcelWorkbookFile(
  targetPath: string,
  sheetName: string,
  rows: readonly Record<string, ExcelCellInput>[],
): void {
  const safeSheetName =
    sheetName
      .replace(/[\\/?*[\]:]/g, " ")
      .trim()
      .slice(0, 31) || "Reporte Lobby";
  generateMultiSheetExcelWorkbookFile(targetPath, { [safeSheetName]: rows });
}

/**
 * Renderiza un modelo estructurado en PDF y lo persiste atómicamente en `targetPath`.
 *
 * @param targetPath - Ruta destino del archivo `.pdf`.
 * @param model - Definición completa del documento PDF tabular.
 */
export function generateStructuredPdfFile(targetPath: string, model: PdfDocumentModelInput): void {
  const buffer = renderStructuredPdfBuffer(model);
  writeFileAtomically(targetPath, buffer);
}
