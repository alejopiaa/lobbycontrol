/** Límite máximo de tamaño en bytes aceptado para archivos `.xlsx` de importación (64 MB). */
export const MAX_EXCEL_IMPORT_BYTES = 64 * 1024 * 1024;
export const MAX_UNCOMPRESSED_ENTRY_BYTES = 64 * 1024 * 1024;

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
