import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  classifyPositionDirection,
  EVALUATION_COMMITTEE_KEY,
  getLastChileanBusinessDayOfMonth,
  resolveDirectionKeyFilter,
} from "@lobbycontrol/contracts";
import type { SolicitudListQueryRecord, SolicitudTabCountsQueryRecord } from "../types.js";
import {
  cleanPositionLabel,
  localTodayIso,
  normalizedSql,
  normalizedText,
  nullableText,
  pushChunkedIn,
} from "./shared.js";

interface CachedRequestSearchRow {
  readonly rowid: number;
  readonly folioLower: string;
  readonly passiveNorm: string;
  readonly activeNorm: string;
  readonly matterNorm: string;
  readonly searchBlob: string;
}

interface CachedPublishedSearchRow {
  readonly rowid: number;
  readonly folioLower: string;
  readonly lobbyIdLower: string;
  readonly passiveNorm: string;
  readonly activeNorm: string;
  readonly matterNorm: string;
  readonly matterDetailNorm: string;
  readonly searchBlob: string;
}

interface DataSearchCacheEntry {
  readonly dataFile: string;
  readonly stamp: string;
  requests?: readonly CachedRequestSearchRow[];
  published?: readonly CachedPublishedSearchRow[];
}

/** Mantiene índice en memoria normalizado sin tildes e invalidado por tamaño, `mtime` e inodo. */
export class DataSearchCache {
  private entry: DataSearchCacheEntry | null = null;

  private getEntry(dataFile: string): DataSearchCacheEntry {
    const resolvedFile = path.resolve(dataFile);
    const stat = fs.statSync(resolvedFile);
    const stamp = `${stat.size}:${Math.trunc(stat.mtimeMs)}:${stat.ino}`;
    if (this.entry?.dataFile === resolvedFile && this.entry.stamp === stamp) {
      return this.entry;
    }
    const created: DataSearchCacheEntry = { dataFile: resolvedFile, stamp };
    this.entry = created;
    return created;
  }

  private getRequestRows(
    handle: DatabaseSync,
    dataFile: string,
  ): readonly CachedRequestSearchRow[] {
    const entry = this.getEntry(dataFile);
    if (entry.requests) return entry.requests;
    const rawRows = handle
      .prepare(
        `SELECT rowid AS _rid, folio_lobby, sujeto_pasivo, sujeto_activo, rut,
                representado, materia, especificacion_materia
         FROM solicitudes_sh`,
      )
      .all() as Record<string, unknown>[];
    const cached: CachedRequestSearchRow[] = rawRows.map((row) => {
      const folioLower = String(row.folio_lobby ?? "").toLowerCase();
      const passiveNorm = normalizedText(String(row.sujeto_pasivo ?? ""));
      const activeNorm = [
        normalizedText(String(row.sujeto_activo ?? "")),
        normalizedText(String(row.representado ?? "")),
        String(row.rut ?? "").toLowerCase(),
      ].join("\0");
      const matterNorm = [
        normalizedText(String(row.materia ?? "")),
        normalizedText(String(row.especificacion_materia ?? "")),
      ].join("\0");
      return {
        rowid: Number(row._rid),
        folioLower,
        passiveNorm,
        activeNorm,
        matterNorm,
        searchBlob: `${folioLower}\0${passiveNorm}\0${activeNorm}\0${matterNorm}`,
      };
    });
    entry.requests = cached;
    return cached;
  }

  private getPublishedRows(
    handle: DatabaseSync,
    dataFile: string,
  ): readonly CachedPublishedSearchRow[] {
    const entry = this.getEntry(dataFile);
    if (entry.published) return entry.published;
    const rawRows = handle
      .prepare(
        `SELECT rowid AS _rid, id_lobby, folio_lobby, sujeto_pasivo, sujeto_activo, rut,
                representado, materia, especificacion_materia
         FROM publicadas_ph`,
      )
      .all() as Record<string, unknown>[];
    const cached: CachedPublishedSearchRow[] = rawRows.map((row) => {
      const folioLower = String(row.folio_lobby ?? "").toLowerCase();
      const lobbyIdLower =
        row.id_lobby === null || row.id_lobby === undefined
          ? ""
          : String(row.id_lobby).toLowerCase();
      const passiveNorm = normalizedText(String(row.sujeto_pasivo ?? ""));
      const activeNorm = [
        normalizedText(String(row.sujeto_activo ?? "")),
        normalizedText(String(row.representado ?? "")),
        String(row.rut ?? "").toLowerCase(),
      ].join("\0");
      const matterDetailNorm = normalizedText(String(row.especificacion_materia ?? ""));
      const matterNorm = `${normalizedText(String(row.materia ?? ""))}\0${matterDetailNorm}`;
      return {
        rowid: Number(row._rid),
        folioLower,
        lobbyIdLower,
        passiveNorm,
        activeNorm,
        matterNorm,
        matterDetailNorm,
        searchBlob: `${folioLower}\0${lobbyIdLower}\0${passiveNorm}\0${activeNorm}\0${matterNorm}`,
      };
    });
    entry.published = cached;
    return cached;
  }

