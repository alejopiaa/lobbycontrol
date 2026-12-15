import type { DatabaseSync } from "node:sqlite";
import {
  PersistenceError,
  type HelpdeskCatalogRecord,
  type HelpdeskContactRecord,
  type HelpdeskDepartmentRecord,
  type HelpdeskReadQueryRecord,
  type HelpdeskReadResultRecord,
  type HelpdeskTicketRecord,
} from "../types.js";
import { readEntityEtagMap } from "./etags.js";
import {
  assertFileLimit,
  assertWithinDeadline,
  normalizedSql,
  normalizedText,
  nullableText,
  type SqliteConnectionManager,
} from "./shared.js";

export function readHelpdeskTicketById(
  handle: DatabaseSync,
  id: string,
  etag: string,
): HelpdeskTicketRecord {
  const row = handle
    .prepare(
      `SELECT id,ticket_codigo,fecha_hora,canal,solicitante_nombre,
              solicitante_direccion,solicitante_correo,solicitante_telefono,
              categoria,folio_lobby,motivo_consulta,solucion_orientacion,
              estado,representado,creado_por
       FROM bitacora_asistencias WHERE CAST(id AS TEXT)=? LIMIT 1`,
    )
    .get(id) as Record<string, unknown> | undefined;
  if (!row) {
    throw new PersistenceError("ENTITY_NOT_FOUND", "La atención solicitada no existe.");
  }
  return Object.freeze({
    id: String(row.id),
    code: String(row.ticket_codigo),
    occurredAt: nullableText(row.fecha_hora),
    channel: String(row.canal),
    requesterName: String(row.solicitante_nombre),
    department: nullableText(row.solicitante_direccion),
    email: nullableText(row.solicitante_correo),
    phone: nullableText(row.solicitante_telefono),
    category: String(row.categoria),
    lobbyFolio: nullableText(row.folio_lobby),
    reason: String(row.motivo_consulta),
    solution: nullableText(row.solucion_orientacion),
    status: String(row.estado),
    represented: nullableText(row.representado),
    createdBy: nullableText(row.creado_por),
    etag,
  });
}

export function readHelpdeskContactById(
  handle: DatabaseSync,
  id: string,
  etag: string,
): HelpdeskContactRecord {
  const row = handle
    .prepare(
      `SELECT c.id,c.nombre,c.direccion,c.correo,c.telefono,c.notas,
              (SELECT COUNT(*) FROM bitacora_asistencias b WHERE CAST(b.contacto_id AS TEXT)=CAST(c.id AS TEXT)) total_tickets,
              (SELECT MAX(b.fecha_hora) FROM bitacora_asistencias b WHERE CAST(b.contacto_id AS TEXT)=CAST(c.id AS TEXT)) last_assistance
       FROM contactos_asistencia c
       WHERE CAST(c.id AS TEXT)=? LIMIT 1`,
    )
    .get(id) as Record<string, unknown> | undefined;
  if (!row) {
    throw new PersistenceError("ENTITY_NOT_FOUND", "El contacto solicitado no existe.");
  }
  return Object.freeze({
    id: String(row.id),
    name: String(row.nombre),
    department: nullableText(row.direccion),
    email: nullableText(row.correo),
    phone: nullableText(row.telefono),
    notes: nullableText(row.notas),
    totalTickets: Number(row.total_tickets ?? 0),
    lastAssistanceAt: nullableText(row.last_assistance),
    etag,
  });
}

