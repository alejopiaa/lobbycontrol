import crypto from "node:crypto";
import fs from "node:fs";
import zlib from "node:zlib";
import { DatabaseSync } from "node:sqlite";
import {
  addChileanBusinessDaysFromIso,
  getChileanBusinessDaysDiff,
  getLastChileanBusinessDayOfMonth,
} from "@lobbycontrol/contracts";
import {
  PersistenceError,
  type DataImportStatsRecord,
  type SheetImportStatsRecord,
} from "./types.js";

/** Límite máximo de tamaño en bytes aceptado para archivos `.xlsx` de importación (64 MB). */
export const MAX_EXCEL_IMPORT_BYTES = 64 * 1024 * 1024;
const MAX_UNCOMPRESSED_ENTRY_BYTES = 64 * 1024 * 1024;

/** Valor tipado extraído de una celda al analizar XML de hoja de cálculo. */
export type ParsedExcelCellValue = string | number | boolean | null;

/** Hoja individual extraída con encabezados limpios y filas indexadas por columna. */
export interface ParsedExcelSheet {
  readonly name: string;
  readonly headers: readonly string[];
  readonly rows: readonly Readonly<Record<string, ParsedExcelCellValue>>[];
}

/** Libro `.xlsx` completo en memoria listo para validación estructural o importación. */
export interface ParsedExcelWorkbook {
  readonly sheetNames: readonly string[];
  readonly sheets: Readonly<Record<string, ParsedExcelSheet>>;
}

