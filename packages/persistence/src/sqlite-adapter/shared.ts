import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { diffIsoChileanBusinessDays } from "@lobbycontrol/contracts";
import {
  DEFAULT_PERSISTENCE_LIMITS,
  PersistenceError,
  type DatabaseHealth,
  type DatabaseName,
  type PersistenceLimits,
} from "../types.js";

const MAX_READ_ONLY_POOL_SIZE = 16;
const SHA256_CHUNK_BYTES = 256 * 1024;
export const LOG_TAIL_MAX_BYTES = 512 * 1024;

interface CachedReadOnlyHandle {
  readonly key: string;
  readonly handle: DatabaseSync;
  readonly mtimeMs: number;
  readonly size: number;
}

/** Administrador de conexiones SQLite (con pool `readOnly` opcional invalidado por `mtime`/`size`) y hash SHA-256 en streaming. */
export class SqliteConnectionManager {
  private readonly enableReadOnlyPool: boolean;
  private readonly readOnlyHandles = new Map<string, CachedReadOnlyHandle>();
  private readonly pooledInstances = new WeakSet<DatabaseSync>();

  public constructor(
    public readonly limits: PersistenceLimits = DEFAULT_PERSISTENCE_LIMITS,
    options?: { readonly enableReadOnlyPool?: boolean | undefined },
  ) {
    this.enableReadOnlyPool = Boolean(options?.enableReadOnlyPool);
  }

  /** Cierra todas las conexiones `readOnly` en caché o solo aquellas cuya ruta coincida con `pathPrefix`. */
  public closeReadOnlyHandles(pathPrefix?: string): void {
    const normalizedPrefix = pathPrefix ? path.resolve(pathPrefix) : null;
    for (const [key, entry] of [...this.readOnlyHandles.entries()]) {
      if (normalizedPrefix) {
        const matches =
          key === normalizedPrefix ||
          key.startsWith(`${normalizedPrefix}${path.sep}`) ||
          key.startsWith(`${normalizedPrefix}/`);
        if (!matches) continue;
      }
      this.readOnlyHandles.delete(key);
      this.pooledInstances.delete(entry.handle);
      try {
        entry.handle.close();
      } catch {
        // Ignora errores de cierre cuando el descriptor ya fue liberado.
      }
    }
  }

  public openReadOnly(file: string): DatabaseSync {
    if (!this.enableReadOnlyPool) {
      return new DatabaseSync(file, { readOnly: true });
    }
    const key = path.resolve(file);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(file);
    } catch {
      this.closeReadOnlyHandles(key);
      return new DatabaseSync(file, { readOnly: true });
    }
    const existing = this.readOnlyHandles.get(key);
    if (existing) {
      if (existing.mtimeMs === stat.mtimeMs && existing.size === stat.size) {
        // Refresca orden LRU al consultar el descriptor vigente.
        this.readOnlyHandles.delete(key);
        this.readOnlyHandles.set(key, existing);
        return existing.handle;
      }
      this.closeReadOnlyHandles(key);
    }
    if (this.readOnlyHandles.size >= MAX_READ_ONLY_POOL_SIZE) {
      const oldestKey = this.readOnlyHandles.keys().next().value;
      if (oldestKey !== undefined) {
        this.closeReadOnlyHandles(oldestKey);
      }
    }
    const handle = new DatabaseSync(file, { readOnly: true });
    this.pooledInstances.add(handle);
    this.readOnlyHandles.set(key, {
      key,
      handle,
      mtimeMs: stat.mtimeMs,
      size: stat.size,
    });
    return handle;
  }

  public releaseReadOnly(handle: DatabaseSync | null | undefined): void {
    if (!handle || this.pooledInstances.has(handle)) return;
    try {
      handle.close();
    } catch {
      // Ignora cierres duplicados durante limpieza.
    }
  }

  public openReadWrite(file: string): DatabaseSync {
    this.closeReadOnlyHandles(file);
    return new DatabaseSync(file);
  }

  public sha256(file: string): string {
    const hash = crypto.createHash("sha256");
    const chunk = Buffer.allocUnsafe(SHA256_CHUNK_BYTES);
    const fd = fs.openSync(file, "r");
    try {
      while (true) {
        const bytesRead = fs.readSync(fd, chunk, 0, chunk.length, null);
        if (bytesRead === 0) break;
        hash.update(bytesRead === chunk.length ? chunk : chunk.subarray(0, bytesRead));
      }
      return hash.digest("hex");
    } finally {
      fs.closeSync(fd);
    }
  }
}

