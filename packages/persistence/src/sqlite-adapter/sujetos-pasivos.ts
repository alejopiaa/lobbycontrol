import { addChileanBusinessDaysFromIso } from "@lobbycontrol/contracts";
import type {
  SujetoPasivoIncorporacionItemRecord,
  SujetoPasivoIncorporacionListQueryRecord,
  SujetoPasivoIncorporacionPageRecord,
  SujetoPasivoListItemRecord,
  SujetoPasivoListPageRecord,
  SujetoPasivoListQueryRecord,
  SujetoPasivoSearchOptionRecord,
  SujetoPasivoSearchQueryRecord,
} from "../types.js";
import { appendDirectionFilterClause } from "./filters.js";
import {
  assertFileLimit,
  assertWithinDeadline,
  daysDiff,
  localNowTimestamp,
  localTodayIso,
  normalizedSql,
  normalizedText,
  nullableText,
  type SqliteConnectionManager,
} from "./shared.js";

export function sujetoPasivoList(
  conn: SqliteConnectionManager,
  dataFile: string,
  query: SujetoPasivoListQueryRecord,
): SujetoPasivoListPageRecord {
  const startedAt = Date.now();
  assertFileLimit(dataFile, conn.limits);
  const handle = conn.openReadOnly(dataFile);
  try {
    const clauses: string[] = [];
    const parameters: string[] = [];
    if (query.search.trim()) {
      const value = `%${normalizedText(query.search.trim())}%`;
      clauses.push(
        `(${normalizedSql("nombre")} LIKE ? OR lower(rut) LIKE ? OR ${normalizedSql("cargo")} LIKE ? OR ${normalizedSql("tipo")} LIKE ?)`,
      );
      parameters.push(value, `%${query.search.trim().toLowerCase()}%`, value, value);
    }
    appendDirectionFilterClause(
      handle,
      "sujetos_pasivos_sph",
      query.direction,
      clauses,
      parameters,
    );
    if (query.validity === "current") {
      clauses.push("id_sujeto_lobby IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes)");
    } else if (query.validity === "expired") {
      clauses.push("id_sujeto_lobby NOT IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes)");
    }
    const dateColumn = query.dateType === "end" ? "fecha_termino" : "fecha_incorporacion";
    if (query.dateFrom) {
      clauses.push(`date(${dateColumn}) >= date(?)`);
      parameters.push(query.dateFrom);
    }
    if (query.dateTo) {
      clauses.push(`date(${dateColumn}) <= date(?)`);
      parameters.push(query.dateTo);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const offset = (query.page - 1) * query.limit;
    const sphInfo = handle.prepare("PRAGMA table_info(sujetos_pasivos_sph)").all() as {
      name?: unknown;
    }[];
    const sphCols = new Set(sphInfo.map((col) => String(col.name ?? "")));
    const zoneExpr = sphCols.has("zona") ? "zona" : "NULL AS zona";
    const legalSupportExpr = sphCols.has("respaldo_juridico")
      ? "respaldo_juridico"
      : "NULL AS respaldo_juridico";
    const technicalAssistantExpr = sphCols.has("asistente_tecnico")
      ? "asistente_tecnico"
      : "NULL AS asistente_tecnico";

    const count = handle
      .prepare(`SELECT COUNT(*) total FROM sujetos_pasivos_sph ${where}`)
      .get(...parameters) as Record<string, unknown>;
    const summary = handle
      .prepare(
        `SELECT COUNT(*) total,COALESCE(SUM(CASE WHEN id_sujeto_lobby IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes) THEN 1 ELSE 0 END),0) current,COUNT(DISTINCT cargo) positions FROM sujetos_pasivos_sph`,
      )
      .get() as Record<string, unknown>;
    const rows = handle
      .prepare(
        `SELECT id_sujeto_lobby,nombre,rut,cargo,tipo,${zoneExpr},${legalSupportExpr},${technicalAssistantExpr},fecha_incorporacion,fecha_termino,CASE WHEN id_sujeto_lobby IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes) THEN 1 ELSE 0 END es_vigente FROM sujetos_pasivos_sph ${where} ORDER BY CASE WHEN fecha_incorporacion IS NULL OR trim(fecha_incorporacion)='' OR trim(fecha_incorporacion)='-' THEN 1 ELSE 0 END,date(fecha_incorporacion) DESC,fecha_incorporacion DESC,id_sujeto_lobby DESC LIMIT ? OFFSET ?`,
      )
      .all(...parameters, query.limit, offset) as Record<string, unknown>[];

    const pageLobbyIds = rows
      .map((row) => Number(row.id_sujeto_lobby))
      .filter((id) => Number.isSafeInteger(id));

    const requestsBySubjectId = new Map<
      number,
      {
        total: number;
        accepted: number;
        lastScheduledAt: string | null;
        nextScheduledAt: string | null;
      }
    >();
    const travelsBySubjectId = new Map<
      number,
      { count: number; lastTravelAt: string | null; totalCost: number }
    >();
    const donationsBySubjectId = new Map<
      number,
      { count: number; lastDonationAt: string | null }
    >();

    if (pageLobbyIds.length > 0) {
      const placeholders = pageLobbyIds.map(() => "?").join(", ");
      const nowTimestamp = localNowTimestamp();
      const extractTaggedDate = (value: unknown): string | null => {
        const text = nullableText(value);
        if (!text) return null;
        const sepIndex = text.indexOf("|");
        if (sepIndex === -1) return text;
        const raw = text.slice(sepIndex + 1).trim();
        return raw || null;
      };

      const shStats = handle
        .prepare(
          `WITH normalized_sh AS (
            SELECT
              sujeto_pasivo_id,
              lower(trim(COALESCE(estado, ''))) AS estado_norm,
              trim(fecha_agendada) AS raw_sched,
              CASE
                WHEN fecha_agendada IS NOT NULL
                  AND trim(fecha_agendada) NOT IN ('', '-')
                  AND replace(substr(trim(fecha_agendada), 1, 10), '/', '-') GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
                THEN CASE
                  WHEN length(trim(fecha_agendada)) >= 16 AND substr(trim(fecha_agendada), 12, 5) GLOB '[0-9][0-9]:[0-9][0-9]'
                    THEN replace(substr(trim(fecha_agendada), 1, 10), '/', '-') || ' ' || substr(trim(fecha_agendada), 12, 5)
                  ELSE replace(substr(trim(fecha_agendada), 1, 10), '/', '-') || ' 00:00'
                END
                ELSE NULL
              END AS sched_key
            FROM solicitudes_sh
            WHERE sujeto_pasivo_id IN (${placeholders})
          )
          SELECT
            sujeto_pasivo_id,
            COUNT(*) AS total_count,
            COALESCE(SUM(CASE WHEN estado_norm = 'aceptada' THEN 1 ELSE 0 END), 0) AS accepted_count,
            MAX(CASE WHEN estado_norm = 'aceptada' AND sched_key IS NOT NULL AND sched_key <= ? THEN sched_key || '|' || raw_sched ELSE NULL END) AS last_scheduled,
            MIN(CASE WHEN estado_norm = 'aceptada' AND sched_key IS NOT NULL AND sched_key > ? THEN sched_key || '|' || raw_sched ELSE NULL END) AS next_scheduled
          FROM normalized_sh
          GROUP BY sujeto_pasivo_id`,
        )
        .all(...pageLobbyIds, nowTimestamp, nowTimestamp) as Record<string, unknown>[];

      for (const stat of shStats) {
        const id = Number(stat.sujeto_pasivo_id);
        if (!Number.isSafeInteger(id)) continue;
        requestsBySubjectId.set(id, {
          total: Number(stat.total_count ?? 0),
          accepted: Number(stat.accepted_count ?? 0),
          lastScheduledAt: extractTaggedDate(stat.last_scheduled),
          nextScheduledAt: extractTaggedDate(stat.next_scheduled),
        });
      }

      const vhStats = handle
        .prepare(
          `SELECT
            id_sujeto_pasivo,
            COUNT(*) AS travel_count,
            MAX(CASE
              WHEN fecha_inicio IS NOT NULL
                AND trim(fecha_inicio) NOT IN ('', '-')
                AND replace(substr(trim(fecha_inicio), 1, 10), '/', '-') GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
              THEN replace(substr(trim(fecha_inicio), 1, 10), '/', '-')
              ELSE NULL
            END) AS last_travel_at,
            COALESCE(SUM(COALESCE(costo_total, 0)), 0) AS total_cost
          FROM viajes_vh
          WHERE id_sujeto_pasivo IN (${placeholders})
          GROUP BY id_sujeto_pasivo`,
        )
        .all(...pageLobbyIds) as Record<string, unknown>[];

      for (const stat of vhStats) {
        const id = Number(stat.id_sujeto_pasivo);
        if (!Number.isSafeInteger(id)) continue;
        travelsBySubjectId.set(id, {
          count: Number(stat.travel_count ?? 0),
          lastTravelAt: nullableText(stat.last_travel_at),
          totalCost: Math.max(0, Number(stat.total_cost ?? 0) || 0),
        });
      }

      const dhStats = handle
        .prepare(
          `SELECT
            id_sujeto_pasivo,
            COUNT(*) AS donation_count,
            MAX(CASE
              WHEN fecha IS NOT NULL
                AND trim(fecha) NOT IN ('', '-')
                AND replace(substr(trim(fecha), 1, 10), '/', '-') GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'
              THEN replace(substr(trim(fecha), 1, 10), '/', '-')
              ELSE NULL
            END) AS last_donation_at
          FROM donativos_dh
          WHERE id_sujeto_pasivo IN (${placeholders})
          GROUP BY id_sujeto_pasivo`,
        )
        .all(...pageLobbyIds) as Record<string, unknown>[];

      for (const stat of dhStats) {
        const id = Number(stat.id_sujeto_pasivo);
        if (!Number.isSafeInteger(id)) continue;
        donationsBySubjectId.set(id, {
          count: Number(stat.donation_count ?? 0),
          lastDonationAt: nullableText(stat.last_donation_at),
        });
      }
    }

    assertWithinDeadline(startedAt, conn.limits);
    const totalSubjects = Number(summary.total ?? 0);
    const currentSubjects = Number(summary.current ?? 0);
    const items: SujetoPasivoListItemRecord[] = rows.map((row) => {
      const lobbyNum = Number(row.id_sujeto_lobby);
      const reqStats = requestsBySubjectId.get(lobbyNum);
      const travelStats = travelsBySubjectId.get(lobbyNum);
      const donationStats = donationsBySubjectId.get(lobbyNum);
      return Object.freeze({
        id: String(row.id_sujeto_lobby),
        lobbyId: nullableText(row.id_sujeto_lobby),
        name: String(row.nombre),
        rut: nullableText(row.rut),
        position: nullableText(row.cargo),
        type: nullableText(row.tipo),
        zone: nullableText(row.zona),
        legalSupport: nullableText(row.respaldo_juridico),
        technicalAssistant: nullableText(row.asistente_tecnico),
        incorporatedAt: nullableText(row.fecha_incorporacion),
        endedAt: nullableText(row.fecha_termino),
        current: Number(row.es_vigente) === 1,
        acceptedRequestsCount: reqStats?.accepted ?? 0,
        totalRequestsCount: reqStats?.total ?? 0,
        lastScheduledAt: reqStats?.lastScheduledAt ?? null,
        nextScheduledAt: reqStats?.nextScheduledAt ?? null,
        travelsCount: travelStats?.count ?? 0,
        lastTravelAt: travelStats?.lastTravelAt ?? null,
        totalTravelCost: travelStats?.totalCost ?? 0,
        donationsCount: donationStats?.count ?? 0,
        lastDonationAt: donationStats?.lastDonationAt ?? null,
      });
    });
    return Object.freeze({
      items: Object.freeze(items),
      total: Number(count.total ?? 0),
      page: query.page,
      limit: query.limit,
      summary: Object.freeze({
        totalSubjects,
        currentSubjects,
        expiredSubjects: totalSubjects - currentSubjects,
        uniquePositions: Number(summary.positions ?? 0),
      }),
    });
  } finally {
    conn.releaseReadOnly(handle);
  }
}

export function sujetoPasivoIncorporacionList(
  conn: SqliteConnectionManager,
  dataFile: string,
  query: SujetoPasivoIncorporacionListQueryRecord,
): SujetoPasivoIncorporacionPageRecord {
  const startedAt = Date.now();
  assertFileLimit(dataFile, conn.limits);
  const handle = conn.openReadOnly(dataFile);
  try {
    const tableExists = handle
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='solicitudes_incorporacion_sisph' LIMIT 1",
      )
      .get();
    if (!tableExists) {
      return Object.freeze({
        items: Object.freeze([]),
        total: 0,
        page: query.page,
        limit: query.limit,
        summary: Object.freeze({
          total: 0,
          entered: 0,
          accepted: 0,
          rejected: 0,
          finalized: 0,
          overdueEntered: 0,
        }),
      });
    }

    const clauses: string[] = [];
    const parameters: string[] = [];
    if (query.search.trim()) {
      const cleanSearch = normalizedText(query.search.trim());
      const likeValue = `%${cleanSearch}%`;
      const lowerValue = `%${query.search.trim().toLowerCase()}%`;
      clauses.push(
        `(lower(folio) LIKE ? OR ${normalizedSql("sujeto_pasivo")} LIKE ? OR ${normalizedSql("funcion")} LIKE ? OR ${normalizedSql("nombre_solicitante")} LIKE ? OR lower(run_solicitante) LIKE ? OR ${normalizedSql("observaciones")} LIKE ?)`,
      );
      parameters.push(lowerValue, likeValue, likeValue, likeValue, lowerValue, likeValue);
    }
    if (query.status.trim()) {
      clauses.push("lower(trim(estado)) = ?");
      parameters.push(query.status.trim().toLowerCase());
    }
    if (query.dateFrom) {
      clauses.push("date(fecha_ingreso) >= date(?)");
      parameters.push(query.dateFrom);
    }
    if (query.dateTo) {
      clauses.push("date(fecha_ingreso) <= date(?)");
      parameters.push(query.dateTo);
    }

    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const offset = (query.page - 1) * query.limit;
    const count = handle
      .prepare(`SELECT COUNT(*) total FROM solicitudes_incorporacion_sisph ${where}`)
      .get(...parameters) as Record<string, unknown>;
    const summaryRows = handle
      .prepare("SELECT estado, fecha_ingreso, fecha_limite FROM solicitudes_incorporacion_sisph")
      .all() as { estado?: unknown; fecha_ingreso?: unknown; fecha_limite?: unknown }[];

    const todayIso = localTodayIso();
    let entered = 0;
    let accepted = 0;
    let rejected = 0;
    let finalized = 0;
    let overdueEntered = 0;

    const resolveDeadline = (
      entryDate: string | null,
      storedDeadline: string | null,
    ): string | null => {
      if (storedDeadline && storedDeadline.trim()) return storedDeadline.trim();
      if (!entryDate) return null;
      const computed = addChileanBusinessDaysFromIso(entryDate, 10);
      if (!computed) return null;
      return `${computed.getUTCFullYear()}-${String(computed.getUTCMonth() + 1).padStart(2, "0")}-${String(computed.getUTCDate()).padStart(2, "0")}`;
    };

    for (const sRow of summaryRows) {
      const normalizedState = String(sRow.estado ?? "")
        .trim()
        .toLowerCase();
      if (normalizedState === "ingresada") {
        entered += 1;
        const deadlineIso = resolveDeadline(
          nullableText(sRow.fecha_ingreso),
          nullableText(sRow.fecha_limite),
        );
        const diff = deadlineIso ? daysDiff(todayIso, deadlineIso) : null;
        if (diff !== null && diff < 0) overdueEntered += 1;
      } else if (normalizedState === "aceptada") {
        accepted += 1;
      } else if (normalizedState === "rechazada") {
        rejected += 1;
      } else if (normalizedState === "finalizada") {
        finalized += 1;
      }
    }

    const rows = handle
      .prepare(
        `SELECT id, folio, fecha_ingreso, sujeto_pasivo, funcion, nombre_solicitante, run_solicitante, observaciones, estado, fecha_limite
         FROM solicitudes_incorporacion_sisph
         ${where}
         ORDER BY CASE WHEN fecha_ingreso IS NULL OR trim(fecha_ingreso)='' THEN 1 ELSE 0 END, date(fecha_ingreso) DESC, fecha_ingreso DESC, id DESC
         LIMIT ? OFFSET ?`,
      )
      .all(...parameters, query.limit, offset) as Record<string, unknown>[];
    assertWithinDeadline(startedAt, conn.limits);

    const items: SujetoPasivoIncorporacionItemRecord[] = rows.map((row) => {
      const entryDate = nullableText(row.fecha_ingreso);
      const deadline = resolveDeadline(entryDate, nullableText(row.fecha_limite));
      const status = String(row.estado ?? "Ingresada").trim() || "Ingresada";
      const isEntered = status.toLowerCase() === "ingresada";
      const daysRemaining = isEntered && deadline ? daysDiff(todayIso, deadline) : null;
      let complianceStatus = "RESUELTA";
      if (isEntered) {
        if (daysRemaining === null) complianceStatus = "PENDIENTE_EN_PLAZO";
        else if (daysRemaining < 0) complianceStatus = "PENDIENTE_VENCIDA";
        else if (daysRemaining <= 2) complianceStatus = "POR_VENCER";
        else complianceStatus = "PENDIENTE_EN_PLAZO";
      }
      return Object.freeze({
        id: String(row.id),
        folio: String(row.folio ?? ""),
        entryDate,
        deadline,
        daysRemaining,
        complianceStatus,
        sujetoPasivo: nullableText(row.sujeto_pasivo),
        funcion: nullableText(row.funcion),
        requesterName: nullableText(row.nombre_solicitante),
        requesterRut: nullableText(row.run_solicitante),
        observations: nullableText(row.observaciones),
        status,
      });
    });

    return Object.freeze({
      items: Object.freeze(items),
      total: Number(count.total ?? 0),
      page: query.page,
      limit: query.limit,
      summary: Object.freeze({
        total: summaryRows.length,
        entered,
        accepted,
        rejected,
        finalized,
        overdueEntered,
      }),
    });
  } finally {
    conn.releaseReadOnly(handle);
  }
}

