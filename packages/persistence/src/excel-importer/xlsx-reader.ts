import fs from "node:fs";
import zlib from "node:zlib";
import { PersistenceError } from "../types.js";
import {
  MAX_EXCEL_IMPORT_BYTES,
  MAX_UNCOMPRESSED_ENTRY_BYTES,
  REQUIRED_EXCEL_COLUMNS,
  type ParsedExcelCellValue,
  type ParsedExcelSheet,
  type ParsedExcelWorkbook,
} from "./types.js";

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-fA-F]+);/g, (_match, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_match, dec: string) => String.fromCodePoint(Number.parseInt(dec, 10)))
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&amp;", "&");
}

function columnLettersToIndex(cellRef: string): number {
  const match = /^([A-Za-z]+)/.exec(cellRef);
  if (!match?.[1]) return -1;
  const letters = match[1].toUpperCase();
  let index = 0;
  for (let i = 0; i < letters.length; i += 1) {
    index = index * 26 + (letters.charCodeAt(i) - 64);
  }
  return index - 1;
}

// Extrae entradas XML/RELS del contenedor ZIP aplicando topes contra zip-bomb y validando firmas estructurales.
function extractZipEntries(buffer: Buffer): Map<string, string> {
  if (buffer.length < 22 || buffer.readUInt32LE(0) !== 0x04034b50) {
    throw new PersistenceError(
      "IMPORT_INVALID",
      "El archivo proporcionado no es un libro de Excel (.xlsx) válido.",
    );
  }

  let eocdOffset = -1;
  const minSearchOffset = Math.max(0, buffer.length - 65_557);
  for (let offset = buffer.length - 22; offset >= minSearchOffset; offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      eocdOffset = offset;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new PersistenceError(
      "IMPORT_INVALID",
      "El contenedor del archivo Excel está incompleto o corrupto.",
    );
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);
  const entries = new Map<string, string>();
  let cursor = centralDirOffset;
  let totalUncompressedBytes = 0;

  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new PersistenceError(
        "IMPORT_INVALID",
        "Directorio central ZIP inválido en el libro Excel.",
      );
    }
    const compressionMethod = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = buffer.readUInt32LE(cursor + 42);
    const entryName = buffer
      .subarray(cursor + 46, cursor + 46 + nameLen)
      .toString("utf8")
      .replaceAll("\\", "/");
    cursor += 46 + nameLen + extraLen + commentLen;

    if (!entryName.endsWith(".xml") && !entryName.endsWith(".rels")) {
      continue;
    }
    if (
      uncompressedSize > MAX_UNCOMPRESSED_ENTRY_BYTES ||
      totalUncompressedBytes + uncompressedSize > MAX_EXCEL_IMPORT_BYTES * 2
    ) {
      throw new PersistenceError(
        "IMPORT_INVALID",
        "El libro Excel excede el límite de descompresión permitido.",
      );
    }
    if (
      localHeaderOffset + 30 > buffer.length ||
      buffer.readUInt32LE(localHeaderOffset) !== 0x04034b50
    ) {
      throw new PersistenceError(
        "IMPORT_INVALID",
        "Cabecera local ZIP inválida en el libro Excel.",
      );
    }
    const localNameLen = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buffer.length) {
      throw new PersistenceError("IMPORT_INVALID", "Datos truncados dentro del contenedor Excel.");
    }
    const compressedSlice = buffer.subarray(dataStart, dataEnd);
    let contentBuffer: Buffer;
    const remainingBudget = MAX_EXCEL_IMPORT_BYTES * 2 - totalUncompressedBytes;
    if (remainingBudget <= 0) {
      throw new PersistenceError(
        "IMPORT_INVALID",
        "El libro Excel excede el límite de descompresión permitido.",
      );
    }
    if (compressionMethod === 0) {
      contentBuffer = compressedSlice;
    } else if (compressionMethod === 8) {
      try {
        contentBuffer = zlib.inflateRawSync(compressedSlice, {
          maxOutputLength: Math.min(MAX_UNCOMPRESSED_ENTRY_BYTES, remainingBudget),
        });
      } catch {
        throw new PersistenceError(
          "IMPORT_INVALID",
          "No fue posible descomprimir el contenido interno del archivo Excel (.xlsx).",
        );
      }
    } else {
      throw new PersistenceError(
        "IMPORT_INVALID",
        "Método de compresión ZIP no soportado en el libro Excel.",
      );
    }
    if (
      contentBuffer.length > MAX_UNCOMPRESSED_ENTRY_BYTES ||
      totalUncompressedBytes + contentBuffer.length > MAX_EXCEL_IMPORT_BYTES * 2
    ) {
      throw new PersistenceError(
        "IMPORT_INVALID",
        "El libro Excel excede el límite de descompresión permitido.",
      );
    }
    totalUncompressedBytes += contentBuffer.length;
    entries.set(entryName.replace(/^\/+/, ""), contentBuffer.toString("utf8"));
  }

  return entries;
}

