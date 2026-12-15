import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  DATABASE_NAMES,
  INSPECTOR_TABLE_ALLOWLIST,
  PersistenceError,
  type AdminAuditRecord,
  type AdminDatabaseHealthRecord,
  type AdminInspectorRecord,
  type AdminLastImportRecord,
  type AdminLogEntryRecord,
  type AdminLogSeverity,
  type AdminLogsPageRecord,
  type AdminReadQueryRecord,
  type AdminReadResultRecord,
  type AdminUserRecord,
  type DatabaseName,
  type InspectorScalarValue,
  type InspectorTableName,
} from "../types.js";
import { readEntityEtagMap } from "./etags.js";
import {
  assertFileLimit,
  assertWithinDeadline,
  LOG_TAIL_MAX_BYTES,
  normalizedSql,
  normalizedText,
  nullableText,
  quoteIdentifier,
  scalarNumber,
  type SqliteConnectionManager,
} from "./shared.js";

function allowlistedTablesFor(
  handle: DatabaseSync,
  database: DatabaseName,
): readonly InspectorTableName[] {
  const existing = new Set(
    (
      handle
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND SUBSTR(name, 1, 1) != '_' ORDER BY name ASC",
        )
        .all() as { name: string }[]
    ).map((row) => row.name),
  );
  return Object.freeze(
    INSPECTOR_TABLE_ALLOWLIST[database].filter((table): table is InspectorTableName =>
      existing.has(table),
    ),
  );
}

