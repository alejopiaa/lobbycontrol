import type { DatabaseSync } from "node:sqlite";
import { PersistenceError } from "../types.js";

export function ensureEntityEtagsTable(handle: DatabaseSync): void {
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

export function readEntityEtagMap(handle: DatabaseSync): Map<string, string> {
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

export function readEntityEtagMapWithOperation(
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

export function incrementEtag(currentEtag: string): string {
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

export function writeEntityEtag(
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

export function verifyAndAdvanceEntityEtag(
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
      : incrementEtag(currentEtag);
  writeEntityEtag(handle, collection, entityId, nextEtag, operationId);
  return nextEtag;
}
