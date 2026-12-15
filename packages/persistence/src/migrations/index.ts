import type { DatabaseName } from "../types.js";
import { app001Initial } from "./app/001-initial.js";
import { data001Initial } from "./data/001-initial.js";
import { local001Initial } from "./local/001-initial.js";
import { local002PublicationMetadata } from "./local/002-publication-metadata.js";
import { local003ScopedAlerts } from "./local/003-scoped-alerts.js";
import type { ImmutableMigration } from "./types.js";
import { users001Initial } from "./users/001-initial.js";

const migrations: Readonly<Record<DatabaseName, readonly ImmutableMigration[]>> = Object.freeze({
  data: Object.freeze([data001Initial]),
  users: Object.freeze([users001Initial]),
  app: Object.freeze([app001Initial]),
  local: Object.freeze([local001Initial, local002PublicationMetadata, local003ScopedAlerts]),
});

/**
 * Devuelve la lista ordenada de migraciones inmutables asociadas a una base de la generación.
 *
 * @param database - Nombre lógico de la base (`data`, `users`, `app` o `local`).
 * @returns Arreglo congelado de migraciones versionadas aplicables en orden secuencial.
 */
export function migrationsFor(database: DatabaseName): readonly ImmutableMigration[] {
  return migrations[database];
}
