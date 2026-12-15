import { DatabaseSync } from "node:sqlite";
import {
  addChileanBusinessDaysFromIso,
  getChileanBusinessDaysDiff,
  getLastChileanBusinessDayOfMonth,
  parseIsoDateAsUtc,
} from "@lobbycontrol/contracts";
import type { SheetImportStatsRecord } from "../types.js";
import {
  calculateHashFromValues,
  getCargoClean,
  getPublishedDelay,
  normalizeStatus,
  parseExcelDate,
  parseIntegerOrNull,
} from "./normalize.js";
import { recalcularTrazabilidadEncomendados } from "./schema.js";
import type { ParsedExcelCellValue } from "./types.js";

export function syncSolicitudesSheet(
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
        const responseUTC = parseIsoDateAsUtc(parsedResponseDate);
        if (responseUTC) {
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
        const scheduledUTC = parseIsoDateAsUtc(parsedScheduledDate);
        if (scheduledUTC) {
          const deadlinePub = getLastChileanBusinessDayOfMonth(
            scheduledUTC.getUTCFullYear(),
            scheduledUTC.getUTCMonth(),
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
        existingMap.set(idLobby, currentHash);
        inserts += 1;
      } else if (existingMap.get(idLobby) !== currentHash) {
        updateStmt.run(...valuesForHash.slice(1), currentHash, idLobby);
        existingMap.set(idLobby, currentHash);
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

export function syncPublicadasSheet(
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
        existingMap.set(idLobby, currentHash);
        inserts += 1;
      } else if (existingMap.get(idLobby) !== currentHash) {
        updateStmt.run(...valuesForHash.slice(1), currentHash, idLobby);
        existingMap.set(idLobby, currentHash);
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
