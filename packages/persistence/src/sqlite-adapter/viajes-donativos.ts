import type {
  DonativoListItemRecord,
  DonativoListPageRecord,
  DonativoListQueryRecord,
  ViajeListItemRecord,
  ViajeListPageRecord,
  ViajeListQueryRecord,
} from "../types.js";
import { appendDirectionFilterClause } from "./filters.js";
import {
  assertFileLimit,
  assertWithinDeadline,
  cleanPositionLabel,
  finiteNonNegative,
  normalizedSql,
  normalizedText,
  nullableBoundedText,
  nullableText,
  type SqliteConnectionManager,
} from "./shared.js";

export function viajeList(
  conn: SqliteConnectionManager,
  dataFile: string,
  query: ViajeListQueryRecord,
  targetRut: string | null,
): ViajeListPageRecord {
  const startedAt = Date.now();
  assertFileLimit(dataFile, conn.limits);
  const handle = conn.openReadOnly(dataFile);
  try {
    const clauses: string[] = [];
    const parameters: string[] = [];
    if (targetRut) {
      clauses.push(`(
        id_sujeto_pasivo IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_sph WHERE rut = ?)
        OR lower(sujeto_pasivo) IN (SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE rut = ?)
      )`);
      parameters.push(targetRut, targetRut);
    }
    const internal =
      "(lower(coalesce(financiado_por,'')) LIKE '%organismo%' OR lower(coalesce(financiado_por,'')) LIKE '%municipal%' OR lower(coalesce(financiado_por,'')) LIKE '%propio%' OR lower(coalesce(financiado_por,'')) LIKE '%maip%')";
    if (query.sujetoPasivo.trim()) {
      clauses.push(`${normalizedSql("sujeto_pasivo")} LIKE ?`);
      parameters.push(`%${normalizedText(query.sujetoPasivo.trim())}%`);
    }
    if (query.position.trim()) {
      const cleanPos = normalizedText(cleanPositionLabel(query.position));
      clauses.push(`${normalizedSql("COALESCE(cargo, '')")} LIKE ?`);
      parameters.push(`%${cleanPos}%`);
    }
    appendDirectionFilterClause(handle, "viajes_vh", query.direction, clauses, parameters);
    if (query.funder.trim()) {
      const funder = query.funder.trim();
      if (funder === "__propio__") {
        clauses.push(internal);
      } else if (funder === "__externo__") {
        clauses.push(`NOT ${internal}`);
      } else {
        clauses.push(`${normalizedSql("financiado_por")} LIKE ?`);
        parameters.push(`%${normalizedText(funder)}%`);
      }
    }
    if (query.destination.trim()) {
      clauses.push(`${normalizedSql("destino")} LIKE ?`);
      parameters.push(`%${normalizedText(query.destination.trim())}%`);
    }
    if (query.search?.trim()) {
      const term = `%${normalizedText(query.search.trim())}%`;
      clauses.push(
        `(${normalizedSql("COALESCE(destino, '')")} LIKE ? OR ${normalizedSql("COALESCE(objeto, '')")} LIKE ? OR ${normalizedSql("COALESCE(sujeto_pasivo, '')")} LIKE ?)`,
      );
      parameters.push(term, term, term);
    }
    if (query.validity === "current") {
      clauses.push("id_sujeto_pasivo IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes)");
    } else if (query.validity === "expired") {
      clauses.push(
        "(id_sujeto_pasivo IS NULL OR id_sujeto_pasivo NOT IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes))",
      );
    }
    if (query.dateFrom) {
      clauses.push("date(fecha_termino) >= date(?)");
      parameters.push(query.dateFrom);
    }
    if (query.dateTo) {
      clauses.push("date(fecha_inicio) <= date(?)");
      parameters.push(query.dateTo);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const offset = (query.page - 1) * query.limit;
    const summary = handle
      .prepare(
        `SELECT COUNT(*) total,
      COALESCE(SUM(costo_total),0) investment,
      COALESCE(SUM(CASE WHEN ${internal} THEN costo_total ELSE 0 END),0) internal,
      COALESCE(SUM(CASE WHEN NOT ${internal} THEN costo_total ELSE 0 END),0) external,
      COUNT(DISTINCT sujeto_pasivo) subjects FROM viajes_vh ${where}`,
      )
      .get(...parameters) as Record<string, unknown>;
    const rows = handle
      .prepare(
        `SELECT id,sujeto_pasivo,cargo,fecha_inicio,fecha_termino,
        destino,objeto,items,costo_total,financiado_por,tipo,fecha_ultima_modificacion,
        CASE WHEN id_sujeto_pasivo IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes)
          THEN 1 ELSE 0 END AS es_vigente
      FROM viajes_vh ${where}
      ORDER BY fecha_inicio DESC,id DESC LIMIT ? OFFSET ?`,
      )
      .all(...parameters, query.limit, offset) as Record<string, unknown>[];
    assertWithinDeadline(startedAt, conn.limits);
    const items: ViajeListItemRecord[] = rows.map((row) =>
      Object.freeze({
        id: String(row.id).slice(0, 64),
        sujetoPasivo: nullableBoundedText(row.sujeto_pasivo, 500),
        position: nullableBoundedText(row.cargo, 500),
        startDate: nullableBoundedText(row.fecha_inicio, 64),
        endDate: nullableBoundedText(row.fecha_termino, 64),
        destination: nullableBoundedText(row.destino, 1_000),
        purpose: nullableBoundedText(row.objeto, 10_000),
        items: nullableBoundedText(row.items, 10_000),
        totalCost: finiteNonNegative(row.costo_total),
        fundedBy: nullableBoundedText(row.financiado_por, 1_000),
        type: nullableBoundedText(row.tipo, 200),
        modifiedAt: nullableBoundedText(row.fecha_ultima_modificacion, 64),
        current: Number(row.es_vigente) === 1,
      }),
    );
    return Object.freeze({
      items: Object.freeze(items),
      total: Number(summary.total ?? 0),
      page: query.page,
      limit: query.limit,
      summary: Object.freeze({
        totalTravels: Number(summary.total ?? 0),
        totalInvestment: finiteNonNegative(summary.investment),
        internalFunding: finiteNonNegative(summary.internal),
        externalFunding: finiteNonNegative(summary.external),
        totalSubjects: Number(summary.subjects ?? 0),
      }),
    });
  } finally {
    conn.releaseReadOnly(handle);
  }
}

export function donativoList(
  conn: SqliteConnectionManager,
  dataFile: string,
  query: DonativoListQueryRecord,
  targetRut: string | null,
): DonativoListPageRecord {
  const startedAt = Date.now();
  assertFileLimit(dataFile, conn.limits);
  const handle = conn.openReadOnly(dataFile);
  try {
    const clauses: string[] = [];
    const parameters: string[] = [];
    if (targetRut) {
      clauses.push(
        `(id_sujeto_pasivo IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_sph WHERE rut = ?) OR lower(sujeto_pasivo) IN (SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE rut = ?))`,
      );
      parameters.push(targetRut, targetRut);
    }
    if (query.sujetoPasivo.trim()) {
      clauses.push(`${normalizedSql("sujeto_pasivo")} LIKE ?`);
      parameters.push(`%${normalizedText(query.sujetoPasivo.trim())}%`);
    }
    if (query.position.trim()) {
      const cleanPos = normalizedText(cleanPositionLabel(query.position));
      clauses.push(`${normalizedSql("COALESCE(cargo, '')")} LIKE ?`);
      parameters.push(`%${cleanPos}%`);
    }
    appendDirectionFilterClause(handle, "donativos_dh", query.direction, clauses, parameters);
    for (const [column, value] of [
      ["procedencia", query.source],
      ["tipo", query.type],
      ["ocasion", query.occasion],
    ] as const) {
      if (value.trim()) {
        clauses.push(`${normalizedSql(column)} LIKE ?`);
        parameters.push(`%${normalizedText(value.trim())}%`);
      }
    }
    if (query.search?.trim()) {
      const term = `%${normalizedText(query.search.trim())}%`;
      clauses.push(
        `(${normalizedSql("COALESCE(descripcion, '')")} LIKE ? OR ${normalizedSql("COALESCE(procedencia, '')")} LIKE ? OR ${normalizedSql("COALESCE(ocasion, '')")} LIKE ? OR ${normalizedSql("COALESCE(sujeto_pasivo, '')")} LIKE ?)`,
      );
      parameters.push(term, term, term, term);
    }
    if (query.validity === "current") {
      clauses.push("id_sujeto_pasivo IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes)");
    } else if (query.validity === "expired") {
      clauses.push(
        "(id_sujeto_pasivo IS NULL OR id_sujeto_pasivo NOT IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes))",
      );
    }
    if (query.dateFrom) {
      clauses.push("date(fecha) >= date(?)");
      parameters.push(query.dateFrom);
    }
    if (query.dateTo) {
      clauses.push("date(fecha) <= date(?)");
      parameters.push(query.dateTo);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const offset = (query.page - 1) * query.limit;
    const year = String(new Date().getFullYear());
    const summary = handle
      .prepare(
        `SELECT COUNT(*) total,COUNT(DISTINCT sujeto_pasivo) subjects,COUNT(DISTINCT procedencia) sources,COALESCE(SUM(CASE WHEN fecha LIKE ? THEN 1 ELSE 0 END),0) current_year FROM donativos_dh ${where}`,
      )
      .get(`${year}%`, ...parameters) as Record<string, unknown>;
    const rows = handle
      .prepare(
        `SELECT id,sujeto_pasivo,cargo,fecha,procedencia,descripcion,ocasion,tipo,fecha_ultima_modificacion,CASE WHEN id_sujeto_pasivo IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes) THEN 1 ELSE 0 END es_vigente FROM donativos_dh ${where} ORDER BY fecha DESC,id DESC LIMIT ? OFFSET ?`,
      )
      .all(...parameters, query.limit, offset) as Record<string, unknown>[];
    assertWithinDeadline(startedAt, conn.limits);
    const items: DonativoListItemRecord[] = rows.map((row) =>
      Object.freeze({
        id: String(row.id),
        sujetoPasivo: nullableText(row.sujeto_pasivo),
        position: nullableText(row.cargo),
        receivedAt: nullableText(row.fecha),
        source: nullableText(row.procedencia),
        description: nullableText(row.descripcion),
        occasion: nullableText(row.ocasion),
        type: nullableText(row.tipo),
        modifiedAt: nullableText(row.fecha_ultima_modificacion),
        current: Number(row.es_vigente) === 1,
      }),
    );
    return Object.freeze({
      items: Object.freeze(items),
      total: Number(summary.total ?? 0),
      page: query.page,
      limit: query.limit,
      summary: Object.freeze({
        totalDonations: Number(summary.total ?? 0),
        totalSubjects: Number(summary.subjects ?? 0),
        totalSources: Number(summary.sources ?? 0),
        currentYearDonations: Number(summary.current_year ?? 0),
      }),
    });
  } finally {
    conn.releaseReadOnly(handle);
  }
}