function parseSharedStrings(xml: string | undefined): readonly string[] {
  if (!xml) return [];
  const shared: string[] = [];
  const siRegex = /<(?:\w+:)?si\b[^>]*>([\s\S]*?)<\/(?:\w+:)?si>/g;
  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRegex.exec(xml)) !== null) {
    // Retira anotaciones fonéticas <rPh> antes de concatenar los nodos visibles <t>.
    const inner = (siMatch[1] ?? "").replace(/<(?:\w+:)?rPh\b[^>]*>[\s\S]*?<\/(?:\w+:)?rPh>/g, "");
    const tRegex = /<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g;
    let tMatch: RegExpExecArray | null;
    let text = "";
    while ((tMatch = tRegex.exec(inner)) !== null) {
      text += decodeXmlEntities(tMatch[1] ?? "");
    }
    shared.push(text);
  }
  return shared;
}

function parseXmlAttributes(tagHeader: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([A-Za-z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(tagHeader)) !== null) {
    const key = match[1];
    if (key) {
      attrs[key] = decodeXmlEntities(match[2] ?? match[3] ?? "");
    }
  }
  return attrs;
}

function parseWorksheetXml(
  sheetName: string,
  xml: string,
  sharedStrings: readonly string[],
): ParsedExcelSheet {
  const rawRows: ParsedExcelCellValue[][] = [];
  const rowRegex = /<(?:\w+:)?row\b[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowRegex.exec(xml)) !== null) {
    const rowInner = rowMatch[1] ?? "";
    const rowCells: ParsedExcelCellValue[] = [];
    const cellRegex = /<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g;
    let cellMatch: RegExpExecArray | null;
    let fallbackColIndex = 0;

    while ((cellMatch = cellRegex.exec(rowInner)) !== null) {
      const attrs = parseXmlAttributes(cellMatch[1] ?? "");
      const cellBody = cellMatch[2] ?? "";
      const refIndex = attrs["r"] ? columnLettersToIndex(attrs["r"]) : -1;
      const colIndex = refIndex >= 0 ? refIndex : fallbackColIndex;
      fallbackColIndex = colIndex + 1;

      const cellType = attrs["t"] ?? "";
      let value: ParsedExcelCellValue = null;

      if (cellType === "inlineStr") {
        const cleanedBody = cellBody.replace(/<(?:\w+:)?rPh\b[^>]*>[\s\S]*?<\/(?:\w+:)?rPh>/g, "");
        const tRegex = /<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g;
        let tMatch: RegExpExecArray | null;
        let text = "";
        while ((tMatch = tRegex.exec(cleanedBody)) !== null) {
          text += decodeXmlEntities(tMatch[1] ?? "");
        }
        value = text;
      } else {
        const vMatch = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(cellBody);
        const rawText = vMatch?.[1] !== undefined ? decodeXmlEntities(vMatch[1]) : null;
        if (rawText !== null) {
          if (cellType === "s") {
            const strIdx = Number.parseInt(rawText, 10);
            value = sharedStrings[strIdx] ?? "";
          } else if (cellType === "b") {
            value = rawText === "1" || rawText.toLowerCase() === "true";
          } else if (cellType === "str" || cellType === "e") {
            value = rawText;
          } else {
            const num = Number(rawText);
            value = Number.isFinite(num) && rawText.trim() !== "" ? num : rawText;
          }
        }
      }

      rowCells[colIndex] = value;
    }

    rawRows.push(rowCells);
  }

  const headerCells = rawRows[0] ?? [];
  const headers: string[] = [];
  const headerIndexMap = new Map<number, string>();
  for (let colIdx = 0; colIdx < headerCells.length; colIdx += 1) {
    const clean = String(headerCells[colIdx] ?? "").trim();
    if (clean !== "" && !clean.startsWith("__EMPTY")) {
      headers.push(clean);
      headerIndexMap.set(colIdx, clean);
    }
  }

  const rows: Readonly<Record<string, ParsedExcelCellValue>>[] = [];
  for (let rowIdx = 1; rowIdx < rawRows.length; rowIdx += 1) {
    const rowCells = rawRows[rowIdx] ?? [];
    const record: Record<string, ParsedExcelCellValue> = {};
    let hasValue = false;
    for (const [colIdx, headerName] of headerIndexMap.entries()) {
      const cellVal = rowCells[colIdx] ?? null;
      if (cellVal !== null && String(cellVal).trim() !== "") {
        hasValue = true;
      }
      record[headerName] = cellVal;
    }
    if (hasValue) {
      rows.push(Object.freeze(record));
    }
  }

  return Object.freeze({
    name: sheetName,
    headers: Object.freeze(headers),
    rows: Object.freeze(rows),
  });
}

/**
 * Lee y analiza un archivo `.xlsx` en disco convirtiendo sus hojas en un {@link ParsedExcelWorkbook} inmutable.
 *
 * @param filePath - Ruta absoluta al libro `.xlsx` seleccionado.
 * @returns Libro analizado con hojas indexadas por nombre.
 */