/** Columnas exactas exigidas por hoja en el libro de importación. */
export const REQUIRED_EXCEL_COLUMNS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  SH: Object.freeze([
    "id",
    "folio",
    "fechaIngreso",
    "fechaRespuesta",
    "fechaAgenda",
    "sujetoPasivo",
    "cargoSujetoPasivo",
    "idSujetoPasivo",
    "sujetoActivo",
    "runSujetoActivo",
    "generoSujetoActivo",
    "representado",
    "materia",
    "especificacionMateria",
    "estado",
  ]),
  PH: Object.freeze([
    "id",
    "folio",
    "fechaInicio",
    "fechaTermino",
    "duracion",
    "fechaPublicacion",
    "cumplimiento",
    "estado",
    "forma",
    "materia",
    "especificacionMateria",
    "lugar",
    "comuna",
    "sujetoPasivo",
    "cargoSujetoPasivo",
    "sujetoActivo",
    "runSujetoActivo",
    "generoSujetoActivo",
    "tipoSujetoActivo",
    "representado",
  ]),
  SPH: Object.freeze([
    "id",
    "nombre",
    "run",
    "cargo",
    "tipo",
    "zona",
    "fechaInicio",
    "fechaTermino",
    "respaldoJuridico",
    "asistenteTecnico",
  ]),
  VH: Object.freeze([
    "fechaInicio",
    "fechaTermino",
    "fechaUltimaModificacion",
    "destino",
    "objeto",
    "tipo",
    "sujetoPasivo",
    "cargo",
    "idSujetoPasivo",
    "items",
    "costoTotal",
    "financiadoPor",
  ]),
  DH: Object.freeze([
    "fecha",
    "fechaUltimaModificacion",
    "sujetoPasivo",
    "cargo",
    "idSujetoPasivo",
    "ocasion",
    "descripcion",
    "procedencia",
    "tipo",
  ]),
  SISPH: Object.freeze([
    "fechaIngreso",
    "folio",
    "sujetoPasivo",
    "funcion",
    "nombreSolicitante",
    "runSolicitante",
    "observaciones",
    "estado",
  ]),
});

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
    if (compressionMethod === 0) {
      contentBuffer = compressedSlice;
    } else if (compressionMethod === 8) {
      try {
        contentBuffer = zlib.inflateRawSync(compressedSlice, {
          maxOutputLength: MAX_UNCOMPRESSED_ENTRY_BYTES,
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
    const inner = siMatch[1] ?? "";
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
  const attrRegex = /([A-Za-z0-9_:-]+)\s*=\s*"([^"]*)"/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(tagHeader)) !== null) {
    const key = match[1];
    if (key) {
      attrs[key] = decodeXmlEntities(match[2] ?? "");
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
        const tRegex = /<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g;
        let tMatch: RegExpExecArray | null;
        let text = "";
        while ((tMatch = tRegex.exec(cellBody)) !== null) {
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

function parseExcelDate(serial: ParsedExcelCellValue): string {
  if (serial === undefined || serial === null || serial === "") return "";
  if (typeof serial === "number") {
    // 25569 corresponde a los días transcurridos entre la época 1900 de Excel y el 1970-01-01 Unix.
    const utcDays = serial - 25569;
    const date = new Date(Math.round(utcDays * 86_400_000));
    const yyyy = date.getUTCFullYear();
    const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(date.getUTCDate()).padStart(2, "0");
    const hh = String(date.getUTCHours()).padStart(2, "0");
    const min = String(date.getUTCMinutes()).padStart(2, "0");
    if (serial % 1 !== 0) {
      return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
    }
    return `${yyyy}-${mm}-${dd}`;
  }
  const str = String(serial).trim();
  if (!str) return "";
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:\s+(\d{1,2}):(\d{1,2}))?/.exec(str);
  if (isoMatch) {
    const y = isoMatch[1];
    const m = String(isoMatch[2]).padStart(2, "0");
    const d = String(isoMatch[3]).padStart(2, "0");
    if (isoMatch[4] !== undefined) {
      const hh = String(isoMatch[4]).padStart(2, "0");
      const min = String(isoMatch[5] || "00").padStart(2, "0");
      return `${y}-${m}-${d} ${hh}:${min}`;
    }
    return `${y}-${m}-${d}`;
  }
  const latinMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:\s+(\d{1,2}):(\d{1,2}))?/.exec(str);
  if (latinMatch) {
    const d = String(latinMatch[1]).padStart(2, "0");
    const m = String(latinMatch[2]).padStart(2, "0");
    const y = latinMatch[3];
    if (latinMatch[4] !== undefined) {
      const hh = String(latinMatch[4]).padStart(2, "0");
      const min = String(latinMatch[5] || "00").padStart(2, "0");
      return `${y}-${m}-${d} ${hh}:${min}`;
    }
    return `${y}-${m}-${d}`;
  }
  return str;
}

function normalizeStatus(statusString: ParsedExcelCellValue): string {
  if (statusString === undefined || statusString === null) return "Pendiente";
  const clean = String(statusString).trim().toLowerCase();
  if (clean === "") return "Pendiente";
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function getCargoClean(cargoString: ParsedExcelCellValue): string {
  if (cargoString === undefined || cargoString === null) return "No definido";
  const str = String(cargoString).trim();
  if (str === "") return "No definido";
  const parts = str.split(" - ");
  if (parts.length > 1) {
    return parts.slice(0, -1).join(" - ").trim();
  }
  return str;
}

function getPublishedDelay(startDate: string, fechaPublicacion: string): number {
  if (!startDate || !fechaPublicacion) return 0;
  const startParts = startDate.split(" ")[0]?.split("-") ?? [];
  const pubParts = fechaPublicacion.split(" ")[0]?.split("-") ?? [];
  if (startParts.length !== 3 || pubParts.length !== 3) return 0;
  const yearA = Number.parseInt(startParts[0] ?? "0", 10);
  const monthA = Number.parseInt(startParts[1] ?? "1", 10) - 1;
  const yearB = Number.parseInt(pubParts[0] ?? "0", 10);
  const monthB = Number.parseInt(pubParts[1] ?? "1", 10) - 1;
  const monthsDiff = yearB * 12 + monthB - (yearA * 12 + monthA);
  return monthsDiff > 0 ? monthsDiff * 30 : 0;
}

function parseMonto(val: ParsedExcelCellValue): number {
  if (typeof val === "number") return Number.isNaN(val) ? 0 : Math.round(val);
  if (!val) return 0;
  const clean = String(val).replace(/[^\d-]/g, "");
  const num = Number.parseInt(clean, 10);
  return Number.isNaN(num) ? 0 : num;
}

function parseIntegerOrNull(val: ParsedExcelCellValue): number | null {
  if (val === null || val === undefined || val === "") return null;
  const num = Number.parseInt(String(val), 10);
  return Number.isNaN(num) ? null : num;
}

function calculateHashFromValues(valuesArray: readonly unknown[]): string {
  const normalized = valuesArray.map((v) =>
    v === null || v === undefined ? "" : String(v).trim(),
  );
  return crypto.createHash("md5").update(normalized.join("|")).digest("hex");
}

function computeSheetHash(rows: readonly unknown[]): string {
  if (!Array.isArray(rows) || rows.length === 0) return "empty";
  return crypto.createHash("sha256").update(JSON.stringify(rows)).digest("hex");
}

function ensureSisphTableSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS solicitudes_incorporacion_sisph (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      folio TEXT NOT NULL UNIQUE,
      fecha_ingreso TEXT,
      sujeto_pasivo TEXT,
      funcion TEXT,
      nombre_solicitante TEXT,
      run_solicitante TEXT,
      observaciones TEXT,
      estado TEXT,
      fecha_limite TEXT,
      estado_cumplimiento TEXT,
      row_hash TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sisph_folio ON solicitudes_incorporacion_sisph(folio);
    CREATE INDEX IF NOT EXISTS idx_sisph_estado ON solicitudes_incorporacion_sisph(estado);
    CREATE INDEX IF NOT EXISTS idx_sisph_fecha_ingreso ON solicitudes_incorporacion_sisph(fecha_ingreso);
    CREATE INDEX IF NOT EXISTS idx_sisph_fecha_limite ON solicitudes_incorporacion_sisph(fecha_limite);
  `);
}

function ensureDataSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS solicitudes_sh (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      id_lobby INTEGER,
      folio_lobby TEXT,
      fecha_ingreso TEXT,
      fecha_respuesta TEXT,
      fecha_agendada TEXT,
      sujeto_pasivo TEXT,
      cargo TEXT,
      sujeto_pasivo_id INTEGER,
      sujeto_activo TEXT,
      rut TEXT,
      genero TEXT,
      representado TEXT,
      materia TEXT,
      especificacion_materia TEXT,
      estado TEXT,
      cargo_limpio TEXT,
      codigo_licitacion TEXT,
      fecha_limite_sh TEXT,
      dias_habiles_respuesta INTEGER,
      estado_cumplimiento_sh TEXT,
      fecha_limite_publicacion TEXT,
      encomendado_por TEXT,
      row_hash TEXT
    );
    CREATE TABLE IF NOT EXISTS publicadas_ph (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      id_lobby INTEGER,
      folio_lobby TEXT,
      estado TEXT,
      forma TEXT,
      materia TEXT,
      especificacion_materia TEXT,
      lugar TEXT,
      comuna TEXT,
      sujeto_pasivo TEXT,
      cargo TEXT,
      sujeto_activo TEXT,
      rut TEXT,
      genero TEXT,
      tipo TEXT,
      representado TEXT,
      fecha_inicio TEXT,
      fecha_termino TEXT,
      duracion TEXT,
      fecha_publicacion TEXT,
      cumplimiento TEXT,
      id_solicitud_lobby INTEGER,
      row_hash TEXT
    );
    CREATE TABLE IF NOT EXISTS sujetos_pasivos_sph (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      id_sujeto_lobby INTEGER,
      nombre TEXT,
      rut TEXT,
      cargo TEXT,
      tipo TEXT,
      zona TEXT,
      fecha_incorporacion TEXT,
      fecha_termino TEXT,
      respaldo_juridico TEXT,
      asistente_tecnico TEXT,
      row_hash TEXT
    );
    CREATE TABLE IF NOT EXISTS sujetos_pasivos_vigentes (
      id_sujeto_lobby INTEGER PRIMARY KEY
    );
    CREATE TABLE IF NOT EXISTS viajes_vh (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fecha_inicio TEXT,
      fecha_termino TEXT,
      fecha_ultima_modificacion TEXT,
      destino TEXT,
      objeto TEXT,
      tipo TEXT,
      sujeto_pasivo TEXT,
      cargo TEXT,
      id_sujeto_pasivo INTEGER,
      items TEXT,
      costo_total INTEGER,
      financiado_por TEXT,
      row_hash TEXT
    );
    CREATE TABLE IF NOT EXISTS donativos_dh (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fecha TEXT,
      fecha_ultima_modificacion TEXT,
      sujeto_pasivo TEXT,
      cargo TEXT,
      id_sujeto_pasivo INTEGER,
      ocasion TEXT,
      descripcion TEXT,
      procedencia TEXT,
      tipo TEXT,
      row_hash TEXT
    );
    CREATE TABLE IF NOT EXISTS _sync_sheets_metadata (
      sheet_name TEXT PRIMARY KEY,
      sheet_hash TEXT NOT NULL,
      last_sync TEXT NOT NULL,
      row_count INTEGER NOT NULL
    );
  `);

  ensureSisphTableSchema(db);

  const requiredColumnsByTable: Readonly<Record<string, readonly [string, string][]>> = {
    solicitudes_sh: [
      ["cargo_limpio", "TEXT"],
      ["codigo_licitacion", "TEXT"],
      ["fecha_limite_sh", "TEXT"],
      ["dias_habiles_respuesta", "INTEGER"],
      ["estado_cumplimiento_sh", "TEXT"],
      ["fecha_limite_publicacion", "TEXT"],
      ["encomendado_por", "TEXT"],
      ["row_hash", "TEXT"],
    ],
    publicadas_ph: [
      ["id_solicitud_lobby", "INTEGER"],
      ["row_hash", "TEXT"],
    ],
    sujetos_pasivos_sph: [
      ["zona", "TEXT"],
      ["respaldo_juridico", "TEXT"],
      ["asistente_tecnico", "TEXT"],
      ["row_hash", "TEXT"],
    ],
    viajes_vh: [["row_hash", "TEXT"]],
    donativos_dh: [["row_hash", "TEXT"]],
    solicitudes_incorporacion_sisph: [
      ["fecha_limite", "TEXT"],
      ["estado_cumplimiento", "TEXT"],
      ["row_hash", "TEXT"],
    ],
  };

  for (const [tableName, columns] of Object.entries(requiredColumnsByTable)) {
    const existingInfo = db.prepare(`PRAGMA table_info(${tableName})`).all() as {
      name?: string;
    }[];
    const existingNames = new Set(existingInfo.map((col) => String(col.name ?? "")));
    for (const [colName, colType] of columns) {
      if (!existingNames.has(colName)) {
        db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${colName} ${colType};`);
      }
    }
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_solicitudes_sh_estado ON solicitudes_sh(estado);
    CREATE INDEX IF NOT EXISTS idx_solicitudes_sh_folio ON solicitudes_sh(folio_lobby);
    CREATE INDEX IF NOT EXISTS idx_solicitudes_sh_sujeto_id ON solicitudes_sh(sujeto_pasivo_id);
    CREATE INDEX IF NOT EXISTS idx_solicitudes_sh_fecha_ingreso ON solicitudes_sh(fecha_ingreso);
    CREATE INDEX IF NOT EXISTS idx_solicitudes_sh_fecha_agendada ON solicitudes_sh(fecha_agendada);
    CREATE INDEX IF NOT EXISTS idx_solicitudes_sh_id_lobby ON solicitudes_sh(id_lobby);
    CREATE INDEX IF NOT EXISTS idx_publicadas_ph_folio ON publicadas_ph(folio_lobby);
    CREATE INDEX IF NOT EXISTS idx_publicadas_ph_fecha_inicio ON publicadas_ph(fecha_inicio);
    CREATE INDEX IF NOT EXISTS idx_publicadas_ph_id_lobby ON publicadas_ph(id_lobby);
    CREATE INDEX IF NOT EXISTS idx_sujetos_pasivos_sph_rut ON sujetos_pasivos_sph(rut);
    CREATE INDEX IF NOT EXISTS idx_sujetos_pasivos_sph_id_lobby ON sujetos_pasivos_sph(id_sujeto_lobby);
    CREATE INDEX IF NOT EXISTS idx_viajes_vh_id_sujeto ON viajes_vh(id_sujeto_pasivo);
    CREATE INDEX IF NOT EXISTS idx_donativos_dh_id_sujeto ON donativos_dh(id_sujeto_pasivo);
  `);
}

function rebuildActiveSujetoIdsTable(db: DatabaseSync): void {
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  db.exec("BEGIN IMMEDIATE;");
  try {
    db.exec("DELETE FROM sujetos_pasivos_vigentes;");
    db.prepare(
      `
      INSERT OR IGNORE INTO sujetos_pasivos_vigentes (id_sujeto_lobby)
      SELECT DISTINCT id_sujeto_lobby
      FROM sujetos_pasivos_sph
      WHERE id_sujeto_lobby IS NOT NULL
        AND (
          fecha_termino IS NULL
          OR TRIM(fecha_termino) = ''
          OR LOWER(TRIM(fecha_termino)) IN ('indefinido', 'indefinicio', 'null', '-')
          OR LOWER(TRIM(fecha_termino)) LIKE '%indefin%'
          OR TRIM(fecha_termino) >= ?
        )
    `,
    ).run(todayStr);
    db.exec("COMMIT;");
  } catch (error) {
    try {
      db.exec("ROLLBACK;");
    } catch {
      // Ignorar rollback fallido.
    }
    throw error;
  }
}

function recalcularTrazabilidadEncomendados(db: DatabaseSync): void {
  const rows = db
    .prepare(
      `
      SELECT id, folio_lobby, sujeto_pasivo, cargo, estado
      FROM solicitudes_sh
      WHERE folio_lobby IN (
        SELECT DISTINCT folio_lobby FROM solicitudes_sh WHERE estado = 'Encomendada'
      )
      ORDER BY folio_lobby, id ASC
    `,
    )
    .all() as {
    id: number;
    folio_lobby: string | null;
    sujeto_pasivo: string | null;
    cargo: string | null;
    estado: string | null;
  }[];
  if (rows.length === 0) return;

  const porFolio = new Map<string, typeof rows>();
  for (const r of rows) {
    const folio = r.folio_lobby ?? "";
    const group = porFolio.get(folio) ?? [];
    group.push(r);
    porFolio.set(folio, group);
  }

  const updates: { id: number; encomendado_por: string }[] = [];
  for (const records of porFolio.values()) {
    for (let i = 0; i < records.length - 1; i += 1) {
      const current = records[i];
      const next = records[i + 1];
      if (current?.estado === "Encomendada" && next) {
        const sourceName = current.sujeto_pasivo || "Sujeto Pasivo";
        const origenCargo = (current.cargo || "").split(" - ")[0]?.trim() || "";
        updates.push({
          id: next.id,
          encomendado_por: origenCargo ? `${sourceName} (${origenCargo})` : sourceName,
        });
      }
    }
  }
  if (updates.length === 0) return;

  db.exec("BEGIN IMMEDIATE;");
  try {
    const stmt = db.prepare("UPDATE solicitudes_sh SET encomendado_por = ? WHERE id = ?");
    for (const u of updates) {
      stmt.run(u.encomendado_por, u.id);
    }
    db.exec("COMMIT;");
  } catch (error) {
    try {
      db.exec("ROLLBACK;");
    } catch {
      // Ignorar rollback fallido.
    }
    throw error;
  }
}

function syncSolicitudesSheet(
  db: DatabaseSync,
  rows: readonly Readonly<Record<string, ParsedExcelCellValue>>[],
  solicitudAceptadaMap: Record<string, number>,
): SheetImportStatsRecord {
  for (const row of rows) {
    if (normalizeStatus(row["estado"] ?? null) === "Aceptada") {
      const folio = String(row["folio"] ?? "").trim();
      const id = parseIntegerOrNull(row["id"] ?? null);
      if (folio && id !== null) {
        const current = solicitudAceptadaMap[folio];
        if (current === undefined || id > current) {
          solicitudAceptadaMap[folio] = id;
        }
      }
    }
  }

  db.exec("BEGIN IMMEDIATE;");
  try {
    const existingRows = db.prepare("SELECT id_lobby, row_hash FROM solicitudes_sh").all() as {
      id_lobby: number | null;
      row_hash: string | null;
    }[];
    const existingMap = new Map<number, string>();
    for (const r of existingRows) {
      if (r.id_lobby !== null && Number.isSafeInteger(Number(r.id_lobby))) {
        existingMap.set(Number(r.id_lobby), r.row_hash ?? "");
      }
    }

    const insertStmt = db.prepare(`
      INSERT INTO solicitudes_sh (
        id_lobby, folio_lobby, fecha_ingreso, fecha_respuesta, fecha_agendada,
        sujeto_pasivo, cargo, sujeto_pasivo_id, sujeto_activo, rut,
        genero, representado, materia, especificacion_materia, estado,
        cargo_limpio, codigo_licitacion, fecha_limite_sh,
        dias_habiles_respuesta, estado_cumplimiento_sh, fecha_limite_publicacion,
        row_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const updateStmt = db.prepare(`
      UPDATE solicitudes_sh SET
        folio_lobby = ?, fecha_ingreso = ?, fecha_respuesta = ?, fecha_agendada = ?,
        sujeto_pasivo = ?, cargo = ?, sujeto_pasivo_id = ?, sujeto_activo = ?, rut = ?,
        genero = ?, representado = ?, materia = ?, especificacion_materia = ?, estado = ?,
        cargo_limpio = ?, codigo_licitacion = ?, fecha_limite_sh = ?,
        dias_habiles_respuesta = ?, estado_cumplimiento_sh = ?, fecha_limite_publicacion = ?,
        row_hash = ?
      WHERE id_lobby = ?
    `);

    const seenIds = new Set<number>();
    let inserts = 0;
    let updates = 0;
    let skipped = 0;

    for (const row of rows) {
      const idLobby = parseIntegerOrNull(row["id"] ?? null);
      if (idLobby === null) continue;
      seenIds.add(idLobby);

      const parsedEntryDate = parseExcelDate(row["fechaIngreso"] ?? null);
      const parsedResponseDate = parseExcelDate(row["fechaRespuesta"] ?? null);
      let parsedScheduledDate = parseExcelDate(row["fechaAgenda"] ?? null);
      if (parsedScheduledDate && parsedScheduledDate.length === 10) {
        parsedScheduledDate += " 00:00";
      }

      const cargo = String(row["cargoSujetoPasivo"] ?? "");
      const cargoLimpio = getCargoClean(cargo);
      const licitacionMatch = /^\s*(2770-\d+-?\s*[A-Z0-9]+)/i.exec(cargo);
      const codigoLicitacion = licitacionMatch?.[1]?.trim() ?? null;
      const deadlineDate = addChileanBusinessDaysFromIso(parsedEntryDate, 3);
      const fechaLimiteSh = deadlineDate
        ? `${deadlineDate.getUTCFullYear()}-${String(deadlineDate.getUTCMonth() + 1).padStart(2, "0")}-${String(deadlineDate.getUTCDate()).padStart(2, "0")}`
        : "";

      let diasHabilesRespuesta: number | null = null;
      const hasRespuesta =
        Boolean(parsedResponseDate) &&
        parsedResponseDate !== "-" &&
        parsedResponseDate !== "null" &&
        parsedResponseDate !== "---";
      if (parsedEntryDate && hasRespuesta && deadlineDate) {
        const respParts = parsedResponseDate.split(" ")[0]?.split("-") ?? [];
        if (respParts.length === 3) {
          const responseUTC = new Date(
            Date.UTC(
              Number.parseInt(respParts[0] ?? "0", 10),
              Number.parseInt(respParts[1] ?? "1", 10) - 1,
              Number.parseInt(respParts[2] ?? "1", 10),
            ),
          );
          diasHabilesRespuesta = getChileanBusinessDaysDiff(deadlineDate, responseUTC);
        }
      }

      const cleanStatus = normalizeStatus(row["estado"] ?? "Pendiente");
      let estadoCumplimientoSh = "PENDIENTE_EN_PLAZO";
      if (cleanStatus !== "Ingresada") {
        estadoCumplimientoSh =
          hasRespuesta && deadlineDate && diasHabilesRespuesta !== null && diasHabilesRespuesta > 0
            ? "FUERA_PLAZO"
            : "EN_PLAZO";
      } else if (deadlineDate) {
        const today = new Date();
        const todayUTC = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
        estadoCumplimientoSh =
          getChileanBusinessDaysDiff(todayUTC, deadlineDate) < 0
            ? "PENDIENTE_VENCIDA"
            : "PENDIENTE_EN_PLAZO";
      }

      let fechaLimitePublicacion: string | null = null;
      if ((cleanStatus === "Aceptada" || cleanStatus === "Suspendida") && parsedScheduledDate) {
        const agendadaParts = parsedScheduledDate.split(" ")[0]?.split("-") ?? [];
        if (agendadaParts.length === 3) {
          const deadlinePub = getLastChileanBusinessDayOfMonth(
            Number.parseInt(agendadaParts[0] ?? "0", 10),
            Number.parseInt(agendadaParts[1] ?? "1", 10) - 1,
          );
          fechaLimitePublicacion = `${deadlinePub.getUTCFullYear()}-${String(deadlinePub.getUTCMonth() + 1).padStart(2, "0")}-${String(deadlinePub.getUTCDate()).padStart(2, "0")}`;
        }
      }

      const valuesForHash = [
        idLobby,
        String(row["folio"] ?? ""),
        parsedEntryDate,
        parsedResponseDate,
        parsedScheduledDate,
        String(row["sujetoPasivo"] ?? ""),
        cargo,
        parseIntegerOrNull(row["idSujetoPasivo"] ?? null),
        String(row["sujetoActivo"] ?? ""),
        String(row["runSujetoActivo"] ?? ""),
        String(row["generoSujetoActivo"] ?? ""),
        String(row["representado"] ?? ""),
        String(row["materia"] ?? ""),
        String(row["especificacionMateria"] ?? ""),
        cleanStatus,
        cargoLimpio,
        codigoLicitacion,
        fechaLimiteSh,
        diasHabilesRespuesta,
        estadoCumplimientoSh,
        fechaLimitePublicacion,
      ] as const;

      const currentHash = calculateHashFromValues(valuesForHash);
      if (!existingMap.has(idLobby)) {
        insertStmt.run(...valuesForHash, currentHash);
        inserts += 1;
      } else if (existingMap.get(idLobby) !== currentHash) {
        updateStmt.run(...valuesForHash.slice(1), currentHash, idLobby);
        updates += 1;
      } else {
        skipped += 1;
      }
    }

    let deletes = 0;
    const deleteStmt = db.prepare("DELETE FROM solicitudes_sh WHERE id_lobby = ?");
    for (const existingId of existingMap.keys()) {
      if (!seenIds.has(existingId)) {
        deleteStmt.run(existingId);
        deletes += 1;
      }
    }

    db.exec("COMMIT;");
    recalcularTrazabilidadEncomendados(db);
    return Object.freeze({ inserts, updates, skipped, deletes });
  } catch (error) {
    try {
      db.exec("ROLLBACK;");
    } catch {
      // Ignorar rollback fallido.
    }
    throw error;
  }
}

function syncPublicadasSheet(
  db: DatabaseSync,
  rows: readonly Readonly<Record<string, ParsedExcelCellValue>>[],
  solicitudAceptadaMap: Readonly<Record<string, number>>,
): SheetImportStatsRecord {
  db.exec("BEGIN IMMEDIATE;");
  try {
    const existingRows = db.prepare("SELECT id_lobby, row_hash FROM publicadas_ph").all() as {
      id_lobby: number | null;
      row_hash: string | null;
    }[];
    const existingMap = new Map<number, string>();
    for (const r of existingRows) {
      if (r.id_lobby !== null && Number.isSafeInteger(Number(r.id_lobby))) {
        existingMap.set(Number(r.id_lobby), r.row_hash ?? "");
      }
    }

    const insertStmt = db.prepare(`
      INSERT INTO publicadas_ph (
        id_lobby, folio_lobby, estado, forma, materia, especificacion_materia,
        lugar, comuna, sujeto_pasivo, cargo, sujeto_activo, rut, genero,
        tipo, representado, fecha_inicio, fecha_termino, duracion,
        fecha_publicacion, cumplimiento, id_solicitud_lobby, row_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const updateStmt = db.prepare(`
      UPDATE publicadas_ph SET
        folio_lobby = ?, estado = ?, forma = ?, materia = ?, especificacion_materia = ?,
        lugar = ?, comuna = ?, sujeto_pasivo = ?, cargo = ?, sujeto_activo = ?, rut = ?, genero = ?,
        tipo = ?, representado = ?, fecha_inicio = ?, fecha_termino = ?, duracion = ?,
        fecha_publicacion = ?, cumplimiento = ?, id_solicitud_lobby = ?, row_hash = ?
      WHERE id_lobby = ?
    `);

    const seenIds = new Set<number>();
    let inserts = 0;
    let updates = 0;
    let skipped = 0;

    for (const row of rows) {
      const idLobby = parseIntegerOrNull(row["id"] ?? null);
      if (idLobby === null) continue;
      seenIds.add(idLobby);

      const parsedStartDate = parseExcelDate(row["fechaInicio"] ?? null);
      const parsedFechaPublicacion = parseExcelDate(row["fechaPublicacion"] ?? null);
      let cumplimientoVal =
        row["cumplimiento"] !== undefined && row["cumplimiento"] !== null
          ? String(row["cumplimiento"])
          : "En plazo";
      if (parsedStartDate && parsedFechaPublicacion) {
        const delay = getPublishedDelay(parsedStartDate, parsedFechaPublicacion);
        cumplimientoVal = delay > 0 ? `Fuera de plazo (-${delay}d)` : "En plazo";
      } else {
        cumplimientoVal = cumplimientoVal.toLowerCase().includes("fuera")
          ? "Fuera de plazo"
          : "En plazo";
      }

      const folio = String(row["folio"] ?? "");
      const idSolicitudLobby = solicitudAceptadaMap[folio] ?? null;

      const valuesForHash = [
        idLobby,
        folio,
        normalizeStatus(row["estado"] ?? "Publicada"),
        String(row["forma"] ?? ""),
        String(row["materia"] ?? ""),
        String(row["especificacionMateria"] ?? ""),
        String(row["lugar"] ?? ""),
        String(row["comuna"] ?? ""),
        String(row["sujetoPasivo"] ?? ""),
        String(row["cargoSujetoPasivo"] ?? ""),
        String(row["sujetoActivo"] ?? ""),
        String(row["runSujetoActivo"] ?? ""),
        String(row["generoSujetoActivo"] ?? ""),
        String(row["tipoSujetoActivo"] ?? ""),
        String(row["representado"] ?? ""),
        parsedStartDate,
        parseExcelDate(row["fechaTermino"] ?? null),
        String(row["duracion"] ?? ""),
        parsedFechaPublicacion,
        cumplimientoVal,
        idSolicitudLobby,
      ] as const;

      const currentHash = calculateHashFromValues(valuesForHash);
      if (!existingMap.has(idLobby)) {
        insertStmt.run(...valuesForHash, currentHash);
        inserts += 1;
      } else if (existingMap.get(idLobby) !== currentHash) {
        updateStmt.run(...valuesForHash.slice(1), currentHash, idLobby);
        updates += 1;
      } else {
        skipped += 1;
      }
    }

    let deletes = 0;
    const deleteStmt = db.prepare("DELETE FROM publicadas_ph WHERE id_lobby = ?");
    for (const existingId of existingMap.keys()) {
      if (!seenIds.has(existingId)) {
        deleteStmt.run(existingId);
        deletes += 1;
      }
    }

    db.exec("COMMIT;");
    return Object.freeze({ inserts, updates, skipped, deletes });
  } catch (error) {
    try {
      db.exec("ROLLBACK;");
    } catch {
      // Ignorar rollback fallido.
    }
    throw error;
  }
}

function syncSujetosPasivosSheet(
  db: DatabaseSync,
  rows: readonly Readonly<Record<string, ParsedExcelCellValue>>[],
): SheetImportStatsRecord {
  db.exec("BEGIN IMMEDIATE;");
  try {
    const existingRows = db
      .prepare("SELECT id_sujeto_lobby, row_hash FROM sujetos_pasivos_sph")
      .all() as { id_sujeto_lobby: number | null; row_hash: string | null }[];
    const existingMap = new Map<number, string>();
    for (const r of existingRows) {
      if (r.id_sujeto_lobby !== null && Number.isSafeInteger(Number(r.id_sujeto_lobby))) {
        existingMap.set(Number(r.id_sujeto_lobby), r.row_hash ?? "");
      }
    }

    const insertStmt = db.prepare(`
      INSERT INTO sujetos_pasivos_sph (
        id_sujeto_lobby, nombre, rut, cargo, tipo, zona,
        fecha_incorporacion, fecha_termino, respaldo_juridico, asistente_tecnico, row_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const updateStmt = db.prepare(`
      UPDATE sujetos_pasivos_sph SET
        nombre = ?, rut = ?, cargo = ?, tipo = ?, zona = ?,
        fecha_incorporacion = ?, fecha_termino = ?, respaldo_juridico = ?, asistente_tecnico = ?, row_hash = ?
      WHERE id_sujeto_lobby = ?
    `);

    const seenIds = new Set<number>();
    let inserts = 0;
    let updates = 0;
    let skipped = 0;

    for (const row of rows) {
      const idSujeto = parseIntegerOrNull(row["id"] ?? null);
      if (idSujeto === null) continue;
      seenIds.add(idSujeto);

      const valuesForHash = [
        idSujeto,
        String(row["nombre"] ?? ""),
        String(row["run"] ?? ""),
        String(row["cargo"] ?? ""),
        String(row["tipo"] ?? ""),
        String(row["zona"] ?? ""),
        parseExcelDate(row["fechaInicio"] ?? null),
        parseExcelDate(row["fechaTermino"] ?? null),
        String(row["respaldoJuridico"] ?? ""),
        String(row["asistenteTecnico"] ?? ""),
      ] as const;

      const currentHash = calculateHashFromValues(valuesForHash);
      if (!existingMap.has(idSujeto)) {
        insertStmt.run(...valuesForHash, currentHash);
        inserts += 1;
      } else if (existingMap.get(idSujeto) !== currentHash) {
        updateStmt.run(...valuesForHash.slice(1), currentHash, idSujeto);
        updates += 1;
      } else {
        skipped += 1;
      }
    }

    let deletes = 0;
    const deleteStmt = db.prepare("DELETE FROM sujetos_pasivos_sph WHERE id_sujeto_lobby = ?");
    for (const existingId of existingMap.keys()) {
      if (!seenIds.has(existingId)) {
        deleteStmt.run(existingId);
        deletes += 1;
      }
    }

    db.exec("COMMIT;");
    rebuildActiveSujetoIdsTable(db);
    return Object.freeze({ inserts, updates, skipped, deletes });
  } catch (error) {
    try {
      db.exec("ROLLBACK;");
    } catch {
      // Ignorar rollback fallido.
    }
    throw error;
  }
}

function syncViajesSheet(
  db: DatabaseSync,
  rows: readonly Readonly<Record<string, ParsedExcelCellValue>>[],
): SheetImportStatsRecord {
  if (rows.length === 0) {
    return Object.freeze({ inserts: 0, updates: 0, skipped: 0, deletes: 0 });
  }
  const currentHash = computeSheetHash(rows);
  const meta = db
    .prepare("SELECT sheet_hash, row_count FROM _sync_sheets_metadata WHERE sheet_name = 'VH'")
    .get() as { sheet_hash?: string; row_count?: number } | undefined;
  const countRow = db.prepare("SELECT COUNT(*) AS count FROM viajes_vh").get() as
    { count?: number } | undefined;
  const dbCount = Number(countRow?.count ?? 0);

  if (meta?.sheet_hash === currentHash && dbCount === rows.length) {
    return Object.freeze({ inserts: 0, updates: 0, skipped: rows.length, deletes: 0 });
  }

  db.exec("BEGIN IMMEDIATE;");
  try {
    db.exec("DELETE FROM viajes_vh;");
    const insertStmt = db.prepare(`
      INSERT INTO viajes_vh (
        fecha_inicio, fecha_termino, fecha_ultima_modificacion, destino, objeto,
        tipo, sujeto_pasivo, cargo, id_sujeto_pasivo, items, costo_total,
        financiado_por
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    let inserts = 0;
    for (const row of rows) {
      insertStmt.run(
        parseExcelDate(row["fechaInicio"] ?? null),
        parseExcelDate(row["fechaTermino"] ?? null),
        parseExcelDate(row["fechaUltimaModificacion"] ?? null),
        String(row["destino"] ?? "").trim(),
        String(row["objeto"] ?? "").trim(),
        String(row["tipo"] ?? "").trim(),
        String(row["sujetoPasivo"] ?? "").trim(),
        String(row["cargo"] ?? "").trim(),
        parseIntegerOrNull(row["idSujetoPasivo"] ?? null),
        String(row["items"] ?? "").trim(),
        parseMonto(row["costoTotal"] ?? null),
        String(row["financiadoPor"] ?? "").trim(),
      );
      inserts += 1;
    }
    db.prepare(
      "INSERT OR REPLACE INTO _sync_sheets_metadata (sheet_name, sheet_hash, last_sync, row_count) VALUES ('VH', ?, ?, ?)",
    ).run(currentHash, new Date().toISOString(), rows.length);
    db.exec("COMMIT;");
    return Object.freeze({ inserts, updates: 0, skipped: 0, deletes: 0 });
  } catch (error) {
    try {
      db.exec("ROLLBACK;");
    } catch {
      // Ignorar rollback fallido.
    }
    throw error;
  }
}

function syncDonativosSheet(
  db: DatabaseSync,
  rows: readonly Readonly<Record<string, ParsedExcelCellValue>>[],
): SheetImportStatsRecord {
  if (rows.length === 0) {
    return Object.freeze({ inserts: 0, updates: 0, skipped: 0, deletes: 0 });
  }
  const currentHash = computeSheetHash(rows);
  const meta = db
    .prepare("SELECT sheet_hash, row_count FROM _sync_sheets_metadata WHERE sheet_name = 'DH'")
    .get() as { sheet_hash?: string; row_count?: number } | undefined;
  const countRow = db.prepare("SELECT COUNT(*) AS count FROM donativos_dh").get() as
    { count?: number } | undefined;
  const dbCount = Number(countRow?.count ?? 0);

  if (meta?.sheet_hash === currentHash && dbCount === rows.length) {
    return Object.freeze({ inserts: 0, updates: 0, skipped: rows.length, deletes: 0 });
  }

  db.exec("BEGIN IMMEDIATE;");
  try {
    db.exec("DELETE FROM donativos_dh;");
    const insertStmt = db.prepare(`
      INSERT INTO donativos_dh (
        fecha, fecha_ultima_modificacion, sujeto_pasivo, cargo, id_sujeto_pasivo,
        ocasion, descripcion, procedencia, tipo
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    let inserts = 0;
    for (const row of rows) {
      insertStmt.run(
        parseExcelDate(row["fecha"] ?? null),
        parseExcelDate(row["fechaUltimaModificacion"] ?? null),
        String(row["sujetoPasivo"] ?? "").trim(),
        String(row["cargo"] ?? "").trim(),
        parseIntegerOrNull(row["idSujetoPasivo"] ?? null),
        String(row["ocasion"] ?? "").trim(),
        String(row["descripcion"] ?? "").trim(),
        String(row["procedencia"] ?? "").trim(),
        String(row["tipo"] ?? "").trim(),
      );
      inserts += 1;
    }
    db.prepare(
      "INSERT OR REPLACE INTO _sync_sheets_metadata (sheet_name, sheet_hash, last_sync, row_count) VALUES ('DH', ?, ?, ?)",
    ).run(currentHash, new Date().toISOString(), rows.length);
    db.exec("COMMIT;");
    return Object.freeze({ inserts, updates: 0, skipped: 0, deletes: 0 });
  } catch (error) {
    try {
      db.exec("ROLLBACK;");
    } catch {
      // Ignorar rollback fallido.
    }
    throw error;
  }
}

function syncIncorporacionesSisphSheet(
  db: DatabaseSync,
  rows: readonly Readonly<Record<string, ParsedExcelCellValue>>[],
): SheetImportStatsRecord {
  db.exec("BEGIN IMMEDIATE;");
  try {
    const existingRows = db
      .prepare("SELECT folio, row_hash FROM solicitudes_incorporacion_sisph")
      .all() as { folio: string | null; row_hash: string | null }[];
    const existingMap = new Map<string, string>();
    for (const existing of existingRows) {
      const cleanFolio = existing.folio?.trim();
      if (cleanFolio) {
        existingMap.set(cleanFolio, existing.row_hash ?? "");
      }
    }

    const insertStmt = db.prepare(`
      INSERT INTO solicitudes_incorporacion_sisph (
        folio, fecha_ingreso, sujeto_pasivo, funcion,
        nombre_solicitante, run_solicitante, observaciones, estado,
        fecha_limite, estado_cumplimiento, row_hash
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const updateStmt = db.prepare(`
      UPDATE solicitudes_incorporacion_sisph SET
        fecha_ingreso = ?, sujeto_pasivo = ?, funcion = ?,
        nombre_solicitante = ?, run_solicitante = ?, observaciones = ?, estado = ?,
        fecha_limite = ?, estado_cumplimiento = ?, row_hash = ?
      WHERE folio = ?
    `);

    const today = new Date();
    const todayUTC = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
    const seenFolios = new Set<string>();
    let inserts = 0;
    let updates = 0;
    let skipped = 0;

    for (const row of rows) {
      const folio = String(row["folio"] ?? "").trim();
      if (!folio) continue;
      seenFolios.add(folio);

      const parsedEntryDate = parseExcelDate(row["fechaIngreso"] ?? null);
      const deadlineDate = parsedEntryDate
        ? addChileanBusinessDaysFromIso(parsedEntryDate, 10)
        : null;
      const fechaLimite = deadlineDate
        ? `${deadlineDate.getUTCFullYear()}-${String(deadlineDate.getUTCMonth() + 1).padStart(2, "0")}-${String(deadlineDate.getUTCDate()).padStart(2, "0")}`
        : "";

      const rawStatus = row["estado"];
      const cleanStatus =
        rawStatus === null || rawStatus === undefined || String(rawStatus).trim() === ""
          ? "Ingresada"
          : normalizeStatus(rawStatus);

      let estadoCumplimiento = "RESUELTA";
      if (cleanStatus === "Ingresada") {
        if (!deadlineDate) {
          estadoCumplimiento = "PENDIENTE_EN_PLAZO";
        } else {
          const diffDays = getChileanBusinessDaysDiff(todayUTC, deadlineDate);
          if (diffDays < 0) estadoCumplimiento = "PENDIENTE_VENCIDA";
          else if (diffDays <= 2) estadoCumplimiento = "POR_VENCER";
          else estadoCumplimiento = "PENDIENTE_EN_PLAZO";
        }
      }

      const valuesForHash = [
        folio,
        parsedEntryDate,
        String(row["sujetoPasivo"] ?? "").trim(),
        String(row["funcion"] ?? "").trim(),
        String(row["nombreSolicitante"] ?? "").trim(),
        String(row["runSolicitante"] ?? "").trim(),
        String(row["observaciones"] ?? "").trim(),
        cleanStatus,
        fechaLimite,
        estadoCumplimiento,
      ] as const;

      const currentHash = calculateHashFromValues(valuesForHash);
      if (!existingMap.has(folio)) {
        insertStmt.run(...valuesForHash, currentHash);
        existingMap.set(folio, currentHash);
        inserts += 1;
      } else if (existingMap.get(folio) !== currentHash) {
        updateStmt.run(...valuesForHash.slice(1), currentHash, folio);
        existingMap.set(folio, currentHash);
        updates += 1;
      } else {
        skipped += 1;
      }
    }

    let deletes = 0;
    const deleteStmt = db.prepare("DELETE FROM solicitudes_incorporacion_sisph WHERE folio = ?");
    for (const existingFolio of existingMap.keys()) {
      if (!seenFolios.has(existingFolio)) {
        deleteStmt.run(existingFolio);
        deletes += 1;
      }
    }

    db.prepare(
      "INSERT OR REPLACE INTO _sync_sheets_metadata (sheet_name, sheet_hash, last_sync, row_count) VALUES ('SISPH', ?, ?, ?)",
    ).run(computeSheetHash(rows), new Date().toISOString(), rows.length);
    db.exec("COMMIT;");
    return Object.freeze({ inserts, updates, skipped, deletes });
  } catch (error) {
    try {
      db.exec("ROLLBACK;");
    } catch {
      // Ignorar rollback fallido.
    }
    throw error;
  }
}

/**
 * Valida e importa todas las hojas del libro `.xlsx` en las bases de staging `data` y registra auditoría en `app`.
 *
 * @param dataDbPath - Ruta a la base SQLite de datos de negocio.
 * @param appDbPath - Ruta a la base SQLite de historial de aplicación.
 * @param workbook - Libro analizado y listo para validación.
 * @param userEmail - Correo del operador autenticado para el registro de historial.
 * @param fileName - Nombre original del archivo importado para trazabilidad.
 * @returns Conteos por hoja de inserciones, actualizaciones, omisiones y eliminaciones.
 */
export function importExcelIntoStagingDatabases(
  dataDbPath: string,
  appDbPath: string,
  workbook: ParsedExcelWorkbook,
  userEmail: string | null,
  fileName?: string | null,
): DataImportStatsRecord {
  const validationErrors = validateExcelWorkbook(workbook);
  if (validationErrors.length > 0) {
    throw new PersistenceError(
      "IMPORT_INVALID",
      `Estructura Excel no válida:\n${validationErrors.join("\n")}`,
    );
  }

  const dataDb = new DatabaseSync(dataDbPath);
  let stats: DataImportStatsRecord;
  try {
    dataDb.exec("PRAGMA busy_timeout=30000; PRAGMA foreign_keys=ON;");
    ensureDataSchema(dataDb);
    const solicitudAceptadaMap: Record<string, number> = {};
    const sh = syncSolicitudesSheet(
      dataDb,
      workbook.sheets["SH"]?.rows ?? [],
      solicitudAceptadaMap,
    );
    const ph = syncPublicadasSheet(dataDb, workbook.sheets["PH"]?.rows ?? [], solicitudAceptadaMap);
    const sph = syncSujetosPasivosSheet(dataDb, workbook.sheets["SPH"]?.rows ?? []);
    const vh = syncViajesSheet(dataDb, workbook.sheets["VH"]?.rows ?? []);
    const dh = syncDonativosSheet(dataDb, workbook.sheets["DH"]?.rows ?? []);
    const sisph = syncIncorporacionesSisphSheet(dataDb, workbook.sheets["SISPH"]?.rows ?? []);
    rebuildActiveSujetoIdsTable(dataDb);
    recalcularTrazabilidadEncomendados(dataDb);
    stats = Object.freeze({ sh, ph, sph, vh, dh, sisph });
  } finally {
    dataDb.close();
  }

  const appDb = new DatabaseSync(appDbPath);
  try {
    appDb.exec(`
      PRAGMA busy_timeout=30000;
      PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS historial_sincronizaciones (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
        usuario TEXT,
        estado TEXT,
        detalles TEXT
      );
    `);
    appDb
      .prepare(
        "INSERT INTO historial_sincronizaciones (timestamp, usuario, estado, detalles) VALUES (?, ?, ?, ?)",
      )
      .run(
        new Date().toISOString(),
        userEmail ?? "Administrador",
        "Exitoso",
        JSON.stringify({
          ...stats,
          ...(fileName ? { fileName } : {}),
        }),
      );
  } finally {
    appDb.close();
  }

  return stats;
}

/**
 * Preserva los registros locales de `solicitudes_incorporacion_sisph` cuando un snapshot
 * remoto descargado de SharePoint aún no incluye esa tabla o viene sin registros de SISPH.
 *
 * @param previousDataFile - Ruta a la base `data` previa antes del reemplazo de snapshot.
 * @param nextDataFile - Ruta a la base `data` entrante descargada.
 */
export function preserveSisphTableIfMissing(previousDataFile: string, nextDataFile: string): void {
  if (!fs.existsSync(previousDataFile) || !fs.existsSync(nextDataFile)) {
    return;
  }

  let previousRows: {
    folio: string | null;
    fecha_ingreso: string | null;
    sujeto_pasivo: string | null;
    funcion: string | null;
    nombre_solicitante: string | null;
    run_solicitante: string | null;
    observaciones: string | null;
    estado: string | null;
    fecha_limite: string | null;
    estado_cumplimiento: string | null;
    row_hash: string | null;
  }[] = [];
  let previousMeta:
    { sheet_hash: string | null; last_sync: string | null; row_count: number | null } | undefined;

  const previousDb = new DatabaseSync(previousDataFile, { readOnly: true });
  try {
    const hasTable = previousDb
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='solicitudes_incorporacion_sisph' LIMIT 1",
      )
      .get();
    if (!hasTable) return;
    previousRows = previousDb
      .prepare(
        `SELECT folio, fecha_ingreso, sujeto_pasivo, funcion, nombre_solicitante, run_solicitante,
                observaciones, estado, fecha_limite, estado_cumplimiento, row_hash
         FROM solicitudes_incorporacion_sisph`,
      )
      .all() as typeof previousRows;
    if (previousRows.length === 0) return;

    const hasMeta = previousDb
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='_sync_sheets_metadata' LIMIT 1",
      )
      .get();
    if (hasMeta) {
      previousMeta = previousDb
        .prepare(
          "SELECT sheet_hash, last_sync, row_count FROM _sync_sheets_metadata WHERE sheet_name = 'SISPH' LIMIT 1",
        )
        .get() as typeof previousMeta;
    }
  } finally {
    previousDb.close();
  }

  const nextDb = new DatabaseSync(nextDataFile);
  try {
    const hasNextTable = nextDb
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='solicitudes_incorporacion_sisph' LIMIT 1",
      )
      .get();
    if (hasNextTable) {
      const nextCountRow = nextDb
        .prepare("SELECT COUNT(*) AS count FROM solicitudes_incorporacion_sisph")
        .get() as { count?: unknown } | undefined;
      if (Number(nextCountRow?.count ?? 0) > 0) {
        return;
      }
    }

    nextDb.exec("PRAGMA busy_timeout=30000; PRAGMA foreign_keys=ON;");
    ensureSisphTableSchema(nextDb);
    nextDb.exec("BEGIN IMMEDIATE;");
    try {
      const insertStmt = nextDb.prepare(`
        INSERT OR IGNORE INTO solicitudes_incorporacion_sisph (
          folio, fecha_ingreso, sujeto_pasivo, funcion,
          nombre_solicitante, run_solicitante, observaciones, estado,
          fecha_limite, estado_cumplimiento, row_hash
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of previousRows) {
        const cleanFolio = row.folio?.trim();
        if (!cleanFolio) continue;
        insertStmt.run(
          cleanFolio,
          row.fecha_ingreso ?? "",
          row.sujeto_pasivo ?? "",
          row.funcion ?? "",
          row.nombre_solicitante ?? "",
          row.run_solicitante ?? "",
          row.observaciones ?? "",
          row.estado ?? "Ingresada",
          row.fecha_limite ?? "",
          row.estado_cumplimiento ?? "RESUELTA",
          row.row_hash ?? "",
        );
      }

      if (previousMeta?.sheet_hash && previousMeta.last_sync) {
        const hasNextMeta = nextDb
          .prepare(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='_sync_sheets_metadata' LIMIT 1",
          )
          .get();
        if (hasNextMeta) {
          nextDb
            .prepare(
              "INSERT OR REPLACE INTO _sync_sheets_metadata (sheet_name, sheet_hash, last_sync, row_count) VALUES ('SISPH', ?, ?, ?)",
            )
            .run(
              previousMeta.sheet_hash,
              previousMeta.last_sync,
              Number(previousMeta.row_count ?? previousRows.length),
            );
        }
      }

      nextDb.exec("COMMIT;");
    } catch (error) {
      try {
        nextDb.exec("ROLLBACK;");
      } catch {
        // Ignorar rollback fallido.
      }
      throw error;
    }
  } finally {
    nextDb.close();
  }
}