export function quoteIdentifier(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

export function quoteSqlString(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

export function serializableValue(value: unknown): unknown {
  if (typeof value === "bigint") return { bigint: value.toString() };
  if (Buffer.isBuffer(value)) return { bytes: value.toString("base64") };
  return value;
}

export function assertWithinDeadline(startedAt: number, limits: PersistenceLimits): void {
  if (Date.now() - startedAt > limits.maxDurationMs) {
    throw new PersistenceError("PERSISTENCE_TIMEOUT", "La operación excedió su duración máxima.");
  }
}

export function assertFileLimit(file: string, limits: PersistenceLimits): number {
  const bytes = fs.statSync(file).size;
  if (bytes > limits.maxDatabaseBytes) {
    throw new PersistenceError("DATABASE_TOO_LARGE", "La base excede el tamaño máximo permitido.");
  }
  return bytes;
}

export function scalarNumber(handle: DatabaseSync, sql: string): number {
  const row = handle.prepare(sql).get();
  return Number(Object.values(row ?? {})[0]);
}

export function normalizedText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function normalizedSql(column: string): string {
  return `REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(LOWER(${column}), 'Á', 'a'), 'á', 'a'), 'É', 'e'), 'é', 'e'), 'Í', 'i'), 'í', 'i'), 'Ó', 'o'), 'ó', 'o'), 'Ú', 'u'), 'ú', 'u'), 'Ü', 'u'), 'ü', 'u'), 'Ñ', 'n'), 'ñ', 'n')`;
}

export function nullableText(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

export function nullableBoundedText(value: unknown, maxLength: number): string | null {
  const text = nullableText(value);
  return text === null ? null : text.slice(0, maxLength);
}

export function finiteNonNegative(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function nullableInteger(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export function normalizeOptionalDate(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  if (!trimmed || trimmed === "-" || trimmed === "---" || trimmed.toLowerCase() === "null") {
    return null;
  }
  return trimmed;
}

// Calcula digest determinista sobre DDL y filas ordenadas para verificar integridad lógica independiente del archivo físico.
export function logicalDigest(
  handle: DatabaseSync,
  startedAt: number,
  limits: PersistenceLimits,
): string {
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

export function inspectOpenDatabase(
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

export function daysDiff(fromDate: string, toDate: string | null): number | null {
  return diffIsoChileanBusinessDays(fromDate, toDate);
}

export function localTodayIso(): string {
  const now = new Date();
  const year = String(now.getFullYear());
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function localNowTimestamp(): string {
  const now = new Date();
  const year = String(now.getFullYear());
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  const hours = String(now.getHours()).padStart(2, "0");
  const minutes = String(now.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day} ${hours}:${minutes}`;
}

export function pushChunkedIn(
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

export function hasTableColumn(handle: DatabaseSync, table: string, column: string): boolean {
  const info = handle.prepare(`PRAGMA table_info(${quoteIdentifier(table)})`).all() as {
    name?: unknown;
  }[];
  return info.some((col) => String(col.name ?? "").toLowerCase() === column.toLowerCase());
}

export function deterministicUuidV4(seed: string): string {
  const bytes = crypto.createHash("sha256").update(seed).digest().subarray(0, 16);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function cleanPositionLabel(rawPosition: string | null): string {
  const trimmed = (rawPosition ?? "").trim();
  if (!trimmed) return "";
  const parts = trimmed.split(" - ");
  if (parts.length > 1) {
    return parts.slice(0, -1).join(" - ").trim();
  }
  return trimmed;
}

export function cleanCatalogPosition(
  rawPos: string | null,
  personName: string,
  stripTrailingPerson: boolean,
): string {
  const trimmed = (rawPos ?? "").trim();
  if (!trimmed) return "";
  if (stripTrailingPerson) {
    return cleanPositionLabel(trimmed);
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
