import type { DatabaseSync } from "node:sqlite";
import type {
  CalendarEventRecord,
  CalendarEventsQueryRecord,
  CalendarEventsRecord,
  DashboardFilterCatalogRecord,
  SujetoPasivoCatalogItemRecord,
} from "../types.js";
import {
  assertFileLimit,
  assertWithinDeadline,
  cleanCatalogPosition,
  normalizedSql,
  normalizedText,
  nullableText,
  type SqliteConnectionManager,
} from "./shared.js";

export function readSubjectCatalog(
  data: DatabaseSync,
  targetRut: string | null,
): readonly SujetoPasivoCatalogItemRecord[] {
  const entries = new Map<string, { name: string; position: string; current: boolean }>();
  const addEntry = (
    rawName: unknown,
    rawPos: unknown,
    active: boolean,
    stripTrailingPerson: boolean,
  ) => {
    const name = nullableText(rawName)?.trim() ?? "";
    if (!name) return;
    const position = cleanCatalogPosition(nullableText(rawPos), name, stripTrailingPerson);
    const key = `${normalizedText(name)}|${normalizedText(position)}`;
    const existing = entries.get(key);
    if (existing) {
      if (active && !existing.current) {
        existing.current = true;
      }
      return;
    }
    entries.set(key, { name, position, current: active });
  };

  const sphRows = (
    targetRut
      ? data
          .prepare(
            `SELECT DISTINCT trim(s.nombre) AS nombre, trim(COALESCE(s.cargo, '')) AS cargo,
                    CASE WHEN v.id_sujeto_lobby IS NOT NULL THEN 1 ELSE 0 END AS es_vigente
             FROM sujetos_pasivos_sph s
             LEFT JOIN sujetos_pasivos_vigentes v ON v.id_sujeto_lobby = s.id_sujeto_lobby
             WHERE s.rut = ?`,
          )
          .all(targetRut)
      : data
          .prepare(
            `SELECT DISTINCT trim(s.nombre) AS nombre, trim(COALESCE(s.cargo, '')) AS cargo,
                    CASE WHEN v.id_sujeto_lobby IS NOT NULL THEN 1 ELSE 0 END AS es_vigente
             FROM sujetos_pasivos_sph s
             LEFT JOIN sujetos_pasivos_vigentes v ON v.id_sujeto_lobby = s.id_sujeto_lobby`,
          )
          .all()
  ) as { nombre?: unknown; cargo?: unknown; es_vigente?: unknown }[];

  for (const row of sphRows) {
    addEntry(row.nombre, row.cargo, Number(row.es_vigente) === 1, false);
  }

  const reqRows = (
    targetRut
      ? data
          .prepare(
            `SELECT DISTINCT trim(sujeto_pasivo) AS nombre,
                    trim(COALESCE(cargo_limpio, '')) AS cargo_limpio,
                    trim(COALESCE(cargo, '')) AS cargo,
                    CASE WHEN sujeto_pasivo_id IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes) THEN 1 ELSE 0 END AS es_vigente
             FROM solicitudes_sh
             WHERE sujeto_pasivo_id IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_sph WHERE rut = ?)
                OR lower(sujeto_pasivo) IN (SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE rut = ?)`,
          )
          .all(targetRut, targetRut)
      : data
          .prepare(
            `SELECT DISTINCT trim(sujeto_pasivo) AS nombre,
                    trim(COALESCE(cargo_limpio, '')) AS cargo_limpio,
                    trim(COALESCE(cargo, '')) AS cargo,
                    CASE WHEN sujeto_pasivo_id IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes) THEN 1 ELSE 0 END AS es_vigente
             FROM solicitudes_sh`,
          )
          .all()
  ) as { nombre?: unknown; cargo_limpio?: unknown; cargo?: unknown; es_vigente?: unknown }[];

  for (const row of reqRows) {
    const cleanCargo = nullableText(row.cargo_limpio)?.trim() ?? "";
    if (cleanCargo) {
      addEntry(row.nombre, cleanCargo, Number(row.es_vigente) === 1, false);
    } else {
      addEntry(row.nombre, row.cargo, Number(row.es_vigente) === 1, true);
    }
  }

  return Object.freeze(
    [...entries.values()]
      .sort(
        (a, b) => a.name.localeCompare(b.name, "es") || a.position.localeCompare(b.position, "es"),
      )
      .slice(0, 5_000)
      .map((item) => Object.freeze(item)),
  );
}

