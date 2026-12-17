import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { PersistenceError, type DataImportStatsRecord } from "../types.js";
import {
  ensureDataSchema,
  ensureSisphTableSchema,
  rebuildActiveSujetoIdsTable,
  recalcularTrazabilidadEncomendados,
} from "./schema.js";
import { syncPublicadasSheet, syncSolicitudesSheet } from "./sync-hearings.js";
import {
  syncDonativosSheet,
  syncIncorporacionesSisphSheet,
  syncSujetosPasivosSheet,
  syncViajesSheet,
} from "./sync-registers.js";
import type { ParsedExcelWorkbook } from "./types.js";
import { validateExcelWorkbook } from "./xlsx-reader.js";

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
    // Copia temporal de staging: prioriza escritura rápida en memoria y restaura PRAGMA síncrono al cerrar.
    dataDb.exec(`
      PRAGMA busy_timeout=30000;
      PRAGMA foreign_keys=ON;
      PRAGMA synchronous=OFF;
      PRAGMA journal_mode=MEMORY;
      PRAGMA temp_store=MEMORY;
      PRAGMA cache_size=-32768;
    `);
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
    dataDb.exec("PRAGMA synchronous=NORMAL;");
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
