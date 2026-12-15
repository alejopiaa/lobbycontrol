import type { ImmutableMigration } from "../types.js";

/** Migración v3 de `local` para aislar el estado reversible de alertas por cuenta y perfil activo. */
export const local003ScopedAlerts: ImmutableMigration = Object.freeze({
  version: 3,
  name: "003-scoped-alerts",
  sql: `
    CREATE TABLE alertas_gestionadas_v3 (
      alcance_usuario TEXT NOT NULL,
      tipo TEXT NOT NULL CHECK(tipo IN ('solicitud', 'publicacion', 'agenda')),
      solicitud_id TEXT NOT NULL,
      estado TEXT NOT NULL CHECK(estado IN ('leida', 'pospuesta')),
      severidad_al_gestionar TEXT CHECK(severidad_al_gestionar IS NULL OR severidad_al_gestionar IN ('danger', 'warning', 'info')),
      pospuesta_hasta TEXT,
      fecha_actualizacion TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (alcance_usuario, tipo, solicitud_id)
    );

    DROP TABLE IF EXISTS alertas_gestionadas;

    ALTER TABLE alertas_gestionadas_v3 RENAME TO alertas_gestionadas;

    CREATE INDEX idx_alertas_gestionadas_alcance
      ON alertas_gestionadas(alcance_usuario, estado);
  `,
});