export function readExcelWorkbookFile(filePath: string): ParsedExcelWorkbook {
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(filePath);
  } catch {
    throw new PersistenceError(
      "IMPORT_INVALID",
      "No fue posible acceder al archivo Excel seleccionado.",
    );
  }
  // Rechaza symlinks mediante lstatSync para no salir del árbol de archivo autorizado por el selector nativo.
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new PersistenceError(
      "IMPORT_INVALID",
      "El archivo Excel seleccionado no es un archivo regular válido.",
    );
  }
  if (stat.size === 0 || stat.size > MAX_EXCEL_IMPORT_BYTES) {
    throw new PersistenceError(
      "IMPORT_INVALID",
      "Selecciona un archivo Excel válido de hasta 64 MB.",
    );
  }

  const buffer = fs.readFileSync(filePath);
  const entries = extractZipEntries(buffer);
  const workbookXml = entries.get("xl/workbook.xml");
  if (!workbookXml) {
    throw new PersistenceError(
      "IMPORT_INVALID",
      "El archivo Excel no contiene un manifiesto xl/workbook.xml válido.",
    );
  }

  const relsXml = entries.get("xl/_rels/workbook.xml.rels") ?? "";
  const relTargetById = new Map<string, string>();
  const relRegex = /<(?:\w+:)?Relationship\b([^>]*?)\/?>/g;
  let relMatch: RegExpExecArray | null;
  while ((relMatch = relRegex.exec(relsXml)) !== null) {
    const attrs = parseXmlAttributes(relMatch[1] ?? "");
    const id = attrs["Id"];
    const target = attrs["Target"];
    if (id && target) {
      const cleanTarget = target.replace(/^\/+/, "").replace(/^\.\//, "");
      relTargetById.set(id, cleanTarget.startsWith("xl/") ? cleanTarget : `xl/${cleanTarget}`);
    }
  }

  const sharedStrings = parseSharedStrings(entries.get("xl/sharedStrings.xml"));
  const sheetNames: string[] = [];
  const sheets: Record<string, ParsedExcelSheet> = {};
  const sheetRegex = /<(?:\w+:)?sheet\b([^>]*?)\/?>/g;
  let sheetMatch: RegExpExecArray | null;
  let fallbackIndex = 1;

  while ((sheetMatch = sheetRegex.exec(workbookXml)) !== null) {
    const attrs = parseXmlAttributes(sheetMatch[1] ?? "");
    const name = attrs["name"]?.trim();
    const relId = attrs["r:id"] ?? attrs["id"];
    // Evita contaminación de prototipo al indexar `sheets[name]`.
    if (!name || ["__proto__", "constructor", "prototype"].includes(name)) {
      fallbackIndex += 1;
      continue;
    }
    const targetPath =
      (relId ? relTargetById.get(relId) : undefined) ?? `xl/worksheets/sheet${fallbackIndex}.xml`;
    fallbackIndex += 1;
    const worksheetXml = entries.get(targetPath);
    if (!worksheetXml) {
      continue;
    }
    sheetNames.push(name);
    sheets[name] = parseWorksheetXml(name, worksheetXml, sharedStrings);
  }

  return Object.freeze({
    sheetNames: Object.freeze(sheetNames),
    sheets: Object.freeze(sheets),
  });
}

/**
 * Verifica que el libro contenga todas las pestañas obligatorias y sus encabezados exactos.
 *
 * @param workbook - Libro previamente leído por {@link readExcelWorkbookFile}.
 * @returns Lista legible de discrepancias detectadas; vacía cuando la estructura es válida.
 */
export function validateExcelWorkbook(workbook: ParsedExcelWorkbook): readonly string[] {
  const validationErrors: string[] = [];
  if (!workbook || !Array.isArray(workbook.sheetNames)) {
    return ["• El archivo proporcionado no es un libro de Excel válido o legible."];
  }

  for (const [sheetName, expected] of Object.entries(REQUIRED_EXCEL_COLUMNS)) {
    const sheet = workbook.sheets[sheetName];
    if (!sheet) {
      validationErrors.push(`• Falta la pestaña obligatoria "${sheetName}".`);
      continue;
    }
    const cleanHeaders = sheet.headers;
    const missing = expected.filter((col) => !cleanHeaders.includes(col));
    const extra = cleanHeaders.filter((col) => !expected.includes(col));
    if (missing.length > 0 || extra.length > 0) {
      let detail = `• Hoja "${sheetName}":`;
      if (missing.length > 0) {
        detail += ` Faltan encabezados: [${missing.join(", ")}].`;
      }
      if (extra.length > 0) {
        detail += ` Encabezados no permitidos: [${extra.join(", ")}].`;
      }
      validationErrors.push(detail);
    }
  }

  return Object.freeze(validationErrors);
}
