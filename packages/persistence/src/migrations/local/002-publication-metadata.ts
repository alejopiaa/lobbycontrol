import type { ImmutableMigration } from "../types.js";

/** Migración v2 de `local` para persistir estado vigente e historial de sincronización/publicación (`_publication_state`, `_publication_history`). */
export const local002PublicationMetadata: ImmutableMigration = Object.freeze({
  version: 2,
  name: "002-publication-metadata",
  sql: `
    CREATE TABLE _publication_state (
      kind TEXT PRIMARY KEY CHECK(kind IN ('data', 'users')),
      generation INTEGER NOT NULL CHECK(generation >= 1),
      etag TEXT NOT NULL,
      sha256 TEXT NOT NULL CHECK(length(sha256) = 64),
      operation_id TEXT NOT NULL,
      updated_at TEXT NOT NULL
    ) WITHOUT ROWID;

    CREATE TABLE _publication_history (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL CHECK(kind IN ('data', 'users', 'app')),
      direction TEXT NOT NULL CHECK(direction IN ('pull', 'push', 'mutation')),
      state TEXT NOT NULL CHECK(state IN ('confirmed', 'conflict', 'failed', 'recovered')),
      generation INTEGER,
      etag TEXT,
      sha256 TEXT,
      operation_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    ) WITHOUT ROWID;

    CREATE INDEX _publication_history_created
      ON _publication_history(created_at DESC, id DESC);
  `,
});