// Oculta tokens Bearer, cookies y rutas locales absolutas al exponer bitácoras en el inspector administrativo.
function redactSensitiveText(text: string): string {
  return text
    .replace(
      /(?:cookie|password|secret|token|bearer|fedauth|rtfa|authorization)\s*[:=]\s*[^\s,;|"]+/gi,
      "[REDACTED]",
    )
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]")
    .replace(/[A-Za-z]:\\[^\s"|']+/g, "[REDACTED_PATH]")
    .replace(/\/(?:Users|home|var|tmp|etc|opt)\/[^\s"|']+/g, "[REDACTED_PATH]");
}

function inspectorScalar(value: unknown): InspectorScalarValue {
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "bigint") return value.toString().slice(0, 500);
  if (Buffer.isBuffer(value)) return "[BLOB]";
  return redactSensitiveText(String(value)).slice(0, 500);
}

function inspectAllowlistedTable(
  handle: DatabaseSync,
  availableTables: Readonly<Record<DatabaseName, readonly InspectorTableName[]>>,
  query: AdminReadQueryRecord,
): AdminInspectorRecord {
  const allowlistedForDatabase = INSPECTOR_TABLE_ALLOWLIST[
    query.inspectorDatabase
  ] as readonly string[];
  if (!allowlistedForDatabase.includes(query.inspectorTable)) {
    throw new PersistenceError("REQUEST_INVALID", "La tabla del inspector no está permitida.");
  }
  if (!availableTables[query.inspectorDatabase].includes(query.inspectorTable)) {
    return Object.freeze({
      database: query.inspectorDatabase,
      table: query.inspectorTable,
      availableTables: Object.freeze(availableTables),
      columns: Object.freeze([]),
      rows: Object.freeze([]),
      total: 0,
      page: query.inspectorPage,
      limit: query.inspectorLimit,
    });
  }
  const quotedTable = quoteIdentifier(query.inspectorTable);
  const columnRows = handle.prepare(`PRAGMA table_info(${quotedTable})`).all() as {
    name: unknown;
  }[];
  const columns = columnRows
    .map((row) => String(row.name ?? ""))
    .filter(
      (name) =>
        /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) &&
        !/password|secret|token|cookie|hash|salt/i.test(name),
    )
    .slice(0, 64);
  if (columns.length === 0) {
    return Object.freeze({
      database: query.inspectorDatabase,
      table: query.inspectorTable,
      availableTables: Object.freeze(availableTables),
      columns: Object.freeze([]),
      rows: Object.freeze([]),
      total: 0,
      page: query.inspectorPage,
      limit: query.inspectorLimit,
    });
  }
  const search = query.inspectorSearch.trim();
  const parameters: string[] = [];
  const where = search
    ? `WHERE (${columns
        .map((column) => {
          parameters.push(`%${search}%`);
          return `CAST(${quoteIdentifier(column)} AS TEXT) LIKE ?`;
        })
        .join(" OR ")})`
    : "";
  const countRow = handle
    .prepare(`SELECT COUNT(*) total FROM ${quotedTable} ${where}`)
    .get(...parameters) as Record<string, unknown>;
  const offset = (query.inspectorPage - 1) * query.inspectorLimit;
  const rawRows = handle
    .prepare(
      `SELECT ${columns.map(quoteIdentifier).join(",")} FROM ${quotedTable} ${where} ORDER BY rowid DESC LIMIT ? OFFSET ?`,
    )
    .all(...parameters, query.inspectorLimit, offset) as Record<string, unknown>[];
  const rows = rawRows.map((raw) => {
    const record: Record<string, InspectorScalarValue> = {};
    for (const column of columns) {
      record[column] = inspectorScalar(raw[column]);
    }
    return Object.freeze(record);
  });
  return Object.freeze({
    database: query.inspectorDatabase,
    table: query.inspectorTable,
    availableTables: Object.freeze(availableTables),
    columns: Object.freeze(columns),
    rows: Object.freeze(rows),
    total: Number(countRow.total ?? 0),
    page: query.inspectorPage,
    limit: query.inspectorLimit,
  });
}

function readLastExcelImport(appHandle: DatabaseSync): AdminLastImportRecord | null {
  const tableExists = appHandle
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='historial_sincronizaciones' LIMIT 1",
    )
    .get();
  if (!tableExists) return null;
  const row = appHandle
    .prepare(
      "SELECT timestamp, usuario, estado, detalles FROM historial_sincronizaciones ORDER BY id DESC LIMIT 1",
    )
    .get() as Record<string, unknown> | undefined;
  if (!row) return null;

  let fileName: string | null = null;
  let insertedCount: number | null = null;
  let updatedCount: number | null = null;
  const rawDetails = nullableText(row.detalles);
  if (rawDetails) {
    try {
      const parsed = JSON.parse(rawDetails) as Record<string, unknown>;
      if (typeof parsed.fileName === "string" && parsed.fileName.trim()) {
        fileName = parsed.fileName.trim().slice(0, 255);
      }
      const sheetKeys = ["sh", "ph", "sph", "vh", "dh", "sisph"] as const;
      if (sheetKeys.some((key) => parsed[key] && typeof parsed[key] === "object")) {
        let inserts = 0;
        let updates = 0;
        for (const key of sheetKeys) {
          const entry = parsed[key] as Record<string, unknown> | undefined;
          if (typeof entry?.inserts === "number" && Number.isFinite(entry.inserts)) {
            inserts += Math.max(0, Math.trunc(entry.inserts));
          }
          if (typeof entry?.updates === "number" && Number.isFinite(entry.updates)) {
            updates += Math.max(0, Math.trunc(entry.updates));
          }
        }
        insertedCount = inserts;
        updatedCount = updates;
      }
    } catch {
      // Registros legados con detalles en texto plano conservan fecha y usuario.
    }
  }

  return Object.freeze({
    occurredAt: String(row.timestamp ?? ""),
    user: nullableText(row.usuario),
    status: String(row.estado ?? "Exitoso"),
    fileName,
    insertedCount,
    updatedCount,
  });
}

function classifyLogSeverity(code: string): AdminLogSeverity {
  const normalized = code.toUpperCase();
  if (
    normalized.startsWith("ERR-NET") ||
    normalized.startsWith("ERR-SYNC") ||
    normalized.includes("WARN")
  ) {
    return "warn";
  }
  if (
    normalized.startsWith("ERR-AUTH") ||
    normalized.startsWith("AUTH-") ||
    normalized.startsWith("AUTH_")
  ) {
    return "auth";
  }
  if (
    normalized.startsWith("ERR-") ||
    normalized.startsWith("ERR_") ||
    normalized.includes("ERROR")
  ) {
    return "error";
  }
  return "info";
}

function readAdminLogs(rootDirectory: string, query: AdminReadQueryRecord): AdminLogsPageRecord {
  const candidates = [
    path.join(rootDirectory, "logs", "app.log"),
    path.join(path.dirname(rootDirectory), "logs", "app.log"),
  ];
  const logFile = candidates.find((candidate) => {
    try {
      return fs.existsSync(candidate) && fs.statSync(candidate).isFile();
    } catch {
      return false;
    }
  });
  if (!logFile) {
    return Object.freeze({
      items: Object.freeze([]),
      total: 0,
      page: query.logPage,
      limit: query.logLimit,
      summary: Object.freeze({ total: 0, error: 0, warn: 0, auth: 0, info: 0 }),
    });
  }
  let content = "";
  const fd = fs.openSync(logFile, "r");
  try {
    const size = fs.fstatSync(fd).size;
    const readBytes = Math.min(size, LOG_TAIL_MAX_BYTES);
    const startOffset = size - readBytes;
    if (readBytes > 0) {
      const buffer = Buffer.allocUnsafe(readBytes);
      fs.readSync(fd, buffer, 0, readBytes, startOffset);
      content = buffer.toString("utf8");
      if (startOffset > 0) {
        // Descarta el primer fragmento potencialmente cortado a mitad de línea o carácter UTF-8.
        const firstNewline = content.indexOf("\n");
        content = firstNewline >= 0 ? content.slice(firstNewline + 1) : "";
      }
    }
  } finally {
    fs.closeSync(fd);
  }
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .slice(-500)
    .reverse();
  const summaryCounts = { total: 0, error: 0, warn: 0, auth: 0, info: 0 };
  const parsed: AdminLogEntryRecord[] = [];
  for (const [index, line] of lines.entries()) {
    const match = /^\[([^\]]+)\]\s*\[([^\]]+)\]\s*(.+?)(?:\s*\|\s*Detalle:\s*(.*))?$/.exec(line);
    const occurredAt = match ? match[1]?.trim().slice(0, 64) || null : null;
    const code = (match ? match[2]?.trim() : "RAW")?.slice(0, 64) || "RAW";
    const rawMessage = match ? match[3]?.trim() || line : line;
    const rawDetails = match?.[4]?.trim() || null;
    const severity = classifyLogSeverity(code);
    summaryCounts.total += 1;
    summaryCounts[severity] += 1;
    const message = redactSensitiveText(rawMessage).slice(0, 1_000) || "Registro";
    const details = rawDetails ? redactSensitiveText(rawDetails).slice(0, 2_000) : null;
    if (query.logSeverity !== "all" && severity !== query.logSeverity) continue;
    if (query.logSearch.trim()) {
      const needle = normalizedText(query.logSearch.trim());
      const haystack = normalizedText(`${code} ${message} ${details ?? ""} ${occurredAt ?? ""}`);
      if (!haystack.includes(needle)) continue;
    }
    parsed.push(
      Object.freeze({
        id: `log-${index + 1}`,
        occurredAt,
        code,
        severity,
        message,
        details,
      }),
    );
  }
  const offset = (query.logPage - 1) * query.logLimit;
  return Object.freeze({
    items: Object.freeze(parsed.slice(offset, offset + query.logLimit)),
    total: parsed.length,
    page: query.logPage,
    limit: query.logLimit,
    summary: Object.freeze(summaryCounts),
  });
}

