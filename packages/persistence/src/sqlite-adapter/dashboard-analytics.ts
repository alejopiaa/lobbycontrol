import type { DatabaseSync } from "node:sqlite";
import type {
  DashboardAnalyticsQueryRecord,
  DashboardAnalyticsRecord,
  DashboardInboxItemRecord,
  DashboardMonthlyCompliancePointRecord,
  DashboardMonthlyVolumePointRecord,
  DashboardStatusBreakdownItemRecord,
  DashboardSummaryRecord,
  DashboardTodayHearingRecord,
  DashboardTopSubjectItemRecord,
  DashboardYearlyPointRecord,
} from "../types.js";
import { readSubjectCatalog } from "./dashboard-catalog.js";
import { appendDirectionFilterClause } from "./filters.js";
import {
  assertFileLimit,
  assertWithinDeadline,
  daysDiff,
  normalizedSql,
  normalizedText,
  nullableInteger,
  nullableText,
  scalarNumber,
  type SqliteConnectionManager,
} from "./shared.js";

function classifyCompliance(
  complianceStatus: string | null,
  today: string,
  deadline: string | null,
): "in_time" | "overdue" {
  const upper = (complianceStatus ?? "").toUpperCase();
  if (
    upper.includes("FUERA") ||
    upper.includes("VENCID") ||
    upper === "FDP" ||
    upper === "RFP" ||
    upper.includes("FUERA_PLAZO")
  ) {
    return "overdue";
  }
  if (upper.startsWith("PENDIENTE") && deadline) {
    const diff = daysDiff(today, deadline);
    if (diff !== null && diff < 0) return "overdue";
  }
  if (
    upper.includes("DENTRO") ||
    upper.includes("EN_PLAZO") ||
    upper === "DDP" ||
    upper === "RDP"
  ) {
    return "in_time";
  }
  const diff = daysDiff(today, deadline);
  return diff !== null && diff < 0 ? "overdue" : "in_time";
}

export function dashboardSummary(
  conn: SqliteConnectionManager,
  dataFile: string,
  usersFile: string,
  today: string,
  targetRut: string | null,
): DashboardSummaryRecord {
  const startedAt = Date.now();
  assertFileLimit(dataFile, conn.limits);
  assertFileLimit(usersFile, conn.limits);
  const data = conn.openReadOnly(dataFile);
  let users: DatabaseSync | null = null;
  try {
    users = conn.openReadOnly(usersFile);
    const todayPrefix = `${today}%`;
    const requestRow = (
      targetRut
        ? data
            .prepare(
              `SELECT COUNT(*) AS count,
                      COALESCE(SUM(CASE WHEN lower(estado) = 'ingresada' THEN 1 ELSE 0 END), 0) AS received,
                      COALESCE(SUM(CASE WHEN lower(estado) = 'aceptada' AND fecha_agendada LIKE ? THEN 1 ELSE 0 END), 0) AS today
               FROM solicitudes_sh
               WHERE sujeto_pasivo_id IN (
                 SELECT id_sujeto_lobby FROM sujetos_pasivos_sph WHERE rut = ?
               ) OR lower(sujeto_pasivo) IN (
                 SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE rut = ?
               )`,
            )
            .get(todayPrefix, targetRut, targetRut)
        : data
            .prepare(
              `SELECT COUNT(*) AS count,
                      COALESCE(SUM(CASE WHEN lower(estado) = 'ingresada' THEN 1 ELSE 0 END), 0) AS received,
                      COALESCE(SUM(CASE WHEN lower(estado) = 'aceptada' AND fecha_agendada LIKE ? THEN 1 ELSE 0 END), 0) AS today
               FROM solicitudes_sh`,
            )
            .get(todayPrefix)
    ) as { count?: number | bigint; received?: number | bigint; today?: number | bigint };
    const published = targetRut
      ? data
          .prepare(
            `SELECT COUNT(*) AS count FROM publicadas_ph
             WHERE lower(sujeto_pasivo) IN (
               SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE rut = ?
             )`,
          )
          .get(targetRut)
      : data.prepare("SELECT COUNT(*) AS count FROM publicadas_ph").get();
    const passiveSubjects = targetRut
      ? 1
      : scalarNumber(data, "SELECT COUNT(*) FROM sujetos_pasivos_sph");
    assertWithinDeadline(startedAt, conn.limits);
    return Object.freeze({
      users: targetRut ? 1 : scalarNumber(users, "SELECT COUNT(*) FROM usuarios"),
      solicitudes: Number(requestRow.count ?? 0),
      receivedRequests: Number(requestRow.received ?? 0),
      todayHearings: Number(requestRow.today ?? 0),
      publishedHearings: Number((published as { count?: number | bigint } | undefined)?.count ?? 0),
      sujetosPasivos: passiveSubjects,
    });
  } finally {
    conn.releaseReadOnly(users);
    conn.releaseReadOnly(data);
  }
}

