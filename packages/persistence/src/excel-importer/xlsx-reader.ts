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
  if (!value.includes("&")) return value;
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
  let index = 0;
  let count = 0;
  for (let i = 0; i < cellRef.length; i += 1) {
    const code = cellRef.charCodeAt(i);
    if (code >= 65 && code <= 90) {
      index = index * 26 + (code - 64);
      count += 1;
    } else if (code >= 97 && code <= 122) {
      index = index * 26 + (code - 96);
      count += 1;
    } else {
      break;
    }
  }
  return count > 0 ? index - 1 : -1;
}

interface ZipEntryMeta {
  readonly compressionMethod: number;
  readonly compressedSize: number;
  readonly uncompressedSize: number;
  readonly localHeaderOffset: number;
}

interface ZipXmlReader {
  readEntry(entryPath: string): string | undefined;
}

// Indexa el directorio central ZIP sin descomprimir estilos ni hojas omitidas hasta su lectura efectiva.
function createZipXmlReader(buffer: Buffer): ZipXmlReader {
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
  const entriesMeta = new Map<string, ZipEntryMeta>();
  let cursor = centralDirOffset;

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
      .replaceAll("\\", "/")
      .replace(/^\/+/, "");
    cursor += 46 + nameLen + extraLen + commentLen;

    if (!entryName.endsWith(".xml") && !entryName.endsWith(".rels")) {
      continue;
    }
    if (uncompressedSize > MAX_UNCOMPRESSED_ENTRY_BYTES) {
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
    entriesMeta.set(entryName, {
      compressionMethod,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });
  }

  let totalUncompressedBytes = 0;

  return {
    readEntry(entryPath: string): string | undefined {
      const normalizedPath = entryPath.replace(/^\/+/, "");
      const meta = entriesMeta.get(normalizedPath);
      if (!meta) return undefined;

      if (
        meta.uncompressedSize > MAX_UNCOMPRESSED_ENTRY_BYTES ||
        totalUncompressedBytes + meta.uncompressedSize > MAX_EXCEL_IMPORT_BYTES * 2
      ) {
        throw new PersistenceError(
          "IMPORT_INVALID",
          "El libro Excel excede el límite de descompresión permitido.",
        );
      }

      const localNameLen = buffer.readUInt16LE(meta.localHeaderOffset + 26);
      const localExtraLen = buffer.readUInt16LE(meta.localHeaderOffset + 28);
      const dataStart = meta.localHeaderOffset + 30 + localNameLen + localExtraLen;
      const dataEnd = dataStart + meta.compressedSize;
      if (dataEnd > buffer.length) {
        throw new PersistenceError(
          "IMPORT_INVALID",
          "Datos truncados dentro del contenedor Excel.",
        );
      }
      const compressedSlice = buffer.subarray(dataStart, dataEnd);
      const remainingBudget = MAX_EXCEL_IMPORT_BYTES * 2 - totalUncompressedBytes;
      if (remainingBudget <= 0) {
        throw new PersistenceError(
          "IMPORT_INVALID",
          "El libro Excel excede el límite de descompresión permitido.",
        );
      }
      let contentBuffer: Buffer;
      if (meta.compressionMethod === 0) {
        contentBuffer = compressedSlice;
      } else if (meta.compressionMethod === 8) {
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
      return contentBuffer.toString("utf8");
    },
  };
}

function parseSharedStrings(xml: string | undefined): readonly string[] {
  if (!xml) return [];
  const shared: string[] = [];
  const siRegex = /<(?:\w+:)?si\b[^>]*>([\s\S]*?)<\/(?:\w+:)?si>/g;
  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRegex.exec(xml)) !== null) {
    const rawInner = siMatch[1] ?? "";
    // Retira anotaciones fonéticas <rPh> solo cuando aparecen antes de concatenar los nodos <t>.
    const inner = rawInner.includes("rPh")
      ? rawInner.replace(/<(?:\w+:)?rPh\b[^>]*>[\s\S]*?<\/(?:\w+:)?rPh>/g, "")
      : rawInner;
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

function extractSimpleXmlAttr(tagHeader: string, attrName: string): string | undefined {
  const doublePrefix = ` ${attrName}="`;
  const doubleStart = tagHeader.indexOf(doublePrefix);
  if (doubleStart >= 0) {
    const valStart = doubleStart + doublePrefix.length;
    const valEnd = tagHeader.indexOf('"', valStart);
    if (valEnd >= 0) {
      return decodeXmlEntities(tagHeader.slice(valStart, valEnd));
    }
  }
  const singlePrefix = ` ${attrName}='`;
  const singleStart = tagHeader.indexOf(singlePrefix);
  if (singleStart >= 0) {
    const valStart = singleStart + singlePrefix.length;
    const valEnd = tagHeader.indexOf("'", valStart);
    if (valEnd >= 0) {
      return decodeXmlEntities(tagHeader.slice(valStart, valEnd));
    }
  }
  if (tagHeader.includes("\t") || tagHeader.includes("\n") || tagHeader.includes("\r")) {
    return parseXmlAttributes(tagHeader)[attrName];
  }
  return undefined;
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
      const tagHeader = cellMatch[1] ?? "";
      const cellBody = cellMatch[2] ?? "";
      const refAttr = extractSimpleXmlAttr(tagHeader, "r");
      const refIndex = refAttr ? columnLettersToIndex(refAttr) : -1;
      const colIndex = refIndex >= 0 ? refIndex : fallbackColIndex;
      fallbackColIndex = colIndex + 1;

      const cellType = extractSimpleXmlAttr(tagHeader, "t") ?? "";
      let value: ParsedExcelCellValue = null;

      if (cellType === "inlineStr") {
        const cleanedBody = cellBody.includes("rPh")
          ? cellBody.replace(/<(?:\w+:)?rPh\b[^>]*>[\s\S]*?<\/(?:\w+:)?rPh>/g, "")
          : cellBody;
        const tRegex = /<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g;
        let tMatch: RegExpExecArray | null;
        let text = "";
        while ((tMatch = tRegex.exec(cleanedBody)) !== null) {
          text += decodeXmlEntities(tMatch[1] ?? "");
        }
        value = text;
      } else if (cellBody !== "") {
        let rawText: string | null = null;
        const vStart = cellBody.indexOf("<v>");
        if (vStart >= 0) {
          const vEnd = cellBody.indexOf("</v>", vStart + 3);
          if (vEnd >= 0) {
            rawText = decodeXmlEntities(cellBody.slice(vStart + 3, vEnd));
          }
        } else {
          const vMatch = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(cellBody);
          rawText = vMatch?.[1] !== undefined ? decodeXmlEntities(vMatch[1]) : null;
        }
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
      rows.push(record);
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
  const zipReader = createZipXmlReader(buffer);
  const workbookXml = zipReader.readEntry("xl/workbook.xml");
  if (!workbookXml) {
    throw new PersistenceError(
      "IMPORT_INVALID",
      "El archivo Excel no contiene un manifiesto xl/workbook.xml válido.",
    );
  }

  const relsXml = zipReader.readEntry("xl/_rels/workbook.xml.rels") ?? "";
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

  const sharedStrings = parseSharedStrings(zipReader.readEntry("xl/sharedStrings.xml"));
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
    const worksheetXml = zipReader.readEntry(targetPath);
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