export function dashboardCatalog(
  conn: SqliteConnectionManager,
  dataFile: string,
  targetRut: string | null,
): DashboardFilterCatalogRecord {
  const startedAt = Date.now();
  assertFileLimit(dataFile, conn.limits);
  const data = conn.openReadOnly(dataFile);
  try {
    const items = readSubjectCatalog(data, targetRut);
    assertWithinDeadline(startedAt, conn.limits);
    return Object.freeze({ items });
  } finally {
    conn.releaseReadOnly(data);
  }
}

export function calendarEvents(
  conn: SqliteConnectionManager,
  dataFile: string,
  query: CalendarEventsQueryRecord,
  targetRut: string | null,
): CalendarEventsRecord {
  const startedAt = Date.now();
  assertFileLimit(dataFile, conn.limits);
  const handle = conn.openReadOnly(dataFile);
  const clauses = [
    "lower(estado) = 'aceptada'",
    "fecha_agendada IS NOT NULL",
    "trim(fecha_agendada) NOT IN ('', '-')",
    "substr(fecha_agendada, 1, 10) >= ?",
    "substr(fecha_agendada, 1, 10) <= ?",
  ];
  const parameters: string[] = [query.startDate, query.endDate];
  if (targetRut) {
    clauses.push(`(
      sujeto_pasivo_id IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_sph WHERE rut = ?)
      OR lower(sujeto_pasivo) IN (SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE rut = ?)
    )`);
    parameters.push(targetRut, targetRut);
  }
  if (query.validity === "current") {
    clauses.push("sujeto_pasivo_id IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes)");
  } else if (query.validity === "expired") {
    clauses.push(
      "(sujeto_pasivo_id IS NULL OR sujeto_pasivo_id NOT IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes))",
    );
  }
  if (query.search.trim()) {
    const value = `%${normalizedText(query.search.trim())}%`;
    clauses.push(`(
      ${normalizedSql("sujeto_pasivo")} LIKE ?
      OR ${normalizedSql("cargo_limpio")} LIKE ?
      OR ${normalizedSql("cargo")} LIKE ?
      OR ${normalizedSql("folio_lobby")} LIKE ?
    )`);
    parameters.push(value, value, value, value);
  }
  try {
    const rows = handle
      .prepare(
        `SELECT id,id_lobby,folio_lobby,fecha_agendada,fecha_respuesta,sujeto_pasivo,cargo,cargo_limpio,
                sujeto_activo,rut,representado,materia,especificacion_materia,estado,
                fecha_limite_publicacion,
                CASE WHEN sujeto_pasivo_id IN (
                  SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes
                ) THEN 1 ELSE 0 END AS es_vigente,
                CASE WHEN folio_lobby IS NOT NULL AND trim(folio_lobby) <> '' AND folio_lobby IN (
                  SELECT folio_lobby FROM publicadas_ph WHERE folio_lobby IS NOT NULL AND trim(folio_lobby) <> ''
                ) THEN 1 ELSE 0 END AS esta_publicada,
                (
                  SELECT MAX(p.fecha_publicacion)
                  FROM publicadas_ph p
                  WHERE p.folio_lobby IS NOT NULL AND trim(p.folio_lobby) <> ''
                    AND p.folio_lobby = solicitudes_sh.folio_lobby
                ) AS fecha_publicacion
         FROM solicitudes_sh
         WHERE ${clauses.join(" AND ")}
         ORDER BY fecha_agendada ASC, COALESCE(id_lobby,id) ASC`,
      )
      .all(...parameters) as Record<string, unknown>[];
    assertWithinDeadline(startedAt, conn.limits);
    const items: CalendarEventRecord[] = rows.map((row) =>
      Object.freeze({
        id: String(row.id),
        lobbyId: nullableText(row.id_lobby),
        folio: nullableText(row.folio_lobby),
        scheduledAt: String(row.fecha_agendada),
        sujetoPasivo: nullableText(row.sujeto_pasivo),
        position: nullableText(row.cargo),
        cleanPosition: nullableText(row.cargo_limpio),
        sujetoActivo: nullableText(row.sujeto_activo),
        sujetoActivoRut: nullableText(row.rut),
        represented: nullableText(row.representado),
        materia: nullableText(row.materia),
        detalleMateria: nullableText(row.especificacion_materia),
        status: nullableText(row.estado),
        responseDate: nullableText(row.fecha_respuesta),
        current: Number(row.es_vigente) === 1,
        published: Number(row.esta_publicada) === 1,
        publishedAt: nullableText(row.fecha_publicacion),
        publicationDeadline: nullableText(row.fecha_limite_publicacion),
      }),
    );
    return Object.freeze({ items: Object.freeze(items) });
  } finally {
    conn.releaseReadOnly(handle);
  }
}