  public matchRequestTextRowids(
    handle: DatabaseSync,
    dataFile: string,
    query: Pick<
      SolicitudListQueryRecord,
      "folio" | "sujetoPasivo" | "sujetoActivo" | "materia" | "search"
    >,
  ): number[] | null {
    const folioNeedle = query.folio.trim().toLowerCase();
    const passiveNeedle = query.sujetoPasivo.trim()
      ? normalizedText(query.sujetoPasivo.trim())
      : "";
    const activeNeedle = query.sujetoActivo.trim() ? normalizedText(query.sujetoActivo.trim()) : "";
    const matterNeedle = query.materia.trim() ? normalizedText(query.materia.trim()) : "";
    const searchNeedle = query.search?.trim() ? normalizedText(query.search.trim()) : "";

    if (!folioNeedle && !passiveNeedle && !activeNeedle && !matterNeedle && !searchNeedle) {
      return null;
    }

    const rows = this.getRequestRows(handle, dataFile);
    const matched: number[] = [];
    for (const row of rows) {
      if (folioNeedle && !row.folioLower.includes(folioNeedle)) continue;
      if (passiveNeedle && !row.passiveNorm.includes(passiveNeedle)) continue;
      if (activeNeedle && !row.activeNorm.includes(activeNeedle)) continue;
      if (matterNeedle && !row.matterNorm.includes(matterNeedle)) continue;
      if (searchNeedle && !row.searchBlob.includes(searchNeedle)) continue;
      matched.push(row.rowid);
    }
    return matched.length === rows.length ? null : matched;
  }

  public matchPublishedTextRowids(
    handle: DatabaseSync,
    dataFile: string,
    query: Pick<
      SolicitudListQueryRecord,
      "folio" | "sujetoPasivo" | "sujetoActivo" | "materia" | "search"
    >,
  ): number[] | null {
    const folioNeedle = query.folio.trim().toLowerCase();
    const passiveNeedle = query.sujetoPasivo.trim()
      ? normalizedText(query.sujetoPasivo.trim())
      : "";
    const activeNeedle = query.sujetoActivo.trim() ? normalizedText(query.sujetoActivo.trim()) : "";
    const matterTokens = normalizedText(query.materia.trim()).split(/\s+/).filter(Boolean);
    const searchNeedle = query.search?.trim() ? normalizedText(query.search.trim()) : "";

    if (
      !folioNeedle &&
      !passiveNeedle &&
      !activeNeedle &&
      matterTokens.length === 0 &&
      !searchNeedle
    ) {
      return null;
    }

    const rows = this.getPublishedRows(handle, dataFile);
    const matched: number[] = [];
    for (const row of rows) {
      if (
        folioNeedle &&
        !row.folioLower.includes(folioNeedle) &&
        !row.lobbyIdLower.includes(folioNeedle)
      ) {
        continue;
      }
      if (passiveNeedle && !row.passiveNorm.includes(passiveNeedle)) continue;
      if (activeNeedle && !row.activeNorm.includes(activeNeedle)) continue;
      if (
        matterTokens.length > 0 &&
        !matterTokens.every((token) => row.matterNorm.includes(token))
      ) {
        continue;
      }
      if (searchNeedle && !row.searchBlob.includes(searchNeedle)) continue;
      matched.push(row.rowid);
    }
    return matched.length === rows.length ? null : matched;
  }
}

