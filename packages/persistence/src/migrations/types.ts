/** Definición inmutable de una migración de esquema SQLite identificada por versión secuencial. */
export interface ImmutableMigration {
  readonly version: number;
  readonly name: string;
  readonly sql: string;
}

/** DDL común para inicializar la tabla de metadatos arquitectónicos `_architecture_metadata` en cada base. */
export const architectureMetadata = `
  CREATE TABLE IF NOT EXISTS _architecture_metadata (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  ) WITHOUT ROWID;
`;
