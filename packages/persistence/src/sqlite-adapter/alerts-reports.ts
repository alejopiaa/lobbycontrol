import type { DatabaseSync } from "node:sqlite";
import { local003ScopedAlerts } from "../migrations/local/003-scoped-alerts.js";
import {
  PersistenceError,
  type AlertItemRecord,
  type AlertMutationItemRecord,
  type AlertSeverityRecord,
  type AlertTypeRecord,
  type AlertsListResultRecord,
  type ReportSequenceConsumeResultRecord,
  type ReportSequenceRecord,
} from "../types.js";
import { migrateDatabase } from "./lifecycle.js";
import {
  assertFileLimit,
  assertWithinDeadline,
  daysDiff,
  nullableBoundedText,
  nullableInteger,
  scalarNumber,
  type SqliteConnectionManager,
} from "./shared.js";

const ALERT_SEVERITY_RANK: Readonly<Record<AlertSeverityRecord, number>> = {
  info: 0,
  warning: 1,
  danger: 2,
};

interface ManagedAlertEntry {
  readonly state: "leida" | "pospuesta";
  readonly severityAtAction: AlertSeverityRecord | null;
  readonly snoozedUntil: string | null;
}

function formatLocalIsoToday(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function parseAlertSeverity(raw: unknown): AlertSeverityRecord | null {
  return raw === "danger" || raw === "warning" || raw === "info" ? raw : null;
}

function resolveManagedAlertStatus(
  managed: ManagedAlertEntry | undefined,
  currentSeverity: AlertSeverityRecord,
  today: string,
): {
  readonly managedState: "leida" | "pospuesta" | null;
  readonly snoozedUntil: string | null;
  readonly escalated: boolean;
} {
  if (!managed) {
    return { managedState: null, snoozedUntil: null, escalated: false };
  }
  const currentRank = ALERT_SEVERITY_RANK[currentSeverity];
  const managedRank =
    managed.severityAtAction !== null ? ALERT_SEVERITY_RANK[managed.severityAtAction] : currentRank;
  const escalated = managedRank < currentRank;

  if (managed.state === "pospuesta") {
    if (!managed.snoozedUntil || today >= managed.snoozedUntil) {
      return { managedState: null, snoozedUntil: null, escalated: false };
    }
    if (escalated) {
      return { managedState: null, snoozedUntil: null, escalated: true };
    }
    return { managedState: "pospuesta", snoozedUntil: managed.snoozedUntil, escalated: false };
  }

  if (escalated) {
    return { managedState: null, snoozedUntil: null, escalated: true };
  }
  return { managedState: "leida", snoozedUntil: null, escalated: false };
}

function computeCurrentSeverity(
  type: AlertTypeRecord,
  row: Record<string, unknown>,
  today: string,
): AlertSeverityRecord {
  if (type === "agenda") return "info";
  if (type === "solicitud") {
    const deadline = nullableBoundedText(row.fecha_limite_sh, 64);
    const daysRemaining =
      daysDiff(today, deadline) ?? nullableInteger(row.dias_habiles_respuesta) ?? 0;
    return daysRemaining < 0 ? "danger" : "warning";
  }
  const deadline = nullableBoundedText(row.fecha_limite_publicacion, 64);
  const daysRemaining = daysDiff(today, deadline) ?? 0;
  return daysRemaining < 0 ? "danger" : "warning";
}

/**
 * Asegura que `local.db` tenga aplicado el esquema v3 de alertas aisladas por usuario y perfil.
 *
 * @returns `true` si aplicó la migración o actualizó la estructura de `alertas_gestionadas`.
 */
export function ensureLocalAlertsMigrated(
  conn: SqliteConnectionManager,
  localFile: string,
): boolean {
  assertFileLimit(localFile, conn.limits);
  const readHandle = conn.openReadOnly(localFile);
  let userVersion: number;
  let hasScopedColumn: boolean;
  try {
    userVersion = scalarNumber(readHandle, "PRAGMA user_version");
    const columns = readHandle.prepare("PRAGMA table_info(alertas_gestionadas)").all() as {
      name?: unknown;
    }[];
    hasScopedColumn = columns.some((column) => column.name === "alcance_usuario");
  } finally {
    conn.releaseReadOnly(readHandle);
  }
  if (userVersion < 3) {
    migrateDatabase(conn, "local", localFile);
    return true;
  }
  if (!hasScopedColumn) {
    const writeHandle = conn.openReadWrite(localFile);
    try {
      writeHandle.exec("BEGIN IMMEDIATE");
      try {
        writeHandle.exec(local003ScopedAlerts.sql);
        writeHandle.exec("COMMIT");
      } catch (error) {
        writeHandle.exec("ROLLBACK");
        throw error;
      }
    } finally {
      writeHandle.close();
    }
    return true;
  }
  return false;
}

function readReportSequenceValue(handle: DatabaseSync): number {
  const table = handle
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='configuracion_local'")
    .get() as { name?: string } | undefined;
  if (table?.name !== "configuracion_local") return 1;
  const row = handle
    .prepare("SELECT valor FROM configuracion_local WHERE clave='correlativo_reportes_rap'")
    .get() as { valor?: unknown } | undefined;
  const parsed = Number.parseInt(String(row?.valor ?? ""), 10);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : 1;
}

function formatRapCode(today: string, sequenceNumber: number): string {
  const compactDate = `${today.slice(2, 4)}${today.slice(5, 7)}${today.slice(8, 10)}`;
  return `RAP${compactDate}-${String(sequenceNumber).padStart(3, "0")}`;
}

export function alertsList(
  conn: SqliteConnectionManager,
  dataFile: string,
  localFile: string,
  today: string,
  targetRut: string | null,
  userScope = "global",
): AlertsListResultRecord {
  const startedAt = Date.now();
  assertFileLimit(dataFile, conn.limits);
  assertFileLimit(localFile, conn.limits);
  ensureLocalAlertsMigrated(conn, localFile);
  const dataHandle = conn.openReadOnly(dataFile);
  let localHandle: DatabaseSync | null = null;
  try {
    localHandle = conn.openReadOnly(localFile);
    const managedMap = new Map<string, ManagedAlertEntry>();
    const localTables = localHandle
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='alertas_gestionadas'")
      .get() as { name?: string } | undefined;
    if (localTables?.name === "alertas_gestionadas") {
      const managedRows = localHandle
        .prepare(
          `SELECT tipo, solicitud_id, estado, severidad_al_gestionar, pospuesta_hasta
           FROM alertas_gestionadas
           WHERE alcance_usuario = ?`,
        )
        .all(userScope) as {
        tipo: unknown;
        solicitud_id: unknown;
        estado: unknown;
        severidad_al_gestionar: unknown;
        pospuesta_hasta: unknown;
      }[];
      for (const row of managedRows) {
        const estado = String(row.estado ?? "");
        if (estado === "leida" || estado === "pospuesta") {
          managedMap.set(`${String(row.tipo)}:${String(row.solicitud_id)}`, {
            state: estado,
            severityAtAction: parseAlertSeverity(row.severidad_al_gestionar),
            snoozedUntil: nullableBoundedText(row.pospuesta_hasta, 64),
          });
        }
      }
    }
    const userClause = targetRut
      ? "AND (sujeto_pasivo_id IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_sph WHERE rut = ?) OR lower(sujeto_pasivo) IN (SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE rut = ?))"
      : "";
    const userParams = targetRut ? [targetRut, targetRut] : [];
    const requestRows = dataHandle
      .prepare(
        `SELECT id,folio_lobby,sujeto_pasivo,sujeto_activo,materia,substr(especificacion_materia,1,500) AS especificacion_trim,fecha_limite_sh,dias_habiles_respuesta
         FROM solicitudes_sh
         WHERE lower(estado)='ingresada'
           ${userClause}
         ORDER BY
           CASE
             WHEN date(substr(replace(trim(COALESCE(fecha_limite_sh, '')), '/', '-'), 1, 10)) IS NOT NULL THEN 0
             ELSE 1
           END ASC,
           fecha_limite_sh ASC,
           id DESC
         LIMIT 2500`,
      )
      .all(...userParams) as Record<string, unknown>[];
    const publicationRows = dataHandle
      .prepare(
        `SELECT id,folio_lobby,sujeto_pasivo,sujeto_activo,materia,substr(especificacion_materia,1,500) AS especificacion_trim,fecha_limite_publicacion,fecha_agendada
         FROM solicitudes_sh
         WHERE lower(estado)='aceptada'
           AND fecha_agendada IS NOT NULL AND trim(fecha_agendada)<>'' AND trim(fecha_agendada)<>'-'
           AND (folio_lobby IS NULL OR trim(folio_lobby)='' OR folio_lobby NOT IN (
             SELECT folio_lobby FROM publicadas_ph WHERE folio_lobby IS NOT NULL AND trim(folio_lobby)<>''
           ))
           ${userClause}
         ORDER BY
           CASE
             WHEN date(substr(replace(trim(COALESCE(fecha_limite_publicacion, '')), '/', '-'), 1, 10)) IS NOT NULL THEN 0
             ELSE 1
           END ASC,
           fecha_limite_publicacion ASC,
           id DESC
         LIMIT 2500`,
      )
      .all(...userParams) as Record<string, unknown>[];
    const agendaRows = dataHandle
      .prepare(
        `SELECT id,folio_lobby,sujeto_pasivo,sujeto_activo,materia,substr(especificacion_materia,1,500) AS especificacion_trim,fecha_agendada
         FROM solicitudes_sh
         WHERE lower(estado)='aceptada'
           AND substr(COALESCE(fecha_agendada,''),1,10)=?
           ${userClause}
         ORDER BY fecha_agendada ASC,id DESC LIMIT 500`,
      )
      .all(today, ...userParams) as Record<string, unknown>[];
    const items: AlertItemRecord[] = [];
    for (const row of requestRows) {
      const id = String(row.id).slice(0, 64);
      const deadline = nullableBoundedText(row.fecha_limite_sh, 64);
      const daysRemaining =
        daysDiff(today, deadline) ?? nullableInteger(row.dias_habiles_respuesta) ?? 0;
      if (daysRemaining > 1) continue;
      const folio = nullableBoundedText(row.folio_lobby, 200);
      const severity: AlertSeverityRecord = daysRemaining < 0 ? "danger" : "warning";
      const resolved = resolveManagedAlertStatus(
        managedMap.get(`solicitud:${id}`),
        severity,
        today,
      );
      const message = (
        daysRemaining < 0
          ? `Folio ${folio ?? "Sin folio"} - Solicitud vencida hace ${Math.abs(daysRemaining)}d`
          : `Folio ${folio ?? "Sin folio"} - Solicitud por vencer (${daysRemaining}d restantes)`
      ).slice(0, 1_000);
      items.push(
        Object.freeze({
          id,
          type: "solicitud",
          folio,
          sujetoPasivo: nullableBoundedText(row.sujeto_pasivo, 500),
          sujetoActivo: nullableBoundedText(row.sujeto_activo, 500),
          materia: nullableBoundedText(row.materia, 2_000),
          detalleMateria: nullableBoundedText(row.especificacion_trim, 1_000),
          deadline,
          daysRemaining,
          severity,
          message,
          managedState: resolved.managedState,
          snoozedUntil: resolved.snoozedUntil,
          escalated: resolved.escalated,
        }),
      );
    }
    for (const row of publicationRows) {
      const id = String(row.id).slice(0, 64);
      const deadline = nullableBoundedText(row.fecha_limite_publicacion, 64);
      const daysRemaining = daysDiff(today, deadline) ?? 0;
      if (daysRemaining > 5) continue;
      const folio = nullableBoundedText(row.folio_lobby, 200);
      const severity: AlertSeverityRecord = daysRemaining < 0 ? "danger" : "warning";
      const resolved = resolveManagedAlertStatus(
        managedMap.get(`publicacion:${id}`),
        severity,
        today,
      );
      const message = (
        daysRemaining < 0
          ? `Folio ${folio ?? "Sin folio"} - Publicación atrasada hace ${Math.abs(daysRemaining)}d`
          : `Folio ${folio ?? "Sin folio"} - Pendiente publicar (${daysRemaining}d restantes)`
      ).slice(0, 1_000);
      items.push(
        Object.freeze({
          id,
          type: "publicacion",
          folio,
          sujetoPasivo: nullableBoundedText(row.sujeto_pasivo, 500),
          sujetoActivo: nullableBoundedText(row.sujeto_activo, 500),
          materia: nullableBoundedText(row.materia, 2_000),
          detalleMateria: nullableBoundedText(row.especificacion_trim, 1_000),
          deadline,
          daysRemaining,
          severity,
          message,
          managedState: resolved.managedState,
          snoozedUntil: resolved.snoozedUntil,
          escalated: resolved.escalated,
        }),
      );
    }
    for (const row of agendaRows) {
      const id = String(row.id).slice(0, 64);
      const folio = nullableBoundedText(row.folio_lobby, 200);
      const scheduledAt = nullableBoundedText(row.fecha_agendada, 64);
      const sujetoActivo = nullableBoundedText(row.sujeto_activo, 500);
      const resolved = resolveManagedAlertStatus(managedMap.get(`agenda:${id}`), "info", today);
      items.push(
        Object.freeze({
          id,
          type: "agenda",
          folio,
          sujetoPasivo: nullableBoundedText(row.sujeto_pasivo, 500),
          sujetoActivo,
          materia: nullableBoundedText(row.materia, 2_000),
          detalleMateria: nullableBoundedText(row.especificacion_trim, 1_000),
          deadline: scheduledAt,
          daysRemaining: 0,
          severity: "info",
          message:
            `Audiencia hoy (${scheduledAt ?? today}) - Sujeto activo: ${sujetoActivo ?? "No especificado"}`.slice(
              0,
              1_000,
            ),
          managedState: resolved.managedState,
          snoozedUntil: resolved.snoozedUntil,
          escalated: resolved.escalated,
        }),
      );
    }
    const severityOrder: Readonly<Record<AlertSeverityRecord, number>> = {
      danger: 0,
      warning: 1,
      info: 2,
    };
    items.sort(
      (left, right) =>
        severityOrder[left.severity] - severityOrder[right.severity] ||
        left.daysRemaining - right.daysRemaining ||
        left.id.localeCompare(right.id),
    );
    assertWithinDeadline(startedAt, conn.limits);
    const bounded = items.slice(0, 5_000);
    const pendingCount = bounded.filter((item) => item.managedState === null).length;
    const snoozedCount = bounded.filter((item) => item.managedState === "pospuesta").length;
    const readCount = bounded.filter((item) => item.managedState === "leida").length;
    return Object.freeze({
      items: Object.freeze(bounded),
      summary: Object.freeze({
        total: bounded.length,
        pending: pendingCount,
        snoozed: snoozedCount,
        read: readCount,
        solicitud: bounded.filter((item) => item.type === "solicitud").length,
        publicacion: bounded.filter((item) => item.type === "publicacion").length,
        agenda: bounded.filter((item) => item.type === "agenda").length,
      }),
    });
  } finally {
    conn.releaseReadOnly(localHandle);
    conn.releaseReadOnly(dataHandle);
  }
}

export function alertsManage(
  conn: SqliteConnectionManager,
  dataFile: string,
  localFile: string,
  items: readonly AlertMutationItemRecord[],
  targetRut: string | null,
  userScope = "global",
  today?: string,
): void {
  const startedAt = Date.now();
  const effectiveToday = today ?? formatLocalIsoToday();
  assertFileLimit(dataFile, conn.limits);
  assertFileLimit(localFile, conn.limits);
  ensureLocalAlertsMigrated(conn, localFile);
  const dataHandle = conn.openReadOnly(dataFile);
  let localHandle: DatabaseSync | null = null;
  try {
    const userClause = targetRut
      ? "AND (sujeto_pasivo_id IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_sph WHERE rut = ?) OR lower(sujeto_pasivo) IN (SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE rut = ?))"
      : "";
    const userParams = targetRut ? [targetRut, targetRut] : [];
    const checkStatement = dataHandle.prepare(
      `SELECT id, fecha_limite_sh, dias_habiles_respuesta, fecha_limite_publicacion
       FROM solicitudes_sh
       WHERE CAST(id AS TEXT)=? ${userClause} LIMIT 1`,
    );
    const verifiedRows: Array<{
      readonly item: AlertMutationItemRecord;
      readonly severity: AlertSeverityRecord;
    }> = [];
    for (const item of items) {
      const row = checkStatement.get(item.requestId, ...userParams) as
        Record<string, unknown> | undefined;
      if (!row) {
        throw new PersistenceError(
          "ALERT_TARGET_NOT_FOUND",
          "La solicitud asociada a la alerta no existe o no pertenece a tu alcance.",
        );
      }
      verifiedRows.push({
        item,
        severity: computeCurrentSeverity(item.type, row, effectiveToday),
      });
    }
    localHandle = conn.openReadWrite(localFile);
    localHandle.exec("BEGIN IMMEDIATE");
    try {
      const deleteStmt = localHandle.prepare(
        "DELETE FROM alertas_gestionadas WHERE alcance_usuario=? AND tipo=? AND CAST(solicitud_id AS TEXT)=?",
      );
      const upsertStmt = localHandle.prepare(
        `INSERT OR REPLACE INTO alertas_gestionadas(
           alcance_usuario, tipo, solicitud_id, estado, severidad_al_gestionar, pospuesta_hasta, fecha_actualizacion
         )
         VALUES(?,?,?,?,?,?,datetime('now'))`,
      );
      for (const { item, severity } of verifiedRows) {
        if (item.state === null || item.state === "activa") {
          deleteStmt.run(userScope, item.type, item.requestId);
        } else if (item.state === "pospuesta") {
          if (!item.snoozedUntil) {
            throw new PersistenceError(
              "REQUEST_INVALID",
              "Debes indicar la fecha hasta la cual posponer la alerta.",
            );
          }
          upsertStmt.run(
            userScope,
            item.type,
            item.requestId,
            "pospuesta",
            severity,
            item.snoozedUntil,
          );
        } else {
          upsertStmt.run(userScope, item.type, item.requestId, "leida", severity, null);
        }
      }
      localHandle.exec("COMMIT");
    } catch (error) {
      localHandle.exec("ROLLBACK");
      throw error;
    }
    assertWithinDeadline(startedAt, conn.limits);
  } finally {
    localHandle?.close();
    conn.releaseReadOnly(dataHandle);
  }
}

export function reportSequenceGet(
  conn: SqliteConnectionManager,
  localFile: string,
  today: string,
): ReportSequenceRecord {
  assertFileLimit(localFile, conn.limits);
  const handle = conn.openReadOnly(localFile);
  try {
    const current = readReportSequenceValue(handle);
    return Object.freeze({
      current,
      formattedNext: formatRapCode(today, current),
    });
  } finally {
    conn.releaseReadOnly(handle);
  }
}

export function reportSequenceConsume(
  conn: SqliteConnectionManager,
  localFile: string,
  count: number,
  today: string,
): ReportSequenceConsumeResultRecord {
  assertFileLimit(localFile, conn.limits);
  const handle = conn.openReadWrite(localFile);
  try {
    handle.exec(`
      CREATE TABLE IF NOT EXISTS configuracion_local (
        clave TEXT PRIMARY KEY,
        valor TEXT NOT NULL
      );
      BEGIN IMMEDIATE;
    `);
    try {
      const start = readReportSequenceValue(handle);
      const next = start + count;
      const codes: string[] = [];
      for (let index = 0; index < count; index++) {
        codes.push(formatRapCode(today, start + index));
      }
      handle
        .prepare(
          "INSERT OR REPLACE INTO configuracion_local(clave,valor) VALUES('correlativo_reportes_rap',?)",
        )
        .run(String(next));
      handle.exec("COMMIT");
      return Object.freeze({
        start,
        count,
        next,
        firstCode: codes[0] ?? formatRapCode(today, start),
        codes: Object.freeze(codes),
      });
    } catch (error) {
      handle.exec("ROLLBACK");
      throw error;
    }
  } finally {
    handle.close();
  }
}

export function reportSequenceSet(
  conn: SqliteConnectionManager,
  localFile: string,
  value: number,
  today: string,
): ReportSequenceRecord {
  assertFileLimit(localFile, conn.limits);
  const handle = conn.openReadWrite(localFile);
  try {
    handle.exec(`
      CREATE TABLE IF NOT EXISTS configuracion_local (
        clave TEXT PRIMARY KEY,
        valor TEXT NOT NULL
      );
      BEGIN IMMEDIATE;
    `);
    try {
      handle
        .prepare(
          "INSERT OR REPLACE INTO configuracion_local(clave,valor) VALUES('correlativo_reportes_rap',?)",
        )
        .run(String(value));
      handle.exec("COMMIT");
      return Object.freeze({
        current: value,
        formattedNext: formatRapCode(today, value),
      });
    } catch (error) {
      handle.exec("ROLLBACK");
      throw error;
    }
  } finally {
    handle.close();
  }
}
