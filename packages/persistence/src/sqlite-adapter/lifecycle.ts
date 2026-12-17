import fs from "node:fs";
import path from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { migrationsFor } from "../migrations/index.js";
import {
  PersistenceError,
  type BackupReceipt,
  type DatabaseHealth,
  type DatabaseName,
  type SynchronizationHistoryRecord,
  type SynchronizationStateRecord,
} from "../types.js";
import {
  assertFileLimit,
  assertWithinDeadline,
  inspectOpenDatabase,
  scalarNumber,
  type SqliteConnectionManager,
} from "./shared.js";

export function inspectDatabase(
  conn: SqliteConnectionManager,
  database: DatabaseName,
  file: string,
): DatabaseHealth {
  const startedAt = Date.now();
  assertFileLimit(file, conn.limits);
  // Usa handle efímero para no retener archivos de staging o respaldo en el pool readOnly.
  const handle = new DatabaseSync(file, { readOnly: true });
  try {
    return inspectOpenDatabase(handle, database, file, startedAt, conn.limits);
  } finally {
    handle.close();
  }
}

export function migrateDatabase(
  conn: SqliteConnectionManager,
  database: DatabaseName,
  file: string,
): DatabaseHealth {
  const startedAt = Date.now();
  assertFileLimit(file, conn.limits);
  const handle = conn.openReadWrite(file);
  try {
    const initialHealth = inspectOpenDatabase(handle, database, file, startedAt, conn.limits);
    const available = migrationsFor(database);
    let current = scalarNumber(handle, "PRAGMA user_version");
    let appliedMigrations = false;
    if (current > available.length) {
      throw new PersistenceError(
        "UPDATE_REQUIRED",
        "La base fue creada por una versión posterior.",
      );
    }
    for (const migration of available) {
      if (migration.version <= current) continue;
      if (migration.version !== current + 1) {
        throw new PersistenceError("MIGRATION_GAP", "La secuencia de migraciones no es continua.");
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
      appliedMigrations = true;
      assertWithinDeadline(startedAt, conn.limits);
    }
    return appliedMigrations
      ? inspectOpenDatabase(handle, database, file, startedAt, conn.limits)
      : initialHealth;
  } finally {
    handle.close();
  }
}

/**
 * Clona una base SQLite activa incluyendo páginas confirmadas en WAL sin ejecutar verificaciones lógicas duplicadas.
 *
 * @param conn - Gestor de conexiones y cuotas de persistencia.
 * @param source - Ruta a la base de origen.
 * @param destination - Ruta nueva donde se escribirá el respaldo consistente.
 */
export async function copyDatabaseConsistent(
  conn: SqliteConnectionManager,
  source: string,
  destination: string,
): Promise<void> {
  const startedAt = Date.now();
  if (fs.existsSync(destination)) {
    throw new PersistenceError("BACKUP_EXISTS", "El destino del respaldo ya existe.");
  }
  assertFileLimit(source, conn.limits);
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const handle = new DatabaseSync(source, { readOnly: true });
  try {
    await backup(handle, destination, { rate: 1000 });
  } catch (error) {
    if (fs.existsSync(destination)) fs.rmSync(destination, { force: true });
    throw error;
  } finally {
    handle.close();
  }
  assertWithinDeadline(startedAt, conn.limits);
  assertFileLimit(destination, conn.limits);
}

export async function backupDatabase(
  conn: SqliteConnectionManager,
  database: DatabaseName,
  source: string,
  destination: string,
): Promise<BackupReceipt> {
  const startedAt = Date.now();
  if (fs.existsSync(destination)) {
    throw new PersistenceError("BACKUP_EXISTS", "El destino del respaldo ya existe.");
  }
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  const sourceHealth = inspectDatabase(conn, database, source);
  const handle = new DatabaseSync(source, { readOnly: true });
  try {
    await backup(handle, destination, { rate: 1000 });
  } catch (error) {
    if (fs.existsSync(destination)) fs.rmSync(destination, { force: true });
    throw error;
  } finally {
    handle.close();
  }
  assertWithinDeadline(startedAt, conn.limits);
  const backupHealth = inspectDatabase(conn, database, destination);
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
    backupSha256: conn.sha256(destination),
    bytes: backupHealth.bytes,
  });
}

export function recordSynchronization(
  conn: SqliteConnectionManager,
  file: string,
  record: SynchronizationStateRecord,
  historyId: string,
  direction: "pull" | "push",
): void {
  const handle = conn.openReadWrite(file);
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

export function synchronizationStates(
  conn: SqliteConnectionManager,
  file: string,
): readonly SynchronizationStateRecord[] {
  const handle = conn.openReadOnly(file);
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
    conn.releaseReadOnly(handle);
  }
}

export function synchronizationHistory(
  conn: SqliteConnectionManager,
  file: string,
  limit: number,
  offset: number,
): readonly SynchronizationHistoryRecord[] {
  const handle = conn.openReadOnly(file);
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
    conn.releaseReadOnly(handle);
  }
}