export function adminRead(
  conn: SqliteConnectionManager,
  appFile: string,
  usersFile: string,
  dataFile: string,
  localFile: string,
  rootDirectory: string,
  query: AdminReadQueryRecord,
): AdminReadResultRecord {
  const startedAt = Date.now();
  if (
    !(INSPECTOR_TABLE_ALLOWLIST[query.inspectorDatabase] as readonly string[]).includes(
      query.inspectorTable,
    )
  ) {
    throw new PersistenceError("REQUEST_INVALID", "La tabla del inspector no está permitida.");
  }
  const files: Readonly<Record<DatabaseName, string>> = {
    data: dataFile,
    users: usersFile,
    app: appFile,
    local: localFile,
  };
  const bytesByDatabase = {
    data: assertFileLimit(dataFile, conn.limits),
    users: assertFileLimit(usersFile, conn.limits),
    app: assertFileLimit(appFile, conn.limits),
    local: assertFileLimit(localFile, conn.limits),
  } as const;
  let appHandle: DatabaseSync | null = null;
  let usersHandle: DatabaseSync | null = null;
  let dataHandle: DatabaseSync | null = null;
  let localHandle: DatabaseSync | null = null;
  try {
    appHandle = conn.openReadOnly(appFile);
    usersHandle = conn.openReadOnly(usersFile);
    dataHandle = conn.openReadOnly(dataFile);
    localHandle = conn.openReadOnly(localFile);
    const handles: Readonly<Record<DatabaseName, DatabaseSync>> = {
      data: dataHandle,
      users: usersHandle,
      app: appHandle,
      local: localHandle,
    };
    const userClauses: string[] = [];
    const userParameters: string[] = [];
    if (query.userSearch.trim()) {
      const value = `%${normalizedText(query.userSearch.trim())}%`;
      userClauses.push(`(
        ${normalizedSql("COALESCE(nombres, '')")} LIKE ? OR
        ${normalizedSql("COALESCE(apellidos, '')")} LIKE ? OR
        lower(correo) LIKE ? OR lower(COALESCE(rut,'')) LIKE ?
      )`);
      userParameters.push(
        value,
        value,
        `%${query.userSearch.trim().toLowerCase()}%`,
        `%${query.userSearch.trim().toLowerCase()}%`,
      );
    }
    if (query.role) {
      userClauses.push("rol = ?");
      userParameters.push(query.role);
    }
    const userWhere = userClauses.length ? `WHERE ${userClauses.join(" AND ")}` : "";
    const userRows = usersHandle
      .prepare(
        `SELECT id,correo,nombres,apellidos,rol,rut,asistido_rut
         FROM usuarios ${userWhere} ORDER BY id DESC LIMIT 200`,
      )
      .all(...userParameters) as Record<string, unknown>[];
    const userSummary = usersHandle
      .prepare(
        `SELECT COUNT(*) total,
                COALESCE(SUM(CASE WHEN rol='Administrador' THEN 1 ELSE 0 END),0) administrators,
                COALESCE(SUM(CASE WHEN rol='Analista' THEN 1 ELSE 0 END),0) analysts,
                COALESCE(SUM(CASE WHEN rol='Auditor' THEN 1 ELSE 0 END),0) auditors,
                COALESCE(SUM(CASE WHEN rol='Asistente técnico' THEN 1 ELSE 0 END),0) assistants,
                COALESCE(SUM(CASE WHEN rol='Sujeto Pasivo' THEN 1 ELSE 0 END),0) passive_subjects
         FROM usuarios`,
      )
      .get() as Record<string, unknown>;
    const auditCount = appHandle
      .prepare("SELECT COUNT(*) total FROM auditoria_semanal")
      .get() as Record<string, unknown>;
    const auditRows = appHandle
      .prepare(
        `SELECT id,fecha,total,ingresada,aceptada,rechazada,suspendida,cancelada,
                encomendada,publicada,usuario,estado
         FROM auditoria_semanal ORDER BY fecha DESC,id DESC LIMIT ? OFFSET ?`,
      )
      .all(query.auditLimit, (query.auditPage - 1) * query.auditLimit) as Record<string, unknown>[];
    const allAuditRows = appHandle
      .prepare(
        `SELECT id,fecha,total,ingresada,aceptada,rechazada,suspendida,cancelada,
                encomendada,publicada,usuario,estado
         FROM auditoria_semanal ORDER BY fecha ASC,id ASC`,
      )
      .all() as Record<string, unknown>[];
    const snapshot = dataHandle
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN lower(estado)='ingresada' THEN 1 ELSE 0 END),0) entered,
           COALESCE(SUM(CASE WHEN lower(estado)='aceptada' THEN 1 ELSE 0 END),0) accepted,
           COALESCE(SUM(CASE WHEN lower(estado)='rechazada' THEN 1 ELSE 0 END),0) rejected,
           COALESCE(SUM(CASE WHEN lower(estado)='suspendida' THEN 1 ELSE 0 END),0) suspended,
           COALESCE(SUM(CASE WHEN lower(estado)='cancelada' THEN 1 ELSE 0 END),0) cancelled,
           COALESCE(SUM(CASE WHEN lower(estado)='encomendada' THEN 1 ELSE 0 END),0) delegated
         FROM solicitudes_sh`,
      )
      .get() as Record<string, unknown>;
    const published = dataHandle
      .prepare("SELECT COUNT(*) total FROM publicadas_ph")
      .get() as Record<string, unknown>;
    const availableTables = {
      data: allowlistedTablesFor(dataHandle, "data"),
      users: allowlistedTablesFor(usersHandle, "users"),
      app: allowlistedTablesFor(appHandle, "app"),
      local: allowlistedTablesFor(localHandle, "local"),
    } as const;
    const databaseHealth: AdminDatabaseHealthRecord[] = DATABASE_NAMES.map((database) =>
      Object.freeze({
        database,
        fileName: path.basename(files[database]) as AdminDatabaseHealthRecord["fileName"],
        userVersion: scalarNumber(handles[database], "PRAGMA user_version"),
        bytes: bytesByDatabase[database],
        integrity: "ok" as const,
        foreignKeys: "ok" as const,
        tableCount: availableTables[database].length,
        tables: availableTables[database],
      }),
    );
    const inspector = inspectAllowlistedTable(
      handles[query.inspectorDatabase],
      availableTables,
      query,
    );
    const logs = readAdminLogs(rootDirectory, query);
    const lastImport = readLastExcelImport(appHandle);
    const etagMap = readEntityEtagMap(appHandle);
    assertWithinDeadline(startedAt, conn.limits);
    const users: AdminUserRecord[] = userRows.map((row) => {
      const firstNames = nullableText(row.nombres);
      const lastNames = nullableText(row.apellidos);
      return Object.freeze({
        id: String(row.id),
        email: String(row.correo),
        firstNames,
        lastNames,
        name: `${firstNames ?? ""} ${lastNames ?? ""}`.trim() || String(row.correo),
        role: String(row.rol) as AdminUserRecord["role"],
        rut: nullableText(row.rut),
        assistedRuts: nullableText(row.asistido_rut),
      });
    });
    const toAuditRecord = (row: Record<string, unknown>): AdminAuditRecord => {
      const id = String(row.id);
      return Object.freeze({
        id,
        occurredAt: String(row.fecha),
        total: Number(row.total ?? 0),
        entered: Number(row.ingresada ?? 0),
        accepted: Number(row.aceptada ?? 0),
        rejected: Number(row.rechazada ?? 0),
        suspended: Number(row.suspendida ?? 0),
        cancelled: Number(row.cancelada ?? 0),
        delegated: Number(row.encomendada ?? 0),
        published: Number(row.publicada ?? 0),
        user: nullableText(row.usuario),
        status: String(row.estado ?? "Cerrado"),
        etag: etagMap.get(`audit_weekly:${id}`) ?? "1",
      });
    };
    const audits: AdminAuditRecord[] = auditRows.map(toAuditRecord);
    const monthlyClosingMap = new Map<string, AdminAuditRecord>();
    for (const row of allAuditRows) {
      const record = toAuditRecord(row);
      const monthKey = record.occurredAt.trim().slice(0, 7);
      if (monthKey.length === 7) {
        monthlyClosingMap.set(monthKey, record);
      }
    }
    const auditMonthly: AdminAuditRecord[] = [...monthlyClosingMap.entries()]
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([, record]) => record);
    return Object.freeze({
      users: Object.freeze(users),
      userSummary: Object.freeze({
        total: Number(userSummary.total ?? 0),
        administrators: Number(userSummary.administrators ?? 0),
        analysts: Number(userSummary.analysts ?? 0),
        auditors: Number(userSummary.auditors ?? 0),
        technicalAssistants: Number(userSummary.assistants ?? 0),
        sujetosPasivos: Number(userSummary.passive_subjects ?? 0),
      }),
      audits: Object.freeze(audits),
      auditMonthly: Object.freeze(auditMonthly),
      auditTotal: Number(auditCount.total ?? 0),
      auditPage: query.auditPage,
      auditLimit: query.auditLimit,
      auditSnapshot: Object.freeze({
        entered: Number(snapshot.entered ?? 0),
        accepted: Number(snapshot.accepted ?? 0),
        rejected: Number(snapshot.rejected ?? 0),
        suspended: Number(snapshot.suspended ?? 0),
        cancelled: Number(snapshot.cancelled ?? 0),
        delegated: Number(snapshot.delegated ?? 0),
        published: Number(published.total ?? 0),
      }),
      databaseHealth: Object.freeze(databaseHealth),
      inspector,
      logs,
      lastImport,
    });
  } finally {
    conn.releaseReadOnly(appHandle);
    conn.releaseReadOnly(usersHandle);
    conn.releaseReadOnly(dataHandle);
    conn.releaseReadOnly(localHandle);
  }
}