export function dashboardAnalytics(
  conn: SqliteConnectionManager,
  dataFile: string,
  today: string,
  query: DashboardAnalyticsQueryRecord,
  targetRut: string | null,
): DashboardAnalyticsRecord {
  const startedAt = Date.now();
  assertFileLimit(dataFile, conn.limits);
  const data = conn.openReadOnly(dataFile);
  try {
    const reqClauses: string[] = [];
    const reqParams: string[] = [];
    const pubClauses: string[] = [];
    const pubParams: string[] = [];

    if (targetRut) {
      reqClauses.push(
        "(sujeto_pasivo_id IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_sph WHERE rut = ?) OR lower(sujeto_pasivo) IN (SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE rut = ?))",
      );
      reqParams.push(targetRut, targetRut);
      pubClauses.push(
        "lower(sujeto_pasivo) IN (SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE rut = ?)",
      );
      pubParams.push(targetRut);
    }

    const globalClauseOffset = reqClauses.length;
    const globalParamOffset = reqParams.length;

    const currentPubNames =
      "SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE id_sujeto_lobby IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes)";
    if (query.validity === "current") {
      reqClauses.push("sujeto_pasivo_id IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes)");
      pubClauses.push(`lower(sujeto_pasivo) IN (${currentPubNames})`);
    } else if (query.validity === "expired") {
      reqClauses.push(
        "(sujeto_pasivo_id IS NULL OR sujeto_pasivo_id NOT IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes))",
      );
      pubClauses.push(`lower(sujeto_pasivo) NOT IN (${currentPubNames})`);
    }

    if (query.sujetoPasivo.trim()) {
      const needle = `%${normalizedText(query.sujetoPasivo.trim())}%`;
      reqClauses.push(`${normalizedSql("sujeto_pasivo")} LIKE ?`);
      reqParams.push(needle);
      pubClauses.push(`${normalizedSql("sujeto_pasivo")} LIKE ?`);
      pubParams.push(needle);
    }

    if (query.position.trim()) {
      const rawPos = query.position.trim();
      const cleanParts = rawPos.split(" - ");
      const normalizedTarget = normalizedText(
        cleanParts.length > 1 ? cleanParts.slice(0, -1).join(" - ").trim() : rawPos,
      );
      const needle = `%${normalizedTarget}%`;
      reqClauses.push(
        `(${normalizedSql("COALESCE(cargo_limpio, '')")} LIKE ? OR ${normalizedSql("COALESCE(cargo, '')")} LIKE ?)`,
      );
      reqParams.push(needle, needle);
      pubClauses.push(`${normalizedSql("COALESCE(cargo, '')")} LIKE ?`);
      pubParams.push(needle);
    }

    if (query.direction?.trim()) {
      appendDirectionFilterClause(data, "solicitudes_sh", query.direction, reqClauses, reqParams);
      appendDirectionFilterClause(data, "publicadas_ph", query.direction, pubClauses, pubParams);
    }

    if (query.dateFrom) {
      reqClauses.push("substr(fecha_ingreso, 1, 10) >= ?");
      reqParams.push(query.dateFrom);
      pubClauses.push("substr(COALESCE(fecha_inicio, fecha_publicacion, ''), 1, 10) >= ?");
      pubParams.push(query.dateFrom);
    }

    if (query.dateTo) {
      reqClauses.push("substr(fecha_ingreso, 1, 10) <= ?");
      reqParams.push(query.dateTo);
      pubClauses.push("substr(COALESCE(fecha_inicio, fecha_publicacion, ''), 1, 10) <= ?");
      pubParams.push(query.dateTo);
    }

    const reqWhere = reqClauses.length > 0 ? `WHERE ${reqClauses.join(" AND ")}` : "";
    const pubWhere = pubClauses.length > 0 ? `WHERE ${pubClauses.join(" AND ")}` : "";

    const requestRows = data
      .prepare(
        `SELECT id, folio_lobby, fecha_ingreso, fecha_respuesta, fecha_agendada,
                sujeto_pasivo, COALESCE(cargo_limpio, cargo) AS cargo_resuelto,
                sujeto_activo, rut, representado,
                estado, fecha_limite_sh, dias_habiles_respuesta, estado_cumplimiento_sh,
                fecha_limite_publicacion
         FROM solicitudes_sh ${reqWhere}
         ORDER BY substr(COALESCE(fecha_ingreso, ''), 1, 10) DESC, id DESC`,
      )
      .all(...reqParams) as Record<string, unknown>[];

    const publishedRows = data
      .prepare(
        `SELECT folio_lobby, fecha_inicio, fecha_publicacion
         FROM publicadas_ph ${pubWhere}`,
      )
      .all(...pubParams) as Record<string, unknown>[];

    const allPublishedFolios = new Set(
      (
        data
          .prepare(
            "SELECT DISTINCT folio_lobby FROM publicadas_ph WHERE folio_lobby IS NOT NULL AND trim(folio_lobby) <> ''",
          )
          .all() as { folio_lobby?: unknown }[]
      )
        .map((row) => String(row.folio_lobby ?? "").trim())
        .filter(Boolean),
    );

    let pending = 0;
    let overduePending = 0;
    let inTimePending = 0;
    let suspended = 0;
    let accepted = 0;
    let rejected = 0;
    let cancelled = 0;
    let delegated = 0;
    let responded = 0;
    let respondedInTime = 0;
    let respondedOverdue = 0;
    let pendingPublication = 0;
    let overduePendingPublication = 0;
    let inTimePendingPublication = 0;
    let nextFutureHearingDate: string | null = null;

    type PendingInboxDraft = Omit<DashboardInboxItemRecord, "materia" | "detalleMateria"> & {
      readonly rawId: number | string;
    };
    const inboxDrafts: PendingInboxDraft[] = [];
    const suspendedDrafts: PendingInboxDraft[] = [];
    const pendingPublicationDrafts: PendingInboxDraft[] = [];
    const todayHearingDrafts: Array<
      Omit<DashboardTodayHearingRecord, "materia" | "detalleMateria"> & {
        readonly rawId: number | string;
      }
    > = [];
    const yearMap = new Map<string, { solicitudes: number; published: number }>();
    const monthVolumeMap = new Map<string, { solicitudes: number; published: number }>();
    const monthComplianceMap = new Map<
      string,
      { inTime: number; overdue: number; respondedOverdue: number; pendingOverdue: number }
    >();
    const subjectMap = new Map<string, number>();

    for (const row of requestRows) {
      const statusRaw = nullableText(row.estado) ?? "";
      const statusLower = statusRaw.trim().toLowerCase();
      const folio = nullableText(row.folio_lobby);
      const entryDate = nullableText(row.fecha_ingreso);
      const responseDeadline = nullableText(row.fecha_limite_sh);
      const publicationDeadline = nullableText(row.fecha_limite_publicacion);
      const scheduledAt = nullableText(row.fecha_agendada);
      const complianceStatus = nullableText(row.estado_cumplimiento_sh);
      const sujetoPasivo = nullableText(row.sujeto_pasivo);
      const position = nullableText(row.cargo_resuelto);
      const sujetoActivo = nullableText(row.sujeto_activo);
      const sujetoActivoRut = nullableText(row.rut);
      const represented = nullableText(row.representado);

      if (sujetoPasivo?.trim()) {
        const name = sujetoPasivo.trim();
        subjectMap.set(name, (subjectMap.get(name) ?? 0) + 1);
      }

      const entryYear = entryDate?.slice(0, 4) ?? "";
      if (/^\d{4}$/.test(entryYear)) {
        const point = yearMap.get(entryYear) ?? { solicitudes: 0, published: 0 };
        point.solicitudes += 1;
        yearMap.set(entryYear, point);
      }

      const entryMonth = entryDate?.slice(0, 7) ?? "";
      if (/^\d{4}-\d{2}$/.test(entryMonth)) {
        const volPoint = monthVolumeMap.get(entryMonth) ?? { solicitudes: 0, published: 0 };
        volPoint.solicitudes += 1;
        monthVolumeMap.set(entryMonth, volPoint);
      }

      const compKind = classifyCompliance(complianceStatus, today, responseDeadline);
      const refMonth = (nullableText(row.fecha_respuesta) ?? entryDate ?? "").slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(refMonth)) {
        const bucket = monthComplianceMap.get(refMonth) ?? {
          inTime: 0,
          overdue: 0,
          respondedOverdue: 0,
          pendingOverdue: 0,
        };
        if (compKind === "overdue") {
          bucket.overdue += 1;
          if (statusLower === "ingresada" || statusLower === "suspendida") {
            bucket.pendingOverdue += 1;
          } else {
            bucket.respondedOverdue += 1;
          }
        } else {
          bucket.inTime += 1;
        }
        monthComplianceMap.set(refMonth, bucket);
      }

      if (statusLower === "ingresada") {
        pending += 1;
        if (compKind === "overdue") overduePending += 1;
        else inTimePending += 1;
        const daysRemaining =
          daysDiff(today, responseDeadline) ?? nullableInteger(row.dias_habiles_respuesta) ?? 0;
        inboxDrafts.push({
          rawId: typeof row.id === "number" || typeof row.id === "string" ? row.id : String(row.id),
          id: String(row.id),
          folio,
          entryDate,
          responseDeadline,
          daysRemaining,
          sujetoPasivo,
          position,
          sujetoActivo,
          sujetoActivoRut,
          represented,
          status: nullableText(row.estado),
          complianceStatus,
          actionKind: "pending_response",
          scheduledDate: scheduledAt,
          publicationDeadline,
        });
      } else if (statusLower === "suspendida") {
        suspended += 1;
        const daysRemaining =
          daysDiff(today, responseDeadline) ?? nullableInteger(row.dias_habiles_respuesta) ?? 0;
        suspendedDrafts.push({
          rawId: typeof row.id === "number" || typeof row.id === "string" ? row.id : String(row.id),
          id: String(row.id),
          folio,
          entryDate,
          responseDeadline,
          daysRemaining,
          sujetoPasivo,
          position,
          sujetoActivo,
          sujetoActivoRut,
          represented,
          status: nullableText(row.estado),
          complianceStatus,
          actionKind: "suspended",
          scheduledDate: scheduledAt,
          publicationDeadline,
        });
      } else {
        if (statusLower === "aceptada") accepted += 1;
        else if (statusLower === "rechazada") rejected += 1;
        else if (statusLower === "cancelada") cancelled += 1;
        else if (statusLower === "encomendada") delegated += 1;

        responded += 1;
        if (compKind === "overdue") respondedOverdue += 1;
        else respondedInTime += 1;

        if (statusLower === "aceptada" && scheduledAt && scheduledAt.trim() !== "-") {
          const cleanScheduled = scheduledAt.trim();
          const cleanDate = cleanScheduled.slice(0, 10);
          if (cleanDate === today && todayHearingDrafts.length < 50) {
            todayHearingDrafts.push({
              rawId:
                typeof row.id === "number" || typeof row.id === "string" ? row.id : String(row.id),
              id: String(row.id),
              folio,
              scheduledAt: cleanScheduled,
              sujetoPasivo,
              position,
              sujetoActivo,
              sujetoActivoRut,
              represented,
              status: nullableText(row.estado),
            });
          } else if (/^\d{4}-\d{2}-\d{2}$/.test(cleanDate) && cleanDate > today) {
            if (!nextFutureHearingDate || cleanScheduled < nextFutureHearingDate) {
              nextFutureHearingDate = cleanScheduled;
            }
          }

          if (!folio || !allPublishedFolios.has(folio.trim())) {
            pendingPublication += 1;
            const pubDiff = daysDiff(today, publicationDeadline);
            if (pubDiff !== null && pubDiff < 0) overduePendingPublication += 1;
            else inTimePendingPublication += 1;

            if (/^\d{4}-\d{2}-\d{2}$/.test(cleanDate) && cleanDate < today) {
              pendingPublicationDrafts.push({
                rawId:
                  typeof row.id === "number" || typeof row.id === "string"
                    ? row.id
                    : String(row.id),
                id: String(row.id),
                folio,
                entryDate,
                responseDeadline,
                daysRemaining: pubDiff ?? 0,
                sujetoPasivo,
                position,
                sujetoActivo,
                sujetoActivoRut,
                represented,
                status: nullableText(row.estado),
                complianceStatus,
                actionKind: "pending_publication",
                scheduledDate: cleanScheduled,
                publicationDeadline,
              });
            }
          }
        }
      }
    }

    const sortAndLimitPending = (list: PendingInboxDraft[]): void => {
      list.sort((a, b) => {
        if (a.daysRemaining !== b.daysRemaining) {
          return a.daysRemaining - b.daysRemaining;
        }
        const dateA = (a.scheduledDate ?? a.entryDate ?? "").slice(0, 10);
        const dateB = (b.scheduledDate ?? b.entryDate ?? "").slice(0, 10);
        if (dateA !== dateB) return dateA.localeCompare(dateB);
        return String(a.id).localeCompare(String(b.id));
      });
      list.splice(10);
    };

    sortAndLimitPending(inboxDrafts);
    sortAndLimitPending(suspendedDrafts);
    sortAndLimitPending(pendingPublicationDrafts);

    todayHearingDrafts.sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));

    for (const pubRow of publishedRows) {
      const pubDate =
        nullableText(pubRow.fecha_inicio) ?? nullableText(pubRow.fecha_publicacion) ?? "";
      const pubYear = pubDate.slice(0, 4);
      if (/^\d{4}$/.test(pubYear)) {
        const point = yearMap.get(pubYear) ?? { solicitudes: 0, published: 0 };
        point.published += 1;
        yearMap.set(pubYear, point);
      }
      const pubMonth = pubDate.slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(pubMonth)) {
        const volPoint = monthVolumeMap.get(pubMonth) ?? { solicitudes: 0, published: 0 };
        volPoint.published += 1;
        monthVolumeMap.set(pubMonth, volPoint);
      }
    }

    const yearlyEvolution: DashboardYearlyPointRecord[] = [...yearMap.entries()]
      .sort(([yearA], [yearB]) => yearA.localeCompare(yearB))
      .slice(-30)
      .map(([year, counts]) => Object.freeze({ year, ...counts }));

    const monthlyEvolution: DashboardMonthlyVolumePointRecord[] = [...monthVolumeMap.entries()]
      .sort(([monthA], [monthB]) => monthA.localeCompare(monthB))
      .slice(-240)
      .map(([month, counts]) => Object.freeze({ month, ...counts }));

    const monthlyCompliance: DashboardMonthlyCompliancePointRecord[] = [
      ...monthComplianceMap.entries(),
    ]
      .sort(([monthA], [monthB]) => monthA.localeCompare(monthB))
      .slice(-240)
      .map(([month, counts]) => Object.freeze({ month, ...counts }));

    const topSujetosPasivos: DashboardTopSubjectItemRecord[] = [...subjectMap.entries()]
      .sort(([, countA], [, countB]) => countB - countA)
      .slice(0, 5)
      .map(([name, count]) => Object.freeze({ name, count }));

    const publishedCount = publishedRows.length;
    const statusBreakdown: DashboardStatusBreakdownItemRecord[] = [
      Object.freeze({ status: "Ingresada", count: pending }),
      Object.freeze({ status: "Aceptada", count: accepted }),
      Object.freeze({ status: "Rechazada", count: rejected }),
      Object.freeze({ status: "Suspendida", count: suspended }),
      Object.freeze({ status: "Cancelada", count: cancelled }),
      Object.freeze({ status: "Encomendada", count: delegated }),
      Object.freeze({ status: "Publicada", count: publishedCount }),
    ];

    const detailMap = new Map<string, { materia: string | null; detalleMateria: string | null }>();
    const detailIds = Array.from(
      new Map(
        [
          ...inboxDrafts,
          ...suspendedDrafts,
          ...pendingPublicationDrafts,
          ...todayHearingDrafts,
        ].map((item) => [item.id, item.rawId]),
      ).values(),
    );
    if (detailIds.length > 0) {
      const placeholders = detailIds.map(() => "?").join(",");
      const detailRows = data
        .prepare(
          `SELECT id, substr(materia, 1, 4000) AS materia_trim,
                  substr(especificacion_materia, 1, 20000) AS especificacion_trim
           FROM solicitudes_sh
           WHERE id IN (${placeholders})`,
        )
        .all(...detailIds) as {
        id?: unknown;
        materia_trim?: unknown;
        especificacion_trim?: unknown;
      }[];
      for (const detailRow of detailRows) {
        detailMap.set(String(detailRow.id ?? ""), {
          materia: nullableText(detailRow.materia_trim),
          detalleMateria: nullableText(detailRow.especificacion_trim),
        });
      }
    }

    const hydrateInbox = (drafts: readonly PendingInboxDraft[]): DashboardInboxItemRecord[] =>
      drafts.map(({ rawId: _rawId, ...item }) => {
        const detail = detailMap.get(item.id);
        return Object.freeze({
          ...item,
          materia: detail?.materia ?? null,
          detalleMateria: detail?.detalleMateria ?? null,
        });
      });

    const inbox = hydrateInbox(inboxDrafts);
    const suspendedInbox = hydrateInbox(suspendedDrafts);
    const pendingPublicationInbox = hydrateInbox(pendingPublicationDrafts);

    const todayHearings: DashboardTodayHearingRecord[] = todayHearingDrafts.map(
      ({ rawId: _rawId, ...item }) => {
        const detail = detailMap.get(item.id);
        return Object.freeze({
          ...item,
          materia: detail?.materia ?? null,
          detalleMateria: detail?.detalleMateria ?? null,
        });
      },
    );

    const globalTotal = (() => {
      if (targetRut === null) {
        return requestRows.length;
      }
      const globalReqClauses = reqClauses.slice(globalClauseOffset);
      const globalReqParams = reqParams.slice(globalParamOffset);
      const globalWhere =
        globalReqClauses.length > 0 ? `WHERE ${globalReqClauses.join(" AND ")}` : "";
      const row = data
        .prepare(`SELECT COUNT(*) AS count FROM solicitudes_sh ${globalWhere}`)
        .get(...globalReqParams) as { count?: number | bigint } | undefined;
      return Number(row?.count ?? 0);
    })();

    assertWithinDeadline(startedAt, conn.limits);
    return Object.freeze({
      total: requestRows.length,
      globalTotal,
      pending,
      overduePending,
      inTimePending,
      suspended,
      accepted,
      rejected,
      cancelled,
      delegated,
      responded,
      respondedInTime,
      respondedOverdue,
      published: publishedCount,
      pendingPublication,
      overduePendingPublication,
      inTimePendingPublication,
      overdueCritical: overduePending + respondedOverdue,
      nextFutureHearingDate,
      inbox: Object.freeze(inbox),
      suspendedInbox: Object.freeze(suspendedInbox),
      pendingPublicationInbox: Object.freeze(pendingPublicationInbox),
      todayHearings: Object.freeze(todayHearings),
      statusBreakdown: Object.freeze(statusBreakdown),
      yearlyEvolution: Object.freeze(yearlyEvolution),
      monthlyEvolution: Object.freeze(monthlyEvolution),
      monthlyCompliance: Object.freeze(monthlyCompliance),
      topSujetosPasivos: Object.freeze(topSujetosPasivos),
      filterCatalog: readSubjectCatalog(data, targetRut),
    });
  } finally {
    conn.releaseReadOnly(data);
  }
}