export function helpdeskRead(
  conn: SqliteConnectionManager,
  file: string,
  query: HelpdeskReadQueryRecord,
): HelpdeskReadResultRecord {
  const startedAt = Date.now();
  assertFileLimit(file, conn.limits);
  const handle = conn.openReadOnly(file);
  const clauses: string[] = [];
  const parameters: string[] = [];
  if (query.ticketSearch.trim()) {
    const value = `%${normalizedText(query.ticketSearch.trim())}%`;
    clauses.push(`(
      ${normalizedSql("b.ticket_codigo")} LIKE ? OR
      ${normalizedSql("b.solicitante_nombre")} LIKE ? OR
      ${normalizedSql("b.motivo_consulta")} LIKE ? OR
      ${normalizedSql("COALESCE(b.folio_lobby, '')")} LIKE ?
    )`);
    parameters.push(value, value, value, value);
  }
  for (const [column, value] of [
    ["b.canal", query.channel],
    ["b.categoria", query.category],
    ["b.solicitante_direccion", query.department ?? ""],
    ["b.estado", query.status],
  ] as const) {
    if (value.trim()) {
      clauses.push(`lower(${column}) = lower(?)`);
      parameters.push(value.trim());
    }
  }
  if (query.dateFrom) {
    clauses.push("date(b.fecha_hora) >= date(?)");
    parameters.push(query.dateFrom);
  }
  if (query.dateTo) {
    clauses.push("date(b.fecha_hora) <= date(?)");
    parameters.push(query.dateTo);
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const offset = (query.page - 1) * query.limit;
  try {
    const count = handle
      .prepare(`SELECT COUNT(*) total FROM bitacora_asistencias b ${where}`)
      .get(...parameters) as Record<string, unknown>;
    const rows = handle
      .prepare(
        `SELECT b.id,b.ticket_codigo,b.fecha_hora,b.canal,b.solicitante_nombre,
                b.solicitante_direccion,b.solicitante_correo,b.solicitante_telefono,
                b.categoria,b.folio_lobby,b.motivo_consulta,b.solucion_orientacion,
                b.estado,b.representado,b.creado_por
         FROM bitacora_asistencias b ${where}
         ORDER BY b.fecha_hora DESC,b.id DESC LIMIT ? OFFSET ?`,
      )
      .all(...parameters, query.limit, offset) as Record<string, unknown>[];
    const summary = handle
      .prepare(
        `SELECT COUNT(*) total,
                COALESCE(SUM(CASE WHEN strftime('%Y-%m',fecha_hora)=strftime('%Y-%m','now','localtime') THEN 1 ELSE 0 END),0) current_month,
                COALESCE(SUM(CASE WHEN lower(estado)='resuelta' THEN 1 ELSE 0 END),0) resolved,
                COALESCE(SUM(CASE WHEN lower(estado)<>'resuelta' THEN 1 ELSE 0 END),0) pending
         FROM bitacora_asistencias`,
      )
      .get() as Record<string, unknown>;
    const contactsCount = handle
      .prepare("SELECT COUNT(*) total FROM contactos_asistencia WHERE activo=1")
      .get() as Record<string, unknown>;
    const topDepartment = handle
      .prepare(
        `SELECT NULLIF(TRIM(solicitante_direccion),'') department,COUNT(*) quantity
         FROM bitacora_asistencias
         WHERE NULLIF(TRIM(solicitante_direccion),'') IS NOT NULL
         GROUP BY department ORDER BY quantity DESC,department LIMIT 1`,
      )
      .get() as Record<string, unknown> | undefined;
    const contactClauses = ["c.activo=1"];
    const contactParameters: string[] = [];
    if (query.contactSearch.trim()) {
      const value = `%${normalizedText(query.contactSearch.trim())}%`;
      contactClauses.push(`(
        ${normalizedSql("c.nombre")} LIKE ? OR
        ${normalizedSql("COALESCE(c.direccion, '')")} LIKE ? OR
        lower(COALESCE(c.correo,'')) LIKE ?
      )`);
      contactParameters.push(value, value, `%${query.contactSearch.trim().toLowerCase()}%`);
    }
    if (query.department?.trim()) {
      contactClauses.push("lower(COALESCE(c.direccion,'')) = lower(?)");
      contactParameters.push(query.department.trim());
    }
    const contactRows = handle
      .prepare(
        `SELECT c.id,c.nombre,c.direccion,c.correo,c.telefono,c.notas,
                (SELECT COUNT(*) FROM bitacora_asistencias b WHERE b.contacto_id=c.id) total_tickets,
                (SELECT MAX(b.fecha_hora) FROM bitacora_asistencias b WHERE b.contacto_id=c.id) last_assistance
         FROM contactos_asistencia c WHERE ${contactClauses.join(" AND ")}
         ORDER BY c.nombre LIMIT 200`,
      )
      .all(...contactParameters) as Record<string, unknown>[];
    const categoryRows = handle
      .prepare(
        "SELECT id,nombre,descripcion,orden FROM asistencia_categorias WHERE activo=1 ORDER BY orden,nombre LIMIT 200",
      )
      .all() as Record<string, unknown>[];
    const departmentRows = handle
      .prepare(
        "SELECT id,acronimo,nombre,orden FROM direcciones_municipales WHERE activo=1 ORDER BY orden,acronimo LIMIT 200",
      )
      .all() as Record<string, unknown>[];
    const etagMap = readEntityEtagMap(handle);
    assertWithinDeadline(startedAt, conn.limits);
    const tickets: HelpdeskTicketRecord[] = rows.map((row) => {
      const id = String(row.id);
      return Object.freeze({
        id,
        code: String(row.ticket_codigo),
        occurredAt: nullableText(row.fecha_hora),
        channel: String(row.canal),
        requesterName: String(row.solicitante_nombre),
        department: nullableText(row.solicitante_direccion),
        email: nullableText(row.solicitante_correo),
        phone: nullableText(row.solicitante_telefono),
        category: String(row.categoria),
        lobbyFolio: nullableText(row.folio_lobby),
        reason: String(row.motivo_consulta),
        solution: nullableText(row.solucion_orientacion),
        status: String(row.estado),
        represented: nullableText(row.representado),
        createdBy: nullableText(row.creado_por),
        etag: etagMap.get(`helpdesk_entries:${id}`) ?? "1",
      });
    });
    const contacts: HelpdeskContactRecord[] = contactRows.map((row) => {
      const id = String(row.id);
      return Object.freeze({
        id,
        name: String(row.nombre),
        department: nullableText(row.direccion),
        email: nullableText(row.correo),
        phone: nullableText(row.telefono),
        notes: nullableText(row.notas),
        totalTickets: Number(row.total_tickets ?? 0),
        lastAssistanceAt: nullableText(row.last_assistance),
        etag: etagMap.get(`helpdesk_contacts:${id}`) ?? "1",
      });
    });
    const categories: HelpdeskCatalogRecord[] = categoryRows.map((row) => {
      const id = String(row.id);
      return Object.freeze({
        id,
        name: String(row.nombre),
        description: nullableText(row.descripcion),
        order: Number(row.orden ?? 0),
        etag: etagMap.get(`helpdesk_categories:${id}`) ?? "1",
      });
    });
    const departments: HelpdeskDepartmentRecord[] = departmentRows.map((row) => {
      const id = String(row.id);
      return Object.freeze({
        id,
        acronym: String(row.acronimo),
        name: String(row.nombre),
        description: null,
        order: Number(row.orden ?? 0),
        etag: etagMap.get(`departments:${id}`) ?? "1",
      });
    });
    return Object.freeze({
      tickets: Object.freeze(tickets),
      total: Number(count.total ?? 0),
      page: query.page,
      limit: query.limit,
      summary: Object.freeze({
        totalTickets: Number(summary.total ?? 0),
        currentMonthTickets: Number(summary.current_month ?? 0),
        resolvedTickets: Number(summary.resolved ?? 0),
        pendingTickets: Number(summary.pending ?? 0),
        totalContacts: Number(contactsCount.total ?? 0),
        topDepartment: nullableText(topDepartment?.department),
      }),
      contacts: Object.freeze(contacts),
      categories: Object.freeze(categories),
      departments: Object.freeze(departments),
      categoriesOrderEtag: etagMap.get("helpdesk_categories:__order__") ?? "1",
      departmentsOrderEtag: etagMap.get("departments:__order__") ?? "1",
    });
  } finally {
    conn.releaseReadOnly(handle);
  }
}
