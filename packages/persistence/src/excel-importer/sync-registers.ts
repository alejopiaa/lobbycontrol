import { DatabaseSync } from "node:sqlite";
import { addChileanBusinessDaysFromIso, getChileanBusinessDaysDiff } from "@lobbycontrol/contracts";
import type { SheetImportStatsRecord } from "../types.js";
import {
  calculateHashFromValues,
  computeSheetHash,
  normalizeStatus,
  parseExcelDate,
  parseIntegerOrNull,
  parseMonto,
} from "./normalize.js";
import type { ParsedExcelCellValue } from "./types.js";

export function syncSujetosPasivosSheet(
  db: DatabaseSync,
  rows: readonly Readonly<Record<string, ParsedExcelCellValue>>[],
): SheetImportStatsRecord {
  const currentSheetHash = computeSheetHash(rows);
  const meta = db
    .prepare("SELECT sheet_hash, row_count FROM _sync_sheets_metadata WHERE sheet_name = 'SPH'")
    .get() as { sheet_hash?: string; row_count?: number } | undefined;
  const countRow = db.prepare("SELECT COUNT(*) AS count FROM sujetos_pasivos_sph").get() as
    { count?: number } | undefined;
  const dbCount = Number(countRow?.count ?? 0);

  if (
    meta?.sheet_hash === currentSheetHash &&
    Number(meta.row_count ?? -1) === dbCount &&
    dbCount > 0
  ) {
    return Object.freeze({ inserts: 0, updates: 0, skipped: rows.length, deletes: 0 });
  }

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
        existingMap.set(idSujeto, currentHash);
        inserts += 1;
      } else if (existingMap.get(idSujeto) !== currentHash) {
        updateStmt.run(...valuesForHash.slice(1), currentHash, idSujeto);
        existingMap.set(idSujeto, currentHash);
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

    db.prepare(
      "INSERT OR REPLACE INTO _sync_sheets_metadata (sheet_name, sheet_hash, last_sync, row_count) VALUES ('SPH', ?, ?, ?)",
    ).run(currentSheetHash, new Date().toISOString(), seenIds.size);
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

export function syncViajesSheet(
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

export function syncDonativosSheet(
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

export function syncIncorporacionesSisphSheet(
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
