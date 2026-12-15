import {
  diffIsoChileanBusinessDays,
  getLatestChileanBusinessDayIso,
} from "@lobbycontrol/contracts";
import type {
  PublicadaListItemRecord,
  PublicadaListPageRecord,
  SolicitudListItemRecord,
  SolicitudListPageRecord,
  SolicitudListQueryRecord,
  SolicitudListSummaryRecord,
  SolicitudTabCountsQueryRecord,
  SolicitudTabCountsRecord,
} from "../types.js";
import {
  appendDirectionFilterClause,
  buildRequestComplianceClause,
  buildRequestFilterParts,
  type DataSearchCache,
} from "./filters.js";
import {
  assertFileLimit,
  assertWithinDeadline,
  cleanPositionLabel,
  localTodayIso,
  normalizedSql,
  normalizedText,
  normalizeOptionalDate,
  nullableInteger,
  nullableText,
  type SqliteConnectionManager,
} from "./shared.js";

export function solicitudList(
  conn: SqliteConnectionManager,
  searchCache: DataSearchCache,
  dataFile: string,
  query: SolicitudListQueryRecord,
  targetRut: string | null,
): SolicitudListPageRecord {
  const startedAt = Date.now();
  assertFileLimit(dataFile, conn.limits);
  const handle = conn.openReadOnly(dataFile);
  try {
    const {
      where,
      parameters,
      whereWithoutDate,
      parametersWithoutDate,
      effectiveDateExpr,
      pendingPubSql,
      emptyMatch,
    } = buildRequestFilterParts(handle, searchCache, dataFile, query, targetRut, {
      includeStatusAndStage: true,
      complianceClause: buildRequestComplianceClause(
        query.compliance,
        getLatestChileanBusinessDayIso(localTodayIso()),
        Boolean(query.pendingPublication) || query.boardStage === "pending_publication_past",
      ),
    });
    if (emptyMatch) {
      return Object.freeze({
        items: Object.freeze([]),
        total: 0,
        page: query.page,
        limit: query.limit,
        ...(query.includeSummary
          ? {
              summary: Object.freeze({
                total: 0,
                withoutResponse: 0,
                pendingPublication: 0,
                overdue: 0,
              }),
              ...(query.pendingPublicationDateMode === "by_status_deadline" &&
              (query.dateFrom || query.dateTo)
                ? { excludedWithoutDateCount: 0 }
                : {}),
            }
          : {}),
      });
    }

    const offset = (query.page - 1) * query.limit;
    const orderBy =
      query.boardStage === "scheduled_future"
        ? "substr(trim(COALESCE(fecha_agendada, '9999-12-31')), 1, 10) ASC, trim(COALESCE(fecha_agendada, '')) ASC, COALESCE(id_lobby, id) DESC"
        : "COALESCE(id_lobby, id) DESC";
    let totalCount = 0;
    let summaryRecord: SolicitudListSummaryRecord | undefined;
    let excludedWithoutDateCount: number | undefined;

    if (query.includeSummary) {
      if (
        query.pendingPublicationDateMode === "by_status_deadline" &&
        (query.dateFrom || query.dateTo)
      ) {
        const missingWhere = whereWithoutDate
          ? `${whereWithoutDate} AND (${effectiveDateExpr}) IS NULL`
          : `WHERE (${effectiveDateExpr}) IS NULL`;
        const missingRow = handle
          .prepare(`SELECT COUNT(*) AS missing_count FROM solicitudes_sh ${missingWhere}`)
          .get(...parametersWithoutDate) as { missing_count?: unknown } | undefined;
        excludedWithoutDateCount = Number(missingRow?.missing_count ?? 0);
      }
      const todayIso = localTodayIso();
      const summaryRows = handle
        .prepare(
          `SELECT estado, fecha_respuesta, fecha_limite_sh, dias_habiles_respuesta,
                  estado_cumplimiento_sh, fecha_limite_publicacion,
                  CASE WHEN ${pendingPubSql} THEN 1 ELSE 0 END AS es_pendiente_publicacion
           FROM solicitudes_sh ${where}`,
        )
        .all(...parameters) as Record<string, unknown>[];

      totalCount = summaryRows.length;
      let withoutResponse = 0;
      let pendingPublicationCount = 0;
      let overdue = 0;

      for (const row of summaryRows) {
        const respDate = nullableText(row.fecha_respuesta);
        if (!normalizeOptionalDate(respDate)) {
          withoutResponse += 1;
        }
        const isPendingPub = Number(row.es_pendiente_publicacion) === 1;
        if (isPendingPub) {
          pendingPublicationCount += 1;
        }

        const normalizedStatus = (nullableText(row.estado) ?? "").trim().toLowerCase();
        const upperCompliance = (nullableText(row.estado_cumplimiento_sh) ?? "").toUpperCase();
        const hasLateFlag =
          upperCompliance.includes("FDP") ||
          upperCompliance.includes("RFP") ||
          upperCompliance.includes("FUERA") ||
          upperCompliance.includes("VENCID");
        const respDeadline = nullableText(row.fecha_limite_sh);
        const pubDeadline = nullableText(row.fecha_limite_publicacion);
        const deadline = isPendingPub
          ? (normalizeOptionalDate(pubDeadline) ?? normalizeOptionalDate(respDeadline))
          : normalizeOptionalDate(respDeadline);

        let isOverdue = false;
        if (normalizedStatus === "ingresada" || isPendingPub) {
          const diffDays = deadline ? diffIsoChileanBusinessDays(todayIso, deadline) : null;
          isOverdue = hasLateFlag || (diffDays !== null && diffDays < 0);
        } else {
          const referenceIso = normalizeOptionalDate(respDate);
          const diffDays =
            referenceIso && deadline ? diffIsoChileanBusinessDays(referenceIso, deadline) : null;
          const bizDays = nullableInteger(row.dias_habiles_respuesta);
          const fallbackMargin = diffDays === null && bizDays !== null ? -bizDays : null;
          const effectiveDelta = diffDays ?? fallbackMargin;
          isOverdue = hasLateFlag || (effectiveDelta !== null && effectiveDelta < 0);
        }
        if (isOverdue) {
          overdue += 1;
        }
      }

      summaryRecord = Object.freeze({
        total: totalCount,
        withoutResponse,
        pendingPublication: pendingPublicationCount,
        overdue,
      });
    }

    const selectTotalExpr = query.includeSummary ? "" : "COUNT(*) OVER() AS __total_count,";
    const rows = handle
      .prepare(
        `SELECT
           ${selectTotalExpr}
           id, id_lobby, folio_lobby, fecha_ingreso, fecha_respuesta, fecha_agendada,
           sujeto_pasivo, cargo, sujeto_activo, rut, representado, genero, materia,
           especificacion_materia, estado, cargo_limpio, codigo_licitacion,
           fecha_limite_sh, dias_habiles_respuesta, estado_cumplimiento_sh,
           fecha_limite_publicacion, encomendado_por,
           CASE WHEN ${pendingPubSql} THEN 1 ELSE 0 END AS es_pendiente_publicacion,
           CASE WHEN sujeto_pasivo_id IN (
             SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes
           ) THEN 1 ELSE 0 END AS es_vigente
         FROM solicitudes_sh ${where}
         ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
      )
      .all(...parameters, query.limit, offset) as Record<string, unknown>[];

    if (!query.includeSummary) {
      if (rows.length > 0) {
        totalCount = Number(rows[0]?.__total_count ?? 0);
      } else if (offset > 0) {
        const count = handle
          .prepare(`SELECT COUNT(*) AS total FROM solicitudes_sh ${where}`)
          .get(...parameters) as { total?: number | bigint } | undefined;
        totalCount = Number(count?.total ?? 0);
      }
    }

    assertWithinDeadline(startedAt, conn.limits);
    const items: SolicitudListItemRecord[] = rows.map((row) =>
      Object.freeze({
        id: String(row.id),
        lobbyId: nullableText(row.id_lobby),
        folio: nullableText(row.folio_lobby),
        entryDate: nullableText(row.fecha_ingreso),
        responseDate: nullableText(row.fecha_respuesta),
        scheduledDate: nullableText(row.fecha_agendada),
        sujetoPasivo: nullableText(row.sujeto_pasivo),
        position: nullableText(row.cargo),
        sujetoActivo: nullableText(row.sujeto_activo),
        sujetoActivoRut: nullableText(row.rut),
        represented: nullableText(row.representado),
        gender: nullableText(row.genero),
        materia: nullableText(row.materia),
        detalleMateria: nullableText(row.especificacion_materia),
        status: nullableText(row.estado),
        cleanPosition: nullableText(row.cargo_limpio),
        procurementCode: nullableText(row.codigo_licitacion),
        responseDeadline: nullableText(row.fecha_limite_sh),
        businessDaysToRespond: nullableInteger(row.dias_habiles_respuesta),
        complianceStatus: nullableText(row.estado_cumplimiento_sh),
        publicationDeadline: nullableText(row.fecha_limite_publicacion),
        delegatedBy: nullableText(row.encomendado_por),
        current: Number(row.es_vigente) === 1,
        pendingPublication: Number(row.es_pendiente_publicacion) === 1,
      }),
    );
    return Object.freeze({
      items: Object.freeze(items),
      total: totalCount,
      page: query.page,
      limit: query.limit,
      ...(summaryRecord !== undefined ? { summary: summaryRecord } : {}),
      ...(excludedWithoutDateCount !== undefined ? { excludedWithoutDateCount } : {}),
    });
  } finally {
    conn.releaseReadOnly(handle);
  }
}

export function solicitudTabCounts(
  conn: SqliteConnectionManager,
  searchCache: DataSearchCache,
  dataFile: string,
  query: SolicitudTabCountsQueryRecord,
  targetRut: string | null,
): SolicitudTabCountsRecord {
  const startedAt = Date.now();
  assertFileLimit(dataFile, conn.limits);
  const handle = conn.openReadOnly(dataFile);
  try {
    const todayIso = localTodayIso();
    const cutoffIso = getLatestChileanBusinessDayIso(todayIso);
    const { where, parameters, pendingPubSql, emptyMatch } = buildRequestFilterParts(
      handle,
      searchCache,
      dataFile,
      query,
      targetRut,
      {
        includeStatusAndStage: false,
        complianceClause: null,
      },
    );
    if (emptyMatch) {
      return Object.freeze({
        solicitudes: 0,
        pendingPublication: 0,
        board: 0,
      });
    }

    const baseCompliance = buildRequestComplianceClause(query.compliance, cutoffIso, false);
    const pubCompliance = buildRequestComplianceClause(query.compliance, cutoffIso, true);
    const baseComplianceSql = baseCompliance ? baseCompliance.sql : "1 = 1";
    const pubComplianceSql = pubCompliance ? pubCompliance.sql : "1 = 1";

    const selectParams: string[] = [];
    let solicitudesStatusSql = "1 = 1";
    const normalizedStatuses = (query.statuses ?? [])
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    if (normalizedStatuses.length > 0) {
      const placeholders = normalizedStatuses.map(() => "lower(?)").join(", ");
      solicitudesStatusSql = `lower(estado) IN (${placeholders})`;
      selectParams.push(...normalizedStatuses);
    } else if (query.status.trim()) {
      solicitudesStatusSql = "lower(estado) = lower(?)";
      selectParams.push(query.status.trim());
    }
    if (baseCompliance) selectParams.push(...baseCompliance.parameters);

    if (pubCompliance) selectParams.push(...pubCompliance.parameters);

    const boardFutureSql = `(
      lower(estado) = 'aceptada'
      AND fecha_agendada IS NOT NULL
      AND trim(fecha_agendada) NOT IN ('', '-')
      AND substr(trim(fecha_agendada), 1, 10) >= ?
    )`;
    const boardPastPubSql = `(
      lower(estado) = 'aceptada'
      AND fecha_agendada IS NOT NULL AND trim(fecha_agendada) NOT IN ('', '-')
      AND substr(trim(fecha_agendada), 1, 10) < ?
      AND (folio_lobby IS NULL OR trim(folio_lobby) = '' OR folio_lobby NOT IN (
        SELECT folio_lobby FROM publicadas_ph WHERE folio_lobby IS NOT NULL AND trim(folio_lobby) <> ''
      ))
    )`;

    if (baseCompliance) selectParams.push(...baseCompliance.parameters);
    selectParams.push(todayIso);
    if (baseCompliance) selectParams.push(...baseCompliance.parameters);
    if (baseCompliance) selectParams.push(...baseCompliance.parameters);
    selectParams.push(todayIso);
    if (pubCompliance) selectParams.push(...pubCompliance.parameters);

    const row = handle
      .prepare(
        `SELECT
           COALESCE(SUM(CASE WHEN (${solicitudesStatusSql}) AND (${baseComplianceSql}) THEN 1 ELSE 0 END), 0) AS solicitudes,
           COALESCE(SUM(CASE WHEN (${pendingPubSql}) AND (${pubComplianceSql}) THEN 1 ELSE 0 END), 0) AS pending_publication,
           COALESCE(SUM(CASE WHEN (
             (lower(estado) = 'ingresada' AND (${baseComplianceSql}))
             OR (${boardFutureSql} AND (${baseComplianceSql}))
             OR (lower(estado) = 'suspendida' AND (${baseComplianceSql}))
             OR (${boardPastPubSql} AND (${pubComplianceSql}))
           ) THEN 1 ELSE 0 END), 0) AS board
         FROM solicitudes_sh ${where}`,
      )
      .get(...selectParams, ...parameters) as
      | {
          solicitudes?: number | bigint;
          pending_publication?: number | bigint;
          board?: number | bigint;
        }
      | undefined;

    assertWithinDeadline(startedAt, conn.limits);
    return Object.freeze({
      solicitudes: Number(row?.solicitudes ?? 0),
      pendingPublication: Number(row?.pending_publication ?? 0),
      board: Number(row?.board ?? 0),
    });
  } finally {
    conn.releaseReadOnly(handle);
  }
}

export function publicadaList(
  conn: SqliteConnectionManager,
  searchCache: DataSearchCache,
  dataFile: string,
  query: SolicitudListQueryRecord,
  targetRut: string | null,
): PublicadaListPageRecord {
  const startedAt = Date.now();
  assertFileLimit(dataFile, conn.limits);
  const handle = conn.openReadOnly(dataFile);
  try {
    const clauses: string[] = [];
    const parameters: string[] = [];
    if (targetRut) {
      clauses.push(
        "lower(sujeto_pasivo) IN (SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE rut = ?)",
      );
      parameters.push(targetRut);
    }
    const matchedRowids = searchCache.matchPublishedTextRowids(handle, dataFile, query);
    if (matchedRowids !== null) {
      if (matchedRowids.length === 0) {
        return Object.freeze({
          items: Object.freeze([]),
          total: 0,
          page: query.page,
          limit: query.limit,
        });
      }
      clauses.push("rowid IN (SELECT value FROM json_each(?))");
      parameters.push(JSON.stringify(matchedRowids));
    }
    if (query.position?.trim()) {
      const cleanPos = normalizedText(cleanPositionLabel(query.position));
      clauses.push(`${normalizedSql("COALESCE(cargo, '')")} LIKE ?`);
      parameters.push(`%${cleanPos}%`);
    }
    appendDirectionFilterClause(handle, "publicadas_ph", query.direction, clauses, parameters);
    const complianceFilter = (query.compliance ?? query.status).trim().toLowerCase();
    if (
      complianceFilter.includes("fuera") ||
      complianceFilter === "fdp" ||
      complianceFilter === "rfp"
    ) {
      clauses.push("lower(coalesce(cumplimiento, '')) LIKE '%fuera%'");
    } else if (
      complianceFilter.includes("plazo") ||
      complianceFilter === "ddp" ||
      complianceFilter === "rdp"
    ) {
      clauses.push("lower(coalesce(cumplimiento, '')) NOT LIKE '%fuera%'");
    }
    const currentNames = `SELECT lower(nombre) FROM sujetos_pasivos_sph
      WHERE id_sujeto_lobby IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes)`;
    if (query.validity === "current") {
      clauses.push(`lower(sujeto_pasivo) IN (${currentNames})`);
    } else if (query.validity === "expired") {
      clauses.push(`(sujeto_pasivo IS NULL OR lower(sujeto_pasivo) NOT IN (${currentNames}))`);
    }
    if (query.dateFrom) {
      clauses.push("date(fecha_inicio) >= date(?)");
      parameters.push(query.dateFrom);
    }
    if (query.dateTo) {
      clauses.push("date(fecha_inicio) <= date(?)");
      parameters.push(query.dateTo);
    }
    const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
    const offset = (query.page - 1) * query.limit;
    const rows = handle
      .prepare(
        `SELECT COUNT(*) OVER() AS __total_count,
                id,id_lobby,folio_lobby,estado,forma,materia,especificacion_materia,
                lugar,comuna,sujeto_pasivo,cargo,sujeto_activo,rut,genero,tipo,
                representado,fecha_inicio,fecha_termino,duracion,fecha_publicacion,
                cumplimiento,id_solicitud_lobby,
                CASE WHEN lower(sujeto_pasivo) IN (${currentNames})
                  THEN 1 ELSE 0 END AS es_vigente
         FROM publicadas_ph ${where}
         ORDER BY COALESCE(id_lobby,id) DESC LIMIT ? OFFSET ?`,
      )
      .all(...parameters, query.limit, offset) as Record<string, unknown>[];
    let totalCount = 0;
    if (rows.length > 0) {
      totalCount = Number(rows[0]?.__total_count ?? 0);
    } else if (offset > 0) {
      const count = handle
        .prepare(`SELECT COUNT(*) AS total FROM publicadas_ph ${where}`)
        .get(...parameters) as { total?: number | bigint } | undefined;
      totalCount = Number(count?.total ?? 0);
    }
    assertWithinDeadline(startedAt, conn.limits);
    const items: PublicadaListItemRecord[] = rows.map((row) =>
      Object.freeze({
        id: String(row.id),
        lobbyId: nullableText(row.id_lobby),
        folio: nullableText(row.folio_lobby),
        status: nullableText(row.estado),
        format: nullableText(row.forma),
        materia: nullableText(row.materia),
        detalleMateria: nullableText(row.especificacion_materia),
        place: nullableText(row.lugar),
        municipality: nullableText(row.comuna),
        sujetoPasivo: nullableText(row.sujeto_pasivo),
        position: nullableText(row.cargo),
        sujetoActivo: nullableText(row.sujeto_activo),
        sujetoActivoRut: nullableText(row.rut),
        gender: nullableText(row.genero),
        type: nullableText(row.tipo),
        represented: nullableText(row.representado),
        startDate: nullableText(row.fecha_inicio),
        endDate: nullableText(row.fecha_termino),
        duration: nullableText(row.duracion),
        publishedAt: nullableText(row.fecha_publicacion),
        compliance: nullableText(row.cumplimiento),
        solicitudLobbyId: nullableText(row.id_solicitud_lobby),
        current: Number(row.es_vigente) === 1,
      }),
    );
    return Object.freeze({
      items: Object.freeze(items),
      total: totalCount,
      page: query.page,
      limit: query.limit,
    });
  } finally {
    conn.releaseReadOnly(handle);
  }
}