export function buildRequestComplianceClause(
  rawCompliance: string | undefined,
  cutoffIso: string,
  pendingPubMode: boolean,
): { readonly sql: string; readonly parameters: readonly string[] } | null {
  if (!rawCompliance?.trim()) return null;
  const comp = rawCompliance.trim().toLowerCase();
  const isOutOfTimeFilter = comp.includes("fuera") || comp === "fdp" || comp === "rfp";
  const isInTimeFilter = comp.includes("plazo") || comp === "ddp" || comp === "rdp";
  if (!isOutOfTimeFilter && !isInTimeFilter) return null;

  const baseOverdueClause = `(
    upper(COALESCE(estado_cumplimiento_sh, '')) IN ('FDP', 'RFP', 'FUERA_PLAZO', 'PENDIENTE_VENCIDA', 'PENDIENTE_FUERA_PLAZO')
    OR lower(COALESCE(estado_cumplimiento_sh, '')) LIKE '%fuera%'
    OR lower(COALESCE(estado_cumplimiento_sh, '')) LIKE '%vencid%'
    OR (
      lower(COALESCE(estado, '')) = 'ingresada'
      AND fecha_limite_sh IS NOT NULL
      AND length(trim(fecha_limite_sh)) >= 10
      AND substr(trim(fecha_limite_sh), 1, 10) < ?
    )
  )`;

  if (pendingPubMode) {
    const overduePubClause = `(${baseOverdueClause} OR (
      fecha_limite_publicacion IS NOT NULL
      AND length(trim(fecha_limite_publicacion)) >= 10
      AND substr(trim(fecha_limite_publicacion), 1, 10) < ?
    ))`;
    return {
      sql: isOutOfTimeFilter ? overduePubClause : `NOT ${overduePubClause}`,
      parameters: [cutoffIso, cutoffIso],
    };
  }

  return {
    sql: isOutOfTimeFilter ? baseOverdueClause : `NOT ${baseOverdueClause}`,
    parameters: [cutoffIso],
  };
}

export function appendDirectionFilterClause(
  handle: DatabaseSync,
  table: "solicitudes_sh" | "publicadas_ph" | "viajes_vh" | "donativos_dh" | "sujetos_pasivos_sph",
  rawDirection: string | undefined,
  clauses: string[],
  parameters: string[],
): void {
  const trimmed = rawDirection?.trim() ?? "";
  if (!trimmed) return;
  const targetKey = resolveDirectionKeyFilter(trimmed);
  if (!targetKey) return;

  if (table === "solicitudes_sh") {
    const rows = handle
      .prepare(
        "SELECT DISTINCT cargo_limpio, cargo FROM solicitudes_sh WHERE cargo_limpio IS NOT NULL OR cargo IS NOT NULL",
      )
      .all() as { cargo_limpio?: unknown; cargo?: unknown }[];
    const matchedClean = new Set<string>();
    const matchedRawFallback = new Set<string>();
    for (const row of rows) {
      const cleanVal = nullableText(row.cargo_limpio);
      const rawVal = nullableText(row.cargo);
      // Clasifica únicamente por cargo; la pertenencia por código de licitación se evalúa aparte en SQL.
      const classified = classifyPositionDirection(cleanVal ?? rawVal, null);
      if (classified?.key !== targetKey) continue;
      if (cleanVal) matchedClean.add(cleanVal);
      else if (rawVal) matchedRawFallback.add(rawVal);
    }
    const subClauses: string[] = [];
    if (matchedClean.size > 0) {
      pushChunkedIn("cargo_limpio", [...matchedClean], subClauses, parameters);
    }
    if (matchedRawFallback.size > 0) {
      pushChunkedIn(
        "((cargo_limpio IS NULL OR TRIM(cargo_limpio) = '') AND cargo",
        [...matchedRawFallback],
        subClauses,
        parameters,
        ")",
      );
    }
    if (targetKey === EVALUATION_COMMITTEE_KEY) {
      subClauses.push("NULLIF(TRIM(codigo_licitacion), '') IS NOT NULL");
      clauses.push(subClauses.length > 0 ? `(${subClauses.join(" OR ")})` : "1 = 0");
    } else {
      clauses.push(
        subClauses.length > 0
          ? `((codigo_licitacion IS NULL OR TRIM(codigo_licitacion) = '') AND (${subClauses.join(" OR ")}))`
          : "1 = 0",
      );
    }
    return;
  }

  const rows = handle
    .prepare(`SELECT DISTINCT cargo FROM ${table} WHERE cargo IS NOT NULL`)
    .all() as { cargo?: unknown }[];
  const matched = new Set<string>();
  for (const row of rows) {
    const rawVal = nullableText(row.cargo);
    if (!rawVal) continue;
    if (classifyPositionDirection(rawVal)?.key === targetKey) {
      matched.add(rawVal);
    }
  }
  if (matched.size === 0) {
    clauses.push("1 = 0");
    return;
  }
  const subClauses: string[] = [];
  pushChunkedIn("cargo", [...matched], subClauses, parameters);
  clauses.push(
    subClauses.length === 1 ? (subClauses[0] ?? "1 = 0") : `(${subClauses.join(" OR ")})`,
  );
}

