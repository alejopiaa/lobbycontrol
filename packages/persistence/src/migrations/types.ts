export interface ImmutableMigration {
  readonly version: number;
  readonly name: string;
  readonly sql: string;
}

export const architectureMetadata = `
  CREATE TABLE IF NOT EXISTS _architecture_metadata (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  ) WITHOUT ROWID;
`;
