import type { DatabaseName } from "../types.js";
import { app001Initial } from "./app/001-initial.js";
import { data001Initial } from "./data/001-initial.js";
import { local001Initial } from "./local/001-initial.js";
import { local002PublicationMetadata } from "./local/002-publication-metadata.js";
import type { ImmutableMigration } from "./types.js";
import { users001Initial } from "./users/001-initial.js";

const migrations: Readonly<Record<DatabaseName, readonly ImmutableMigration[]>> = Object.freeze({
  data: Object.freeze([data001Initial]),
  users: Object.freeze([users001Initial]),
  app: Object.freeze([app001Initial]),
  local: Object.freeze([local001Initial, local002PublicationMetadata]),
});

export function migrationsFor(database: DatabaseName): readonly ImmutableMigration[] {
  return migrations[database];
}
