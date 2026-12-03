import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import {
  addChileanBusinessDaysFromIso,
  classifyPositionDirection,
  diffIsoChileanBusinessDays,
  getLastChileanBusinessDayOfMonth,
  getLatestChileanBusinessDayIso,
  resolveDirectionKeyFilter,
} from "@lobbycontrol/contracts";
import { migrationsFor } from "./migrations/index.js";
import {
  DATABASE_NAMES,
  DEFAULT_PERSISTENCE_LIMITS,
  INSPECTOR_TABLE_ALLOWLIST,
  PersistenceError,
  type AppReconcileResultRecord,
  type AppRemoteMutationRecord,
  type BackupReceipt,
  type CalendarEventRecord,
  type CalendarEventsQueryRecord,
  type CalendarEventsRecord,
  type AdminAuditCreateRecord,
  type AdminAuditMutationResultRecord,
  type AdminAuditRecord,
  type AdminAuditUpdateRecord,
  type AdminDatabaseHealthRecord,
  type AdminInspectorRecord,
  type AdminLastImportRecord,
  type AdminLogEntryRecord,
  type AdminLogsPageRecord,
  type AdminLogSeverity,
  type AdminReadQueryRecord,
  type AdminReadResultRecord,
  type AdminUserRecord,
  type AdminUserMutationInputRecord,
  type StagedAdminUserMutationRecord,
  type AlertItemRecord,
  type AlertManagedStateRecord,
  type AlertMutationItemRecord,
  type AlertsListResultRecord,
  type AlertSeverityRecord,
  type DatabaseHealth,
  type DatabaseName,
  type DashboardAnalyticsQueryRecord,
  type DashboardAnalyticsRecord,
  type DashboardFilterCatalogRecord,
  type DashboardInboxItemRecord,
  type DashboardMonthlyCompliancePointRecord,
  type DashboardStatusBreakdownItemRecord,
  type DashboardSummaryRecord,
  type DashboardTodayHearingRecord,
  type DashboardTopSubjectItemRecord,
  type DashboardYearlyPointRecord,
  type SujetoPasivoCatalogItemRecord,
  type DonativoListItemRecord,
  type DonativoListPageRecord,
  type DonativoListQueryRecord,
  type HelpdeskCatalogRecord,
  type HelpdeskCategoryCreateRecord,
  type HelpdeskCategoryMutationResultRecord,
  type HelpdeskCategoryUpdateRecord,
  type HelpdeskContactCreateRecord,
  type HelpdeskContactMergeRecord,
  type HelpdeskContactMergeResultRecord,
  type HelpdeskContactMutationResultRecord,
  type HelpdeskContactRecord,
  type HelpdeskContactUpdateRecord,
  type HelpdeskDepartmentCreateRecord,
  type HelpdeskDepartmentMutationResultRecord,
  type HelpdeskDepartmentRecord,
  type HelpdeskDepartmentUpdateRecord,
  type HelpdeskEntityDeleteRecord,
  type HelpdeskEntityMutationReceiptRecord,
  type HelpdeskEntryCreateRecord,
  type HelpdeskEntryMutationResultRecord,
  type HelpdeskEntryUpdateRecord,
  type HelpdeskReadQueryRecord,
  type HelpdeskReadResultRecord,
  type HelpdeskReorderRecord,
  type HelpdeskTicketRecord,
  type InspectorScalarValue,
  type InspectorTableName,
  type PersistenceLimits,
  type SujetoPasivoIncorporacionItemRecord,
  type SujetoPasivoIncorporacionListQueryRecord,
  type SujetoPasivoIncorporacionPageRecord,
  type SujetoPasivoListItemRecord,
  type SujetoPasivoListPageRecord,
  type SujetoPasivoListQueryRecord,
  type SujetoPasivoSearchOptionRecord,
  type SujetoPasivoSearchQueryRecord,
  type PublicadaListItemRecord,
  type PublicadaListPageRecord,
  type SolicitudListItemRecord,
  type SolicitudListPageRecord,
  type SolicitudListQueryRecord,
  type SolicitudListSummaryRecord,
  type SolicitudTabCountsQueryRecord,
  type SolicitudTabCountsRecord,
  type ReportSequenceConsumeResultRecord,
  type ReportSequenceRecord,
  type UserAuthorizationRecord,
  type UserRepresentationRecord,
  type SynchronizationHistoryRecord,
  type SynchronizationStateRecord,
  type ViajeListItemRecord,
  type ViajeListPageRecord,
  type ViajeListQueryRecord,
} from "./types.js";