export function buildRequestFilterParts(
  handle: DatabaseSync,
  searchCache: DataSearchCache,
  dataFile: string,
  query: SolicitudTabCountsQueryRecord &
    Pick<
      SolicitudListQueryRecord,
      "pendingPublication" | "pendingPublicationDateMode" | "boardStage"
    >,
  targetRut: string | null,
  options: {
    readonly includeStatusAndStage: boolean;
    readonly complianceClause: {
      readonly sql: string;
      readonly parameters: readonly string[];
    } | null;
  },
): {
  readonly where: string;
  readonly parameters: string[];
  readonly whereWithoutDate: string;
  readonly parametersWithoutDate: string[];
  readonly effectiveDateExpr: string;
  readonly pendingPubSql: string;
  readonly emptyMatch: boolean;
} {
  const clauses: string[] = [];
  const parameters: string[] = [];
  const pendingPubSql = `(
    lower(estado) = 'aceptada'
    AND fecha_agendada IS NOT NULL AND trim(fecha_agendada) NOT IN ('', '-')
    AND (folio_lobby IS NULL OR trim(folio_lobby) = '' OR folio_lobby NOT IN (
      SELECT folio_lobby FROM publicadas_ph WHERE folio_lobby IS NOT NULL AND trim(folio_lobby) <> ''
    ))
  )`;

  const matchedRowids = searchCache.matchRequestTextRowids(handle, dataFile, query);
  if (matchedRowids !== null) {
    if (matchedRowids.length === 0) {
      return {
        where: "",
        parameters: [],
        whereWithoutDate: "",
        parametersWithoutDate: [],
        effectiveDateExpr: "substr(fecha_ingreso, 1, 10)",
        pendingPubSql,
        emptyMatch: true,
      };
    }
    clauses.push("rowid IN (SELECT value FROM json_each(?))");
    parameters.push(JSON.stringify(matchedRowids));
  }

  if (targetRut) {
    clauses.push(`(
      sujeto_pasivo_id IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_sph WHERE rut = ?)
      OR lower(sujeto_pasivo) IN (SELECT lower(nombre) FROM sujetos_pasivos_sph WHERE rut = ?)
    )`);
    parameters.push(targetRut, targetRut);
  }
  if (query.position?.trim()) {
    const cleanPos = normalizedText(cleanPositionLabel(query.position));
    const needle = `%${cleanPos}%`;
    clauses.push(
      `(${normalizedSql("COALESCE(cargo_limpio, '')")} LIKE ? OR ${normalizedSql("COALESCE(cargo, '')")} LIKE ?)`,
    );
    parameters.push(needle, needle);
  }
  appendDirectionFilterClause(handle, "solicitudes_sh", query.direction, clauses, parameters);
  if (options.complianceClause) {
    clauses.push(options.complianceClause.sql);
    parameters.push(...options.complianceClause.parameters);
  }

  if (options.includeStatusAndStage) {
    const normalizedStatuses = (query.statuses ?? [])
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    if (query.boardStage === "scheduled_future") {
      const todayIso = localTodayIso();
      clauses.push(`lower(estado) = 'aceptada'
        AND fecha_agendada IS NOT NULL
        AND trim(fecha_agendada) NOT IN ('', '-')
        AND substr(trim(fecha_agendada), 1, 10) >= ?`);
      parameters.push(todayIso);
    } else if (query.boardStage === "pending_publication_past") {
      const todayIso = localTodayIso();
      clauses.push(`lower(estado) = 'aceptada'
        AND fecha_agendada IS NOT NULL AND trim(fecha_agendada) NOT IN ('', '-')
        AND substr(trim(fecha_agendada), 1, 10) < ?
        AND (folio_lobby IS NULL OR trim(folio_lobby) = '' OR folio_lobby NOT IN (
          SELECT folio_lobby FROM publicadas_ph WHERE folio_lobby IS NOT NULL AND trim(folio_lobby) <> ''
        ))`);
      parameters.push(todayIso);
    } else if (normalizedStatuses.length > 0) {
      const placeholders = normalizedStatuses.map(() => "lower(?)").join(", ");
      const statusBranches = [`lower(estado) IN (${placeholders})`];
      parameters.push(...normalizedStatuses);
      if (query.pendingPublication) {
        statusBranches.push(pendingPubSql);
      }
      clauses.push(`(${statusBranches.join(" OR ")})`);
    } else if (query.pendingPublication) {
      clauses.push(pendingPubSql);
    }

    if (normalizedStatuses.length === 0 && query.status.trim()) {
      clauses.push("lower(estado) = lower(?)");
      parameters.push(query.status.trim());
    }
  }

  if (query.validity === "current") {
    clauses.push("sujeto_pasivo_id IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes)");
  } else if (query.validity === "expired") {
    clauses.push(
      "(sujeto_pasivo_id IS NULL OR sujeto_pasivo_id NOT IN (SELECT id_sujeto_lobby FROM sujetos_pasivos_vigentes))",
    );
  }

  const whereWithoutDate = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  const parametersWithoutDate = [...parameters];

  let effectiveDateExpr: string;
  if (query.pendingPublicationDateMode === "by_status_deadline") {
    handle.function(
      "lc_pub_deadline_from_scheduled",
      { deterministic: true },
      (rawScheduled: unknown): string | null => {
        if (typeof rawScheduled !== "string") return null;
        const iso = rawScheduled.trim().slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
        const year = Number.parseInt(iso.slice(0, 4), 10);
        const monthIndex = Number.parseInt(iso.slice(5, 7), 10) - 1;
        const deadline = getLastChileanBusinessDayOfMonth(year, monthIndex);
        return `${deadline.getUTCFullYear()}-${String(deadline.getUTCMonth() + 1).padStart(2, "0")}-${String(deadline.getUTCDate()).padStart(2, "0")}`;
      },
    );
    const cleanIso = (column: string): string =>
      `(CASE WHEN ${column} IS NOT NULL AND length(trim(${column})) >= 10 AND substr(trim(${column}), 1, 10) GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' THEN substr(trim(${column}), 1, 10) ELSE NULL END)`;
    // Regla de Reportes por estado: Ingresada -> DDL; Aceptada/Pendiente -> DDL pub.; Suspendida -> último día hábil mes agendado; resto -> ingreso.
    effectiveDateExpr = `(CASE
      WHEN lower(COALESCE(estado, '')) = 'ingresada' THEN ${cleanIso("fecha_limite_sh")}
      WHEN lower(COALESCE(estado, '')) = 'aceptada' OR ${pendingPubSql} THEN ${cleanIso("fecha_limite_publicacion")}
      WHEN lower(COALESCE(estado, '')) = 'suspendida' THEN COALESCE(${cleanIso("fecha_limite_publicacion")}, lc_pub_deadline_from_scheduled(fecha_agendada))
      ELSE ${cleanIso("fecha_ingreso")}
    END)`;
  } else if (query.pendingPublicationDateMode === "scheduled") {
    effectiveDateExpr = `CASE WHEN ${pendingPubSql} THEN substr(trim(fecha_agendada), 1, 10) ELSE substr(fecha_ingreso, 1, 10) END`;
  } else {
    effectiveDateExpr = "substr(fecha_ingreso, 1, 10)";
  }

  if (query.dateFrom || query.dateTo) {
    if (query.pendingPublicationDateMode === "by_status_deadline") {
      clauses.push(`(${effectiveDateExpr}) IS NOT NULL`);
    }
    if (query.dateFrom) {
      clauses.push(`${effectiveDateExpr} >= ?`);
      parameters.push(query.dateFrom);
    }
    if (query.dateTo) {
      clauses.push(`${effectiveDateExpr} <= ?`);
      parameters.push(query.dateTo);
    }
  }

  return {
    where: clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "",
    parameters,
    whereWithoutDate,
    parametersWithoutDate,
    effectiveDateExpr,
    pendingPubSql,
    emptyMatch: false,
  };
}