export function sujetoPasivoSearch(
  conn: SqliteConnectionManager,
  file: string,
  query: SujetoPasivoSearchQueryRecord,
): readonly SujetoPasivoSearchOptionRecord[] {
  const startedAt = Date.now();
  assertFileLimit(file, conn.limits);
  const handle = conn.openReadOnly(file);
  try {
    const term = query.q.trim().replaceAll("%", "").replaceAll("_", "");
    const baseClause =
      "rut IS NOT NULL AND trim(rut) <> '' AND nombre IS NOT NULL AND trim(nombre) <> ''";
    const filter = term
      ? `WHERE ${baseClause} AND (nombre LIKE ? COLLATE NOCASE OR rut LIKE ? COLLATE NOCASE)`
      : `WHERE ${baseClause}`;
    const parameters = term ? [`%${term}%`, `%${term}%`, query.limit] : [query.limit];
    const rows = handle
      .prepare(
        `
      SELECT rut, nombre,
        SUM(CASE WHEN id_sujeto_lobby IN (
          SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes
        ) THEN 1 ELSE 0 END) AS current_count,
        SUM(CASE WHEN id_sujeto_lobby NOT IN (
          SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes
        ) THEN 1 ELSE 0 END) AS expired_count
      FROM sujetos_pasivos_sph
      ${filter}
      GROUP BY rut
      ORDER BY nombre COLLATE NOCASE ASC
      LIMIT ?
    `,
      )
      .all(...parameters) as Record<string, unknown>[];
    assertWithinDeadline(startedAt, conn.limits);
    return Object.freeze(
      rows.map((row) =>
        Object.freeze({
          rut: String(row.rut).trim().slice(0, 32),
          name: String(row.nombre).trim().slice(0, 254),
          currentCount: Number(row.current_count ?? 0),
          expiredCount: Number(row.expired_count ?? 0),
        }),
      ),
    );
  } finally {
    conn.releaseReadOnly(handle);
  }
}