function quoteIdentifier(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

function quoteSqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function serializableValue(value: unknown): unknown {
  if (typeof value === "bigint") return { bigint: value.toString() };
  if (Buffer.isBuffer(value)) return { bytes: value.toString("base64") };
  return value;
}

function assertWithinDeadline(startedAt: number, limits: PersistenceLimits): void {
  if (Date.now() - startedAt > limits.maxDurationMs) {
    throw new PersistenceError("PERSISTENCE_TIMEOUT", "La operación excedió su duración máxima.");
  }
}

function assertFileLimit(file: string, limits: PersistenceLimits): number {
  const bytes = fs.statSync(file).size;
  if (bytes > limits.maxDatabaseBytes) {
    throw new PersistenceError("DATABASE_TOO_LARGE", "La base excede el tamaño máximo permitido.");
  }
  return bytes;
}

function scalarNumber(handle: DatabaseSync, sql: string): number {
  const row = handle.prepare(sql).get();
  return Number(Object.values(row ?? {})[0]);
}

function normalizedText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function normalizedSql(column: string): string {
  return `REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(LOWER(${column}), 'Á', 'a'), 'á', 'a'), 'É', 'e'), 'é', 'e'), 'Í', 'i'), 'í', 'i'), 'Ó', 'o'), 'ó', 'o'), 'Ú', 'u'), 'ú', 'u'), 'Ñ', 'n'), 'ñ', 'n')`;
}

function nullableText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function nullableInteger(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function normalizeOptionalDate(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  if (!trimmed || trimmed === "-" || trimmed === "---" || trimmed.toLowerCase() === "null") {
    return null;
  }
  return trimmed;
}

// Calcula digest determinista sobre DDL y filas ordenadas para verificar integridad lógica independiente del archivo físico.
function logicalDigest(handle: DatabaseSync, startedAt: number, limits: PersistenceLimits): string {
  const digest = crypto.createHash("sha256");
  const tables = handle
    .prepare(
      "SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all() as { name: string; sql: string | null }[];

  for (const table of tables) {
    assertWithinDeadline(startedAt, limits);
    digest.update(JSON.stringify([table.name, table.sql]));
    const columns = handle.prepare(`PRAGMA table_info(${quoteSqlString(table.name)})`).all() as {
      name: string;
    }[];
    const order = columns.map((column) => quoteIdentifier(column.name)).join(", ");
    const statement = handle.prepare(
      `SELECT * FROM ${quoteIdentifier(table.name)}${order ? ` ORDER BY ${order}` : ""}`,
    );
    let rowCount = 0;
    for (const row of statement.iterate() as Iterable<Record<string, unknown>>) {
      digest.update(
        JSON.stringify(Object.entries(row).map(([key, value]) => [key, serializableValue(value)])),
      );
      rowCount += 1;
      if (rowCount % 1_000 === 0) assertWithinDeadline(startedAt, limits);
    }
  }
  return digest.digest("hex");
}

function inspectOpenDatabase(
  handle: DatabaseSync,
  database: DatabaseName,
  file: string,
  startedAt: number,
  limits: PersistenceLimits,
): DatabaseHealth {
  handle.exec("PRAGMA foreign_keys = ON");
  if (scalarNumber(handle, "PRAGMA foreign_keys") !== 1) {
    throw new PersistenceError(
      "FOREIGN_KEYS_DISABLED",
      "No fue posible activar las claves foráneas.",
    );
  }
  const integrity = handle.prepare("PRAGMA integrity_check").all();
  if (integrity.length !== 1 || Object.values(integrity[0] ?? {})[0] !== "ok") {
    throw new PersistenceError("SQLITE_CORRUPT", "La base no supera integrity_check.");
  }
  if (handle.prepare("PRAGMA foreign_key_check").all().length > 0) {
    throw new PersistenceError("SQLITE_FOREIGN_KEY", "La base contiene relaciones inválidas.");
  }
  assertWithinDeadline(startedAt, limits);
  return Object.freeze({
    database,
    userVersion: scalarNumber(handle, "PRAGMA user_version"),
    bytes: assertFileLimit(file, limits),
    integrity: "ok",
    foreignKeys: "ok",
    logicalDigest: logicalDigest(handle, startedAt, limits),
  });
}

interface UserRow {
  readonly id: string | number;
  readonly correo: string;
  readonly nombres: string | null;
  readonly apellidos: string | null;
  readonly rol: string;
  readonly rut: string | null;
  readonly asistido_rut: string | null;
}

function userRow(file: string, email: string): UserRow | null {
  const handle = new DatabaseSync(file, { readOnly: true });
  try {
    return (
      (handle
        .prepare(
          `SELECT id, correo, nombres, apellidos, rol, rut, asistido_rut
           FROM usuarios WHERE lower(trim(correo)) = ? LIMIT 1`,
        )
        .get(email.trim().toLowerCase()) as UserRow | undefined) ?? null
    );
  } finally {
    handle.close();
  }
}

function subjectName(file: string, rut: string): string | null {
  const handle = new DatabaseSync(file, { readOnly: true });
  try {
    const row = handle
      .prepare("SELECT nombre FROM sujetos_pasivos_sph WHERE rut = ? LIMIT 1")
      .get(rut) as { nombre: string } | undefined;
    return row?.nombre?.trim() || null;
  } finally {
    handle.close();
  }
}

function authorizationRecord(
  row: UserRow,
  representedRut: string | null,
  representedName: string | null,
): UserAuthorizationRecord {
  return Object.freeze({
    userId: String(row.id),
    email: row.correo.trim().toLowerCase(),
    displayName: [row.nombres, row.apellidos].filter(Boolean).join(" ").trim() || row.correo,
    role: row.rol,
    representedRut,
    representedName,
  });
}

interface CachedRequestSearchRow {
  readonly rowid: number;
  readonly folioLower: string;
  readonly passiveNorm: string;
  readonly activeNorm: string;
  readonly matterNorm: string;
  readonly searchBlob: string;
}

interface CachedPublishedSearchRow {
  readonly rowid: number;
  readonly folioLower: string;
  readonly lobbyIdLower: string;
  readonly passiveNorm: string;
  readonly activeNorm: string;
  readonly matterDetailNorm: string;
  readonly searchBlob: string;
}

interface DataSearchCacheEntry {
  readonly dataFile: string;
  readonly stamp: string;
  requests?: readonly CachedRequestSearchRow[];
  published?: readonly CachedPublishedSearchRow[];
}

/** Adaptador de acceso SQLite basado en `node:sqlite` con validación, migraciones, consultas de dominio y caché NFD. */
export class NodeSqliteAdapter {
  private dataSearchCache: DataSearchCacheEntry | null = null;

  public constructor(private readonly limits: PersistenceLimits = DEFAULT_PERSISTENCE_LIMITS) {}

  public inspect(database: DatabaseName, file: string): DatabaseHealth {
    const startedAt = Date.now();
    assertFileLimit(file, this.limits);
    const handle = new DatabaseSync(file, { readOnly: true });
    try {
      return inspectOpenDatabase(handle, database, file, startedAt, this.limits);
    } finally {
      handle.close();
    }
  }

  public migrate(database: DatabaseName, file: string): DatabaseHealth {
    const startedAt = Date.now();
    assertFileLimit(file, this.limits);
    const handle = new DatabaseSync(file);
    try {
      inspectOpenDatabase(handle, database, file, startedAt, this.limits);
      const available = migrationsFor(database);
      let current = scalarNumber(handle, "PRAGMA user_version");
      if (current > available.length) {
        throw new PersistenceError(
          "UPDATE_REQUIRED",
          "La base fue creada por una versión posterior.",
        );
      }
      for (const migration of available) {
        if (migration.version <= current) continue;
        if (migration.version !== current + 1) {
          throw new PersistenceError(
            "MIGRATION_GAP",
            "La secuencia de migraciones no es continua.",
          );
        }
        handle.exec("BEGIN IMMEDIATE");
        try {
          handle.exec(migration.sql);
          handle.exec(`PRAGMA user_version = ${migration.version}`);
          handle.exec("COMMIT");
        } catch (error) {
          handle.exec("ROLLBACK");
          throw error;
        }
        current = migration.version;
        assertWithinDeadline(startedAt, this.limits);
      }
      return inspectOpenDatabase(handle, database, file, startedAt, this.limits);
    } finally {
      handle.close();
    }
  }

  public async backup(
    database: DatabaseName,
    source: string,
    destination: string,
  ): Promise<BackupReceipt> {
    const startedAt = Date.now();
    if (fs.existsSync(destination)) {
      throw new PersistenceError("BACKUP_EXISTS", "El destino del respaldo ya existe.");
    }
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    const sourceHealth = this.inspect(database, source);
    const handle = new DatabaseSync(source, { readOnly: true });
    try {
      await backup(handle, destination, { rate: 100 });
    } catch (error) {
      if (fs.existsSync(destination)) fs.rmSync(destination, { force: true });
      throw error;
    } finally {
      handle.close();
    }
    assertWithinDeadline(startedAt, this.limits);
    const backupHealth = this.inspect(database, destination);
    if (sourceHealth.logicalDigest !== backupHealth.logicalDigest) {
      fs.rmSync(destination, { force: true });
      throw new PersistenceError(
        "BACKUP_MISMATCH",
        "El respaldo no reproduce los datos verificados.",
      );
    }
    return Object.freeze({
      database,
      sourceDigest: sourceHealth.logicalDigest,
      backupDigest: backupHealth.logicalDigest,
      backupSha256: this.sha256(destination),
      bytes: backupHealth.bytes,
    });
  }

  /**
   * Clona `users.db` a staging y aplica una mutación de usuario validando política mínima de administración y unicidad.
   *
   * @param source - Ruta de `users.db` activa.
   * @param destination - Ruta temporal `.db` en staging nombrada con UUID de operación.
   * @param input - Operación create/update/delete solicitada y operador actual.
   * @returns Nombre del archivo en staging, usuario resultante y si requiere reautenticación.
   */
  public async stageAdminUserMutation(
    source: string,
    destination: string,
    input: AdminUserMutationInputRecord,
  ): Promise<StagedAdminUserMutationRecord> {
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        path.basename(destination, ".db"),
      )
    ) {
      throw new PersistenceError("REQUEST_INVALID", "El identificador de operación no es válido.");
    }
    await this.backup("users", source, destination);
    const handle = new DatabaseSync(destination);
    const currentEmail = input.currentEmail.trim().toLowerCase();
    let committed = false;
    let closed = false;
    try {
      handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      let previous: Record<string, unknown> | undefined;
      if (input.type !== "create") {
        if (!input.id || !/^[1-9][0-9]{0,17}$/.test(input.id)) {
          throw new PersistenceError("USER_INVALID", "El usuario seleccionado no es válido.");
        }
        previous = handle
          .prepare(
            "SELECT id,correo,nombres,apellidos,rol,rut,asistido_rut FROM usuarios WHERE id=?",
          )
          .get(Number(input.id)) as Record<string, unknown> | undefined;
        if (!previous) throw new PersistenceError("USER_NOT_FOUND", "No se encontró el usuario.");
      }
      if (input.type === "delete") {
        if (String(previous?.correo).trim().toLowerCase() === currentEmail) {
          throw new PersistenceError("USER_INVALID", "No puedes eliminar tu propio usuario.");
        }
        handle.prepare("DELETE FROM usuarios WHERE id=?").run(Number(input.id));
      } else {
        const email = (input.email ?? "").trim().toLowerCase();
        const firstNames = (input.firstNames ?? "").trim();
        const lastNames = input.lastNames?.trim() ?? "";
        const role = input.role;
        const rut = input.rut?.trim() ?? "";
        const assistedRuts = input.assistedRuts?.trim() ?? "";
        if (
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
          email.length > 254 ||
          !firstNames ||
          firstNames.length > 254 ||
          lastNames.length > 254 ||
          !role ||
          !["Administrador", "Auditor", "Analista", "Sujeto Pasivo", "Asistente técnico"].includes(
            role,
          ) ||
          rut.length > 32 ||
          assistedRuts.length > 4096
        ) {
          throw new PersistenceError("USER_INVALID", "Revisa los datos del usuario.");
        }
        if (input.type === "create") {
          const result = handle
            .prepare(
              "INSERT INTO usuarios(correo,nombres,apellidos,rol,rut,asistido_rut) VALUES(?,?,?,?,?,?)",
            )
            .run(email, firstNames, lastNames, role, rut, assistedRuts);
          input = { ...input, id: String(result.lastInsertRowid) };
        } else {
          handle
            .prepare(
              "UPDATE usuarios SET correo=?,nombres=?,apellidos=?,rol=?,rut=?,asistido_rut=? WHERE id=?",
            )
            .run(email, firstNames, lastNames, role, rut, assistedRuts, Number(input.id));
        }
      }
      const policy = handle
        .prepare("SELECT id,correo FROM usuarios WHERE rol='Administrador'")
        .all() as Record<string, unknown>[];
      const duplicate = handle
        .prepare("SELECT 1 FROM usuarios GROUP BY lower(trim(correo)) HAVING count(*)>1 LIMIT 1")
        .get();
      const invalidAdmin = policy.some(
        (admin) =>
          typeof admin.correo !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(admin.correo),
      );
      if (policy.length < 1 || invalidAdmin || duplicate) {
        throw new PersistenceError(
          "USERS_POLICY_INVALID",
          "La operación debe conservar al menos un administrador y correos únicos.",
        );
      }
      handle.exec("COMMIT");
      committed = true;
      const row =
        input.type === "delete"
          ? undefined
          : (handle
              .prepare(
                "SELECT id,correo,nombres,apellidos,rol,rut,asistido_rut FROM usuarios WHERE id=?",
              )
              .get(Number(input.id)) as Record<string, unknown> | undefined);
      const email = row ? String(row.correo) : "";
      const role = row ? String(row.rol) : "";
      const user = row
        ? Object.freeze({
            id: String(row.id),
            email,
            firstNames: String(row.nombres ?? "") || null,
            lastNames: String(row.apellidos ?? "") || null,
            name: `${String(row.nombres ?? "")} ${String(row.apellidos ?? "")}`.trim() || email,
            role: role as AdminUserRecord["role"],
            rut: String(row.rut ?? "") || null,
            assistedRuts: String(row.asistido_rut ?? "") || null,
          })
        : null;
      return Object.freeze({
        fileName: path.basename(destination),
        user,
        requiresLogin: Boolean(
          previous &&
          String(previous.correo).trim().toLowerCase() === currentEmail &&
          user &&
          (user.email.toLowerCase() !== currentEmail || user.role !== "Administrador"),
        ),
      });
    } catch (error) {
      if (!committed) {
        try {
          handle.exec("ROLLBACK");
        } catch {
          /* transaction may not have started */
        }
      }
      handle.close();
      closed = true;
      fs.rmSync(destination, { force: true });
      throw error;
    } finally {
      if (!closed) handle.close();
    }
  }

  public sha256(file: string): string {
    return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  }

  public findUserAuthorization(
    usersFile: string,
    dataFile: string,
    email: string,
  ): UserAuthorizationRecord | null {
    const row = userRow(usersFile, email);
    if (!row) return null;
    const representedRut =
      row.rol === "Sujeto Pasivo"
        ? row.rut?.trim() || null
        : row.rol === "Asistente técnico"
          ? row.asistido_rut?.split(",")[0]?.trim() || null
          : null;
    const representedName = representedRut ? subjectName(dataFile, representedRut) : null;
    if (representedRut && !representedName) {
      throw new PersistenceError("REPRESENTATION_INVALID", "La representación inicial no existe.");
    }
    return authorizationRecord(row, representedRut, representedName);
  }

  public switchUserRepresentation(
    usersFile: string,
    dataFile: string,
    email: string,
    targetRut: string | null,
    targetName: string | null,
  ): UserAuthorizationRecord | null {
    const row = userRow(usersFile, email);
    if (!row) return null;
    if (!targetRut) {
      return row.rol === "Administrador" ? authorizationRecord(row, null, null) : null;
    }
    const allowed =
      row.rol === "Administrador" ||
      (row.rol === "Sujeto Pasivo" && row.rut?.trim() === targetRut) ||
      (row.rol === "Asistente técnico" &&
        (row.asistido_rut ?? "")
          .split(",")
          .map((rut) => rut.trim())
          .includes(targetRut));
    if (!allowed) return null;
    const authoritativeName = subjectName(dataFile, targetRut);
    if (!authoritativeName || (targetName && authoritativeName !== targetName.trim())) return null;
    return authorizationRecord(row, targetRut, authoritativeName);
  }

  public listUserRepresentations(
    usersFile: string,
    dataFile: string,
    email: string,
  ): readonly UserRepresentationRecord[] {
    const row = userRow(usersFile, email);
    if (!row) return [];

    const isAdmin = row.rol === "Administrador";
    const isAssistant = row.rol === "Asistente técnico";
    if (!isAdmin && !isAssistant) return [];

    const allowed = isAssistant
      ? [
          ...new Set(
            (row.asistido_rut ?? "")
              .split(",")
              .map((rut) => rut.trim())
              .filter(Boolean),
          ),
        ].slice(0, 1_000)
      : [];
    if (isAssistant && allowed.length === 0) return [];

    const handle = new DatabaseSync(dataFile, { readOnly: true });
    try {
      const scopeCondition = isAdmin
        ? "TRIM(COALESCE(rut, '')) <> '' AND TRIM(COALESCE(nombre, '')) <> ''"
        : `TRIM(COALESCE(rut, '')) <> '' AND TRIM(COALESCE(nombre, '')) <> '' AND rut IN (${allowed.map(() => "?").join(", ")})`;
      const rows = handle
        .prepare(
          `SELECT rut, nombre FROM sujetos_pasivos_sph
           WHERE rowid IN (
             SELECT MIN(rowid)
             FROM sujetos_pasivos_sph
             WHERE ${scopeCondition}
             GROUP BY rut
           )
           ORDER BY TRIM(nombre) COLLATE NOCASE ASC, TRIM(rut) ASC
           LIMIT 10000`,
        )
        .all(...allowed) as { rut: string; nombre: string }[];
      return rows
        .map((subject) => Object.freeze({ rut: subject.rut.trim(), name: subject.nombre.trim() }))
        .sort(
          (a, b) =>
            a.name
              .replace(/\s+/g, " ")
              .trim()
              .localeCompare(b.name.replace(/\s+/g, " ").trim(), "es", { sensitivity: "base" }) ||
            a.rut.localeCompare(b.rut),
        );
    } finally {
      handle.close();
    }
  }

  public countUsers(file: string): number {
    const handle = new DatabaseSync(file, { readOnly: true });
    try {
      return scalarNumber(handle, "SELECT COUNT(*) FROM usuarios");
    } finally {
      handle.close();
    }
  }

  public dashboardSummary(
    dataFile: string,
    usersFile: string,
    today: string,
    targetRut: string | null,
  ): DashboardSummaryRecord {
    const startedAt = Date.now();
    assertFileLimit(dataFile, this.limits);
    assertFileLimit(usersFile, this.limits);
    const data = new DatabaseSync(dataFile, { readOnly: true });
    const users = new DatabaseSync(usersFile, { readOnly: true });
    try {
      const todayPrefix = `${today}%`;
      const requestRow = (
        targetRut
          ? data
              .prepare(
                `SELECT COUNT(*) AS count,
                        COALESCE(SUM(CASE WHEN lower(estado) = 'ingresada' THEN 1 ELSE 0 END), 0) AS received,
                        COALESCE(SUM(CASE WHEN lower(estado) = 'aceptada' AND fecha_agendada LIKE ? THEN 1 ELSE 0 END), 0) AS today
                 FROM solicitudes_sh
                 WHERE sujeto_pasivo_id IN (
                   SELECT id_sujeto_lobby FROM sujetos_pasivos_sph WHERE rut = ?
                 ) OR lower(sujeto_pasivo) IN (
                   SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE rut = ?
                 )`,
              )
              .get(todayPrefix, targetRut, targetRut)
          : data
              .prepare(
                `SELECT COUNT(*) AS count,
                        COALESCE(SUM(CASE WHEN lower(estado) = 'ingresada' THEN 1 ELSE 0 END), 0) AS received,
                        COALESCE(SUM(CASE WHEN lower(estado) = 'aceptada' AND fecha_agendada LIKE ? THEN 1 ELSE 0 END), 0) AS today
                 FROM solicitudes_sh`,
              )
              .get(todayPrefix)
      ) as { count?: number | bigint; received?: number | bigint; today?: number | bigint };
      const published = targetRut
        ? data
            .prepare(
              `SELECT COUNT(*) AS count FROM publicadas_ph
               WHERE lower(sujeto_pasivo) IN (
                 SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE rut = ?
               )`,
            )
            .get(targetRut)
        : data.prepare("SELECT COUNT(*) AS count FROM publicadas_ph").get();
      const passiveSubjects = targetRut
        ? 1
        : scalarNumber(data, "SELECT COUNT(*) FROM sujetos_pasivos_sph");
      assertWithinDeadline(startedAt, this.limits);
      return Object.freeze({
        users: targetRut ? 1 : scalarNumber(users, "SELECT COUNT(*) FROM usuarios"),
        solicitudes: Number(requestRow.count ?? 0),
        receivedRequests: Number(requestRow.received ?? 0),
        todayHearings: Number(requestRow.today ?? 0),
        publishedHearings: Number(
          (published as { count?: number | bigint } | undefined)?.count ?? 0,
        ),
        sujetosPasivos: passiveSubjects,
      });
    } finally {
      data.close();
      users.close();
    }
  }

  private classifyCompliance(
    complianceStatus: string | null,
    today: string,
    deadline: string | null,
  ): "in_time" | "overdue" {
    const upper = (complianceStatus ?? "").toUpperCase();
    if (
      upper.includes("FUERA") ||
      upper.includes("VENCID") ||
      upper === "FDP" ||
      upper === "RFP" ||
      upper.includes("FUERA_PLAZO")
    ) {
      return "overdue";
    }
    if (upper.startsWith("PENDIENTE") && deadline) {
      const diff = this.daysDiff(today, deadline);
      if (diff !== null && diff < 0) return "overdue";
    }
    if (
      upper.includes("DENTRO") ||
      upper.includes("EN_PLAZO") ||
      upper === "DDP" ||
      upper === "RDP"
    ) {
      return "in_time";
    }
    const diff = this.daysDiff(today, deadline);
    return diff !== null && diff < 0 ? "overdue" : "in_time";
  }

  public dashboardAnalytics(
    dataFile: string,
    today: string,
    query: DashboardAnalyticsQueryRecord,
    targetRut: string | null,
  ): DashboardAnalyticsRecord {
    const startedAt = Date.now();
    assertFileLimit(dataFile, this.limits);
    const data = new DatabaseSync(dataFile, { readOnly: true });
    try {
      const reqClauses: string[] = [];
      const reqParams: string[] = [];
      const pubClauses: string[] = [];
      const pubParams: string[] = [];

      if (targetRut) {
        reqClauses.push(
          "(sujeto_pasivo_id IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_sph WHERE rut = ?) OR lower(sujeto_pasivo) IN (SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE rut = ?))",
        );
        reqParams.push(targetRut, targetRut);
        pubClauses.push(
          "lower(sujeto_pasivo) IN (SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE rut = ?)",
        );
        pubParams.push(targetRut);
      }

      const currentPubNames =
        "SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE id_sujeto_lobby IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes)";
      if (query.validity === "current") {
        reqClauses.push(
          "sujeto_pasivo_id IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes)",
        );
        pubClauses.push(`lower(sujeto_pasivo) IN (${currentPubNames})`);
      } else if (query.validity === "expired") {
        reqClauses.push(
          "(sujeto_pasivo_id IS NULL OR sujeto_pasivo_id NOT IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes))",
        );
        pubClauses.push(`lower(sujeto_pasivo) NOT IN (${currentPubNames})`);
      }

      if (query.sujetoPasivo.trim()) {
        const needle = `%${normalizedText(query.sujetoPasivo.trim())}%`;
        reqClauses.push(`${normalizedSql("sujeto_pasivo")} LIKE ?`);
        reqParams.push(needle);
        pubClauses.push(`${normalizedSql("sujeto_pasivo")} LIKE ?`);
        pubParams.push(needle);
      }

      if (query.position.trim()) {
        const rawPos = query.position.trim();
        const cleanParts = rawPos.split(" - ");
        const normalizedTarget = normalizedText(
          cleanParts.length > 1 ? cleanParts.slice(0, -1).join(" - ").trim() : rawPos,
        );
        const needle = `%${normalizedTarget}%`;
        reqClauses.push(
          `(${normalizedSql("COALESCE(cargo_limpio, '')")} LIKE ? OR ${normalizedSql("COALESCE(cargo, '')")} LIKE ?)`,
        );
        reqParams.push(needle, needle);
        pubClauses.push(`${normalizedSql("COALESCE(cargo, '')")} LIKE ?`);
        pubParams.push(needle);
      }

      if (query.direction?.trim()) {
        this.appendDirectionFilterClause(
          data,
          "solicitudes_sh",
          query.direction,
          reqClauses,
          reqParams,
        );
        this.appendDirectionFilterClause(
          data,
          "publicadas_ph",
          query.direction,
          pubClauses,
          pubParams,
        );
      }

      if (query.dateFrom) {
        reqClauses.push("substr(fecha_ingreso, 1, 10) >= ?");
        reqParams.push(query.dateFrom);
        pubClauses.push("substr(COALESCE(fecha_inicio, fecha_publicacion, ''), 1, 10) >= ?");
        pubParams.push(query.dateFrom);
      }

      if (query.dateTo) {
        reqClauses.push("substr(fecha_ingreso, 1, 10) <= ?");
        reqParams.push(query.dateTo);
        pubClauses.push("substr(COALESCE(fecha_inicio, fecha_publicacion, ''), 1, 10) <= ?");
        pubParams.push(query.dateTo);
      }

      const reqWhere = reqClauses.length > 0 ? `WHERE ${reqClauses.join(" AND ")}` : "";
      const pubWhere = pubClauses.length > 0 ? `WHERE ${pubClauses.join(" AND ")}` : "";

      const requestRows = data
        .prepare(
          `SELECT id, folio_lobby, fecha_ingreso, fecha_respuesta, fecha_agendada,
                  sujeto_pasivo, COALESCE(cargo_limpio, cargo) AS cargo_resuelto,
                  sujeto_activo, rut, representado,
                  estado, fecha_limite_sh, dias_habiles_respuesta, estado_cumplimiento_sh,
                  fecha_limite_publicacion
           FROM solicitudes_sh ${reqWhere}
           ORDER BY substr(COALESCE(fecha_ingreso, ''), 1, 10) DESC, id DESC`,
        )
        .all(...reqParams) as Record<string, unknown>[];

      const publishedRows = data
        .prepare(
          `SELECT folio_lobby, fecha_inicio, fecha_publicacion
           FROM publicadas_ph ${pubWhere}`,
        )
        .all(...pubParams) as Record<string, unknown>[];

      const allPublishedFolios = new Set(
        (
          data
            .prepare(
              "SELECT DISTINCT folio_lobby FROM publicadas_ph WHERE folio_lobby IS NOT NULL AND trim(folio_lobby) <> ''",
            )
            .all() as { folio_lobby?: unknown }[]
        )
          .map((row) => String(row.folio_lobby ?? "").trim())
          .filter(Boolean),
      );

      let pending = 0;
      let overduePending = 0;
      let inTimePending = 0;
      let suspended = 0;
      let accepted = 0;
      let rejected = 0;
      let cancelled = 0;
      let delegated = 0;
      let responded = 0;
      let respondedInTime = 0;
      let respondedOverdue = 0;
      let pendingPublication = 0;
      let overduePendingPublication = 0;
      let inTimePendingPublication = 0;
      let nextFutureHearingDate: string | null = null;

      type PendingInboxDraft = Omit<DashboardInboxItemRecord, "materia" | "detalleMateria"> & {
        readonly rawId: number | string;
      };
      const inboxDrafts: PendingInboxDraft[] = [];
      const suspendedDrafts: PendingInboxDraft[] = [];
      const pendingPublicationDrafts: PendingInboxDraft[] = [];
      const todayHearingDrafts: Array<
        Omit<DashboardTodayHearingRecord, "materia" | "detalleMateria"> & {
          readonly rawId: number | string;
        }
      > = [];
      const yearMap = new Map<string, { solicitudes: number; published: number }>();
      const monthComplianceMap = new Map<string, { inTime: number; overdue: number }>();
      const subjectMap = new Map<string, number>();

      for (const row of requestRows) {
        const statusRaw = nullableText(row.estado) ?? "";
        const statusLower = statusRaw.trim().toLowerCase();
        const folio = nullableText(row.folio_lobby);
        const entryDate = nullableText(row.fecha_ingreso);
        const responseDeadline = nullableText(row.fecha_limite_sh);
        const publicationDeadline = nullableText(row.fecha_limite_publicacion);
        const scheduledAt = nullableText(row.fecha_agendada);
        const complianceStatus = nullableText(row.estado_cumplimiento_sh);
        const sujetoPasivo = nullableText(row.sujeto_pasivo);
        const position = nullableText(row.cargo_resuelto);
        const sujetoActivo = nullableText(row.sujeto_activo);
        const sujetoActivoRut = nullableText(row.rut);
        const represented = nullableText(row.representado);

        if (sujetoPasivo?.trim()) {
          const name = sujetoPasivo.trim();
          subjectMap.set(name, (subjectMap.get(name) ?? 0) + 1);
        }

        const entryYear = entryDate?.slice(0, 4) ?? "";
        if (/^\d{4}$/.test(entryYear)) {
          const point = yearMap.get(entryYear) ?? { solicitudes: 0, published: 0 };
          point.solicitudes += 1;
          yearMap.set(entryYear, point);
        }

        const compKind = this.classifyCompliance(complianceStatus, today, responseDeadline);
        const refMonth = (nullableText(row.fecha_respuesta) ?? entryDate ?? "").slice(0, 7);
        if (/^\d{4}-\d{2}$/.test(refMonth)) {
          const bucket = monthComplianceMap.get(refMonth) ?? { inTime: 0, overdue: 0 };
          if (compKind === "overdue") bucket.overdue += 1;
          else bucket.inTime += 1;
          monthComplianceMap.set(refMonth, bucket);
        }

        if (statusLower === "ingresada") {
          pending += 1;
          if (compKind === "overdue") overduePending += 1;
          else inTimePending += 1;
          const daysRemaining =
            this.daysDiff(today, responseDeadline) ??
            nullableInteger(row.dias_habiles_respuesta) ??
            0;
          inboxDrafts.push({
            rawId:
              typeof row.id === "number" || typeof row.id === "string" ? row.id : String(row.id),
            id: String(row.id),
            folio,
            entryDate,
            responseDeadline,
            daysRemaining,
            sujetoPasivo,
            position,
            sujetoActivo,
            sujetoActivoRut,
            represented,
            status: nullableText(row.estado),
            complianceStatus,
            actionKind: "pending_response",
            scheduledDate: scheduledAt,
            publicationDeadline,
          });
        } else if (statusLower === "suspendida") {
          suspended += 1;
          const daysRemaining =
            this.daysDiff(today, responseDeadline) ??
            nullableInteger(row.dias_habiles_respuesta) ??
            0;
          suspendedDrafts.push({
            rawId:
              typeof row.id === "number" || typeof row.id === "string" ? row.id : String(row.id),
            id: String(row.id),
            folio,
            entryDate,
            responseDeadline,
            daysRemaining,
            sujetoPasivo,
            position,
            sujetoActivo,
            sujetoActivoRut,
            represented,
            status: nullableText(row.estado),
            complianceStatus,
            actionKind: "suspended",
            scheduledDate: scheduledAt,
            publicationDeadline,
          });
        } else {
          if (statusLower === "aceptada") accepted += 1;
          else if (statusLower === "rechazada") rejected += 1;
          else if (statusLower === "cancelada") cancelled += 1;
          else if (statusLower === "encomendada") delegated += 1;

          responded += 1;
          if (compKind === "overdue") respondedOverdue += 1;
          else respondedInTime += 1;

          if (statusLower === "aceptada" && scheduledAt && scheduledAt.trim() !== "-") {
            const cleanScheduled = scheduledAt.trim();
            const cleanDate = cleanScheduled.slice(0, 10);
            if (cleanDate === today && todayHearingDrafts.length < 50) {
              todayHearingDrafts.push({
                rawId:
                  typeof row.id === "number" || typeof row.id === "string"
                    ? row.id
                    : String(row.id),
                id: String(row.id),
                folio,
                scheduledAt: cleanScheduled,
                sujetoPasivo,
                position,
                sujetoActivo,
                sujetoActivoRut,
                represented,
                status: nullableText(row.estado),
              });
            } else if (/^\d{4}-\d{2}-\d{2}$/.test(cleanDate) && cleanDate > today) {
              if (!nextFutureHearingDate || cleanScheduled < nextFutureHearingDate) {
                nextFutureHearingDate = cleanScheduled;
              }
            }

            if (!folio || !allPublishedFolios.has(folio.trim())) {
              pendingPublication += 1;
              const pubDiff = this.daysDiff(today, publicationDeadline);
              if (pubDiff !== null && pubDiff < 0) overduePendingPublication += 1;
              else inTimePendingPublication += 1;

              if (/^\d{4}-\d{2}-\d{2}$/.test(cleanDate) && cleanDate < today) {
                pendingPublicationDrafts.push({
                  rawId:
                    typeof row.id === "number" || typeof row.id === "string"
                      ? row.id
                      : String(row.id),
                  id: String(row.id),
                  folio,
                  entryDate,
                  responseDeadline,
                  daysRemaining: pubDiff ?? 0,
                  sujetoPasivo,
                  position,
                  sujetoActivo,
                  sujetoActivoRut,
                  represented,
                  status: nullableText(row.estado),
                  complianceStatus,
                  actionKind: "pending_publication",
                  scheduledDate: cleanScheduled,
                  publicationDeadline,
                });
              }
            }
          }
        }
      }

      const sortAndLimitPending = (list: PendingInboxDraft[]): void => {
        list.sort((a, b) => {
          if (a.daysRemaining !== b.daysRemaining) {
            return a.daysRemaining - b.daysRemaining;
          }
          const dateA = (a.scheduledDate ?? a.entryDate ?? "").slice(0, 10);
          const dateB = (b.scheduledDate ?? b.entryDate ?? "").slice(0, 10);
          if (dateA !== dateB) return dateA.localeCompare(dateB);
          return String(a.id).localeCompare(String(b.id));
        });
        list.splice(10);
      };

      sortAndLimitPending(inboxDrafts);
      sortAndLimitPending(suspendedDrafts);
      sortAndLimitPending(pendingPublicationDrafts);

      todayHearingDrafts.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));

      for (const pubRow of publishedRows) {
        const pubDate =
          nullableText(pubRow.fecha_inicio) ?? nullableText(pubRow.fecha_publicacion) ?? "";
        const pubYear = pubDate.slice(0, 4);
        if (/^\d{4}$/.test(pubYear)) {
          const point = yearMap.get(pubYear) ?? { solicitudes: 0, published: 0 };
          point.published += 1;
          yearMap.set(pubYear, point);
        }
      }

      const yearlyEvolution: DashboardYearlyPointRecord[] = [...yearMap.entries()]
        .sort(([yearA], [yearB]) => yearA.localeCompare(yearB))
        .slice(-30)
        .map(([year, counts]) => Object.freeze({ year, ...counts }));

      const monthlyCompliance: DashboardMonthlyCompliancePointRecord[] = [
        ...monthComplianceMap.entries(),
      ]
        .sort(([monthA], [monthB]) => monthA.localeCompare(monthB))
        .slice(-12)
        .map(([month, counts]) => Object.freeze({ month, ...counts }));

      const topSujetosPasivos: DashboardTopSubjectItemRecord[] = [...subjectMap.entries()]
        .sort(([, countA], [, countB]) => countB - countA)
        .slice(0, 5)
        .map(([name, count]) => Object.freeze({ name, count }));

      const publishedCount = publishedRows.length;
      const statusBreakdown: DashboardStatusBreakdownItemRecord[] = [
        Object.freeze({ status: "Ingresada", count: pending }),
        Object.freeze({ status: "Aceptada", count: accepted }),
        Object.freeze({ status: "Rechazada", count: rejected }),
        Object.freeze({ status: "Suspendida", count: suspended }),
        Object.freeze({ status: "Cancelada", count: cancelled }),
        Object.freeze({ status: "Encomendada", count: delegated }),
        Object.freeze({ status: "Publicada", count: publishedCount }),
      ];

      const detailMap = new Map<
        string,
        { materia: string | null; detalleMateria: string | null }
      >();
      const detailIds = Array.from(
        new Map(
          [
            ...inboxDrafts,
            ...suspendedDrafts,
            ...pendingPublicationDrafts,
            ...todayHearingDrafts,
          ].map((item) => [item.id, item.rawId]),
        ).values(),
      );
      if (detailIds.length > 0) {
        const placeholders = detailIds.map(() => "?").join(",");
        const detailRows = data
          .prepare(
            `SELECT id, substr(materia, 1, 4000) AS materia_trim,
                    substr(especificacion_materia, 1, 20000) AS especificacion_trim
             FROM solicitudes_sh
             WHERE id IN (${placeholders})`,
          )
          .all(...detailIds) as {
          id?: unknown;
          materia_trim?: unknown;
          especificacion_trim?: unknown;
        }[];
        for (const detailRow of detailRows) {
          detailMap.set(String(detailRow.id ?? ""), {
            materia: nullableText(detailRow.materia_trim),
            detalleMateria: nullableText(detailRow.especificacion_trim),
          });
        }
      }

      const hydrateInbox = (drafts: readonly PendingInboxDraft[]): DashboardInboxItemRecord[] =>
        drafts.map(({ rawId: _rawId, ...item }) => {
          const detail = detailMap.get(item.id);
          return Object.freeze({
            ...item,
            materia: detail?.materia ?? null,
            detalleMateria: detail?.detalleMateria ?? null,
          });
        });

      const inbox = hydrateInbox(inboxDrafts);
      const suspendedInbox = hydrateInbox(suspendedDrafts);
      const pendingPublicationInbox = hydrateInbox(pendingPublicationDrafts);

      const todayHearings: DashboardTodayHearingRecord[] = todayHearingDrafts.map(
        ({ rawId: _rawId, ...item }) => {
          const detail = detailMap.get(item.id);
          return Object.freeze({
            ...item,
            materia: detail?.materia ?? null,
            detalleMateria: detail?.detalleMateria ?? null,
          });
        },
      );

      assertWithinDeadline(startedAt, this.limits);
      return Object.freeze({
        total: requestRows.length,
        pending,
        overduePending,
        inTimePending,
        suspended,
        accepted,
        rejected,
        cancelled,
        delegated,
        responded,
        respondedInTime,
        respondedOverdue,
        published: publishedCount,
        pendingPublication,
        overduePendingPublication,
        inTimePendingPublication,
        overdueCritical: overduePending + respondedOverdue,
        nextFutureHearingDate,
        inbox: Object.freeze(inbox),
        suspendedInbox: Object.freeze(suspendedInbox),
        pendingPublicationInbox: Object.freeze(pendingPublicationInbox),
        todayHearings: Object.freeze(todayHearings),
        statusBreakdown: Object.freeze(statusBreakdown),
        yearlyEvolution: Object.freeze(yearlyEvolution),
        monthlyCompliance: Object.freeze(monthlyCompliance),
        topSujetosPasivos: Object.freeze(topSujetosPasivos),
        filterCatalog: this.readSubjectCatalog(data, targetRut),
      });
    } finally {
      data.close();
    }
  }

  public dashboardCatalog(
    dataFile: string,
    targetRut: string | null,
  ): DashboardFilterCatalogRecord {
    const startedAt = Date.now();
    assertFileLimit(dataFile, this.limits);
    const data = new DatabaseSync(dataFile, { readOnly: true });
    try {
      const items = this.readSubjectCatalog(data, targetRut);
      assertWithinDeadline(startedAt, this.limits);
      return Object.freeze({ items });
    } finally {
      data.close();
    }
  }

  private cleanPositionLabel(rawPosition: string | null): string {
    const trimmed = (rawPosition ?? "").trim();
    if (!trimmed) return "";
    const parts = trimmed.split(" - ");
    if (parts.length > 1) {
      return parts.slice(0, -1).join(" - ").trim();
    }
    return trimmed;
  }

  private cleanCatalogPosition(
    rawPos: string | null,
    personName: string,
    stripTrailingPerson: boolean,
  ): string {
    const trimmed = (rawPos ?? "").trim();
    if (!trimmed) return "";
    if (stripTrailingPerson) {
      return this.cleanPositionLabel(trimmed);
    }
    const parts = trimmed.split(" - ");
    if (parts.length > 1) {
      const tail = parts.at(-1)?.trim() ?? "";
      if (tail && normalizedText(tail) === normalizedText(personName)) {
        return parts.slice(0, -1).join(" - ").trim();
      }
    }
    return trimmed;
  }

  private readSubjectCatalog(
    data: DatabaseSync,
    targetRut: string | null,
  ): readonly SujetoPasivoCatalogItemRecord[] {
    const entries = new Map<string, { name: string; position: string; current: boolean }>();
    const addEntry = (
      rawName: unknown,
      rawPos: unknown,
      active: boolean,
      stripTrailingPerson: boolean,
    ) => {
      const name = nullableText(rawName)?.trim() ?? "";
      if (!name) return;
      const position = this.cleanCatalogPosition(nullableText(rawPos), name, stripTrailingPerson);
      const key = `${normalizedText(name)}|${normalizedText(position)}`;
      const existing = entries.get(key);
      if (existing) {
        if (active && !existing.current) {
          existing.current = true;
        }
        return;
      }
      entries.set(key, { name, position, current: active });
    };

    const sphRows = (
      targetRut
        ? data
            .prepare(
              `SELECT DISTINCT trim(s.nombre) AS nombre, trim(COALESCE(s.cargo, '')) AS cargo,
                      CASE WHEN v.id_sujeto_lobby IS NOT NULL THEN 1 ELSE 0 END AS es_vigente
               FROM sujetos_pasivos_sph s
               LEFT JOIN sujetos_pasivos_vigentes v ON v.id_sujeto_lobby = s.id_sujeto_lobby
               WHERE s.rut = ?`,
            )
            .all(targetRut)
        : data
            .prepare(
              `SELECT DISTINCT trim(s.nombre) AS nombre, trim(COALESCE(s.cargo, '')) AS cargo,
                      CASE WHEN v.id_sujeto_lobby IS NOT NULL THEN 1 ELSE 0 END AS es_vigente
               FROM sujetos_pasivos_sph s
               LEFT JOIN sujetos_pasivos_vigentes v ON v.id_sujeto_lobby = s.id_sujeto_lobby`,
            )
            .all()
    ) as { nombre?: unknown; cargo?: unknown; es_vigente?: unknown }[];

    for (const row of sphRows) {
      addEntry(row.nombre, row.cargo, Number(row.es_vigente) === 1, false);
    }

    const reqRows = (
      targetRut
        ? data
            .prepare(
              `SELECT DISTINCT trim(sujeto_pasivo) AS nombre,
                      trim(COALESCE(cargo_limpio, '')) AS cargo_limpio,
                      trim(COALESCE(cargo, '')) AS cargo,
                      CASE WHEN sujeto_pasivo_id IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes) THEN 1 ELSE 0 END AS es_vigente
               FROM solicitudes_sh
               WHERE sujeto_pasivo_id IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_sph WHERE rut = ?)
                  OR lower(sujeto_pasivo) IN (SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE rut = ?)`,
            )
            .all(targetRut, targetRut)
        : data
            .prepare(
              `SELECT DISTINCT trim(sujeto_pasivo) AS nombre,
                      trim(COALESCE(cargo_limpio, '')) AS cargo_limpio,
                      trim(COALESCE(cargo, '')) AS cargo,
                      CASE WHEN sujeto_pasivo_id IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes) THEN 1 ELSE 0 END AS es_vigente
               FROM solicitudes_sh`,
            )
            .all()
    ) as { nombre?: unknown; cargo_limpio?: unknown; cargo?: unknown; es_vigente?: unknown }[];

    for (const row of reqRows) {
      const cleanCargo = nullableText(row.cargo_limpio)?.trim() ?? "";
      if (cleanCargo) {
        addEntry(row.nombre, cleanCargo, Number(row.es_vigente) === 1, false);
      } else {
        addEntry(row.nombre, row.cargo, Number(row.es_vigente) === 1, true);
      }
    }

    return Object.freeze(
      [...entries.values()]
        .sort(
          (a, b) =>
            a.name.localeCompare(b.name, "es") || a.position.localeCompare(b.position, "es"),
        )
        .slice(0, 5_000)
        .map((item) => Object.freeze(item)),
    );
  }

  public calendarEvents(
    dataFile: string,
    query: CalendarEventsQueryRecord,
    targetRut: string | null,
  ): CalendarEventsRecord {
    const startedAt = Date.now();
    assertFileLimit(dataFile, this.limits);
    const handle = new DatabaseSync(dataFile, { readOnly: true });
    const clauses = [
      "lower(estado) = 'aceptada'",
      "fecha_agendada IS NOT NULL",
      "trim(fecha_agendada) NOT IN ('', '-')",
      "substr(fecha_agendada, 1, 10) >= ?",
      "substr(fecha_agendada, 1, 10) <= ?",
    ];
    const parameters: string[] = [query.startDate, query.endDate];
    if (targetRut) {
      clauses.push(`(
        sujeto_pasivo_id IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_sph WHERE rut = ?)
        OR lower(sujeto_pasivo) IN (SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE rut = ?)
      )`);
      parameters.push(targetRut, targetRut);
    }
    if (query.validity === "current") {
      clauses.push("sujeto_pasivo_id IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes)");
    } else if (query.validity === "expired") {
      clauses.push(
        "(sujeto_pasivo_id IS NULL OR sujeto_pasivo_id NOT IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes))",
      );
    }
    if (query.search.trim()) {
      const value = `%${normalizedText(query.search.trim())}%`;
      clauses.push(`(
        ${normalizedSql("sujeto_pasivo")} LIKE ?
        OR ${normalizedSql("cargo_limpio")} LIKE ?
        OR ${normalizedSql("cargo")} LIKE ?
        OR ${normalizedSql("folio_lobby")} LIKE ?
      )`);
      parameters.push(value, value, value, value);
    }
    try {
      const rows = handle
        .prepare(
          `SELECT id,id_lobby,folio_lobby,fecha_agendada,sujeto_pasivo,cargo,cargo_limpio,
                  sujeto_activo,rut,representado,materia,especificacion_materia,estado,
                  fecha_limite_publicacion,
                  CASE WHEN sujeto_pasivo_id IN (
                    SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes
                  ) THEN 1 ELSE 0 END AS es_vigente,
                  CASE WHEN folio_lobby IS NOT NULL AND trim(folio_lobby) <> '' AND folio_lobby IN (
                    SELECT folio_lobby FROM publicadas_ph WHERE folio_lobby IS NOT NULL AND trim(folio_lobby) <> ''
                  ) THEN 1 ELSE 0 END AS esta_publicada,
                  (
                    SELECT MAX(p.fecha_publicacion)
                    FROM publicadas_ph p
                    WHERE p.folio_lobby IS NOT NULL AND trim(p.folio_lobby) <> ''
                      AND p.folio_lobby = solicitudes_sh.folio_lobby
                  ) AS fecha_publicacion
           FROM solicitudes_sh
           WHERE ${clauses.join(" AND ")}
           ORDER BY fecha_agendada ASC, COALESCE(id_lobby,id) ASC`,
        )
        .all(...parameters) as Record<string, unknown>[];
      assertWithinDeadline(startedAt, this.limits);
      const items: CalendarEventRecord[] = rows.map((row) =>
        Object.freeze({
          id: String(row.id),
          lobbyId: nullableText(row.id_lobby),
          folio: nullableText(row.folio_lobby),
          scheduledAt: String(row.fecha_agendada),
          sujetoPasivo: nullableText(row.sujeto_pasivo),
          position: nullableText(row.cargo),
          cleanPosition: nullableText(row.cargo_limpio),
          sujetoActivo: nullableText(row.sujeto_activo),
          sujetoActivoRut: nullableText(row.rut),
          represented: nullableText(row.representado),
          materia: nullableText(row.materia),
          detalleMateria: nullableText(row.especificacion_materia),
          status: nullableText(row.estado),
          current: Number(row.es_vigente) === 1,
          published: Number(row.esta_publicada) === 1,
          publishedAt: nullableText(row.fecha_publicacion),
          publicationDeadline: nullableText(row.fecha_limite_publicacion),
        }),
      );
      return Object.freeze({ items: Object.freeze(items) });
    } finally {
      handle.close();
    }
  }

  public solicitudList(
    dataFile: string,
    query: SolicitudListQueryRecord,
    targetRut: string | null,
  ): SolicitudListPageRecord {
    const startedAt = Date.now();
    assertFileLimit(dataFile, this.limits);
    const handle = new DatabaseSync(dataFile, { readOnly: true });
    try {
      const {
        where,
        parameters,
        whereWithoutDate,
        parametersWithoutDate,
        effectiveDateExpr,
        pendingPubSql,
        emptyMatch,
      } = this.buildRequestFilterParts(handle, dataFile, query, targetRut, {
        includeStatusAndStage: true,
        complianceClause: this.buildRequestComplianceClause(
          query.compliance,
          this.localTodayIso(),
          Boolean(query.pendingPublication) || query.boardStage === "pending_publication_past",
        ),
      });
      if (emptyMatch) {
        return Object.freeze({
          items: Object.freeze([]),
          total: 0,
          page: query.page,
          limit: query.limit,
          ...(query.includeSummary
            ? {
                summary: Object.freeze({
                  total: 0,
                  withoutResponse: 0,
                  pendingPublication: 0,
                  overdue: 0,
                }),
                ...(query.pendingPublicationDateMode === "by_status_deadline" &&
                (query.dateFrom || query.dateTo)
                  ? { excludedWithoutDateCount: 0 }
                  : {}),
              }
            : {}),
        });
      }

      const offset = (query.page - 1) * query.limit;
      const orderBy =
        query.boardStage === "scheduled_future"
          ? "substr(trim(COALESCE(fecha_agendada, '9999-12-31')), 1, 10) ASC, trim(COALESCE(fecha_agendada, '')) ASC, COALESCE(id_lobby, id) DESC"
          : "COALESCE(id_lobby, id) DESC";
      let totalCount = 0;
      let summaryRecord: SolicitudListSummaryRecord | undefined;
      let excludedWithoutDateCount: number | undefined;

      if (query.includeSummary) {
        if (
          query.pendingPublicationDateMode === "by_status_deadline" &&
          (query.dateFrom || query.dateTo)
        ) {
          const missingWhere = whereWithoutDate
            ? `${whereWithoutDate} AND (${effectiveDateExpr}) IS NULL`
            : `WHERE (${effectiveDateExpr}) IS NULL`;
          const missingRow = handle
            .prepare(`SELECT COUNT(*) AS missing_count FROM solicitudes_sh ${missingWhere}`)
            .get(...parametersWithoutDate) as { missing_count?: unknown } | undefined;
          excludedWithoutDateCount = Number(missingRow?.missing_count ?? 0);
        }
        const todayIso = this.localTodayIso();
        const summaryRows = handle
          .prepare(
            `SELECT estado, fecha_respuesta, fecha_limite_sh, dias_habiles_respuesta,
                    estado_cumplimiento_sh, fecha_limite_publicacion,
                    CASE WHEN ${pendingPubSql} THEN 1 ELSE 0 END AS es_pendiente_publicacion
             FROM solicitudes_sh ${where}`,
          )
          .all(...parameters) as Record<string, unknown>[];

        totalCount = summaryRows.length;
        let withoutResponse = 0;
        let pendingPublicationCount = 0;
        let overdue = 0;

        for (const row of summaryRows) {
          const respDate = nullableText(row.fecha_respuesta);
          if (!normalizeOptionalDate(respDate)) {
            withoutResponse += 1;
          }
          const isPendingPub = Number(row.es_pendiente_publicacion) === 1;
          if (isPendingPub) {
            pendingPublicationCount += 1;
          }

          const normalizedStatus = (nullableText(row.estado) ?? "").trim().toLowerCase();
          const upperCompliance = (nullableText(row.estado_cumplimiento_sh) ?? "").toUpperCase();
          const hasLateFlag =
            upperCompliance.includes("FDP") ||
            upperCompliance.includes("RFP") ||
            upperCompliance.includes("FUERA") ||
            upperCompliance.includes("VENCID");
          const respDeadline = nullableText(row.fecha_limite_sh);
          const pubDeadline = nullableText(row.fecha_limite_publicacion);
          const deadline = isPendingPub
            ? (normalizeOptionalDate(pubDeadline) ?? normalizeOptionalDate(respDeadline))
            : normalizeOptionalDate(respDeadline);

          let isOverdue = false;
          if (normalizedStatus === "ingresada" || isPendingPub) {
            const diffDays = deadline ? diffIsoChileanBusinessDays(todayIso, deadline) : null;
            isOverdue = hasLateFlag || (diffDays !== null && diffDays < 0);
          } else {
            const referenceIso = normalizeOptionalDate(respDate);
            const diffDays =
              referenceIso && deadline ? diffIsoChileanBusinessDays(referenceIso, deadline) : null;
            const bizDays = nullableInteger(row.dias_habiles_respuesta);
            const fallbackMargin = diffDays === null && bizDays !== null ? -bizDays : null;
            const effectiveDelta = diffDays ?? fallbackMargin;
            isOverdue = hasLateFlag || (effectiveDelta !== null && effectiveDelta < 0);
          }
          if (isOverdue) {
            overdue += 1;
          }
        }

        summaryRecord = Object.freeze({
          total: totalCount,
          withoutResponse,
          pendingPublication: pendingPublicationCount,
          overdue,
        });
      }

      const selectTotalExpr = query.includeSummary ? "" : "COUNT(*) OVER() AS __total_count,";
      const rows = handle
        .prepare(
          `SELECT
             ${selectTotalExpr}
             id, id_lobby, folio_lobby, fecha_ingreso, fecha_respuesta, fecha_agendada,
             sujeto_pasivo, cargo, sujeto_activo, rut, representado, genero, materia,
             especificacion_materia, estado, cargo_limpio, codigo_licitacion,
             fecha_limite_sh, dias_habiles_respuesta, estado_cumplimiento_sh,
             fecha_limite_publicacion, encomendado_por,
             CASE WHEN ${pendingPubSql} THEN 1 ELSE 0 END AS es_pendiente_publicacion,
             CASE WHEN sujeto_pasivo_id IN (
               SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes
             ) THEN 1 ELSE 0 END AS es_vigente
           FROM solicitudes_sh ${where}
           ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
        )
        .all(...parameters, query.limit, offset) as Record<string, unknown>[];

      if (!query.includeSummary) {
        if (rows.length > 0) {
          totalCount = Number(rows[0]?.__total_count ?? 0);
        } else if (offset > 0) {
          const count = handle
            .prepare(`SELECT COUNT(*) AS total FROM solicitudes_sh ${where}`)
            .get(...parameters) as { total?: number | bigint } | undefined;
          totalCount = Number(count?.total ?? 0);
        }
      }

      assertWithinDeadline(startedAt, this.limits);
      const items: SolicitudListItemRecord[] = rows.map((row) =>
        Object.freeze({
          id: String(row.id),
          lobbyId: nullableText(row.id_lobby),
          folio: nullableText(row.folio_lobby),
          entryDate: nullableText(row.fecha_ingreso),
          responseDate: nullableText(row.fecha_respuesta),
          scheduledDate: nullableText(row.fecha_agendada),
          sujetoPasivo: nullableText(row.sujeto_pasivo),
          position: nullableText(row.cargo),
          sujetoActivo: nullableText(row.sujeto_activo),
          sujetoActivoRut: nullableText(row.rut),
          represented: nullableText(row.representado),
          gender: nullableText(row.genero),
          materia: nullableText(row.materia),
          detalleMateria: nullableText(row.especificacion_materia),
          status: nullableText(row.estado),
          cleanPosition: nullableText(row.cargo_limpio),
          procurementCode: nullableText(row.codigo_licitacion),
          responseDeadline: nullableText(row.fecha_limite_sh),
          businessDaysToRespond: nullableInteger(row.dias_habiles_respuesta),
          complianceStatus: nullableText(row.estado_cumplimiento_sh),
          publicationDeadline: nullableText(row.fecha_limite_publicacion),
          delegatedBy: nullableText(row.encomendado_por),
          current: Number(row.es_vigente) === 1,
          pendingPublication: Number(row.es_pendiente_publicacion) === 1,
        }),
      );
      return Object.freeze({
        items: Object.freeze(items),
        total: totalCount,
        page: query.page,
        limit: query.limit,
        ...(summaryRecord !== undefined ? { summary: summaryRecord } : {}),
        ...(excludedWithoutDateCount !== undefined ? { excludedWithoutDateCount } : {}),
      });
    } finally {
      handle.close();
    }
  }

  public solicitudTabCounts(
    dataFile: string,
    query: SolicitudTabCountsQueryRecord,
    targetRut: string | null,
  ): SolicitudTabCountsRecord {
    const startedAt = Date.now();
    assertFileLimit(dataFile, this.limits);
    const handle = new DatabaseSync(dataFile, { readOnly: true });
    try {
      const todayIso = this.localTodayIso();
      const cutoffIso = getLatestChileanBusinessDayIso(todayIso);
      const { where, parameters, pendingPubSql, emptyMatch } = this.buildRequestFilterParts(
        handle,
        dataFile,
        query,
        targetRut,
        {
          includeStatusAndStage: false,
          complianceClause: null,
        },
      );
      if (emptyMatch) {
        return Object.freeze({
          solicitudes: 0,
          pendingPublication: 0,
          board: 0,
        });
      }

      const baseCompliance = this.buildRequestComplianceClause(query.compliance, cutoffIso, false);
      const pubCompliance = this.buildRequestComplianceClause(query.compliance, cutoffIso, true);
      const baseComplianceSql = baseCompliance ? baseCompliance.sql : "1 = 1";
      const pubComplianceSql = pubCompliance ? pubCompliance.sql : "1 = 1";

      const selectParams: string[] = [];
      let solicitudesStatusSql = "1 = 1";
      const normalizedStatuses = (query.statuses ?? [])
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
      if (normalizedStatuses.length > 0) {
        const placeholders = normalizedStatuses.map(() => "lower(?)").join(", ");
        solicitudesStatusSql = `lower(estado) IN (${placeholders})`;
        selectParams.push(...normalizedStatuses);
      } else if (query.status.trim()) {
        solicitudesStatusSql = "lower(estado) = lower(?)";
        selectParams.push(query.status.trim());
      }
      if (baseCompliance) selectParams.push(...baseCompliance.parameters);

      if (pubCompliance) selectParams.push(...pubCompliance.parameters);

      const boardFutureSql = `(
        lower(estado) = 'aceptada'
        AND fecha_agendada IS NOT NULL
        AND trim(fecha_agendada) NOT IN ('', '-')
        AND substr(trim(fecha_agendada), 1, 10) >= ?
      )`;
      const boardPastPubSql = `(
        lower(estado) = 'aceptada'
        AND fecha_agendada IS NOT NULL AND trim(fecha_agendada) NOT IN ('', '-')
        AND substr(trim(fecha_agendada), 1, 10) < ?
        AND (folio_lobby IS NULL OR trim(folio_lobby) = '' OR folio_lobby NOT IN (
          SELECT folio_lobby FROM publicadas_ph WHERE folio_lobby IS NOT NULL AND trim(folio_lobby) <> ''
        ))
      )`;

      if (baseCompliance) selectParams.push(...baseCompliance.parameters);
      selectParams.push(todayIso);
      if (baseCompliance) selectParams.push(...baseCompliance.parameters);
      if (baseCompliance) selectParams.push(...baseCompliance.parameters);
      selectParams.push(todayIso);
      if (pubCompliance) selectParams.push(...pubCompliance.parameters);

      const row = handle
        .prepare(
          `SELECT
             COALESCE(SUM(CASE WHEN (${solicitudesStatusSql}) AND (${baseComplianceSql}) THEN 1 ELSE 0 END), 0) AS solicitudes,
             COALESCE(SUM(CASE WHEN (${pendingPubSql}) AND (${pubComplianceSql}) THEN 1 ELSE 0 END), 0) AS pending_publication,
             COALESCE(SUM(CASE WHEN (
               (lower(estado) = 'ingresada' AND (${baseComplianceSql}))
               OR (${boardFutureSql} AND (${baseComplianceSql}))
               OR (lower(estado) = 'suspendida' AND (${baseComplianceSql}))
               OR (${boardPastPubSql} AND (${pubComplianceSql}))
             ) THEN 1 ELSE 0 END), 0) AS board
           FROM solicitudes_sh ${where}`,
        )
        .get(...selectParams, ...parameters) as
        | {
            solicitudes?: number | bigint;
            pending_publication?: number | bigint;
            board?: number | bigint;
          }
        | undefined;

      assertWithinDeadline(startedAt, this.limits);
      return Object.freeze({
        solicitudes: Number(row?.solicitudes ?? 0),
        pendingPublication: Number(row?.pending_publication ?? 0),
        board: Number(row?.board ?? 0),
      });
    } finally {
      handle.close();
    }
  }

  public publicadaList(
    dataFile: string,
    query: SolicitudListQueryRecord,
    targetRut: string | null,
  ): PublicadaListPageRecord {
    const startedAt = Date.now();
    assertFileLimit(dataFile, this.limits);
    const handle = new DatabaseSync(dataFile, { readOnly: true });
    const clauses: string[] = [];
    const parameters: string[] = [];
    if (targetRut) {
      clauses.push(
        "lower(sujeto_pasivo) IN (SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE rut = ?)",
      );
      parameters.push(targetRut);
    }
    const matchedRowids = this.matchPublishedTextRowids(handle, dataFile, query);
    if (matchedRowids !== null) {
      if (matchedRowids.length === 0) {
        return Object.freeze({
          items: Object.freeze([]),
          total: 0,
          page: query.page,
          limit: query.limit,
        });
      }
      clauses.push("rowid IN (SELECT value FROM json_each(?))");
      parameters.push(JSON.stringify(matchedRowids));
    }
    if (query.position?.trim()) {
      const cleanPos = normalizedText(this.cleanPositionLabel(query.position));
      clauses.push(`${normalizedSql("COALESCE(cargo, '')")} LIKE ?`);
      parameters.push(`%${cleanPos}%`);
    }
    this.appendDirectionFilterClause(handle, "publicadas_ph", query.direction, clauses, parameters);
    const complianceFilter = (query.compliance ?? query.status).trim().toLowerCase();
    if (
      complianceFilter.includes("fuera") ||
      complianceFilter === "fdp" ||
      complianceFilter === "rfp"
    ) {
      clauses.push("lower(coalesce(cumplimiento, '')) LIKE '%fuera%'");
    } else if (
      complianceFilter.includes("plazo") ||
      complianceFilter === "ddp" ||
      complianceFilter === "rdp"
    ) {
      clauses.push("lower(coalesce(cumplimiento, '')) NOT LIKE '%fuera%'");
    }
    const currentNames = `SELECT lower(nombre) FROM sujetos_pasivos_sph
      WHERE id_sujeto_lobby IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes)`;
    if (query.validity === "current") {
      clauses.push(`lower(sujeto_pasivo) IN (${currentNames})`);
    } else if (query.validity === "expired") {
      clauses.push(`(sujeto_pasivo IS NULL OR lower(sujeto_pasivo) NOT IN (${currentNames}))`);
    }
    if (query.dateFrom) {
      clauses.push("date(fecha_inicio) >= date(?)");
      parameters.push(query.dateFrom);
    }
    if (query.dateTo) {
      clauses.push("date(fecha_inicio) <= date(?)");
      parameters.push(query.dateTo);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const offset = (query.page - 1) * query.limit;
    try {
      const rows = handle
        .prepare(
          `SELECT COUNT(*) OVER() AS __total_count,
                  id,id_lobby,folio_lobby,estado,forma,materia,especificacion_materia,
                  lugar,comuna,sujeto_pasivo,cargo,sujeto_activo,rut,genero,tipo,
                  representado,fecha_inicio,fecha_termino,duracion,fecha_publicacion,
                  cumplimiento,id_solicitud_lobby,
                  CASE WHEN lower(sujeto_pasivo) IN (${currentNames})
                    THEN 1 ELSE 0 END AS es_vigente
           FROM publicadas_ph ${where}
           ORDER BY COALESCE(id_lobby,id) DESC LIMIT ? OFFSET ?`,
        )
        .all(...parameters, query.limit, offset) as Record<string, unknown>[];
      let totalCount = 0;
      if (rows.length > 0) {
        totalCount = Number(rows[0]?.__total_count ?? 0);
      } else if (offset > 0) {
        const count = handle
          .prepare(`SELECT COUNT(*) AS total FROM publicadas_ph ${where}`)
          .get(...parameters) as { total?: number | bigint } | undefined;
        totalCount = Number(count?.total ?? 0);
      }
      assertWithinDeadline(startedAt, this.limits);
      const items: PublicadaListItemRecord[] = rows.map((row) =>
        Object.freeze({
          id: String(row.id),
          lobbyId: nullableText(row.id_lobby),
          folio: nullableText(row.folio_lobby),
          status: nullableText(row.estado),
          format: nullableText(row.forma),
          materia: nullableText(row.materia),
          detalleMateria: nullableText(row.especificacion_materia),
          place: nullableText(row.lugar),
          municipality: nullableText(row.comuna),
          sujetoPasivo: nullableText(row.sujeto_pasivo),
          position: nullableText(row.cargo),
          sujetoActivo: nullableText(row.sujeto_activo),
          sujetoActivoRut: nullableText(row.rut),
          gender: nullableText(row.genero),
          type: nullableText(row.tipo),
          represented: nullableText(row.representado),
          startDate: nullableText(row.fecha_inicio),
          endDate: nullableText(row.fecha_termino),
          duration: nullableText(row.duracion),
          publishedAt: nullableText(row.fecha_publicacion),
          compliance: nullableText(row.cumplimiento),
          solicitudLobbyId: nullableText(row.id_solicitud_lobby),
          current: Number(row.es_vigente) === 1,
        }),
      );
      return Object.freeze({
        items: Object.freeze(items),
        total: totalCount,
        page: query.page,
        limit: query.limit,
      });
    } finally {
      handle.close();
    }
  }

  public viajeList(
    dataFile: string,
    query: ViajeListQueryRecord,
    targetRut: string | null,
  ): ViajeListPageRecord {
    const startedAt = Date.now();
    assertFileLimit(dataFile, this.limits);
    const handle = new DatabaseSync(dataFile, { readOnly: true });
    const clauses: string[] = [];
    const parameters: string[] = [];
    if (targetRut) {
      clauses.push(`(
        id_sujeto_pasivo IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_sph WHERE rut = ?)
        OR lower(sujeto_pasivo) IN (SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE rut = ?)
      )`);
      parameters.push(targetRut, targetRut);
    }
    const internal =
      "(lower(coalesce(financiado_por,'')) LIKE '%organismo%' OR lower(coalesce(financiado_por,'')) LIKE '%municipal%' OR lower(coalesce(financiado_por,'')) LIKE '%propio%' OR lower(coalesce(financiado_por,'')) LIKE '%maip%')";
    if (query.sujetoPasivo.trim()) {
      clauses.push(`${normalizedSql("sujeto_pasivo")} LIKE ?`);
      parameters.push(`%${normalizedText(query.sujetoPasivo.trim())}%`);
    }
    if (query.position.trim()) {
      const cleanPos = normalizedText(this.cleanPositionLabel(query.position));
      clauses.push(`${normalizedSql("COALESCE(cargo, '')")} LIKE ?`);
      parameters.push(`%${cleanPos}%`);
    }
    this.appendDirectionFilterClause(handle, "viajes_vh", query.direction, clauses, parameters);
    if (query.funder.trim()) {
      const funder = query.funder.trim();
      if (funder === "__propio__") {
        clauses.push(internal);
      } else if (funder === "__externo__") {
        clauses.push(`NOT ${internal}`);
      } else {
        clauses.push(`${normalizedSql("financiado_por")} LIKE ?`);
        parameters.push(`%${normalizedText(funder)}%`);
      }
    }
    if (query.destination.trim()) {
      clauses.push(`${normalizedSql("destino")} LIKE ?`);
      parameters.push(`%${normalizedText(query.destination.trim())}%`);
    }
    if (query.search?.trim()) {
      const term = `%${normalizedText(query.search.trim())}%`;
      clauses.push(
        `(${normalizedSql("COALESCE(destino, '')")} LIKE ? OR ${normalizedSql("COALESCE(objeto, '')")} LIKE ? OR ${normalizedSql("COALESCE(sujeto_pasivo, '')")} LIKE ?)`,
      );
      parameters.push(term, term, term);
    }
    if (query.validity === "current") {
      clauses.push("id_sujeto_pasivo IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes)");
    } else if (query.validity === "expired") {
      clauses.push(
        "(id_sujeto_pasivo IS NULL OR id_sujeto_pasivo NOT IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes))",
      );
    }
    if (query.dateFrom) {
      clauses.push("date(fecha_termino) >= date(?)");
      parameters.push(query.dateFrom);
    }
    if (query.dateTo) {
      clauses.push("date(fecha_inicio) <= date(?)");
      parameters.push(query.dateTo);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const offset = (query.page - 1) * query.limit;
    try {
      const summary = handle
        .prepare(
          `SELECT COUNT(*) total,
        COALESCE(SUM(costo_total),0) investment,
        COALESCE(SUM(CASE WHEN ${internal} THEN costo_total ELSE 0 END),0) internal,
        COALESCE(SUM(CASE WHEN NOT ${internal} THEN costo_total ELSE 0 END),0) external,
        COUNT(DISTINCT sujeto_pasivo) subjects FROM viajes_vh ${where}`,
        )
        .get(...parameters) as Record<string, unknown>;
      const rows = handle
        .prepare(
          `SELECT id,sujeto_pasivo,cargo,fecha_inicio,fecha_termino,
          destino,objeto,items,costo_total,financiado_por,tipo,fecha_ultima_modificacion,
          CASE WHEN id_sujeto_pasivo IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes)
            THEN 1 ELSE 0 END AS es_vigente
        FROM viajes_vh ${where}
        ORDER BY fecha_inicio DESC,id DESC LIMIT ? OFFSET ?`,
        )
        .all(...parameters, query.limit, offset) as Record<string, unknown>[];
      assertWithinDeadline(startedAt, this.limits);
      const items: ViajeListItemRecord[] = rows.map((row) =>
        Object.freeze({
          id: String(row.id),
          sujetoPasivo: nullableText(row.sujeto_pasivo),
          position: nullableText(row.cargo),
          startDate: nullableText(row.fecha_inicio),
          endDate: nullableText(row.fecha_termino),
          destination: nullableText(row.destino),
          purpose: nullableText(row.objeto),
          items: nullableText(row.items),
          totalCost: Number(row.costo_total ?? 0),
          fundedBy: nullableText(row.financiado_por),
          type: nullableText(row.tipo),
          modifiedAt: nullableText(row.fecha_ultima_modificacion),
          current: Number(row.es_vigente) === 1,
        }),
      );
      return Object.freeze({
        items: Object.freeze(items),
        total: Number(summary.total ?? 0),
        page: query.page,
        limit: query.limit,
        summary: Object.freeze({
          totalTravels: Number(summary.total ?? 0),
          totalInvestment: Number(summary.investment ?? 0),
          internalFunding: Number(summary.internal ?? 0),
          externalFunding: Number(summary.external ?? 0),
          totalSubjects: Number(summary.subjects ?? 0),
        }),
      });
    } finally {
      handle.close();
    }
  }

  public donativoList(
    dataFile: string,
    query: DonativoListQueryRecord,
    targetRut: string | null,
  ): DonativoListPageRecord {
    const startedAt = Date.now();
    assertFileLimit(dataFile, this.limits);
    const handle = new DatabaseSync(dataFile, { readOnly: true });
    const clauses: string[] = [];
    const parameters: string[] = [];
    if (targetRut) {
      clauses.push(
        `(id_sujeto_pasivo IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_sph WHERE rut = ?) OR lower(sujeto_pasivo) IN (SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE rut = ?))`,
      );
      parameters.push(targetRut, targetRut);
    }
    if (query.sujetoPasivo.trim()) {
      clauses.push(`${normalizedSql("sujeto_pasivo")} LIKE ?`);
      parameters.push(`%${normalizedText(query.sujetoPasivo.trim())}%`);
    }
    if (query.position.trim()) {
      const cleanPos = normalizedText(this.cleanPositionLabel(query.position));
      clauses.push(`${normalizedSql("COALESCE(cargo, '')")} LIKE ?`);
      parameters.push(`%${cleanPos}%`);
    }
    this.appendDirectionFilterClause(handle, "donativos_dh", query.direction, clauses, parameters);
    for (const [column, value] of [
      ["procedencia", query.source],
      ["tipo", query.type],
      ["ocasion", query.occasion],
    ] as const) {
      if (value.trim()) {
        clauses.push(`${normalizedSql(column)} LIKE ?`);
        parameters.push(`%${normalizedText(value.trim())}%`);
      }
    }
    if (query.search?.trim()) {
      const term = `%${normalizedText(query.search.trim())}%`;
      clauses.push(
        `(${normalizedSql("COALESCE(descripcion, '')")} LIKE ? OR ${normalizedSql("COALESCE(procedencia, '')")} LIKE ? OR ${normalizedSql("COALESCE(ocasion, '')")} LIKE ? OR ${normalizedSql("COALESCE(sujeto_pasivo, '')")} LIKE ?)`,
      );
      parameters.push(term, term, term, term);
    }
    if (query.validity === "current")
      clauses.push("id_sujeto_pasivo IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes)");
    else if (query.validity === "expired")
      clauses.push(
        "(id_sujeto_pasivo IS NULL OR id_sujeto_pasivo NOT IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes))",
      );
    if (query.dateFrom) {
      clauses.push("date(fecha) >= date(?)");
      parameters.push(query.dateFrom);
    }
    if (query.dateTo) {
      clauses.push("date(fecha) <= date(?)");
      parameters.push(query.dateTo);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const offset = (query.page - 1) * query.limit;
    try {
      const year = String(new Date().getFullYear());
      const summary = handle
        .prepare(
          `SELECT COUNT(*) total,COUNT(DISTINCT sujeto_pasivo) subjects,COUNT(DISTINCT procedencia) sources,COALESCE(SUM(CASE WHEN fecha LIKE ? THEN 1 ELSE 0 END),0) current_year FROM donativos_dh ${where}`,
        )
        .get(`${year}%`, ...parameters) as Record<string, unknown>;
      const rows = handle
        .prepare(
          `SELECT id,sujeto_pasivo,cargo,fecha,procedencia,descripcion,ocasion,tipo,fecha_ultima_modificacion,CASE WHEN id_sujeto_pasivo IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes) THEN 1 ELSE 0 END es_vigente FROM donativos_dh ${where} ORDER BY fecha DESC,id DESC LIMIT ? OFFSET ?`,
        )
        .all(...parameters, query.limit, offset) as Record<string, unknown>[];
      assertWithinDeadline(startedAt, this.limits);
      const items: DonativoListItemRecord[] = rows.map((row) =>
        Object.freeze({
          id: String(row.id),
          sujetoPasivo: nullableText(row.sujeto_pasivo),
          position: nullableText(row.cargo),
          receivedAt: nullableText(row.fecha),
          source: nullableText(row.procedencia),
          description: nullableText(row.descripcion),
          occasion: nullableText(row.ocasion),
          type: nullableText(row.tipo),
          modifiedAt: nullableText(row.fecha_ultima_modificacion),
          current: Number(row.es_vigente) === 1,
        }),
      );
      return Object.freeze({
        items: Object.freeze(items),
        total: Number(summary.total ?? 0),
        page: query.page,
        limit: query.limit,
        summary: Object.freeze({
          totalDonations: Number(summary.total ?? 0),
          totalSubjects: Number(summary.subjects ?? 0),
          totalSources: Number(summary.sources ?? 0),
          currentYearDonations: Number(summary.current_year ?? 0),
        }),
      });
    } finally {
      handle.close();
    }
  }

  public sujetoPasivoList(
    dataFile: string,
    query: SujetoPasivoListQueryRecord,
  ): SujetoPasivoListPageRecord {
    const startedAt = Date.now();
    assertFileLimit(dataFile, this.limits);
    const handle = new DatabaseSync(dataFile, { readOnly: true });
    const clauses: string[] = [];
    const parameters: string[] = [];
    if (query.search.trim()) {
      const value = `%${normalizedText(query.search.trim())}%`;
      clauses.push(
        `(${normalizedSql("nombre")} LIKE ? OR lower(rut) LIKE ? OR ${normalizedSql("cargo")} LIKE ? OR ${normalizedSql("tipo")} LIKE ?)`,
      );
      parameters.push(value, `%${query.search.trim().toLowerCase()}%`, value, value);
    }
    this.appendDirectionFilterClause(
      handle,
      "sujetos_pasivos_sph",
      query.direction,
      clauses,
      parameters,
    );
    if (query.validity === "current")
      clauses.push("id_sujeto_lobby IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes)");
    else if (query.validity === "expired")
      clauses.push("id_sujeto_lobby NOT IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes)");
    const dateColumn = query.dateType === "end" ? "fecha_termino" : "fecha_incorporacion";
    if (query.dateFrom) {
      clauses.push(`date(${dateColumn}) >= date(?)`);
      parameters.push(query.dateFrom);
    }
    if (query.dateTo) {
      clauses.push(`date(${dateColumn}) <= date(?)`);
      parameters.push(query.dateTo);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const offset = (query.page - 1) * query.limit;
    try {
      const sphInfo = handle.prepare("PRAGMA table_info(sujetos_pasivos_sph)").all() as {
        name?: unknown;
      }[];
      const sphCols = new Set(sphInfo.map((col) => String(col.name ?? "")));
      const zoneExpr = sphCols.has("zona") ? "zona" : "NULL AS zona";
      const legalSupportExpr = sphCols.has("respaldo_juridico")
        ? "respaldo_juridico"
        : "NULL AS respaldo_juridico";
      const technicalAssistantExpr = sphCols.has("asistente_tecnico")
        ? "asistente_tecnico"
        : "NULL AS asistente_tecnico";

      const count = handle
        .prepare(`SELECT COUNT(*) total FROM sujetos_pasivos_sph ${where}`)
        .get(...parameters) as Record<string, unknown>;
      const summary = handle
        .prepare(
          `SELECT COUNT(*) total,COALESCE(SUM(CASE WHEN id_sujeto_lobby IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes) THEN 1 ELSE 0 END),0) current,COUNT(DISTINCT cargo) positions FROM sujetos_pasivos_sph`,
        )
        .get() as Record<string, unknown>;
      const rows = handle
        .prepare(
          `SELECT id_sujeto_lobby,nombre,rut,cargo,tipo,${zoneExpr},${legalSupportExpr},${technicalAssistantExpr},fecha_incorporacion,fecha_termino,CASE WHEN id_sujeto_lobby IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes) THEN 1 ELSE 0 END es_vigente FROM sujetos_pasivos_sph ${where} ORDER BY CASE WHEN fecha_incorporacion IS NULL OR trim(fecha_incorporacion)='' OR trim(fecha_incorporacion)='-' THEN 1 ELSE 0 END,date(fecha_incorporacion) DESC,fecha_incorporacion DESC,id_sujeto_lobby DESC LIMIT ? OFFSET ?`,
        )
        .all(...parameters, query.limit, offset) as Record<string, unknown>[];

      const pageLobbyIds = rows
        .map((row) => Number(row.id_sujeto_lobby))
        .filter((id) => Number.isSafeInteger(id));

      const requestsBySubjectId = new Map<
        number,
        {
          total: number;
          accepted: number;
          lastScheduledAt: string | null;
          nextScheduledAt: string | null;
        }
      >();
      const travelsBySubjectId = new Map<
        number,
        { count: number; lastTravelAt: string | null; totalCost: number }
      >();
      const donationsBySubjectId = new Map<
        number,
        { count: number; lastDonationAt: string | null }
      >();

      if (pageLobbyIds.length > 0) {
        const placeholders = pageLobbyIds.map(() => "?").join(", ");
        const nowTimestamp = this.localNowTimestamp();
        const extractTaggedDate = (value: unknown): string | null => {
          const text = nullableText(value);
          if (!text) return null;
          const sepIndex = text.indexOf("|");
          if (sepIndex === -1) return text;
          const raw = text.slice(sepIndex + 1).trim();
          return raw || null;
        };

        const shStats = handle
          .prepare(
            `WITH normalized_sh AS (
              SELECT
                sujeto_pasivo_id,
                lower(trim(COALESCE(estado, ''))) AS estado_norm,
                trim(fecha_agendada) AS raw_sched,
                CASE
                  WHEN fecha_agendada IS NOT NULL
                    AND trim(fecha_agendada) NOT IN ('', '-')
                    AND replace(substr(trim(fecha_agendada), 1, 10), '/', '-') GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
                  THEN CASE
                    WHEN length(trim(fecha_agendada)) >= 16 AND substr(trim(fecha_agendada), 12, 5) GLOB '[0-9][0-9]:[0-9][0-9]'
                      THEN replace(substr(trim(fecha_agendada), 1, 10), '/', '-') || ' ' || substr(trim(fecha_agendada), 12, 5)
                    ELSE replace(substr(trim(fecha_agendada), 1, 10), '/', '-') || ' 00:00'
                  END
                  ELSE NULL
                END AS sched_key
              FROM solicitudes_sh
              WHERE sujeto_pasivo_id IN (${placeholders})
            )
            SELECT
              sujeto_pasivo_id,
              COUNT(*) AS total_count,
              COALESCE(SUM(CASE WHEN estado_norm = 'aceptada' THEN 1 ELSE 0 END), 0) AS accepted_count,
              MAX(CASE WHEN estado_norm = 'aceptada' AND sched_key IS NOT NULL AND sched_key <= ? THEN sched_key || '|' || raw_sched ELSE NULL END) AS last_scheduled,
              MIN(CASE WHEN estado_norm = 'aceptada' AND sched_key IS NOT NULL AND sched_key > ? THEN sched_key || '|' || raw_sched ELSE NULL END) AS next_scheduled
            FROM normalized_sh
            GROUP BY sujeto_pasivo_id`,
          )
          .all(...pageLobbyIds, nowTimestamp, nowTimestamp) as Record<string, unknown>[];

        for (const stat of shStats) {
          const id = Number(stat.sujeto_pasivo_id);
          if (!Number.isSafeInteger(id)) continue;
          requestsBySubjectId.set(id, {
            total: Number(stat.total_count ?? 0),
            accepted: Number(stat.accepted_count ?? 0),
            lastScheduledAt: extractTaggedDate(stat.last_scheduled),
            nextScheduledAt: extractTaggedDate(stat.next_scheduled),
          });
        }

        const vhStats = handle
          .prepare(
            `SELECT
              id_sujeto_pasivo,
              COUNT(*) AS travel_count,
              MAX(CASE
                WHEN fecha_inicio IS NOT NULL
                  AND trim(fecha_inicio) NOT IN ('', '-')
                  AND replace(substr(trim(fecha_inicio), 1, 10), '/', '-') GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
                THEN replace(substr(trim(fecha_inicio), 1, 10), '/', '-')
                ELSE NULL
              END) AS last_travel_at,
              COALESCE(SUM(COALESCE(costo_total, 0)), 0) AS total_cost
            FROM viajes_vh
            WHERE id_sujeto_pasivo IN (${placeholders})
            GROUP BY id_sujeto_pasivo`,
          )
          .all(...pageLobbyIds) as Record<string, unknown>[];

        for (const stat of vhStats) {
          const id = Number(stat.id_sujeto_pasivo);
          if (!Number.isSafeInteger(id)) continue;
          travelsBySubjectId.set(id, {
            count: Number(stat.travel_count ?? 0),
            lastTravelAt: nullableText(stat.last_travel_at),
            totalCost: Math.max(0, Number(stat.total_cost ?? 0) || 0),
          });
        }

        const dhStats = handle
          .prepare(
            `SELECT
              id_sujeto_pasivo,
              COUNT(*) AS donation_count,
              MAX(CASE
                WHEN fecha IS NOT NULL
                  AND trim(fecha) NOT IN ('', '-')
                  AND replace(substr(trim(fecha), 1, 10), '/', '-') GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
                THEN replace(substr(trim(fecha), 1, 10), '/', '-')
                ELSE NULL
              END) AS last_donation_at
            FROM donativos_dh
            WHERE id_sujeto_pasivo IN (${placeholders})
            GROUP BY id_sujeto_pasivo`,
          )
          .all(...pageLobbyIds) as Record<string, unknown>[];

        for (const stat of dhStats) {
          const id = Number(stat.id_sujeto_pasivo);
          if (!Number.isSafeInteger(id)) continue;
          donationsBySubjectId.set(id, {
            count: Number(stat.donation_count ?? 0),
            lastDonationAt: nullableText(stat.last_donation_at),
          });
        }
      }

      assertWithinDeadline(startedAt, this.limits);
      const totalSubjects = Number(summary.total ?? 0);
      const currentSubjects = Number(summary.current ?? 0);
      const items: SujetoPasivoListItemRecord[] = rows.map((row) => {
        const lobbyNum = Number(row.id_sujeto_lobby);
        const reqStats = requestsBySubjectId.get(lobbyNum);
        const travelStats = travelsBySubjectId.get(lobbyNum);
        const donationStats = donationsBySubjectId.get(lobbyNum);
        return Object.freeze({
          id: String(row.id_sujeto_lobby),
          lobbyId: nullableText(row.id_sujeto_lobby),
          name: String(row.nombre),
          rut: nullableText(row.rut),
          position: nullableText(row.cargo),
          type: nullableText(row.tipo),
          zone: nullableText(row.zona),
          legalSupport: nullableText(row.respaldo_juridico),
          technicalAssistant: nullableText(row.asistente_tecnico),
          incorporatedAt: nullableText(row.fecha_incorporacion),
          endedAt: nullableText(row.fecha_termino),
          current: Number(row.es_vigente) === 1,
          acceptedRequestsCount: reqStats?.accepted ?? 0,
          totalRequestsCount: reqStats?.total ?? 0,
          lastScheduledAt: reqStats?.lastScheduledAt ?? null,
          nextScheduledAt: reqStats?.nextScheduledAt ?? null,
          travelsCount: travelStats?.count ?? 0,
          lastTravelAt: travelStats?.lastTravelAt ?? null,
          totalTravelCost: travelStats?.totalCost ?? 0,
          donationsCount: donationStats?.count ?? 0,
          lastDonationAt: donationStats?.lastDonationAt ?? null,
        });
      });
      return Object.freeze({
        items: Object.freeze(items),
        total: Number(count.total ?? 0),
        page: query.page,
        limit: query.limit,
        summary: Object.freeze({
          totalSubjects,
          currentSubjects,
          expiredSubjects: totalSubjects - currentSubjects,
          uniquePositions: Number(summary.positions ?? 0),
        }),
      });
    } finally {
      handle.close();
    }
  }

  public sujetoPasivoIncorporacionList(
    dataFile: string,
    query: SujetoPasivoIncorporacionListQueryRecord,
  ): SujetoPasivoIncorporacionPageRecord {
    const startedAt = Date.now();
    assertFileLimit(dataFile, this.limits);
    const handle = new DatabaseSync(dataFile, { readOnly: true });
    try {
      const tableExists = handle
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type='table' AND name='solicitudes_incorporacion_sisph' LIMIT 1",
        )
        .get();
      if (!tableExists) {
        return Object.freeze({
          items: Object.freeze([]),
          total: 0,
          page: query.page,
          limit: query.limit,
          summary: Object.freeze({
            total: 0,
            entered: 0,
            accepted: 0,
            rejected: 0,
            finalized: 0,
            overdueEntered: 0,
          }),
        });
      }

      const clauses: string[] = [];
      const parameters: string[] = [];
      if (query.search.trim()) {
        const cleanSearch = normalizedText(query.search.trim());
        const likeValue = `%${cleanSearch}%`;
        const lowerValue = `%${query.search.trim().toLowerCase()}%`;
        clauses.push(
          `(lower(folio) LIKE ? OR ${normalizedSql("sujeto_pasivo")} LIKE ? OR ${normalizedSql("funcion")} LIKE ? OR ${normalizedSql("nombre_solicitante")} LIKE ? OR lower(run_solicitante) LIKE ? OR ${normalizedSql("observaciones")} LIKE ?)`,
        );
        parameters.push(lowerValue, likeValue, likeValue, likeValue, lowerValue, likeValue);
      }
      if (query.status.trim()) {
        clauses.push("lower(trim(estado)) = ?");
        parameters.push(query.status.trim().toLowerCase());
      }
      if (query.dateFrom) {
        clauses.push("date(fecha_ingreso) >= date(?)");
        parameters.push(query.dateFrom);
      }
      if (query.dateTo) {
        clauses.push("date(fecha_ingreso) <= date(?)");
        parameters.push(query.dateTo);
      }

      const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
      const offset = (query.page - 1) * query.limit;
      const count = handle
        .prepare(`SELECT COUNT(*) total FROM solicitudes_incorporacion_sisph ${where}`)
        .get(...parameters) as Record<string, unknown>;
      const summaryRows = handle
        .prepare("SELECT estado, fecha_ingreso, fecha_limite FROM solicitudes_incorporacion_sisph")
        .all() as { estado?: unknown; fecha_ingreso?: unknown; fecha_limite?: unknown }[];

      const todayIso = this.localTodayIso();
      let entered = 0;
      let accepted = 0;
      let rejected = 0;
      let finalized = 0;
      let overdueEntered = 0;

      const resolveDeadline = (
        entryDate: string | null,
        storedDeadline: string | null,
      ): string | null => {
        if (storedDeadline && storedDeadline.trim()) return storedDeadline.trim();
        if (!entryDate) return null;
        const computed = addChileanBusinessDaysFromIso(entryDate, 10);
        if (!computed) return null;
        return `${computed.getUTCFullYear()}-${String(computed.getUTCMonth() + 1).padStart(2, "0")}-${String(computed.getUTCDate()).padStart(2, "0")}`;
      };

      for (const sRow of summaryRows) {
        const normalizedState = String(sRow.estado ?? "")
          .trim()
          .toLowerCase();
        if (normalizedState === "ingresada") {
          entered += 1;
          const deadlineIso = resolveDeadline(
            nullableText(sRow.fecha_ingreso),
            nullableText(sRow.fecha_limite),
          );
          const diff = deadlineIso ? this.daysDiff(todayIso, deadlineIso) : null;
          if (diff !== null && diff < 0) overdueEntered += 1;
        } else if (normalizedState === "aceptada") {
          accepted += 1;
        } else if (normalizedState === "rechazada") {
          rejected += 1;
        } else if (normalizedState === "finalizada") {
          finalized += 1;
        }
      }

      const rows = handle
        .prepare(
          `SELECT id, folio, fecha_ingreso, sujeto_pasivo, funcion, nombre_solicitante, run_solicitante, observaciones, estado, fecha_limite
           FROM solicitudes_incorporacion_sisph
           ${where}
           ORDER BY CASE WHEN fecha_ingreso IS NULL OR trim(fecha_ingreso)='' THEN 1 ELSE 0 END, date(fecha_ingreso) DESC, fecha_ingreso DESC, id DESC
           LIMIT ? OFFSET ?`,
        )
        .all(...parameters, query.limit, offset) as Record<string, unknown>[];
      assertWithinDeadline(startedAt, this.limits);

      const items: SujetoPasivoIncorporacionItemRecord[] = rows.map((row) => {
        const entryDate = nullableText(row.fecha_ingreso);
        const deadline = resolveDeadline(entryDate, nullableText(row.fecha_limite));
        const status = String(row.estado ?? "Ingresada").trim() || "Ingresada";
        const isEntered = status.toLowerCase() === "ingresada";
        const daysRemaining = isEntered && deadline ? this.daysDiff(todayIso, deadline) : null;
        let complianceStatus = "RESUELTA";
        if (isEntered) {
          if (daysRemaining === null) complianceStatus = "PENDIENTE_EN_PLAZO";
          else if (daysRemaining < 0) complianceStatus = "PENDIENTE_VENCIDA";
          else if (daysRemaining <= 2) complianceStatus = "POR_VENCER";
          else complianceStatus = "PENDIENTE_EN_PLAZO";
        }
        return Object.freeze({
          id: String(row.id),
          folio: String(row.folio ?? ""),
          entryDate,
          deadline,
          daysRemaining,
          complianceStatus,
          sujetoPasivo: nullableText(row.sujeto_pasivo),
          funcion: nullableText(row.funcion),
          requesterName: nullableText(row.nombre_solicitante),
          requesterRut: nullableText(row.run_solicitante),
          observations: nullableText(row.observaciones),
          status,
        });
      });

      return Object.freeze({
        items: Object.freeze(items),
        total: Number(count.total ?? 0),
        page: query.page,
        limit: query.limit,
        summary: Object.freeze({
          total: summaryRows.length,
          entered,
          accepted,
          rejected,
          finalized,
          overdueEntered,
        }),
      });
    } finally {
      handle.close();
    }
  }

  public sujetoPasivoSearch(
    file: string,
    query: SujetoPasivoSearchQueryRecord,
  ): readonly SujetoPasivoSearchOptionRecord[] {
    const startedAt = Date.now();
    assertFileLimit(file, this.limits);
    const handle = new DatabaseSync(file, { readOnly: true });
    try {
      const term = query.q.trim().replaceAll("%", "").replaceAll("_", "");
      const filter = term ? "WHERE nombre LIKE ? COLLATE NOCASE OR rut LIKE ? COLLATE NOCASE" : "";
      const parameters = term ? [`%${term}%`, `%${term}%`, query.limit] : [query.limit];
      const rows = handle
        .prepare(
          `
        SELECT rut, nombre,
          SUM(CASE WHEN id_sujeto_lobby IN (
            SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes
          ) THEN 1 ELSE 0 END) AS current_count,
          SUM(CASE WHEN id_sujeto_lobby NOT IN (
            SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes
          ) THEN 1 ELSE 0 END) AS expired_count
        FROM sujetos_pasivos_sph
        ${filter}
        GROUP BY rut
        ORDER BY nombre COLLATE NOCASE ASC
        LIMIT ?
      `,
        )
        .all(...parameters) as Record<string, unknown>[];
      assertWithinDeadline(startedAt, this.limits);
      return Object.freeze(
        rows.map((row) =>
          Object.freeze({
            rut: String(row.rut),
            name: String(row.nombre),
            currentCount: Number(row.current_count ?? 0),
            expiredCount: Number(row.expired_count ?? 0),
          }),
        ),
      );
    } finally {
      handle.close();
    }
  }

  public helpdeskRead(file: string, query: HelpdeskReadQueryRecord): HelpdeskReadResultRecord {
    const startedAt = Date.now();
    assertFileLimit(file, this.limits);
    const handle = new DatabaseSync(file, { readOnly: true });
    const clauses: string[] = [];
    const parameters: string[] = [];
    if (query.ticketSearch.trim()) {
      const value = `%${normalizedText(query.ticketSearch.trim())}%`;
      clauses.push(`(
        ${normalizedSql("b.ticket_codigo")} LIKE ? OR
        ${normalizedSql("b.solicitante_nombre")} LIKE ? OR
        ${normalizedSql("b.motivo_consulta")} LIKE ? OR
        ${normalizedSql("COALESCE(b.folio_lobby, '')")} LIKE ?
      )`);
      parameters.push(value, value, value, value);
    }
    for (const [column, value] of [
      ["b.canal", query.channel],
      ["b.categoria", query.category],
      ["b.solicitante_direccion", query.department ?? ""],
      ["b.estado", query.status],
    ] as const) {
      if (value.trim()) {
        clauses.push(`lower(${column}) = lower(?)`);
        parameters.push(value.trim());
      }
    }
    if (query.dateFrom) {
      clauses.push("date(b.fecha_hora) >= date(?)");
      parameters.push(query.dateFrom);
    }
    if (query.dateTo) {
      clauses.push("date(b.fecha_hora) <= date(?)");
      parameters.push(query.dateTo);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const offset = (query.page - 1) * query.limit;
    try {
      const count = handle
        .prepare(`SELECT COUNT(*) total FROM bitacora_asistencias b ${where}`)
        .get(...parameters) as Record<string, unknown>;
      const rows = handle
        .prepare(
          `SELECT b.id,b.ticket_codigo,b.fecha_hora,b.canal,b.solicitante_nombre,
                  b.solicitante_direccion,b.solicitante_correo,b.solicitante_telefono,
                  b.categoria,b.folio_lobby,b.motivo_consulta,b.solucion_orientacion,
                  b.estado,b.representado,b.creado_por
           FROM bitacora_asistencias b ${where}
           ORDER BY b.fecha_hora DESC,b.id DESC LIMIT ? OFFSET ?`,
        )
        .all(...parameters, query.limit, offset) as Record<string, unknown>[];
      const summary = handle
        .prepare(
          `SELECT COUNT(*) total,
                  COALESCE(SUM(CASE WHEN strftime('%Y-%m',fecha_hora)=strftime('%Y-%m','now','localtime') THEN 1 ELSE 0 END),0) current_month,
                  COALESCE(SUM(CASE WHEN lower(estado)='resuelta' THEN 1 ELSE 0 END),0) resolved,
                  COALESCE(SUM(CASE WHEN lower(estado)<>'resuelta' THEN 1 ELSE 0 END),0) pending
           FROM bitacora_asistencias`,
        )
        .get() as Record<string, unknown>;
      const contactsCount = handle
        .prepare("SELECT COUNT(*) total FROM contactos_asistencia WHERE activo=1")
        .get() as Record<string, unknown>;
      const topDepartment = handle
        .prepare(
          `SELECT NULLIF(TRIM(solicitante_direccion),'') department,COUNT(*) quantity
           FROM bitacora_asistencias
           WHERE NULLIF(TRIM(solicitante_direccion),'') IS NOT NULL
           GROUP BY department ORDER BY quantity DESC,department LIMIT 1`,
        )
        .get() as Record<string, unknown> | undefined;
      const contactClauses = ["c.activo=1"];
      const contactParameters: string[] = [];
      if (query.contactSearch.trim()) {
        const value = `%${normalizedText(query.contactSearch.trim())}%`;
        contactClauses.push(`(
          ${normalizedSql("c.nombre")} LIKE ? OR
          ${normalizedSql("COALESCE(c.direccion, '')")} LIKE ? OR
          lower(COALESCE(c.correo,'')) LIKE ?
        )`);
        contactParameters.push(value, value, `%${query.contactSearch.trim().toLowerCase()}%`);
      }
      if (query.department?.trim()) {
        contactClauses.push("lower(COALESCE(c.direccion,'')) = lower(?)");
        contactParameters.push(query.department.trim());
      }
      const contactRows = handle
        .prepare(
          `SELECT c.id,c.nombre,c.direccion,c.correo,c.telefono,c.notas,
                  (SELECT COUNT(*) FROM bitacora_asistencias b WHERE b.contacto_id=c.id) total_tickets,
                  (SELECT MAX(b.fecha_hora) FROM bitacora_asistencias b WHERE b.contacto_id=c.id) last_assistance
           FROM contactos_asistencia c WHERE ${contactClauses.join(" AND ")}
           ORDER BY c.nombre LIMIT 200`,
        )
        .all(...contactParameters) as Record<string, unknown>[];
      const categoryRows = handle
        .prepare(
          "SELECT id,nombre,descripcion,orden FROM asistencia_categorias WHERE activo=1 ORDER BY orden,nombre LIMIT 200",
        )
        .all() as Record<string, unknown>[];
      const departmentRows = handle
        .prepare(
          "SELECT id,acronimo,nombre,orden FROM direcciones_municipales WHERE activo=1 ORDER BY orden,acronimo LIMIT 200",
        )
        .all() as Record<string, unknown>[];
      const etagMap = this.readEntityEtagMap(handle);
      assertWithinDeadline(startedAt, this.limits);
      const tickets: HelpdeskTicketRecord[] = rows.map((row) => {
        const id = String(row.id);
        return Object.freeze({
          id,
          code: String(row.ticket_codigo),
          occurredAt: nullableText(row.fecha_hora),
          channel: String(row.canal),
          requesterName: String(row.solicitante_nombre),
          department: nullableText(row.solicitante_direccion),
          email: nullableText(row.solicitante_correo),
          phone: nullableText(row.solicitante_telefono),
          category: String(row.categoria),
          lobbyFolio: nullableText(row.folio_lobby),
          reason: String(row.motivo_consulta),
          solution: nullableText(row.solucion_orientacion),
          status: String(row.estado),
          represented: nullableText(row.representado),
          createdBy: nullableText(row.creado_por),
          etag: etagMap.get(`helpdesk_entries:${id}`) ?? "1",
        });
      });
      const contacts: HelpdeskContactRecord[] = contactRows.map((row) => {
        const id = String(row.id);
        return Object.freeze({
          id,
          name: String(row.nombre),
          department: nullableText(row.direccion),
          email: nullableText(row.correo),
          phone: nullableText(row.telefono),
          notes: nullableText(row.notas),
          totalTickets: Number(row.total_tickets ?? 0),
          lastAssistanceAt: nullableText(row.last_assistance),
          etag: etagMap.get(`helpdesk_contacts:${id}`) ?? "1",
        });
      });
      const categories: HelpdeskCatalogRecord[] = categoryRows.map((row) => {
        const id = String(row.id);
        return Object.freeze({
          id,
          name: String(row.nombre),
          description: nullableText(row.descripcion),
          order: Number(row.orden ?? 0),
          etag: etagMap.get(`helpdesk_categories:${id}`) ?? "1",
        });
      });
      const departments: HelpdeskDepartmentRecord[] = departmentRows.map((row) => {
        const id = String(row.id);
        return Object.freeze({
          id,
          acronym: String(row.acronimo),
          name: String(row.nombre),
          description: null,
          order: Number(row.orden ?? 0),
          etag: etagMap.get(`departments:${id}`) ?? "1",
        });
      });
      return Object.freeze({
        tickets: Object.freeze(tickets),
        total: Number(count.total ?? 0),
        page: query.page,
        limit: query.limit,
        summary: Object.freeze({
          totalTickets: Number(summary.total ?? 0),
          currentMonthTickets: Number(summary.current_month ?? 0),
          resolvedTickets: Number(summary.resolved ?? 0),
          pendingTickets: Number(summary.pending ?? 0),
          totalContacts: Number(contactsCount.total ?? 0),
          topDepartment: nullableText(topDepartment?.department),
        }),
        contacts: Object.freeze(contacts),
        categories: Object.freeze(categories),
        departments: Object.freeze(departments),
        categoriesOrderEtag: etagMap.get("helpdesk_categories:__order__") ?? "1",
        departmentsOrderEtag: etagMap.get("departments:__order__") ?? "1",
      });
    } finally {
      handle.close();
    }
  }

  public adminRead(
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
      data: assertFileLimit(dataFile, this.limits),
      users: assertFileLimit(usersFile, this.limits),
      app: assertFileLimit(appFile, this.limits),
      local: assertFileLimit(localFile, this.limits),
    } as const;
    const appHandle = new DatabaseSync(appFile, { readOnly: true });
    const usersHandle = new DatabaseSync(usersFile, { readOnly: true });
    const dataHandle = new DatabaseSync(dataFile, { readOnly: true });
    const localHandle = new DatabaseSync(localFile, { readOnly: true });
    const handles: Readonly<Record<DatabaseName, DatabaseSync>> = {
      data: dataHandle,
      users: usersHandle,
      app: appHandle,
      local: localHandle,
    };
    try {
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
        .all(query.auditLimit, (query.auditPage - 1) * query.auditLimit) as Record<
        string,
        unknown
      >[];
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
        data: this.allowlistedTablesFor(dataHandle, "data"),
        users: this.allowlistedTablesFor(usersHandle, "users"),
        app: this.allowlistedTablesFor(appHandle, "app"),
        local: this.allowlistedTablesFor(localHandle, "local"),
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
      const inspector = this.inspectAllowlistedTable(
        handles[query.inspectorDatabase],
        availableTables,
        query,
      );
      const logs = this.readAdminLogs(rootDirectory, query);
      const lastImport = this.readLastExcelImport(appHandle);
      const etagMap = this.readEntityEtagMap(appHandle);
      assertWithinDeadline(startedAt, this.limits);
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
      appHandle.close();
      usersHandle.close();
      dataHandle.close();
      localHandle.close();
    }
  }

  private allowlistedTablesFor(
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

  private inspectAllowlistedTable(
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
        record[column] = this.inspectorScalar(raw[column]);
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

  private inspectorScalar(value: unknown): InspectorScalarValue {
    if (value === null || value === undefined) return null;
    if (typeof value === "boolean") return value;
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "bigint") return value.toString().slice(0, 500);
    if (Buffer.isBuffer(value)) return "[BLOB]";
    return this.redactSensitiveText(String(value)).slice(0, 500);
  }

  private readLastExcelImport(appHandle: DatabaseSync): AdminLastImportRecord | null {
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

  private readAdminLogs(rootDirectory: string, query: AdminReadQueryRecord): AdminLogsPageRecord {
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
    const content = fs.readFileSync(logFile, "utf8").slice(-512 * 1024);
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
      const severity = this.classifyLogSeverity(code);
      summaryCounts.total += 1;
      summaryCounts[severity] += 1;
      const message = this.redactSensitiveText(rawMessage).slice(0, 1_000) || "Registro";
      const details = rawDetails ? this.redactSensitiveText(rawDetails).slice(0, 2_000) : null;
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

  private classifyLogSeverity(code: string): AdminLogSeverity {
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

  // Oculta tokens Bearer, cookies y rutas locales absolutas al exponer bitácoras en el inspector administrativo.
  private redactSensitiveText(text: string): string {
    return text
      .replace(
        /(?:cookie|password|secret|token|bearer|fedauth|rtfa|authorization)\s*[:=]\s*[^\s,;|"]+/gi,
        "[REDACTED]",
      )
      .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [REDACTED]")
      .replace(/[A-Za-z]:\\[^\s"|']+/g, "[REDACTED_PATH]")
      .replace(/\/(?:Users|home|var|tmp|etc|opt)\/[^\s"|']+/g, "[REDACTED_PATH]");
  }

  public recordSynchronization(
    file: string,
    record: SynchronizationStateRecord,
    historyId: string,
    direction: "pull" | "push",
  ): void {
    const handle = new DatabaseSync(file);
    try {
      handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      try {
        handle
          .prepare(
            `INSERT INTO _publication_state(kind,generation,etag,sha256,operation_id,updated_at)
             VALUES(?,?,?,?,?,?)
             ON CONFLICT(kind) DO UPDATE SET
               generation=excluded.generation,
               etag=excluded.etag,
               sha256=excluded.sha256,
               operation_id=excluded.operation_id,
               updated_at=excluded.updated_at`,
          )
          .run(
            record.kind,
            record.generation,
            record.etag,
            record.sha256,
            record.operationId,
            record.updatedAt,
          );
        handle
          .prepare(
            `INSERT OR IGNORE INTO _publication_history(
               id,kind,direction,state,generation,etag,sha256,operation_id,created_at
             ) VALUES(?,?,?,'confirmed',?,?,?,?,?)`,
          )
          .run(
            historyId,
            record.kind,
            direction,
            record.generation,
            record.etag,
            record.sha256,
            record.operationId,
            record.updatedAt,
          );
        handle.exec("COMMIT");
      } catch (error) {
        handle.exec("ROLLBACK");
        throw error;
      }
    } finally {
      handle.close();
    }
  }

  public synchronizationStates(file: string): readonly SynchronizationStateRecord[] {
    const handle = new DatabaseSync(file, { readOnly: true });
    try {
      const rows = handle
        .prepare(
          `SELECT kind,generation,etag,sha256,operation_id,updated_at
           FROM _publication_state ORDER BY kind`,
        )
        .all() as {
        kind: "data" | "users";
        generation: number;
        etag: string;
        sha256: string;
        operation_id: string;
        updated_at: string;
      }[];
      return rows.map((row) =>
        Object.freeze({
          kind: row.kind,
          generation: Number(row.generation),
          etag: row.etag,
          sha256: row.sha256,
          operationId: row.operation_id,
          updatedAt: row.updated_at,
        }),
      );
    } finally {
      handle.close();
    }
  }

  public synchronizationHistory(
    file: string,
    limit: number,
    offset: number,
  ): readonly SynchronizationHistoryRecord[] {
    const handle = new DatabaseSync(file, { readOnly: true });
    try {
      const rows = handle
        .prepare(
          `SELECT id,kind,direction,state,generation,etag,sha256,operation_id,created_at
           FROM _publication_history ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`,
        )
        .all(limit, offset) as {
        id: string;
        kind: "data" | "users" | "app";
        direction: "pull" | "push" | "mutation";
        state: "confirmed" | "conflict" | "failed" | "recovered";
        generation: number | null;
        etag: string | null;
        sha256: string | null;
        operation_id: string;
        created_at: string;
      }[];
      return rows.map((row) =>
        Object.freeze({
          id: row.id,
          kind: row.kind,
          direction: row.direction,
          state: row.state,
          generation: row.generation === null ? null : Number(row.generation),
          etag: row.etag,
          sha256: row.sha256,
          operationId: row.operation_id,
          createdAt: row.created_at,
        }),
      );
    } finally {
      handle.close();
    }
  }

  public alertsList(
    dataFile: string,
    localFile: string,
    today: string,
    targetRut: string | null,
  ): AlertsListResultRecord {
    const startedAt = Date.now();
    assertFileLimit(dataFile, this.limits);
    assertFileLimit(localFile, this.limits);
    const dataHandle = new DatabaseSync(dataFile, { readOnly: true });
    const localHandle = new DatabaseSync(localFile, { readOnly: true });
    try {
      const managedMap = new Map<string, AlertManagedStateRecord>();
      const localTables = localHandle
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='alertas_gestionadas'")
        .get() as { name?: string } | undefined;
      if (localTables?.name === "alertas_gestionadas") {
        const managedRows = localHandle
          .prepare("SELECT tipo,solicitud_id,estado FROM alertas_gestionadas")
          .all() as { tipo: unknown; solicitud_id: unknown; estado: unknown }[];
        for (const row of managedRows) {
          const estado = String(row.estado ?? "");
          if (estado === "leida" || estado === "no_leida" || estado === "borrada") {
            managedMap.set(`${String(row.tipo)}:${String(row.solicitud_id)}`, estado);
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
           WHERE lower(estado)='ingresada' ${userClause}
           ORDER BY fecha_limite_sh ASC,id DESC LIMIT 200`,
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
           ORDER BY fecha_limite_publicacion ASC,id DESC LIMIT 200`,
        )
        .all(...userParams) as Record<string, unknown>[];
      const agendaRows = dataHandle
        .prepare(
          `SELECT id,folio_lobby,sujeto_pasivo,sujeto_activo,materia,substr(especificacion_materia,1,500) AS especificacion_trim,fecha_agendada
           FROM solicitudes_sh
           WHERE lower(estado)='aceptada'
             AND substr(COALESCE(fecha_agendada,''),1,10)=?
             ${userClause}
           ORDER BY fecha_agendada ASC,id DESC LIMIT 200`,
        )
        .all(today, ...userParams) as Record<string, unknown>[];
      const items: AlertItemRecord[] = [];
      for (const row of requestRows) {
        const id = String(row.id);
        const managed = managedMap.get(`solicitud:${id}`) ?? null;
        if (managed === "borrada") continue;
        const deadline = nullableText(row.fecha_limite_sh);
        const daysRemaining =
          this.daysDiff(today, deadline) ?? nullableInteger(row.dias_habiles_respuesta) ?? 0;
        if (daysRemaining > 1 || daysRemaining < -180) continue;
        const folio = nullableText(row.folio_lobby);
        const severity: AlertSeverityRecord = daysRemaining < 0 ? "danger" : "warning";
        const message =
          daysRemaining < 0
            ? `Folio ${folio ?? "Sin folio"} - Solicitud vencida hace ${Math.abs(daysRemaining)}d`
            : `Folio ${folio ?? "Sin folio"} - Solicitud por vencer (${daysRemaining}d restantes)`;
        items.push(
          Object.freeze({
            id,
            type: "solicitud",
            folio,
            sujetoPasivo: nullableText(row.sujeto_pasivo),
            sujetoActivo: nullableText(row.sujeto_activo),
            materia: nullableText(row.materia),
            detalleMateria: nullableText(row.especificacion_trim),
            deadline,
            daysRemaining,
            severity,
            message,
            managedState: managed,
          }),
        );
      }
      for (const row of publicationRows) {
        const id = String(row.id);
        const managed = managedMap.get(`publicacion:${id}`) ?? null;
        if (managed === "borrada") continue;
        const deadline = nullableText(row.fecha_limite_publicacion);
        const daysRemaining = this.daysDiff(today, deadline) ?? 0;
        if (daysRemaining > 5 || daysRemaining < -180) continue;
        const folio = nullableText(row.folio_lobby);
        const severity: AlertSeverityRecord = daysRemaining < 0 ? "danger" : "warning";
        const message =
          daysRemaining < 0
            ? `Folio ${folio ?? "Sin folio"} - Publicación atrasada hace ${Math.abs(daysRemaining)}d`
            : `Folio ${folio ?? "Sin folio"} - Pendiente publicar (${daysRemaining}d restantes)`;
        items.push(
          Object.freeze({
            id,
            type: "publicacion",
            folio,
            sujetoPasivo: nullableText(row.sujeto_pasivo),
            sujetoActivo: nullableText(row.sujeto_activo),
            materia: nullableText(row.materia),
            detalleMateria: nullableText(row.especificacion_trim),
            deadline,
            daysRemaining,
            severity,
            message,
            managedState: managed,
          }),
        );
      }
      for (const row of agendaRows) {
        const id = String(row.id);
        const managed = managedMap.get(`agenda:${id}`) ?? null;
        if (managed === "borrada") continue;
        const folio = nullableText(row.folio_lobby);
        const scheduledAt = nullableText(row.fecha_agendada);
        const sujetoActivo = nullableText(row.sujeto_activo);
        items.push(
          Object.freeze({
            id,
            type: "agenda",
            folio,
            sujetoPasivo: nullableText(row.sujeto_pasivo),
            sujetoActivo,
            materia: nullableText(row.materia),
            detalleMateria: nullableText(row.especificacion_trim),
            deadline: scheduledAt,
            daysRemaining: 0,
            severity: "info",
            message: `Audiencia hoy (${scheduledAt ?? today}) - Sujeto activo: ${sujetoActivo ?? "No especificado"}`,
            managedState: managed,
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
      assertWithinDeadline(startedAt, this.limits);
      const bounded = items.slice(0, 500);
      const readCount = bounded.filter((item) => item.managedState === "leida").length;
      return Object.freeze({
        items: Object.freeze(bounded),
        summary: Object.freeze({
          total: bounded.length,
          pending: bounded.length - readCount,
          read: readCount,
          solicitud: bounded.filter((item) => item.type === "solicitud").length,
          publicacion: bounded.filter((item) => item.type === "publicacion").length,
          agenda: bounded.filter((item) => item.type === "agenda").length,
        }),
      });
    } finally {
      dataHandle.close();
      localHandle.close();
    }
  }

  public alertsManage(
    dataFile: string,
    localFile: string,
    items: readonly AlertMutationItemRecord[],
    targetRut: string | null,
  ): void {
    const startedAt = Date.now();
    assertFileLimit(dataFile, this.limits);
    assertFileLimit(localFile, this.limits);
    const dataHandle = new DatabaseSync(dataFile, { readOnly: true });
    const localHandle = new DatabaseSync(localFile);
    try {
      const userClause = targetRut
        ? "AND (sujeto_pasivo_id IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_sph WHERE rut = ?) OR lower(sujeto_pasivo) IN (SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE rut = ?))"
        : "";
      const userParams = targetRut ? [targetRut, targetRut] : [];
      const checkStatement = dataHandle.prepare(
        `SELECT id FROM solicitudes_sh WHERE CAST(id AS TEXT)=? ${userClause} LIMIT 1`,
      );
      for (const item of items) {
        const exists = checkStatement.get(item.requestId, ...userParams);
        if (!exists) {
          throw new PersistenceError(
            "ALERT_TARGET_NOT_FOUND",
            "La solicitud asociada a la alerta no existe o no pertenece a tu alcance.",
          );
        }
      }
      localHandle.exec(`
        CREATE TABLE IF NOT EXISTS alertas_gestionadas (
          tipo TEXT NOT NULL,
          solicitud_id TEXT NOT NULL,
          estado TEXT NOT NULL,
          fecha_actualizacion TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (tipo, solicitud_id)
        );
        BEGIN IMMEDIATE;
      `);
      try {
        const deleteStmt = localHandle.prepare(
          "DELETE FROM alertas_gestionadas WHERE tipo=? AND CAST(solicitud_id AS TEXT)=?",
        );
        const upsertStmt = localHandle.prepare(
          `INSERT OR REPLACE INTO alertas_gestionadas(tipo,solicitud_id,estado,fecha_actualizacion)
           VALUES(?,?,?,datetime('now'))`,
        );
        for (const item of items) {
          if (item.state === null || item.state === "no_leida") {
            deleteStmt.run(item.type, item.requestId);
          } else {
            upsertStmt.run(item.type, item.requestId, item.state);
          }
        }
        localHandle.exec("COMMIT");
      } catch (error) {
        localHandle.exec("ROLLBACK");
        throw error;
      }
      assertWithinDeadline(startedAt, this.limits);
    } finally {
      dataHandle.close();
      localHandle.close();
    }
  }

  public reportSequenceGet(localFile: string, today: string): ReportSequenceRecord {
    assertFileLimit(localFile, this.limits);
    const handle = new DatabaseSync(localFile, { readOnly: true });
    try {
      const current = this.readReportSequenceValue(handle);
      return Object.freeze({
        current,
        formattedNext: this.formatRapCode(today, current),
      });
    } finally {
      handle.close();
    }
  }

  public reportSequenceConsume(
    localFile: string,
    count: number,
    today: string,
  ): ReportSequenceConsumeResultRecord {
    assertFileLimit(localFile, this.limits);
    const handle = new DatabaseSync(localFile);
    try {
      handle.exec(`
        CREATE TABLE IF NOT EXISTS configuracion_local (
          clave TEXT PRIMARY KEY,
          valor TEXT NOT NULL
        );
        BEGIN IMMEDIATE;
      `);
      try {
        const start = this.readReportSequenceValue(handle);
        const next = start + count;
        const codes: string[] = [];
        for (let index = 0; index < count; index++) {
          codes.push(this.formatRapCode(today, start + index));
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
          firstCode: codes[0] ?? this.formatRapCode(today, start),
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

  public reportSequenceSet(localFile: string, value: number, today: string): ReportSequenceRecord {
    assertFileLimit(localFile, this.limits);
    const handle = new DatabaseSync(localFile);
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
          formattedNext: this.formatRapCode(today, value),
        });
      } catch (error) {
        handle.exec("ROLLBACK");
        throw error;
      }
    } finally {
      handle.close();
    }
  }

  public helpdeskEntryCreate(
    file: string,
    input: HelpdeskEntryCreateRecord,
    createdBy: string | null,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntryMutationResultRecord {
    const startedAt = Date.now();
    assertFileLimit(file, this.limits);
    const handle = new DatabaseSync(file);
    try {
      this.ensureEntityEtagsTable(handle);
      handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      try {
        const yearMatch = /^(\d{4})/.exec(input.occurredAt.trim());
        const year = yearMatch?.[1] ?? String(new Date().getFullYear());
        const existingCodes = handle
          .prepare(
            "SELECT ticket_codigo FROM bitacora_asistencias WHERE ticket_codigo LIKE ? ORDER BY id DESC LIMIT 500",
          )
          .all(`AST-${year}-%`) as { ticket_codigo?: unknown }[];
        let maxSequence = 0;
        for (const row of existingCodes) {
          const match = /^AST-\d{4}-(\d+)$/.exec(String(row.ticket_codigo ?? ""));
          if (match) {
            const parsed = Number.parseInt(match[1] ?? "0", 10);
            if (Number.isSafeInteger(parsed) && parsed > maxSequence) {
              maxSequence = parsed;
            }
          }
        }
        const ticketCode = `AST-${year}-${String(maxSequence + 1).padStart(4, "0")}`;
        let resolvedContactId: number | string | null = input.contactId;
        if (!resolvedContactId && input.requesterName.trim()) {
          const existingContact = handle
            .prepare(
              "SELECT id FROM contactos_asistencia WHERE activo=1 AND lower(trim(nombre))=lower(trim(?)) LIMIT 1",
            )
            .get(input.requesterName) as { id?: unknown } | undefined;
          if (existingContact?.id !== undefined) {
            resolvedContactId = String(existingContact.id);
          } else {
            const newContactId = this.insertHelpdeskContactRow(handle, {
              name: input.requesterName.trim(),
              department: input.department?.trim() || null,
              email: input.email?.trim() || null,
              phone: input.phone?.trim() || null,
              notes: null,
            });
            resolvedContactId = newContactId;
            this.writeEntityEtag(handle, "helpdesk_contacts", newContactId, "1", operationId);
          }
        }
        const hasEntryUuid = this.hasTableColumn(handle, "bitacora_asistencias", "uuid");
        const entryColumns = [
          ...(hasEntryUuid ? ["uuid"] : []),
          "ticket_codigo",
          "contacto_id",
          "fecha_hora",
          "canal",
          "solicitante_nombre",
          "solicitante_direccion",
          "solicitante_correo",
          "solicitante_telefono",
          "categoria",
          "folio_lobby",
          "motivo_consulta",
          "solucion_orientacion",
          "estado",
          "representado",
          "creado_por",
        ];
        const entryValues = [
          ...(hasEntryUuid ? [crypto.randomUUID()] : []),
          ticketCode,
          resolvedContactId,
          input.occurredAt.trim(),
          input.channel.trim(),
          input.requesterName.trim(),
          input.department?.trim() || null,
          input.email?.trim() || null,
          input.phone?.trim() || null,
          input.category.trim(),
          input.lobbyFolio?.trim() || null,
          input.reason.trim(),
          input.solution?.trim() || null,
          input.status.trim(),
          input.represented?.trim() || null,
          createdBy?.trim() || null,
        ];
        const insertResult = handle
          .prepare(
            `INSERT INTO bitacora_asistencias(${entryColumns.join(",")})
             VALUES(${entryColumns.map(() => "?").join(",")})`,
          )
          .run(...entryValues);
        const id = String(insertResult.lastInsertRowid);
        const etag = publishedEtag?.trim() || "1";
        this.writeEntityEtag(handle, "helpdesk_entries", id, etag, operationId);
        const ticket = this.readHelpdeskTicketById(handle, id, etag);
        handle.exec("COMMIT");
        assertWithinDeadline(startedAt, this.limits);
        return Object.freeze({ etag, ticket });
      } catch (error) {
        handle.exec("ROLLBACK");
        throw error;
      }
    } finally {
      handle.close();
    }
  }

  public helpdeskEntryUpdate(
    file: string,
    input: HelpdeskEntryUpdateRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntryMutationResultRecord {
    const startedAt = Date.now();
    assertFileLimit(file, this.limits);
    const handle = new DatabaseSync(file);
    try {
      this.ensureEntityEtagsTable(handle);
      handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      try {
        const existing = handle
          .prepare(
            "SELECT id,contacto_id FROM bitacora_asistencias WHERE CAST(id AS TEXT)=? LIMIT 1",
          )
          .get(input.id) as { id?: unknown; contacto_id?: unknown } | undefined;
        const id = existing?.id !== undefined ? String(existing.id) : input.id;
        const etag = this.verifyAndAdvanceEntityEtag(
          handle,
          "helpdesk_entries",
          id,
          existing !== undefined,
          input.expectedEtag,
          operationId,
          publishedEtag,
        );
        const contactId =
          input.contactId ??
          (existing?.contacto_id !== undefined && existing.contacto_id !== null
            ? String(existing.contacto_id)
            : null);
        handle
          .prepare(
            `UPDATE bitacora_asistencias
             SET contacto_id=?,
                 fecha_hora=?,
                 canal=?,
                 solicitante_nombre=?,
                 solicitante_direccion=?,
                 solicitante_correo=?,
                 solicitante_telefono=?,
                 categoria=?,
                 folio_lobby=?,
                 motivo_consulta=?,
                 solucion_orientacion=?,
                 estado=?,
                 representado=?
             WHERE CAST(id AS TEXT)=?`,
          )
          .run(
            contactId,
            input.occurredAt.trim(),
            input.channel.trim(),
            input.requesterName.trim(),
            input.department?.trim() || null,
            input.email?.trim() || null,
            input.phone?.trim() || null,
            input.category.trim(),
            input.lobbyFolio?.trim() || null,
            input.reason.trim(),
            input.solution?.trim() || null,
            input.status.trim(),
            input.represented?.trim() || null,
            id,
          );
        const ticket = this.readHelpdeskTicketById(handle, id, etag);
        handle.exec("COMMIT");
        assertWithinDeadline(startedAt, this.limits);
        return Object.freeze({ etag, ticket });
      } catch (error) {
        handle.exec("ROLLBACK");
        throw error;
      }
    } finally {
      handle.close();
    }
  }

  public helpdeskEntryDelete(
    file: string,
    input: HelpdeskEntityDeleteRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntityMutationReceiptRecord {
    const startedAt = Date.now();
    assertFileLimit(file, this.limits);
    const handle = new DatabaseSync(file);
    try {
      this.ensureEntityEtagsTable(handle);
      handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      try {
        const existing = handle
          .prepare("SELECT id FROM bitacora_asistencias WHERE CAST(id AS TEXT)=? LIMIT 1")
          .get(input.id) as { id?: unknown } | undefined;
        const id = existing?.id !== undefined ? String(existing.id) : input.id;
        const etag = this.verifyAndAdvanceEntityEtag(
          handle,
          "helpdesk_entries",
          id,
          existing !== undefined,
          input.expectedEtag,
          operationId,
          publishedEtag,
        );
        handle.prepare("DELETE FROM bitacora_asistencias WHERE CAST(id AS TEXT)=?").run(id);
        handle.exec("COMMIT");
        assertWithinDeadline(startedAt, this.limits);
        return Object.freeze({ etag });
      } catch (error) {
        handle.exec("ROLLBACK");
        throw error;
      }
    } finally {
      handle.close();
    }
  }

  public helpdeskContactCreate(
    file: string,
    input: HelpdeskContactCreateRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskContactMutationResultRecord {
    const startedAt = Date.now();
    assertFileLimit(file, this.limits);
    const handle = new DatabaseSync(file);
    try {
      this.ensureEntityEtagsTable(handle);
      handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      try {
        const duplicate = handle
          .prepare(
            "SELECT id FROM contactos_asistencia WHERE activo=1 AND lower(trim(nombre))=lower(trim(?)) LIMIT 1",
          )
          .get(input.name) as { id?: unknown } | undefined;
        if (duplicate?.id !== undefined) {
          throw new PersistenceError(
            "DUPLICATE_ENTITY",
            "Ya existe un contacto activo con ese nombre.",
          );
        }
        const id = this.insertHelpdeskContactRow(handle, {
          name: input.name.trim(),
          department: input.department?.trim() || null,
          email: input.email?.trim() || null,
          phone: input.phone?.trim() || null,
          notes: input.notes?.trim() || null,
        });
        const etag = publishedEtag?.trim() || "1";
        this.writeEntityEtag(handle, "helpdesk_contacts", id, etag, operationId);
        const contact = this.readHelpdeskContactById(handle, id, etag);
        handle.exec("COMMIT");
        assertWithinDeadline(startedAt, this.limits);
        return Object.freeze({ etag, contact });
      } catch (error) {
        handle.exec("ROLLBACK");
        throw error;
      }
    } finally {
      handle.close();
    }
  }

  public helpdeskContactUpdate(
    file: string,
    input: HelpdeskContactUpdateRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskContactMutationResultRecord {
    const startedAt = Date.now();
    assertFileLimit(file, this.limits);
    const handle = new DatabaseSync(file);
    try {
      this.ensureEntityEtagsTable(handle);
      handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      try {
        const existing = handle
          .prepare(
            "SELECT id FROM contactos_asistencia WHERE CAST(id AS TEXT)=? AND activo=1 LIMIT 1",
          )
          .get(input.id) as { id?: unknown } | undefined;
        const id = existing?.id !== undefined ? String(existing.id) : input.id;
        const etag = this.verifyAndAdvanceEntityEtag(
          handle,
          "helpdesk_contacts",
          id,
          existing !== undefined,
          input.expectedEtag,
          operationId,
          publishedEtag,
        );
        handle
          .prepare(
            `UPDATE contactos_asistencia
             SET nombre=?,direccion=?,correo=?,telefono=?,notas=?
             WHERE CAST(id AS TEXT)=?`,
          )
          .run(
            input.name.trim(),
            input.department?.trim() || null,
            input.email?.trim() || null,
            input.phone?.trim() || null,
            input.notes?.trim() || null,
            id,
          );
        handle
          .prepare(
            `UPDATE bitacora_asistencias
             SET solicitante_nombre=?,
                 solicitante_direccion=?,
                 solicitante_correo=?,
                 solicitante_telefono=?
             WHERE CAST(contacto_id AS TEXT)=?`,
          )
          .run(
            input.name.trim(),
            input.department?.trim() || null,
            input.email?.trim() || null,
            input.phone?.trim() || null,
            id,
          );
        const contact = this.readHelpdeskContactById(handle, id, etag);
        handle.exec("COMMIT");
        assertWithinDeadline(startedAt, this.limits);
        return Object.freeze({ etag, contact });
      } catch (error) {
        handle.exec("ROLLBACK");
        throw error;
      }
    } finally {
      handle.close();
    }
  }

  public helpdeskContactDelete(
    file: string,
    input: HelpdeskEntityDeleteRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntityMutationReceiptRecord {
    const startedAt = Date.now();
    assertFileLimit(file, this.limits);
    const handle = new DatabaseSync(file);
    try {
      this.ensureEntityEtagsTable(handle);
      handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      try {
        const existing = handle
          .prepare(
            "SELECT id FROM contactos_asistencia WHERE CAST(id AS TEXT)=? AND activo=1 LIMIT 1",
          )
          .get(input.id) as { id?: unknown } | undefined;
        const id = existing?.id !== undefined ? String(existing.id) : input.id;
        const etag = this.verifyAndAdvanceEntityEtag(
          handle,
          "helpdesk_contacts",
          id,
          existing !== undefined,
          input.expectedEtag,
          operationId,
          publishedEtag,
        );
        handle
          .prepare(
            "UPDATE bitacora_asistencias SET contacto_id=NULL WHERE CAST(contacto_id AS TEXT)=?",
          )
          .run(id);
        handle.prepare("UPDATE contactos_asistencia SET activo=0 WHERE CAST(id AS TEXT)=?").run(id);
        handle.exec("COMMIT");
        assertWithinDeadline(startedAt, this.limits);
        return Object.freeze({ etag });
      } catch (error) {
        handle.exec("ROLLBACK");
        throw error;
      }
    } finally {
      handle.close();
    }
  }

  public helpdeskContactMerge(
    file: string,
    input: HelpdeskContactMergeRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskContactMergeResultRecord {
    const startedAt = Date.now();
    assertFileLimit(file, this.limits);
    const handle = new DatabaseSync(file);
    try {
      this.ensureEntityEtagsTable(handle);
      handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      try {
        const target = handle
          .prepare(
            "SELECT id,nombre,direccion,correo,telefono FROM contactos_asistencia WHERE CAST(id AS TEXT)=? AND activo=1 LIMIT 1",
          )
          .get(input.targetId) as
          | {
              id?: unknown;
              nombre?: unknown;
              direccion?: unknown;
              correo?: unknown;
              telefono?: unknown;
            }
          | undefined;
        const targetId = target?.id !== undefined ? String(target.id) : input.targetId;
        const etag = this.verifyAndAdvanceEntityEtag(
          handle,
          "helpdesk_contacts",
          targetId,
          target !== undefined,
          input.expectedEtag,
          operationId,
          publishedEtag,
        );
        const uniqueSources = [...new Set(input.sourceIds.filter((id) => id !== targetId))];
        let mergedCount = 0;
        for (const sourceId of uniqueSources) {
          const sourceRow = handle
            .prepare(
              "SELECT id FROM contactos_asistencia WHERE CAST(id AS TEXT)=? AND activo=1 LIMIT 1",
            )
            .get(sourceId) as { id?: unknown } | undefined;
          if (!sourceRow) {
            throw new PersistenceError(
              "ENTITY_NOT_FOUND",
              `El contacto origen ${sourceId} no existe o ya fue inactivado.`,
            );
          }
          handle
            .prepare(
              `UPDATE bitacora_asistencias
               SET contacto_id=?,
                   solicitante_nombre=?,
                   solicitante_direccion=COALESCE(?,solicitante_direccion),
                   solicitante_correo=COALESCE(?,solicitante_correo),
                   solicitante_telefono=COALESCE(?,solicitante_telefono)
               WHERE CAST(contacto_id AS TEXT)=?`,
            )
            .run(
              targetId,
              String(target?.nombre ?? ""),
              nullableText(target?.direccion),
              nullableText(target?.correo),
              nullableText(target?.telefono),
              sourceId,
            );
          handle
            .prepare("UPDATE contactos_asistencia SET activo=0 WHERE CAST(id AS TEXT)=?")
            .run(sourceId);
          mergedCount += 1;
        }
        handle.exec("COMMIT");
        assertWithinDeadline(startedAt, this.limits);
        return Object.freeze({ etag, targetId, mergedCount });
      } catch (error) {
        handle.exec("ROLLBACK");
        throw error;
      }
    } finally {
      handle.close();
    }
  }

  public helpdeskCategoryCreate(
    file: string,
    input: HelpdeskCategoryCreateRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskCategoryMutationResultRecord {
    const startedAt = Date.now();
    assertFileLimit(file, this.limits);
    const handle = new DatabaseSync(file);
    try {
      this.ensureEntityEtagsTable(handle);
      handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      try {
        const duplicate = handle
          .prepare(
            "SELECT id,activo FROM asistencia_categorias WHERE lower(trim(nombre))=lower(trim(?)) LIMIT 1",
          )
          .get(input.name) as { id?: unknown; activo?: unknown } | undefined;
        if (duplicate && Number(duplicate.activo ?? 0) === 1) {
          throw new PersistenceError(
            "DUPLICATE_ENTITY",
            "Ya existe una categoría activa con ese nombre.",
          );
        }
        const orderRow = handle
          .prepare(
            "SELECT COALESCE(MAX(orden),0)+1 next_order FROM asistencia_categorias WHERE activo=1",
          )
          .get() as { next_order?: unknown } | undefined;
        const nextOrder = Number(orderRow?.next_order ?? 1);
        let id: string;
        if (duplicate?.id !== undefined) {
          id = String(duplicate.id);
          handle
            .prepare(
              "UPDATE asistencia_categorias SET nombre=?,descripcion=?,activo=1,orden=? WHERE CAST(id AS TEXT)=?",
            )
            .run(input.name.trim(), input.description?.trim() || null, nextOrder, id);
        } else {
          const insertResult = handle
            .prepare(
              "INSERT INTO asistencia_categorias(nombre,descripcion,activo,orden) VALUES(?,?,1,?)",
            )
            .run(input.name.trim(), input.description?.trim() || null, nextOrder);
          id = String(insertResult.lastInsertRowid);
        }
        const etag = publishedEtag?.trim() || "1";
        this.writeEntityEtag(handle, "helpdesk_categories", id, etag, operationId);
        const category = Object.freeze({
          id,
          name: input.name.trim(),
          description: input.description?.trim() || null,
          order: nextOrder,
          etag,
        });
        handle.exec("COMMIT");
        assertWithinDeadline(startedAt, this.limits);
        return Object.freeze({ etag, category });
      } catch (error) {
        handle.exec("ROLLBACK");
        throw error;
      }
    } finally {
      handle.close();
    }
  }

  public helpdeskCategoryUpdate(
    file: string,
    input: HelpdeskCategoryUpdateRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskCategoryMutationResultRecord {
    const startedAt = Date.now();
    assertFileLimit(file, this.limits);
    const handle = new DatabaseSync(file);
    try {
      this.ensureEntityEtagsTable(handle);
      handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      try {
        const existing = handle
          .prepare(
            "SELECT id,nombre,orden FROM asistencia_categorias WHERE CAST(id AS TEXT)=? AND activo=1 LIMIT 1",
          )
          .get(input.id) as { id?: unknown; nombre?: unknown; orden?: unknown } | undefined;
        const id = existing?.id !== undefined ? String(existing.id) : input.id;
        const etag = this.verifyAndAdvanceEntityEtag(
          handle,
          "helpdesk_categories",
          id,
          existing !== undefined,
          input.expectedEtag,
          operationId,
          publishedEtag,
        );
        const duplicate = handle
          .prepare(
            "SELECT id FROM asistencia_categorias WHERE activo=1 AND lower(trim(nombre))=lower(trim(?)) AND CAST(id AS TEXT)<>? LIMIT 1",
          )
          .get(input.name, id) as { id?: unknown } | undefined;
        if (duplicate?.id !== undefined) {
          throw new PersistenceError(
            "DUPLICATE_ENTITY",
            "Ya existe otra categoría activa con ese nombre.",
          );
        }
        const previousName = String(existing?.nombre ?? "");
        handle
          .prepare(
            "UPDATE asistencia_categorias SET nombre=?,descripcion=? WHERE CAST(id AS TEXT)=?",
          )
          .run(input.name.trim(), input.description?.trim() || null, id);
        if (previousName && previousName.toLowerCase() !== input.name.trim().toLowerCase()) {
          handle
            .prepare(
              "UPDATE bitacora_asistencias SET categoria=? WHERE lower(trim(categoria))=lower(trim(?))",
            )
            .run(input.name.trim(), previousName);
        }
        const category = Object.freeze({
          id,
          name: input.name.trim(),
          description: input.description?.trim() || null,
          order: Number(existing?.orden ?? 1),
          etag,
        });
        handle.exec("COMMIT");
        assertWithinDeadline(startedAt, this.limits);
        return Object.freeze({ etag, category });
      } catch (error) {
        handle.exec("ROLLBACK");
        throw error;
      }
    } finally {
      handle.close();
    }
  }

  public helpdeskCategoryDelete(
    file: string,
    input: HelpdeskEntityDeleteRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntityMutationReceiptRecord {
    const startedAt = Date.now();
    assertFileLimit(file, this.limits);
    const handle = new DatabaseSync(file);
    try {
      this.ensureEntityEtagsTable(handle);
      handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      try {
        const existing = handle
          .prepare(
            "SELECT id FROM asistencia_categorias WHERE CAST(id AS TEXT)=? AND activo=1 LIMIT 1",
          )
          .get(input.id) as { id?: unknown } | undefined;
        const id = existing?.id !== undefined ? String(existing.id) : input.id;
        const etag = this.verifyAndAdvanceEntityEtag(
          handle,
          "helpdesk_categories",
          id,
          existing !== undefined,
          input.expectedEtag,
          operationId,
          publishedEtag,
        );
        handle
          .prepare("UPDATE asistencia_categorias SET activo=0 WHERE CAST(id AS TEXT)=?")
          .run(id);
        handle.exec("COMMIT");
        assertWithinDeadline(startedAt, this.limits);
        return Object.freeze({ etag });
      } catch (error) {
        handle.exec("ROLLBACK");
        throw error;
      }
    } finally {
      handle.close();
    }
  }

  public helpdeskCategoryReorder(
    file: string,
    input: HelpdeskReorderRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntityMutationReceiptRecord {
    const startedAt = Date.now();
    assertFileLimit(file, this.limits);
    const handle = new DatabaseSync(file);
    try {
      this.ensureEntityEtagsTable(handle);
      handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      try {
        const etag = this.verifyAndAdvanceEntityEtag(
          handle,
          "helpdesk_categories",
          "__order__",
          true,
          input.expectedEtag,
          operationId,
          publishedEtag,
        );
        const updateOrder = handle.prepare(
          "UPDATE asistencia_categorias SET orden=? WHERE CAST(id AS TEXT)=? AND activo=1",
        );
        for (const [index, categoryId] of input.ids.entries()) {
          updateOrder.run(index + 1, categoryId);
        }
        handle.exec("COMMIT");
        assertWithinDeadline(startedAt, this.limits);
        return Object.freeze({ etag });
      } catch (error) {
        handle.exec("ROLLBACK");
        throw error;
      }
    } finally {
      handle.close();
    }
  }

  public helpdeskDepartmentCreate(
    file: string,
    input: HelpdeskDepartmentCreateRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskDepartmentMutationResultRecord {
    const startedAt = Date.now();
    assertFileLimit(file, this.limits);
    const handle = new DatabaseSync(file);
    try {
      this.ensureEntityEtagsTable(handle);
      handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      try {
        const duplicate = handle
          .prepare(
            `SELECT id,activo FROM direcciones_municipales
             WHERE lower(trim(acronimo))=lower(trim(?)) OR lower(trim(nombre))=lower(trim(?))
             LIMIT 1`,
          )
          .get(input.acronym, input.name) as { id?: unknown; activo?: unknown } | undefined;
        if (duplicate && Number(duplicate.activo ?? 0) === 1) {
          throw new PersistenceError(
            "DUPLICATE_ENTITY",
            "Ya existe una dirección municipal activa con ese acrónimo o nombre.",
          );
        }
        const orderRow = handle
          .prepare(
            "SELECT COALESCE(MAX(orden),0)+1 next_order FROM direcciones_municipales WHERE activo=1",
          )
          .get() as { next_order?: unknown } | undefined;
        const nextOrder = Number(orderRow?.next_order ?? 1);
        let id: string;
        if (duplicate?.id !== undefined) {
          id = String(duplicate.id);
          handle
            .prepare(
              "UPDATE direcciones_municipales SET acronimo=?,nombre=?,orden=?,activo=1 WHERE CAST(id AS TEXT)=?",
            )
            .run(input.acronym.trim(), input.name.trim(), nextOrder, id);
        } else {
          const insertResult = handle
            .prepare(
              "INSERT INTO direcciones_municipales(acronimo,nombre,orden,activo) VALUES(?,?,?,1)",
            )
            .run(input.acronym.trim(), input.name.trim(), nextOrder);
          id = String(insertResult.lastInsertRowid);
        }
        const etag = publishedEtag?.trim() || "1";
        this.writeEntityEtag(handle, "departments", id, etag, operationId);
        const department = Object.freeze({
          id,
          acronym: input.acronym.trim(),
          name: input.name.trim(),
          description: null,
          order: nextOrder,
          etag,
        });
        handle.exec("COMMIT");
        assertWithinDeadline(startedAt, this.limits);
        return Object.freeze({ etag, department });
      } catch (error) {
        handle.exec("ROLLBACK");
        throw error;
      }
    } finally {
      handle.close();
    }
  }

  public helpdeskDepartmentUpdate(
    file: string,
    input: HelpdeskDepartmentUpdateRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskDepartmentMutationResultRecord {
    const startedAt = Date.now();
    assertFileLimit(file, this.limits);
    const handle = new DatabaseSync(file);
    try {
      this.ensureEntityEtagsTable(handle);
      handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      try {
        const existing = handle
          .prepare(
            "SELECT id,orden FROM direcciones_municipales WHERE CAST(id AS TEXT)=? AND activo=1 LIMIT 1",
          )
          .get(input.id) as { id?: unknown; orden?: unknown } | undefined;
        const id = existing?.id !== undefined ? String(existing.id) : input.id;
        const etag = this.verifyAndAdvanceEntityEtag(
          handle,
          "departments",
          id,
          existing !== undefined,
          input.expectedEtag,
          operationId,
          publishedEtag,
        );
        const duplicate = handle
          .prepare(
            `SELECT id FROM direcciones_municipales
             WHERE activo=1 AND (lower(trim(acronimo))=lower(trim(?)) OR lower(trim(nombre))=lower(trim(?)))
               AND CAST(id AS TEXT)<>?
             LIMIT 1`,
          )
          .get(input.acronym, input.name, id) as { id?: unknown } | undefined;
        if (duplicate?.id !== undefined) {
          throw new PersistenceError(
            "DUPLICATE_ENTITY",
            "Ya existe otra dirección municipal activa con ese acrónimo o nombre.",
          );
        }
        handle
          .prepare(
            "UPDATE direcciones_municipales SET acronimo=?,nombre=? WHERE CAST(id AS TEXT)=?",
          )
          .run(input.acronym.trim(), input.name.trim(), id);
        const department = Object.freeze({
          id,
          acronym: input.acronym.trim(),
          name: input.name.trim(),
          description: null,
          order: Number(existing?.orden ?? 1),
          etag,
        });
        handle.exec("COMMIT");
        assertWithinDeadline(startedAt, this.limits);
        return Object.freeze({ etag, department });
      } catch (error) {
        handle.exec("ROLLBACK");
        throw error;
      }
    } finally {
      handle.close();
    }
  }

  public helpdeskDepartmentDelete(
    file: string,
    input: HelpdeskEntityDeleteRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntityMutationReceiptRecord {
    const startedAt = Date.now();
    assertFileLimit(file, this.limits);
    const handle = new DatabaseSync(file);
    try {
      this.ensureEntityEtagsTable(handle);
      handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      try {
        const existing = handle
          .prepare(
            "SELECT id FROM direcciones_municipales WHERE CAST(id AS TEXT)=? AND activo=1 LIMIT 1",
          )
          .get(input.id) as { id?: unknown } | undefined;
        const id = existing?.id !== undefined ? String(existing.id) : input.id;
        const etag = this.verifyAndAdvanceEntityEtag(
          handle,
          "departments",
          id,
          existing !== undefined,
          input.expectedEtag,
          operationId,
          publishedEtag,
        );
        handle
          .prepare("UPDATE direcciones_municipales SET activo=0 WHERE CAST(id AS TEXT)=?")
          .run(id);
        handle.exec("COMMIT");
        assertWithinDeadline(startedAt, this.limits);
        return Object.freeze({ etag });
      } catch (error) {
        handle.exec("ROLLBACK");
        throw error;
      }
    } finally {
      handle.close();
    }
  }

  public helpdeskDepartmentReorder(
    file: string,
    input: HelpdeskReorderRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntityMutationReceiptRecord {
    const startedAt = Date.now();
    assertFileLimit(file, this.limits);
    const handle = new DatabaseSync(file);
    try {
      this.ensureEntityEtagsTable(handle);
      handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      try {
        const etag = this.verifyAndAdvanceEntityEtag(
          handle,
          "departments",
          "__order__",
          true,
          input.expectedEtag,
          operationId,
          publishedEtag,
        );
        const updateOrder = handle.prepare(
          "UPDATE direcciones_municipales SET orden=? WHERE CAST(id AS TEXT)=? AND activo=1",
        );
        for (const [index, departmentId] of input.ids.entries()) {
          updateOrder.run(index + 1, departmentId);
        }
        handle.exec("COMMIT");
        assertWithinDeadline(startedAt, this.limits);
        return Object.freeze({ etag });
      } catch (error) {
        handle.exec("ROLLBACK");
        throw error;
      }
    } finally {
      handle.close();
    }
  }

  public auditCreate(
    file: string,
    input: AdminAuditCreateRecord,
    user: string | null,
    operationId: string,
    publishedEtag?: string,
  ): AdminAuditMutationResultRecord {
    const startedAt = Date.now();
    assertFileLimit(file, this.limits);
    const handle = new DatabaseSync(file);
    try {
      this.ensureEntityEtagsTable(handle);
      handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      try {
        const total =
          input.entered +
          input.accepted +
          input.rejected +
          input.suspended +
          input.cancelled +
          input.delegated;
        const insertResult = handle
          .prepare(
            `INSERT INTO auditoria_semanal(
               fecha,total,ingresada,aceptada,rechazada,suspendida,
               cancelada,encomendada,publicada,usuario,estado
             ) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
          )
          .run(
            input.occurredAt.trim(),
            total,
            input.entered,
            input.accepted,
            input.rejected,
            input.suspended,
            input.cancelled,
            input.delegated,
            input.published,
            user?.trim() || null,
            input.status.trim(),
          );
        const id = String(insertResult.lastInsertRowid);
        const etag = publishedEtag?.trim() || "1";
        this.writeEntityEtag(handle, "audit_weekly", id, etag, operationId);
        const audit = Object.freeze({
          id,
          occurredAt: input.occurredAt.trim(),
          total,
          entered: input.entered,
          accepted: input.accepted,
          rejected: input.rejected,
          suspended: input.suspended,
          cancelled: input.cancelled,
          delegated: input.delegated,
          published: input.published,
          user: user?.trim() || null,
          status: input.status.trim(),
          etag,
        });
        handle.exec("COMMIT");
        assertWithinDeadline(startedAt, this.limits);
        return Object.freeze({ etag, audit });
      } catch (error) {
        handle.exec("ROLLBACK");
        throw error;
      }
    } finally {
      handle.close();
    }
  }

  public auditUpdate(
    file: string,
    input: AdminAuditUpdateRecord,
    user: string | null,
    operationId: string,
    publishedEtag?: string,
  ): AdminAuditMutationResultRecord {
    const startedAt = Date.now();
    assertFileLimit(file, this.limits);
    const handle = new DatabaseSync(file);
    try {
      this.ensureEntityEtagsTable(handle);
      handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      try {
        const existing = handle
          .prepare("SELECT id,usuario FROM auditoria_semanal WHERE CAST(id AS TEXT)=? LIMIT 1")
          .get(input.id) as { id?: unknown; usuario?: unknown } | undefined;
        const id = existing?.id !== undefined ? String(existing.id) : input.id;
        const etag = this.verifyAndAdvanceEntityEtag(
          handle,
          "audit_weekly",
          id,
          existing !== undefined,
          input.expectedEtag,
          operationId,
          publishedEtag,
        );
        const total =
          input.entered +
          input.accepted +
          input.rejected +
          input.suspended +
          input.cancelled +
          input.delegated;
        const resolvedUser = user?.trim() || nullableText(existing?.usuario);
        handle
          .prepare(
            `UPDATE auditoria_semanal
             SET fecha=?,
                 total=?,
                 ingresada=?,
                 aceptada=?,
                 rechazada=?,
                 suspendida=?,
                 cancelada=?,
                 encomendada=?,
                 publicada=?,
                 usuario=?,
                 estado=?
             WHERE CAST(id AS TEXT)=?`,
          )
          .run(
            input.occurredAt.trim(),
            total,
            input.entered,
            input.accepted,
            input.rejected,
            input.suspended,
            input.cancelled,
            input.delegated,
            input.published,
            resolvedUser,
            input.status.trim(),
            id,
          );
        const audit = Object.freeze({
          id,
          occurredAt: input.occurredAt.trim(),
          total,
          entered: input.entered,
          accepted: input.accepted,
          rejected: input.rejected,
          suspended: input.suspended,
          cancelled: input.cancelled,
          delegated: input.delegated,
          published: input.published,
          user: resolvedUser,
          status: input.status.trim(),
          etag,
        });
        handle.exec("COMMIT");
        assertWithinDeadline(startedAt, this.limits);
        return Object.freeze({ etag, audit });
      } catch (error) {
        handle.exec("ROLLBACK");
        throw error;
      }
    } finally {
      handle.close();
    }
  }

  public auditDelete(
    file: string,
    input: HelpdeskEntityDeleteRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntityMutationReceiptRecord {
    const startedAt = Date.now();
    assertFileLimit(file, this.limits);
    const handle = new DatabaseSync(file);
    try {
      this.ensureEntityEtagsTable(handle);
      handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      try {
        const existing = handle
          .prepare("SELECT id FROM auditoria_semanal WHERE CAST(id AS TEXT)=? LIMIT 1")
          .get(input.id) as { id?: unknown } | undefined;
        const id = existing?.id !== undefined ? String(existing.id) : input.id;
        const etag = this.verifyAndAdvanceEntityEtag(
          handle,
          "audit_weekly",
          id,
          existing !== undefined,
          input.expectedEtag,
          operationId,
          publishedEtag,
        );
        handle.prepare("DELETE FROM auditoria_semanal WHERE CAST(id AS TEXT)=?").run(id);
        handle.exec("COMMIT");
        assertWithinDeadline(startedAt, this.limits);
        return Object.freeze({ etag });
      } catch (error) {
        handle.exec("ROLLBACK");
        throw error;
      }
    } finally {
      handle.close();
    }
  }

  public syncAppEntityEtag(
    file: string,
    collection: string,
    entityId: string,
    etag: string,
    operationId: string,
  ): void {
    const startedAt = Date.now();
    assertFileLimit(file, this.limits);
    const handle = new DatabaseSync(file);
    try {
      this.ensureEntityEtagsTable(handle);
      handle.exec("BEGIN IMMEDIATE");
      try {
        this.writeEntityEtag(handle, collection, entityId, etag, operationId);
        handle.exec("COMMIT");
        assertWithinDeadline(startedAt, this.limits);
      } catch (error) {
        handle.exec("ROLLBACK");
        throw error;
      }
    } finally {
      handle.close();
    }
  }

  public reconcileAppMutations(
    file: string,
    mutations: readonly AppRemoteMutationRecord[],
  ): AppReconcileResultRecord {
    const startedAt = Date.now();
    assertFileLimit(file, this.limits);
    if (mutations.length === 0) return Object.freeze({ applied: 0, skipped: 0 });
    const latestByKey = new Map<string, AppRemoteMutationRecord>();
    for (const item of mutations) {
      const key = `${item.collection}:${item.entityId}`;
      const previous = latestByKey.get(key);
      if (!previous || item.committedAt >= previous.committedAt) {
        latestByKey.set(key, item);
      }
    }
    const ordered: AppRemoteMutationRecord[] = [];
    const phaseRank = (item: AppRemoteMutationRecord): number => {
      if (item.entityId === "__order__") return 5;
      switch (item.collection) {
        case "helpdesk_categories":
          return 0;
        case "departments":
          return 1;
        case "helpdesk_contacts":
          return 2;
        case "helpdesk_entries":
          return 3;
        case "audit_weekly":
          return 4;
        default:
          return 9;
      }
    };
    ordered.push(...latestByKey.values());
    ordered.sort((a, b) => {
      const rankDiff = phaseRank(a) - phaseRank(b);
      if (rankDiff !== 0) return rankDiff;
      return a.committedAt.localeCompare(b.committedAt);
    });

    const handle = new DatabaseSync(file);
    let applied = 0;
    let skipped = 0;
    try {
      this.ensureEntityEtagsTable(handle);
      const existingEtags = this.readEntityEtagMapWithOperation(handle);
      handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
      try {
        for (const record of ordered) {
          const key = `${record.collection}:${record.entityId}`;
          const current = existingEtags.get(key);
          if (
            current &&
            current.etag === record.etag &&
            current.operationId === record.operationId
          ) {
            skipped += 1;
            continue;
          }
          const appliedRecord = this.applyRemoteAppMutation(handle, record);
          if (appliedRecord) {
            this.writeEntityEtag(
              handle,
              record.collection,
              record.entityId,
              record.etag,
              record.operationId,
            );
            applied += 1;
          } else {
            skipped += 1;
          }
        }
        handle.exec("COMMIT");
        assertWithinDeadline(startedAt, this.limits);
        return Object.freeze({ applied, skipped });
      } catch (error) {
        handle.exec("ROLLBACK");
        throw error;
      }
    } finally {
      handle.close();
    }
  }

  private applyRemoteAppMutation(handle: DatabaseSync, record: AppRemoteMutationRecord): boolean {
    let parsed: unknown;
    try {
      parsed = JSON.parse(record.payloadJson);
    } catch {
      return false;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
    const payload = parsed as Record<string, unknown>;

    if (record.entityId === "__order__") {
      return this.applyRemoteAppOrder(handle, record.collection, payload);
    }

    const numericId = Number.parseInt(record.entityId, 10);
    if (!Number.isSafeInteger(numericId) || numericId <= 0) return false;

    switch (record.collection) {
      case "helpdesk_categories":
        return this.applyRemoteCategory(handle, numericId, payload);
      case "departments":
        return this.applyRemoteDepartment(handle, numericId, payload);
      case "helpdesk_contacts":
        return this.applyRemoteContact(handle, numericId, payload);
      case "helpdesk_entries":
        return this.applyRemoteEntry(handle, numericId, payload);
      case "audit_weekly":
        return this.applyRemoteAudit(handle, numericId, payload);
      default:
        return false;
    }
  }

  private applyRemoteAppOrder(
    handle: DatabaseSync,
    collection: string,
    payload: Record<string, unknown>,
  ): boolean {
    const ids = Array.isArray(payload.ids) ? payload.ids : null;
    if (!ids) return false;
    const table =
      collection === "helpdesk_categories"
        ? "asistencia_categorias"
        : collection === "departments"
          ? "direcciones_municipales"
          : null;
    if (!table) return false;
    const stmt = handle.prepare(
      `UPDATE ${quoteIdentifier(table)} SET orden=? WHERE CAST(id AS TEXT)=? AND activo=1`,
    );
    for (const [index, rawId] of ids.entries()) {
      stmt.run(index + 1, String(rawId));
    }
    return true;
  }

  private applyRemoteCategory(
    handle: DatabaseSync,
    id: number,
    payload: Record<string, unknown>,
  ): boolean {
    if (payload.deleted === true) {
      handle.prepare("UPDATE asistencia_categorias SET activo=0 WHERE id=?").run(id);
      return true;
    }
    const name = String(payload.nombre ?? payload.name ?? "").trim();
    if (!name) return false;
    const description = nullableText(payload.descripcion ?? payload.description);
    const active = payload.activo === undefined ? 1 : Number(payload.activo) ? 1 : 0;
    const orderRaw = Number(payload.orden ?? payload.order ?? id);
    const order = Number.isFinite(orderRaw) ? Math.trunc(orderRaw) : id;
    const colliding = handle
      .prepare(
        "SELECT id FROM asistencia_categorias WHERE lower(trim(nombre))=lower(trim(?)) AND id<>? LIMIT 1",
      )
      .get(name, id) as { id?: unknown } | undefined;
    if (colliding?.id !== undefined) {
      handle.prepare("DELETE FROM asistencia_categorias WHERE id=?").run(Number(colliding.id));
    }
    handle
      .prepare(
        `INSERT INTO asistencia_categorias(id,nombre,descripcion,activo,orden)
         VALUES(?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET
           nombre=excluded.nombre,
           descripcion=excluded.descripcion,
           activo=excluded.activo,
           orden=excluded.orden`,
      )
      .run(id, name, description, active, order);
    return true;
  }

  private applyRemoteDepartment(
    handle: DatabaseSync,
    id: number,
    payload: Record<string, unknown>,
  ): boolean {
    if (payload.deleted === true) {
      handle.prepare("UPDATE direcciones_municipales SET activo=0 WHERE id=?").run(id);
      return true;
    }
    const acronym = String(payload.acronimo ?? payload.acronym ?? "").trim();
    const name = String(payload.nombre ?? payload.name ?? "").trim();
    if (!acronym || !name) return false;
    const active = payload.activo === undefined ? 1 : Number(payload.activo) ? 1 : 0;
    const orderRaw = Number(payload.orden ?? payload.order ?? id);
    const order = Number.isFinite(orderRaw) ? Math.trunc(orderRaw) : id;
    const colliding = handle
      .prepare(
        "SELECT id FROM direcciones_municipales WHERE lower(trim(acronimo))=lower(trim(?)) AND id<>? LIMIT 1",
      )
      .get(acronym, id) as { id?: unknown } | undefined;
    if (colliding?.id !== undefined) {
      handle.prepare("DELETE FROM direcciones_municipales WHERE id=?").run(Number(colliding.id));
    }
    handle
      .prepare(
        `INSERT INTO direcciones_municipales(id,acronimo,nombre,orden,activo)
         VALUES(?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET
           acronimo=excluded.acronimo,
           nombre=excluded.nombre,
           orden=excluded.orden,
           activo=excluded.activo`,
      )
      .run(id, acronym, name, order, active);
    return true;
  }

  private applyRemoteContact(
    handle: DatabaseSync,
    id: number,
    payload: Record<string, unknown>,
  ): boolean {
    if (payload.deleted === true) {
      handle
        .prepare("UPDATE bitacora_asistencias SET contacto_id=NULL WHERE contacto_id=?")
        .run(id);
      handle.prepare("UPDATE contactos_asistencia SET activo=0 WHERE id=?").run(id);
      return true;
    }
    if (Array.isArray(payload.sourceIds) && payload.targetId !== undefined) {
      const targetId = Number.parseInt(String(payload.targetId), 10);
      const targetRow = Number.isSafeInteger(targetId)
        ? (handle
            .prepare(
              "SELECT id,nombre,direccion,correo,telefono FROM contactos_asistencia WHERE id=? LIMIT 1",
            )
            .get(targetId) as Record<string, unknown> | undefined)
        : undefined;
      if (!targetRow) return false;
      for (const sourceRaw of payload.sourceIds) {
        const sourceId = Number.parseInt(String(sourceRaw), 10);
        if (!Number.isSafeInteger(sourceId) || sourceId === targetId) continue;
        handle
          .prepare(
            `UPDATE bitacora_asistencias
             SET contacto_id=?,
                 solicitante_nombre=?,
                 solicitante_direccion=COALESCE(?,solicitante_direccion),
                 solicitante_correo=COALESCE(?,solicitante_correo),
                 solicitante_telefono=COALESCE(?,solicitante_telefono)
             WHERE contacto_id=?`,
          )
          .run(
            targetId,
            String(targetRow.nombre ?? ""),
            nullableText(targetRow.direccion),
            nullableText(targetRow.correo),
            nullableText(targetRow.telefono),
            sourceId,
          );
        handle.prepare("UPDATE contactos_asistencia SET activo=0 WHERE id=?").run(sourceId);
      }
      return true;
    }
    const name = String(payload.nombre ?? payload.name ?? "").trim();
    if (!name) return false;
    const department = nullableText(payload.direccion ?? payload.department);
    const email = nullableText(payload.correo ?? payload.email);
    const phone = nullableText(payload.telefono ?? payload.phone);
    const notes = nullableText(payload.notas ?? payload.notes);
    const active = payload.activo === undefined ? 1 : Number(payload.activo) ? 1 : 0;
    const hasUuid = this.hasTableColumn(handle, "contactos_asistencia", "uuid");
    if (hasUuid) {
      const uuid =
        nullableText(payload.uuid) ?? this.deterministicUuidV4(`helpdesk_contacts:${id}`);
      const colliding = handle
        .prepare("SELECT id FROM contactos_asistencia WHERE uuid=? AND id<>? LIMIT 1")
        .get(uuid, id) as { id?: unknown } | undefined;
      if (colliding?.id !== undefined) {
        handle
          .prepare("UPDATE contactos_asistencia SET uuid=NULL WHERE id=?")
          .run(Number(colliding.id));
      }
      handle
        .prepare(
          `INSERT INTO contactos_asistencia(id,uuid,nombre,direccion,correo,telefono,notas,activo)
           VALUES(?,?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET
             uuid=COALESCE(excluded.uuid,contactos_asistencia.uuid),
             nombre=excluded.nombre,
             direccion=excluded.direccion,
             correo=excluded.correo,
             telefono=excluded.telefono,
             notas=excluded.notas,
             activo=excluded.activo`,
        )
        .run(id, uuid, name, department, email, phone, notes, active);
    } else {
      handle
        .prepare(
          `INSERT INTO contactos_asistencia(id,nombre,direccion,correo,telefono,notas,activo)
           VALUES(?,?,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET
             nombre=excluded.nombre,
             direccion=excluded.direccion,
             correo=excluded.correo,
             telefono=excluded.telefono,
             notas=excluded.notas,
             activo=excluded.activo`,
        )
        .run(id, name, department, email, phone, notes, active);
    }
    return true;
  }

  private applyRemoteEntry(
    handle: DatabaseSync,
    id: number,
    payload: Record<string, unknown>,
  ): boolean {
    if (payload.deleted === true) {
      handle.prepare("DELETE FROM bitacora_asistencias WHERE id=?").run(id);
      return true;
    }
    const requesterName = String(payload.solicitante_nombre ?? payload.requesterName ?? "").trim();
    const reason = String(payload.motivo_consulta ?? payload.reason ?? "").trim();
    if (!requesterName || !reason) return false;
    const code =
      nullableText(payload.ticket_codigo ?? payload.code) ??
      `AST-SP-${String(id).padStart(4, "0")}`;
    const rawContactId = payload.contacto_id ?? payload.contactId;
    const parsedContactId =
      rawContactId !== null && rawContactId !== undefined && String(rawContactId).trim() !== ""
        ? Number.parseInt(String(rawContactId), 10)
        : NaN;
    let contactId: number | null = null;
    if (Number.isSafeInteger(parsedContactId) && parsedContactId > 0) {
      const contactExists = handle
        .prepare("SELECT id FROM contactos_asistencia WHERE id=? LIMIT 1")
        .get(parsedContactId) as { id?: unknown } | undefined;
      if (contactExists?.id !== undefined) contactId = parsedContactId;
    }
    const occurredAt = nullableText(payload.fecha_hora ?? payload.occurredAt);
    const channel = nullableText(payload.canal ?? payload.channel) ?? "telefono";
    const department = nullableText(payload.solicitante_direccion ?? payload.department);
    const email = nullableText(payload.solicitante_correo ?? payload.email);
    const phone = nullableText(payload.solicitante_telefono ?? payload.phone);
    const category = nullableText(payload.categoria ?? payload.category) ?? "Consultas generales";
    const lobbyFolio = nullableText(payload.folio_lobby ?? payload.lobbyFolio);
    const solution = nullableText(payload.solucion_orientacion ?? payload.solution);
    const status = nullableText(payload.estado ?? payload.status) ?? "resuelta";
    const represented = nullableText(payload.representado ?? payload.represented);
    const createdBy = nullableText(payload.creado_por ?? payload.createdBy);
    const hasUuid = this.hasTableColumn(handle, "bitacora_asistencias", "uuid");
    const uuid = nullableText(payload.uuid) ?? this.deterministicUuidV4(`helpdesk_entries:${id}`);
    const collidingCode = handle
      .prepare("SELECT id FROM bitacora_asistencias WHERE ticket_codigo=? AND id<>? LIMIT 1")
      .get(code, id) as { id?: unknown } | undefined;
    if (collidingCode?.id !== undefined) {
      handle.prepare("DELETE FROM bitacora_asistencias WHERE id=?").run(Number(collidingCode.id));
    }
    if (hasUuid) {
      const collidingUuid = handle
        .prepare("SELECT id FROM bitacora_asistencias WHERE uuid=? AND id<>? LIMIT 1")
        .get(uuid, id) as { id?: unknown } | undefined;
      if (collidingUuid?.id !== undefined) {
        handle.prepare("DELETE FROM bitacora_asistencias WHERE id=?").run(Number(collidingUuid.id));
      }
    }
    const columns = [
      "id",
      ...(hasUuid ? ["uuid"] : []),
      "ticket_codigo",
      "contacto_id",
      "fecha_hora",
      "canal",
      "solicitante_nombre",
      "solicitante_direccion",
      "solicitante_correo",
      "solicitante_telefono",
      "categoria",
      "folio_lobby",
      "motivo_consulta",
      "solucion_orientacion",
      "estado",
      "representado",
      "creado_por",
    ];
    const values = [
      id,
      ...(hasUuid ? [uuid] : []),
      code,
      contactId,
      occurredAt,
      channel,
      requesterName,
      department,
      email,
      phone,
      category,
      lobbyFolio,
      reason,
      solution,
      status,
      represented,
      createdBy,
    ];
    const updates = columns
      .filter((col) => col !== "id")
      .map((col) => `${col}=excluded.${col}`)
      .join(",");
    handle
      .prepare(
        `INSERT INTO bitacora_asistencias(${columns.join(",")})
         VALUES(${columns.map(() => "?").join(",")})
         ON CONFLICT(id) DO UPDATE SET ${updates}`,
      )
      .run(...values);
    return true;
  }

  private applyRemoteAudit(
    handle: DatabaseSync,
    id: number,
    payload: Record<string, unknown>,
  ): boolean {
    if (payload.deleted === true) {
      handle.prepare("DELETE FROM auditoria_semanal WHERE id=?").run(id);
      return true;
    }
    const date = String(payload.fecha ?? payload.occurredAt ?? "").trim();
    if (!date) return false;
    const toInt = (raw: unknown): number => {
      const n = Number(raw ?? 0);
      return Number.isFinite(n) ? Math.trunc(n) : 0;
    };
    const entered = toInt(payload.ingresada ?? payload.entered);
    const accepted = toInt(payload.aceptada ?? payload.accepted);
    const rejected = toInt(payload.rechazada ?? payload.rejected);
    const suspended = toInt(payload.suspendida ?? payload.suspended);
    const cancelled = toInt(payload.cancelada ?? payload.cancelled);
    const delegated = toInt(payload.encomendada ?? payload.delegated);
    const published = toInt(payload.publicada ?? payload.published);
    const total =
      payload.total !== undefined
        ? toInt(payload.total)
        : entered + accepted + rejected + suspended + cancelled + delegated;
    const user = nullableText(payload.usuario ?? payload.user);
    const status = nullableText(payload.estado ?? payload.status) ?? "Cerrado";
    handle
      .prepare(
        `INSERT INTO auditoria_semanal(
           id,fecha,total,ingresada,aceptada,rechazada,suspendida,cancelada,encomendada,publicada,usuario,estado
         ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET
           fecha=excluded.fecha,
           total=excluded.total,
           ingresada=excluded.ingresada,
           aceptada=excluded.aceptada,
           rechazada=excluded.rechazada,
           suspendida=excluded.suspendida,
           cancelada=excluded.cancelada,
           encomendada=excluded.encomendada,
           publicada=excluded.publicada,
           usuario=excluded.usuario,
           estado=excluded.estado`,
      )
      .run(
        id,
        date,
        total,
        entered,
        accepted,
        rejected,
        suspended,
        cancelled,
        delegated,
        published,
        user,
        status,
      );
    return true;
  }

  private deterministicUuidV4(seed: string): string {
    const bytes = crypto.createHash("sha256").update(seed).digest().subarray(0, 16);
    bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
    bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
    const hex = bytes.toString("hex");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
  }

  private readEntityEtagMapWithOperation(
    handle: DatabaseSync,
  ): Map<string, { readonly etag: string; readonly operationId: string }> {
    const map = new Map<string, { readonly etag: string; readonly operationId: string }>();
    const table = handle
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='_entity_etags'")
      .get() as { name?: string } | undefined;
    if (table?.name !== "_entity_etags") return map;
    const rows = handle
      .prepare("SELECT collection,entity_id,etag,operation_id FROM _entity_etags")
      .all() as {
      collection: unknown;
      entity_id: unknown;
      etag: unknown;
      operation_id: unknown;
    }[];
    for (const row of rows) {
      map.set(`${String(row.collection)}:${String(row.entity_id)}`, {
        etag: String(row.etag),
        operationId: String(row.operation_id),
      });
    }
    return map;
  }

  private readHelpdeskTicketById(
    handle: DatabaseSync,
    id: string,
    etag: string,
  ): HelpdeskTicketRecord {
    const row = handle
      .prepare(
        `SELECT id,ticket_codigo,fecha_hora,canal,solicitante_nombre,
                solicitante_direccion,solicitante_correo,solicitante_telefono,
                categoria,folio_lobby,motivo_consulta,solucion_orientacion,
                estado,representado,creado_por
         FROM bitacora_asistencias WHERE CAST(id AS TEXT)=? LIMIT 1`,
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!row) {
      throw new PersistenceError("ENTITY_NOT_FOUND", "La atención solicitada no existe.");
    }
    return Object.freeze({
      id: String(row.id),
      code: String(row.ticket_codigo),
      occurredAt: nullableText(row.fecha_hora),
      channel: String(row.canal),
      requesterName: String(row.solicitante_nombre),
      department: nullableText(row.solicitante_direccion),
      email: nullableText(row.solicitante_correo),
      phone: nullableText(row.solicitante_telefono),
      category: String(row.categoria),
      lobbyFolio: nullableText(row.folio_lobby),
      reason: String(row.motivo_consulta),
      solution: nullableText(row.solucion_orientacion),
      status: String(row.estado),
      represented: nullableText(row.representado),
      createdBy: nullableText(row.creado_por),
      etag,
    });
  }

  private readHelpdeskContactById(
    handle: DatabaseSync,
    id: string,
    etag: string,
  ): HelpdeskContactRecord {
    const row = handle
      .prepare(
        `SELECT c.id,c.nombre,c.direccion,c.correo,c.telefono,c.notas,
                (SELECT COUNT(*) FROM bitacora_asistencias b WHERE CAST(b.contacto_id AS TEXT)=CAST(c.id AS TEXT)) total_tickets,
                (SELECT MAX(b.fecha_hora) FROM bitacora_asistencias b WHERE CAST(b.contacto_id AS TEXT)=CAST(c.id AS TEXT)) last_assistance
         FROM contactos_asistencia c
         WHERE CAST(c.id AS TEXT)=? LIMIT 1`,
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!row) {
      throw new PersistenceError("ENTITY_NOT_FOUND", "El contacto solicitado no existe.");
    }
    return Object.freeze({
      id: String(row.id),
      name: String(row.nombre),
      department: nullableText(row.direccion),
      email: nullableText(row.correo),
      phone: nullableText(row.telefono),
      notes: nullableText(row.notas),
      totalTickets: Number(row.total_tickets ?? 0),
      lastAssistanceAt: nullableText(row.last_assistance),
      etag,
    });
  }

  private ensureEntityEtagsTable(handle: DatabaseSync): void {
    handle.exec(`
      CREATE TABLE IF NOT EXISTS _entity_etags (
        collection TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        etag TEXT NOT NULL,
        operation_id TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (collection, entity_id)
      );
    `);
  }

  private readEntityEtagMap(handle: DatabaseSync): Map<string, string> {
    const map = new Map<string, string>();
    const table = handle
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='_entity_etags'")
      .get() as { name?: string } | undefined;
    if (table?.name !== "_entity_etags") return map;
    const rows = handle.prepare("SELECT collection,entity_id,etag FROM _entity_etags").all() as {
      collection: unknown;
      entity_id: unknown;
      etag: unknown;
    }[];
    for (const row of rows) {
      map.set(`${String(row.collection)}:${String(row.entity_id)}`, String(row.etag));
    }
    return map;
  }

  private verifyAndAdvanceEntityEtag(
    handle: DatabaseSync,
    collection: string,
    entityId: string,
    existsInDomain: boolean,
    expectedEtag: string,
    operationId: string,
    publishedEtag?: string,
  ): string {
    if (!existsInDomain) {
      throw new PersistenceError(
        "ENTITY_NOT_FOUND",
        "El registro solicitado no existe en la base activa.",
      );
    }
    const existingRow = handle
      .prepare(
        "SELECT etag,operation_id FROM _entity_etags WHERE collection=? AND entity_id=? LIMIT 1",
      )
      .get(collection, entityId) as { etag?: unknown; operation_id?: unknown } | undefined;
    const currentEtag = existingRow?.etag !== undefined ? String(existingRow.etag) : "1";
    const lastOperationId =
      existingRow?.operation_id !== undefined ? String(existingRow.operation_id) : null;
    if (lastOperationId === operationId) {
      return currentEtag;
    }
    if (currentEtag !== expectedEtag) {
      throw new PersistenceError(
        "PUBLICATION_CONFLICT",
        `El registro cambió en otra operación (ETag actual: ${currentEtag}). Recarga antes de reintentar.`,
      );
    }
    const nextEtag =
      publishedEtag && publishedEtag.trim() && publishedEtag.trim() !== currentEtag
        ? publishedEtag.trim()
        : this.incrementEtag(currentEtag);
    this.writeEntityEtag(handle, collection, entityId, nextEtag, operationId);
    return nextEtag;
  }

  private writeEntityEtag(
    handle: DatabaseSync,
    collection: string,
    entityId: string,
    etag: string,
    operationId: string,
  ): void {
    handle
      .prepare(
        `INSERT INTO _entity_etags(collection,entity_id,etag,operation_id,updated_at)
         VALUES(?,?,?,?,datetime('now'))
         ON CONFLICT(collection,entity_id) DO UPDATE SET
           etag=excluded.etag,
           operation_id=excluded.operation_id,
           updated_at=excluded.updated_at`,
      )
      .run(collection, entityId, etag, operationId);
  }

  private incrementEtag(currentEtag: string): string {
    const clean = currentEtag.replaceAll('"', "").trim();
    const numeric = Number.parseInt(clean, 10);
    if (Number.isSafeInteger(numeric) && numeric >= 1 && String(numeric) === clean) {
      return String(numeric + 1);
    }
    const suffixMatch = /^(.*)-v(\d+)$/.exec(clean);
    if (suffixMatch) {
      return `${suffixMatch[1]}-v${Number.parseInt(suffixMatch[2] ?? "1", 10) + 1}`;
    }
    return `${clean}-v2`;
  }

  private readReportSequenceValue(handle: DatabaseSync): number {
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

  private formatRapCode(today: string, sequenceNumber: number): string {
    const compactDate = `${today.slice(2, 4)}${today.slice(5, 7)}${today.slice(8, 10)}`;
    return `RAP${compactDate}-${String(sequenceNumber).padStart(3, "0")}`;
  }

  private daysDiff(fromDate: string, toDate: string | null): number | null {
    return diffIsoChileanBusinessDays(fromDate, toDate);
  }

  private localTodayIso(): string {
    const now = new Date();
    const year = String(now.getFullYear());
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  private localNowTimestamp(): string {
    const now = new Date();
    const year = String(now.getFullYear());
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");
    const hours = String(now.getHours()).padStart(2, "0");
    const minutes = String(now.getMinutes()).padStart(2, "0");
    return `${year}-${month}-${day} ${hours}:${minutes}`;
  }

  private pushChunkedIn(
    prefixSql: string,
    values: readonly string[],
    outClauses: string[],
    outParams: string[],
    suffixSql = "",
  ): void {
    const chunkSize = 400;
    for (let idx = 0; idx < values.length; idx += chunkSize) {
      const slice = values.slice(idx, idx + chunkSize);
      const placeholders = slice.map(() => "?").join(", ");
      outClauses.push(`${prefixSql} IN (${placeholders})${suffixSql}`);
      outParams.push(...slice);
    }
  }

  private hasTableColumn(handle: DatabaseSync, table: string, column: string): boolean {
    const info = handle.prepare(`PRAGMA table_info(${quoteIdentifier(table)})`).all() as {
      name?: unknown;
    }[];
    return info.some((col) => String(col.name ?? "").toLowerCase() === column.toLowerCase());
  }

  private insertHelpdeskContactRow(
    handle: DatabaseSync,
    row: {
      readonly name: string;
      readonly department: string | null;
      readonly email: string | null;
      readonly phone: string | null;
      readonly notes: string | null;
    },
  ): string {
    const hasUuid = this.hasTableColumn(handle, "contactos_asistencia", "uuid");
    const columns = [
      ...(hasUuid ? ["uuid"] : []),
      "nombre",
      "direccion",
      "correo",
      "telefono",
      "notas",
      "activo",
    ];
    const values = [
      ...(hasUuid ? [crypto.randomUUID()] : []),
      row.name,
      row.department,
      row.email,
      row.phone,
      row.notes,
      1,
    ];
    const result = handle
      .prepare(
        `INSERT INTO contactos_asistencia(${columns.join(",")})
         VALUES(${columns.map(() => "?").join(",")})`,
      )
      .run(...values);
    return String(result.lastInsertRowid);
  }

  // Mantiene índice en memoria normalizado sin tildes e invalidado por tamaño, mtime y número de inodo.
  private getDataSearchCacheEntry(dataFile: string): DataSearchCacheEntry {
    const resolvedFile = path.resolve(dataFile);
    const stat = fs.statSync(resolvedFile);
    const stamp = `${stat.size}:${Math.trunc(stat.mtimeMs)}:${stat.ino}`;
    if (this.dataSearchCache?.dataFile === resolvedFile && this.dataSearchCache.stamp === stamp) {
      return this.dataSearchCache;
    }
    const entry: DataSearchCacheEntry = { dataFile: resolvedFile, stamp };
    this.dataSearchCache = entry;
    return entry;
  }

  private getRequestSearchRows(
    handle: DatabaseSync,
    dataFile: string,
  ): readonly CachedRequestSearchRow[] {
    const entry = this.getDataSearchCacheEntry(dataFile);
    if (entry.requests) return entry.requests;
    const rawRows = handle
      .prepare(
        `SELECT rowid AS _rid, folio_lobby, sujeto_pasivo, sujeto_activo, rut,
                representado, materia, especificacion_materia
         FROM solicitudes_sh`,
      )
      .all() as Record<string, unknown>[];
    const cached: CachedRequestSearchRow[] = rawRows.map((row) => {
      const folioLower = String(row.folio_lobby ?? "").toLowerCase();
      const passiveNorm = normalizedText(String(row.sujeto_pasivo ?? ""));
      const activeNorm = [
        normalizedText(String(row.sujeto_activo ?? "")),
        normalizedText(String(row.representado ?? "")),
        String(row.rut ?? "").toLowerCase(),
      ].join("\0");
      const matterNorm = [
        normalizedText(String(row.materia ?? "")),
        normalizedText(String(row.especificacion_materia ?? "")),
      ].join("\0");
      return {
        rowid: Number(row._rid),
        folioLower,
        passiveNorm,
        activeNorm,
        matterNorm,
        searchBlob: `${folioLower}\0${passiveNorm}\0${activeNorm}\0${matterNorm}`,
      };
    });
    entry.requests = cached;
    return cached;
  }

  private getPublishedSearchRows(
    handle: DatabaseSync,
    dataFile: string,
  ): readonly CachedPublishedSearchRow[] {
    const entry = this.getDataSearchCacheEntry(dataFile);
    if (entry.published) return entry.published;
    const rawRows = handle
      .prepare(
        `SELECT rowid AS _rid, id_lobby, folio_lobby, sujeto_pasivo, sujeto_activo, rut,
                representado, materia, especificacion_materia
         FROM publicadas_ph`,
      )
      .all() as Record<string, unknown>[];
    const cached: CachedPublishedSearchRow[] = rawRows.map((row) => {
      const folioLower = String(row.folio_lobby ?? "").toLowerCase();
      const lobbyIdLower =
        row.id_lobby === null || row.id_lobby === undefined
          ? ""
          : String(row.id_lobby).toLowerCase();
      const passiveNorm = normalizedText(String(row.sujeto_pasivo ?? ""));
      const activeNorm = [
        normalizedText(String(row.sujeto_activo ?? "")),
        normalizedText(String(row.representado ?? "")),
        String(row.rut ?? "").toLowerCase(),
      ].join("\0");
      const matterDetailNorm = normalizedText(String(row.especificacion_materia ?? ""));
      const matterNorm = `${normalizedText(String(row.materia ?? ""))}\0${matterDetailNorm}`;
      return {
        rowid: Number(row._rid),
        folioLower,
        lobbyIdLower,
        passiveNorm,
        activeNorm,
        matterDetailNorm,
        searchBlob: `${folioLower}\0${lobbyIdLower}\0${passiveNorm}\0${activeNorm}\0${matterNorm}`,
      };
    });
    entry.published = cached;
    return cached;
  }

  private matchRequestTextRowids(
    handle: DatabaseSync,
    dataFile: string,
    query: Pick<
      SolicitudListQueryRecord,
      "folio" | "sujetoPasivo" | "sujetoActivo" | "materia" | "search"
    >,
  ): number[] | null {
    const folioNeedle = query.folio.trim().toLowerCase();
    const passiveNeedle = query.sujetoPasivo.trim()
      ? normalizedText(query.sujetoPasivo.trim())
      : "";
    const activeNeedle = query.sujetoActivo.trim() ? normalizedText(query.sujetoActivo.trim()) : "";
    const matterNeedle = query.materia.trim() ? normalizedText(query.materia.trim()) : "";
    const searchNeedle = query.search?.trim() ? normalizedText(query.search.trim()) : "";

    if (!folioNeedle && !passiveNeedle && !activeNeedle && !matterNeedle && !searchNeedle) {
      return null;
    }

    const rows = this.getRequestSearchRows(handle, dataFile);
    const matched: number[] = [];
    for (const row of rows) {
      if (folioNeedle && !row.folioLower.includes(folioNeedle)) continue;
      if (passiveNeedle && !row.passiveNorm.includes(passiveNeedle)) continue;
      if (activeNeedle && !row.activeNorm.includes(activeNeedle)) continue;
      if (matterNeedle && !row.matterNorm.includes(matterNeedle)) continue;
      if (searchNeedle && !row.searchBlob.includes(searchNeedle)) continue;
      matched.push(row.rowid);
    }
    return matched.length === rows.length ? null : matched;
  }

  private matchPublishedTextRowids(
    handle: DatabaseSync,
    dataFile: string,
    query: Pick<
      SolicitudListQueryRecord,
      "folio" | "sujetoPasivo" | "sujetoActivo" | "materia" | "search"
    >,
  ): number[] | null {
    const folioNeedle = query.folio.trim().toLowerCase();
    const passiveNeedle = query.sujetoPasivo.trim()
      ? normalizedText(query.sujetoPasivo.trim())
      : "";
    const activeNeedle = query.sujetoActivo.trim() ? normalizedText(query.sujetoActivo.trim()) : "";
    const matterTokens = normalizedText(query.materia.trim()).split(/\s+/).filter(Boolean);
    const searchNeedle = query.search?.trim() ? normalizedText(query.search.trim()) : "";

    if (
      !folioNeedle &&
      !passiveNeedle &&
      !activeNeedle &&
      matterTokens.length === 0 &&
      !searchNeedle
    ) {
      return null;
    }

    const rows = this.getPublishedSearchRows(handle, dataFile);
    const matched: number[] = [];
    for (const row of rows) {
      if (
        folioNeedle &&
        !row.folioLower.includes(folioNeedle) &&
        !row.lobbyIdLower.includes(folioNeedle)
      ) {
        continue;
      }
      if (passiveNeedle && !row.passiveNorm.includes(passiveNeedle)) continue;
      if (activeNeedle && !row.activeNorm.includes(activeNeedle)) continue;
      if (
        matterTokens.length > 0 &&
        !matterTokens.every((token) => row.matterDetailNorm.includes(token))
      ) {
        continue;
      }
      if (searchNeedle && !row.searchBlob.includes(searchNeedle)) continue;
      matched.push(row.rowid);
    }
    return matched.length === rows.length ? null : matched;
  }

  private buildRequestComplianceClause(
    rawCompliance: string | undefined,
    cutoffIso: string,
    pendingPubMode: boolean,
  ): { readonly sql: string; readonly parameters: readonly string[] } | null {
    if (!rawCompliance?.trim()) return null;
    const comp = rawCompliance.trim().toLowerCase();
    const isOutOfTimeFilter = comp.includes("fuera") || comp === "fdp" || comp === "rfp";
    const isInTimeFilter = comp.includes("plazo") || comp === "ddp" || comp === "rdp";
    if (!isOutOfTimeFilter && !isInTimeFilter) return null;

    const baseOverdueClause = `(
      upper(COALESCE(estado_cumplimiento_sh, '')) IN ('FDP', 'RFP', 'FUERA_PLAZO', 'PENDIENTE_VENCIDA', 'PENDIENTE_FUERA_PLAZO')
      OR lower(COALESCE(estado_cumplimiento_sh, '')) LIKE '%fuera%'
      OR lower(COALESCE(estado_cumplimiento_sh, '')) LIKE '%vencid%'
      OR (
        lower(COALESCE(estado, '')) = 'ingresada'
        AND fecha_limite_sh IS NOT NULL
        AND length(trim(fecha_limite_sh)) >= 10
        AND substr(trim(fecha_limite_sh), 1, 10) < ?
      )
    )`;

    if (pendingPubMode) {
      const overduePubClause = `(${baseOverdueClause} OR (
        fecha_limite_publicacion IS NOT NULL
        AND length(trim(fecha_limite_publicacion)) >= 10
        AND substr(trim(fecha_limite_publicacion), 1, 10) < ?
      ))`;
      return {
        sql: isOutOfTimeFilter ? overduePubClause : `NOT ${overduePubClause}`,
        parameters: [cutoffIso, cutoffIso],
      };
    }

    return {
      sql: isOutOfTimeFilter ? baseOverdueClause : `NOT ${baseOverdueClause}`,
      parameters: [cutoffIso],
    };
  }

  private buildRequestFilterParts(
    handle: DatabaseSync,
    dataFile: string,
    query: SolicitudTabCountsQueryRecord &
      Pick<
        SolicitudListQueryRecord,
        "pendingPublication" | "pendingPublicationDateMode" | "boardStage"
      >,
    targetRut: string | null,
    options: {
      readonly includeStatusAndStage: boolean;
      readonly complianceClause: {
        readonly sql: string;
        readonly parameters: readonly string[];
      } | null;
    },
  ): {
    readonly where: string;
    readonly parameters: string[];
    readonly whereWithoutDate: string;
    readonly parametersWithoutDate: string[];
    readonly effectiveDateExpr: string;
    readonly pendingPubSql: string;
    readonly emptyMatch: boolean;
  } {
    const clauses: string[] = [];
    const parameters: string[] = [];
    const pendingPubSql = `(
      lower(estado) = 'aceptada'
      AND fecha_agendada IS NOT NULL AND trim(fecha_agendada) NOT IN ('', '-')
      AND (folio_lobby IS NULL OR trim(folio_lobby) = '' OR folio_lobby NOT IN (
        SELECT folio_lobby FROM publicadas_ph WHERE folio_lobby IS NOT NULL AND trim(folio_lobby) <> ''
      ))
    )`;

    const matchedRowids = this.matchRequestTextRowids(handle, dataFile, query);
    if (matchedRowids !== null) {
      if (matchedRowids.length === 0) {
        return {
          where: "",
          parameters: [],
          whereWithoutDate: "",
          parametersWithoutDate: [],
          effectiveDateExpr: "substr(fecha_ingreso, 1, 10)",
          pendingPubSql,
          emptyMatch: true,
        };
      }
      clauses.push("rowid IN (SELECT value FROM json_each(?))");
      parameters.push(JSON.stringify(matchedRowids));
    }

    if (targetRut) {
      clauses.push(`(
        sujeto_pasivo_id IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_sph WHERE rut = ?)
        OR lower(sujeto_pasivo) IN (SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE rut = ?)
      )`);
      parameters.push(targetRut, targetRut);
    }
    if (query.position?.trim()) {
      const cleanPos = normalizedText(this.cleanPositionLabel(query.position));
      const needle = `%${cleanPos}%`;
      clauses.push(
        `(${normalizedSql("COALESCE(cargo_limpio, '')")} LIKE ? OR ${normalizedSql("COALESCE(cargo, '')")} LIKE ?)`,
      );
      parameters.push(needle, needle);
    }
    this.appendDirectionFilterClause(
      handle,
      "solicitudes_sh",
      query.direction,
      clauses,
      parameters,
    );
    if (options.complianceClause) {
      clauses.push(options.complianceClause.sql);
      parameters.push(...options.complianceClause.parameters);
    }

    if (options.includeStatusAndStage) {
      const normalizedStatuses = (query.statuses ?? [])
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
      if (query.boardStage === "scheduled_future") {
        const todayIso = this.localTodayIso();
        clauses.push(`lower(estado) = 'aceptada'
          AND fecha_agendada IS NOT NULL
          AND trim(fecha_agendada) NOT IN ('', '-')
          AND substr(trim(fecha_agendada), 1, 10) >= ?`);
        parameters.push(todayIso);
      } else if (query.boardStage === "pending_publication_past") {
        const todayIso = this.localTodayIso();
        clauses.push(`lower(estado) = 'aceptada'
          AND fecha_agendada IS NOT NULL AND trim(fecha_agendada) NOT IN ('', '-')
          AND substr(trim(fecha_agendada), 1, 10) < ?
          AND (folio_lobby IS NULL OR trim(folio_lobby) = '' OR folio_lobby NOT IN (
            SELECT folio_lobby FROM publicadas_ph WHERE folio_lobby IS NOT NULL AND trim(folio_lobby) <> ''
          ))`);
        parameters.push(todayIso);
      } else if (normalizedStatuses.length > 0) {
        const placeholders = normalizedStatuses.map(() => "lower(?)").join(", ");
        const statusBranches = [`lower(estado) IN (${placeholders})`];
        parameters.push(...normalizedStatuses);
        if (query.pendingPublication) {
          statusBranches.push(pendingPubSql);
        }
        clauses.push(`(${statusBranches.join(" OR ")})`);
      } else if (query.pendingPublication) {
        clauses.push(pendingPubSql);
      }

      if (normalizedStatuses.length === 0 && query.status.trim()) {
        clauses.push("lower(estado) = lower(?)");
        parameters.push(query.status.trim());
      }
    }

    if (query.validity === "current") {
      clauses.push("sujeto_pasivo_id IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes)");
    } else if (query.validity === "expired") {
      clauses.push(
        "(sujeto_pasivo_id IS NULL OR sujeto_pasivo_id NOT IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes))",
      );
    }

    const whereWithoutDate = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const parametersWithoutDate = [...parameters];

    let effectiveDateExpr: string;
    if (query.pendingPublicationDateMode === "by_status_deadline") {
      handle.function(
        "lc_pub_deadline_from_scheduled",
        { deterministic: true },
        (rawScheduled: unknown): string | null => {
          if (typeof rawScheduled !== "string") return null;
          const iso = rawScheduled.trim().slice(0, 10);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
          const year = Number.parseInt(iso.slice(0, 4), 10);
          const monthIndex = Number.parseInt(iso.slice(5, 7), 10) - 1;
          const deadline = getLastChileanBusinessDayOfMonth(year, monthIndex);
          return `${deadline.getUTCFullYear()}-${String(deadline.getUTCMonth() + 1).padStart(2, "0")}-${String(deadline.getUTCDate()).padStart(2, "0")}`;
        },
      );
      const cleanIso = (column: string): string =>
        `(CASE WHEN ${column} IS NOT NULL AND length(trim(${column})) >= 10 AND substr(trim(${column}), 1, 10) GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' THEN substr(trim(${column}), 1, 10) ELSE NULL END)`;
      // Regla de Reportes por estado: Ingresada -> DDL; Aceptada/Pendiente -> lím. pub.; Suspendida -> último día hábil mes agendado; resto -> ingreso.
      effectiveDateExpr = `(CASE
        WHEN lower(COALESCE(estado, '')) = 'ingresada' THEN ${cleanIso("fecha_limite_sh")}
        WHEN lower(COALESCE(estado, '')) = 'aceptada' OR ${pendingPubSql} THEN ${cleanIso("fecha_limite_publicacion")}
        WHEN lower(COALESCE(estado, '')) = 'suspendida' THEN COALESCE(${cleanIso("fecha_limite_publicacion")}, lc_pub_deadline_from_scheduled(fecha_agendada))
        ELSE ${cleanIso("fecha_ingreso")}
      END)`;
    } else if (query.pendingPublicationDateMode === "scheduled") {
      effectiveDateExpr = `CASE WHEN ${pendingPubSql} THEN substr(trim(fecha_agendada), 1, 10) ELSE substr(fecha_ingreso, 1, 10) END`;
    } else {
      effectiveDateExpr = "substr(fecha_ingreso, 1, 10)";
    }

    if (query.dateFrom || query.dateTo) {
      if (query.pendingPublicationDateMode === "by_status_deadline") {
        clauses.push(`(${effectiveDateExpr}) IS NOT NULL`);
      }
      if (query.dateFrom) {
        clauses.push(`${effectiveDateExpr} >= ?`);
        parameters.push(query.dateFrom);
      }
      if (query.dateTo) {
        clauses.push(`${effectiveDateExpr} <= ?`);
        parameters.push(query.dateTo);
      }
    }

    return {
      where: clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "",
      parameters,
      whereWithoutDate,
      parametersWithoutDate,
      effectiveDateExpr,
      pendingPubSql,
      emptyMatch: false,
    };
  }

  private appendDirectionFilterClause(
    handle: DatabaseSync,
    table:
      "solicitudes_sh" | "publicadas_ph" | "viajes_vh" | "donativos_dh" | "sujetos_pasivos_sph",
    rawDirection: string | undefined,
    clauses: string[],
    parameters: string[],
  ): void {
    const trimmed = rawDirection?.trim() ?? "";
    if (!trimmed) return;
    const targetKey = resolveDirectionKeyFilter(trimmed);
    if (!targetKey) return;

    if (table === "solicitudes_sh") {
      const rows = handle
        .prepare(
          "SELECT DISTINCT cargo_limpio, cargo, codigo_licitacion FROM solicitudes_sh WHERE cargo_limpio IS NOT NULL OR cargo IS NOT NULL OR codigo_licitacion IS NOT NULL",
        )
        .all() as { cargo_limpio?: unknown; cargo?: unknown; codigo_licitacion?: unknown }[];
      const matchedClean = new Set<string>();
      const matchedRawFallback = new Set<string>();
      for (const row of rows) {
        const cleanVal = nullableText(row.cargo_limpio);
        const rawVal = nullableText(row.cargo);
        const procCode = nullableText(row.codigo_licitacion);
        const classified = classifyPositionDirection(cleanVal ?? rawVal, procCode);
        if (classified?.key !== targetKey) continue;
        if (cleanVal) matchedClean.add(cleanVal);
        else if (rawVal) matchedRawFallback.add(rawVal);
      }
      const subClauses: string[] = [];
      if (matchedClean.size > 0) {
        this.pushChunkedIn("cargo_limpio", [...matchedClean], subClauses, parameters);
      }
      if (matchedRawFallback.size > 0) {
        this.pushChunkedIn(
          "(cargo_limpio IS NULL AND cargo",
          [...matchedRawFallback],
          subClauses,
          parameters,
          ")",
        );
      }
      clauses.push(subClauses.length > 0 ? `(${subClauses.join(" OR ")})` : "1 = 0");
      return;
    }

    const rows = handle
      .prepare(`SELECT DISTINCT cargo FROM ${table} WHERE cargo IS NOT NULL`)
      .all() as { cargo?: unknown }[];
    const matched = new Set<string>();
    for (const row of rows) {
      const rawVal = nullableText(row.cargo);
      if (!rawVal) continue;
      if (classifyPositionDirection(rawVal)?.key === targetKey) {
        matched.add(rawVal);
      }
    }
    if (matched.size === 0) {
      clauses.push("1 = 0");
      return;
    }
    const subClauses: string[] = [];
    this.pushChunkedIn("cargo", [...matched], subClauses, parameters);
    clauses.push(
      subClauses.length === 1 ? (subClauses[0] ?? "1 = 0") : `(${subClauses.join(" OR ")})`,
    );
  }
}
