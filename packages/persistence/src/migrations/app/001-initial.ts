import { architectureMetadata, type ImmutableMigration } from "../types.js";

/** Migración inicial inmutable de la base `app` (ETags, categorías, bitácora, contactos, auditoría, catálogo de direcciones y configuración). */
export const app001Initial: ImmutableMigration = Object.freeze({
  version: 1,
  name: "001-initial-app",
  sql: `${architectureMetadata}
    CREATE TABLE IF NOT EXISTS _entity_etags (
      collection TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      etag TEXT NOT NULL,
      operation_id TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (collection, entity_id)
    );
    CREATE TABLE IF NOT EXISTS asistencia_categorias (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
      descripcion TEXT,
      activo INTEGER NOT NULL DEFAULT 1,
      orden INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT (datetime('now', 'localtime')),
      updated_at DATETIME DEFAULT (datetime('now', 'localtime'))
    );
    CREATE TABLE IF NOT EXISTS auditoria_semanal (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fecha TEXT NOT NULL,
      total INTEGER NOT NULL,
      ingresada INTEGER NOT NULL,
      aceptada INTEGER NOT NULL,
      rechazada INTEGER NOT NULL,
      suspendida INTEGER NOT NULL,
      cancelada INTEGER NOT NULL,
      encomendada INTEGER NOT NULL,
      publicada INTEGER NOT NULL,
      usuario TEXT,
      estado TEXT DEFAULT 'Cerrado'
    );
    CREATE TABLE IF NOT EXISTS contactos_asistencia (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      uuid TEXT UNIQUE,
      nombre TEXT NOT NULL,
      direccion TEXT,
      correo TEXT,
      telefono TEXT,
      notas TEXT,
      activo INTEGER NOT NULL DEFAULT 1,
      created_at DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
      updated_at DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
    );
    CREATE TABLE IF NOT EXISTS bitacora_asistencias (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      uuid TEXT UNIQUE NOT NULL,
      ticket_codigo TEXT UNIQUE NOT NULL,
      contacto_id INTEGER,
      contacto_uuid TEXT,
      fecha_hora DATETIME DEFAULT (datetime('now', 'localtime')),
      canal TEXT NOT NULL DEFAULT 'telefono',
      solicitante_nombre TEXT NOT NULL,
      solicitante_direccion TEXT,
      solicitante_correo TEXT,
      solicitante_telefono TEXT,
      categoria TEXT NOT NULL,
      folio_lobby TEXT,
      motivo_consulta TEXT NOT NULL,
      solucion_orientacion TEXT,
      estado TEXT NOT NULL DEFAULT 'resuelta',
      representado TEXT,
      representado_id_lobby INTEGER,
      creado_por TEXT,
      updated_by TEXT,
      created_at DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
      updated_at DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
      FOREIGN KEY (contacto_id) REFERENCES contactos_asistencia(id) ON DELETE SET NULL
    );
    CREATE TABLE IF NOT EXISTS configuracion (
      clave TEXT UNIQUE,
      valor TEXT
    );
    CREATE TABLE IF NOT EXISTS direcciones_municipales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      acronimo TEXT NOT NULL UNIQUE COLLATE NOCASE,
      nombre TEXT NOT NULL,
      orden INTEGER DEFAULT 0,
      activo INTEGER NOT NULL DEFAULT 1,
      created_at DATETIME DEFAULT (datetime('now', 'localtime')),
      updated_at DATETIME DEFAULT (datetime('now', 'localtime'))
    );
    CREATE TABLE IF NOT EXISTS historial_sincronizaciones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      usuario TEXT,
      estado TEXT,
      detalles TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_asistencia_categorias_orden ON asistencia_categorias(orden);
    CREATE INDEX IF NOT EXISTS idx_bitacora_canal ON bitacora_asistencias(canal);
    CREATE INDEX IF NOT EXISTS idx_bitacora_contacto ON bitacora_asistencias(contacto_id);
    CREATE INDEX IF NOT EXISTS idx_bitacora_contacto_uuid ON bitacora_asistencias(contacto_uuid);
    CREATE INDEX IF NOT EXISTS idx_bitacora_estado ON bitacora_asistencias(estado);
    CREATE INDEX IF NOT EXISTS idx_bitacora_fecha ON bitacora_asistencias(fecha_hora);
    CREATE INDEX IF NOT EXISTS idx_bitacora_ticket ON bitacora_asistencias(ticket_codigo);
    CREATE INDEX IF NOT EXISTS idx_bitacora_updated ON bitacora_asistencias(updated_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_bitacora_uuid ON bitacora_asistencias(uuid);
    CREATE INDEX IF NOT EXISTS idx_contactos_activo ON contactos_asistencia(activo);
    CREATE INDEX IF NOT EXISTS idx_contactos_nombre ON contactos_asistencia(nombre COLLATE NOCASE);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_contactos_uuid ON contactos_asistencia(uuid);
  `,
});
