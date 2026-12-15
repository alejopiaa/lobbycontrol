import { DatabaseSync } from "node:sqlite";

export function ensureSisphTableSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS solicitudes_incorporacion_sisph (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      folio TEXT NOT NULL UNIQUE,
      fecha_ingreso TEXT,
      sujeto_pasivo TEXT,
      funcion TEXT,
      nombre_solicitante TEXT,
      run_solicitante TEXT,
      observaciones TEXT,
      estado TEXT,
      fecha_limite TEXT,
      estado_cumplimiento TEXT,
      row_hash TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_sisph_folio ON solicitudes_incorporacion_sisph(folio);
    CREATE INDEX IF NOT EXISTS idx_sisph_estado ON solicitudes_incorporacion_sisph(estado);
    CREATE INDEX IF NOT EXISTS idx_sisph_fecha_ingreso ON solicitudes_incorporacion_sisph(fecha_ingreso);
    CREATE INDEX IF NOT EXISTS idx_sisph_fecha_limite ON solicitudes_incorporacion_sisph(fecha_limite);
  `);
}

export function ensureDataSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS solicitudes_sh (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      id_lobby INTEGER,
      folio_lobby TEXT,
      fecha_ingreso TEXT,
      fecha_respuesta TEXT,
      fecha_agendada TEXT,
      sujeto_pasivo TEXT,
      cargo TEXT,
      sujeto_pasivo_id INTEGER,
      sujeto_activo TEXT,
      rut TEXT,
      genero TEXT,
      representado TEXT,
      materia TEXT,
      especificacion_materia TEXT,
      estado TEXT,
      cargo_limpio TEXT,
      codigo_licitacion TEXT,
      fecha_limite_sh TEXT,
      dias_habiles_respuesta INTEGER,
      estado_cumplimiento_sh TEXT,
      fecha_limite_publicacion TEXT,
      encomendado_por TEXT,
      row_hash TEXT
    );
    CREATE TABLE IF NOT EXISTS publicadas_ph (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      id_lobby INTEGER,
      folio_lobby TEXT,
      estado TEXT,
      forma TEXT,
      materia TEXT,
      especificacion_materia TEXT,
      lugar TEXT,
      comuna TEXT,
      sujeto_pasivo TEXT,
      cargo TEXT,
      sujeto_activo TEXT,
      rut TEXT,
      genero TEXT,
      tipo TEXT,
      representado TEXT,
      fecha_inicio TEXT,
      fecha_termino TEXT,
      duracion TEXT,
      fecha_publicacion TEXT,
      cumplimiento TEXT,
      id_solicitud_lobby INTEGER,
      row_hash TEXT
    );
    CREATE TABLE IF NOT EXISTS sujetos_pasivos_sph (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      id_sujeto_lobby INTEGER,
      nombre TEXT,
      rut TEXT,
      cargo TEXT,
      tipo TEXT,
      zona TEXT,
      fecha_incorporacion TEXT,
      fecha_termino TEXT,
      respaldo_juridico TEXT,
      asistente_tecnico TEXT,
      row_hash TEXT
    );
    CREATE TABLE IF NOT EXISTS sujetos_pasivos_vigentes (
      id_sujeto_lobby INTEGER PRIMARY KEY
    );
    CREATE TABLE IF NOT EXISTS viajes_vh (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fecha_inicio TEXT,
      fecha_termino TEXT,
      fecha_ultima_modificacion TEXT,
      destino TEXT,
      objeto TEXT,
      tipo TEXT,
      sujeto_pasivo TEXT,
      cargo TEXT,
      id_sujeto_pasivo INTEGER,
      items TEXT,
      costo_total INTEGER,
      financiado_por TEXT,
      row_hash TEXT
    );
    CREATE TABLE IF NOT EXISTS donativos_dh (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fecha TEXT,
      fecha_ultima_modificacion TEXT,
      sujeto_pasivo TEXT,
      cargo TEXT,
      id_sujeto_pasivo INTEGER,
      ocasion TEXT,
      descripcion TEXT,
      procedencia TEXT,
      tipo TEXT,
      row_hash TEXT
    );
    CREATE TABLE IF NOT EXISTS _sync_sheets_metadata (
      sheet_name TEXT PRIMARY KEY,
      sheet_hash TEXT NOT NULL,
      last_sync TEXT NOT NULL,
      row_count INTEGER NOT NULL
    );
  `);

  ensureSisphTableSchema(db);

  const requiredColumnsByTable: Readonly<Record<string, readonly [string, string][]>> = {
    solicitudes_sh: [
      ["cargo_limpio", "TEXT"],
      ["codigo_licitacion", "TEXT"],
      ["fecha_limite_sh", "TEXT"],
      ["dias_habiles_respuesta", "INTEGER"],
      ["estado_cumplimiento_sh", "TEXT"],
      ["fecha_limite_publicacion", "TEXT"],
      ["encomendado_por", "TEXT"],
      ["row_hash", "TEXT"],
    ],
    publicadas_ph: [
      ["id_solicitud_lobby", "INTEGER"],
      ["row_hash", "TEXT"],
    ],
    sujetos_pasivos_sph: [
      ["zona", "TEXT"],
      ["respaldo_juridico", "TEXT"],
      ["asistente_tecnico", "TEXT"],
      ["row_hash", "TEXT"],
    ],
    viajes_vh: [["row_hash", "TEXT"]],
    donativos_dh: [["row_hash", "TEXT"]],
    solicitudes_incorporacion_sisph: [
      ["fecha_limite", "TEXT"],
      ["estado_cumplimiento", "TEXT"],
      ["row_hash", "TEXT"],
    ],
  };

  for (const [tableName, columns] of Object.entries(requiredColumnsByTable)) {
    const existingInfo = db.prepare(`PRAGMA table_info(${tableName})`).all() as {
      name?: string;
    }[];
    const existingNames = new Set(existingInfo.map((col) => String(col.name ?? "")));
    for (const [colName, colType] of columns) {
      if (!existingNames.has(colName)) {
        db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${colName} ${colType};`);
      }
    }
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_solicitudes_sh_estado ON solicitudes_sh(estado);
    CREATE INDEX IF NOT EXISTS idx_solicitudes_sh_estado_lower ON solicitudes_sh(LOWER(estado));
    CREATE INDEX IF NOT EXISTS idx_solicitudes_sh_folio ON solicitudes_sh(folio_lobby);
    CREATE INDEX IF NOT EXISTS idx_solicitudes_sh_folio_lower ON solicitudes_sh(LOWER(folio_lobby));
    CREATE INDEX IF NOT EXISTS idx_solicitudes_sh_sujeto_id ON solicitudes_sh(sujeto_pasivo_id);
    CREATE INDEX IF NOT EXISTS idx_solicitudes_sh_fecha_ingreso ON solicitudes_sh(fecha_ingreso);
    CREATE INDEX IF NOT EXISTS idx_solicitudes_sh_fecha_agendada ON solicitudes_sh(fecha_agendada);
    CREATE INDEX IF NOT EXISTS idx_solicitudes_sh_id_lobby ON solicitudes_sh(id_lobby);
    CREATE INDEX IF NOT EXISTS idx_publicadas_ph_folio ON publicadas_ph(folio_lobby);
    CREATE INDEX IF NOT EXISTS idx_publicadas_ph_folio_lower ON publicadas_ph(LOWER(folio_lobby));
    CREATE INDEX IF NOT EXISTS idx_publicadas_ph_fecha_inicio ON publicadas_ph(fecha_inicio);
    CREATE INDEX IF NOT EXISTS idx_publicadas_ph_id_lobby ON publicadas_ph(id_lobby);
    CREATE INDEX IF NOT EXISTS idx_sujetos_pasivos_sph_rut ON sujetos_pasivos_sph(rut);
    CREATE INDEX IF NOT EXISTS idx_sujetos_pasivos_sph_id_lobby ON sujetos_pasivos_sph(id_sujeto_lobby);
    CREATE INDEX IF NOT EXISTS idx_viajes_vh_id_sujeto ON viajes_vh(id_sujeto_pasivo);
    CREATE INDEX IF NOT EXISTS idx_donativos_dh_id_sujeto ON donativos_dh(id_sujeto_pasivo);
  `);
}

export function rebuildActiveSujetoIdsTable(db: DatabaseSync): void {
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  db.exec("BEGIN IMMEDIATE;");
  try {
    db.exec("DELETE FROM sujetos_pasivos_vigentes;");
    db.prepare(
      `
      INSERT OR IGNORE INTO sujetos_pasivos_vigentes (id_sujeto_lobby)
      SELECT DISTINCT id_sujeto_lobby
      FROM sujetos_pasivos_sph
      WHERE id_sujeto_lobby IS NOT NULL
        AND (
          fecha_termino IS NULL
          OR TRIM(fecha_termino) = ''
          OR LOWER(TRIM(fecha_termino)) IN ('indefinido', 'indefinicio', 'null', '-')
          OR LOWER(TRIM(fecha_termino)) LIKE '%indefin%'
          OR TRIM(fecha_termino) >= ?
        )
    `,
    ).run(todayStr);
    db.exec("COMMIT;");
  } catch (error) {
    try {
      db.exec("ROLLBACK;");
    } catch {
      // Ignorar rollback fallido.
    }
    throw error;
  }
}

export function recalcularTrazabilidadEncomendados(db: DatabaseSync): void {
  const rows = db
    .prepare(
      `
      SELECT id, folio_lobby, sujeto_pasivo, cargo, estado
      FROM solicitudes_sh
      WHERE folio_lobby IN (
        SELECT DISTINCT folio_lobby FROM solicitudes_sh WHERE estado = 'Encomendada'
      )
      ORDER BY folio_lobby, id ASC
    `,
    )
    .all() as {
    id: number;
    folio_lobby: string | null;
    sujeto_pasivo: string | null;
    cargo: string | null;
    estado: string | null;
  }[];
  if (rows.length === 0) return;

  const porFolio = new Map<string, typeof rows>();
  for (const r of rows) {
    const folio = r.folio_lobby ?? "";
    const group = porFolio.get(folio) ?? [];
    group.push(r);
    porFolio.set(folio, group);
  }

  const updates: { id: number; encomendado_por: string }[] = [];
  for (const records of porFolio.values()) {
    for (let i = 0; i < records.length - 1; i += 1) {
      const current = records[i];
      const next = records[i + 1];
      if (current?.estado === "Encomendada" && next) {
        const sourceName = current.sujeto_pasivo || "Sujeto Pasivo";
        const origenCargo = (current.cargo || "").split(" - ")[0]?.trim() || "";
        updates.push({
          id: next.id,
          encomendado_por: origenCargo ? `${sourceName} (${origenCargo})` : sourceName,
        });
      }
    }
  }
  if (updates.length === 0) return;

  db.exec("BEGIN IMMEDIATE;");
  try {
    const stmt = db.prepare("UPDATE solicitudes_sh SET encomendado_por = ? WHERE id = ?");
    for (const u of updates) {
      stmt.run(u.encomendado_por, u.id);
    }
    db.exec("COMMIT;");
  } catch (error) {
    try {
      db.exec("ROLLBACK;");
    } catch {
      // Ignorar rollback fallido.
    }
    throw error;
  }
}
