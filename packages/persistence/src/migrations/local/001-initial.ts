import { architectureMetadata, type ImmutableMigration } from "../types.js";

/** Migración inicial de la base `local` (eventos de recuperación, estado de alertas y configuración del equipo). */
export const local001Initial: ImmutableMigration = Object.freeze({
  version: 1,
  name: "001-initial-local",
  sql: `${architectureMetadata}
    CREATE TABLE IF NOT EXISTS _architecture_recovery_events (
      id TEXT PRIMARY KEY,
      generation_id TEXT NOT NULL,
      state TEXT NOT NULL,
      created_at TEXT NOT NULL
    ) WITHOUT ROWID;

    CREATE TABLE IF NOT EXISTS alertas_gestionadas (
      tipo TEXT NOT NULL,
      solicitud_id TEXT NOT NULL,
      estado TEXT NOT NULL,
      fecha_actualizacion TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (tipo, solicitud_id)
    );

    CREATE TABLE IF NOT EXISTS configuracion_local (
      clave TEXT PRIMARY KEY,
      valor TEXT NOT NULL
    );
  `,
});
