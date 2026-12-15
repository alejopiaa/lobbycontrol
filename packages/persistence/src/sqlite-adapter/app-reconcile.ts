import type { DatabaseSync } from "node:sqlite";
import type { AppReconcileResultRecord, AppRemoteMutationRecord } from "../types.js";
import {
  ensureEntityEtagsTable,
  readEntityEtagMapWithOperation,
  writeEntityEtag,
} from "./etags.js";
import {
  assertFileLimit,
  assertWithinDeadline,
  deterministicUuidV4,
  hasTableColumn,
  nullableText,
  quoteIdentifier,
  type SqliteConnectionManager,
} from "./shared.js";

function applyRemoteAppOrder(
  handle: DatabaseSync,
  collection: string,
  payload: Record<string, unknown>,
): boolean {
  const ids = Array.isArray(payload.ids) ? payload.ids : null;
  if (!ids) return false;
  const table =
    collection === "helpdesk_categories"
      ? "asistencia_categorias"
      : collection === "departments"
        ? "direcciones_municipales"
        : null;
  if (!table) return false;
  const stmt = handle.prepare(
    `UPDATE ${quoteIdentifier(table)} SET orden=? WHERE CAST(id AS TEXT)=? AND activo=1`,
  );
  for (const [index, rawId] of ids.entries()) {
    stmt.run(index + 1, String(rawId));
  }
  return true;
}

function applyRemoteCategory(
  handle: DatabaseSync,
  id: number,
  payload: Record<string, unknown>,
): boolean {
  if (payload.deleted === true) {
    handle.prepare("UPDATE asistencia_categorias SET activo=0 WHERE id=?").run(id);
    return true;
  }
  const name = String(payload.nombre ?? payload.name ?? "").trim();
  if (!name) return false;
  const description = nullableText(payload.descripcion ?? payload.description);
  const active = payload.activo === undefined ? 1 : Number(payload.activo) ? 1 : 0;
  const orderRaw = Number(payload.orden ?? payload.order ?? id);
  const order = Number.isFinite(orderRaw) ? Math.trunc(orderRaw) : id;
  const colliding = handle
    .prepare(
      "SELECT id FROM asistencia_categorias WHERE lower(trim(nombre))=lower(trim(?)) AND id<>? LIMIT 1",
    )
    .get(name, id) as { id?: unknown } | undefined;
  if (colliding?.id !== undefined) {
    handle.prepare("DELETE FROM asistencia_categorias WHERE id=?").run(Number(colliding.id));
  }
  handle
    .prepare(
      `INSERT INTO asistencia_categorias(id,nombre,descripcion,activo,orden)
       VALUES(?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET
         nombre=excluded.nombre,
         descripcion=excluded.descripcion,
         activo=excluded.activo,
         orden=excluded.orden`,
    )
    .run(id, name, description, active, order);
  return true;
}

function applyRemoteDepartment(
  handle: DatabaseSync,
  id: number,
  payload: Record<string, unknown>,
): boolean {
  if (payload.deleted === true) {
    handle.prepare("UPDATE direcciones_municipales SET activo=0 WHERE id=?").run(id);
    return true;
  }
  const acronym = String(payload.acronimo ?? payload.acronym ?? "").trim();
  const name = String(payload.nombre ?? payload.name ?? "").trim();
  if (!acronym || !name) return false;
  const active = payload.activo === undefined ? 1 : Number(payload.activo) ? 1 : 0;
  const orderRaw = Number(payload.orden ?? payload.order ?? id);
  const order = Number.isFinite(orderRaw) ? Math.trunc(orderRaw) : id;
  const colliding = handle
    .prepare(
      "SELECT id FROM direcciones_municipales WHERE lower(trim(acronimo))=lower(trim(?)) AND id<>? LIMIT 1",
    )
    .get(acronym, id) as { id?: unknown } | undefined;
  if (colliding?.id !== undefined) {
    handle.prepare("DELETE FROM direcciones_municipales WHERE id=?").run(Number(colliding.id));
  }
  handle
    .prepare(
      `INSERT INTO direcciones_municipales(id,acronimo,nombre,orden,activo)
       VALUES(?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET
         acronimo=excluded.acronimo,
         nombre=excluded.nombre,
         orden=excluded.orden,
         activo=excluded.activo`,
    )
    .run(id, acronym, name, order, active);
  return true;
}

function upsertRemoteContact(
  handle: DatabaseSync,
  id: number,
  payload: Record<string, unknown>,
): boolean {
  const name = String(payload.nombre ?? payload.name ?? "").trim();
  if (!name) return false;
  const department = nullableText(payload.direccion ?? payload.department);
  const email = nullableText(payload.correo ?? payload.email);
  const phone = nullableText(payload.telefono ?? payload.phone);
  const notes = nullableText(payload.notas ?? payload.notes);
  const active = payload.activo === undefined ? 1 : Number(payload.activo) ? 1 : 0;
  const hasUuid = hasTableColumn(handle, "contactos_asistencia", "uuid");
  if (hasUuid) {
    const uuid = nullableText(payload.uuid) ?? deterministicUuidV4(`helpdesk_contacts:${id}`);
    const colliding = handle
      .prepare("SELECT id FROM contactos_asistencia WHERE uuid=? AND id<>? LIMIT 1")
      .get(uuid, id) as { id?: unknown } | undefined;
    if (colliding?.id !== undefined) {
      handle
        .prepare("UPDATE contactos_asistencia SET uuid=NULL WHERE id=?")
        .run(Number(colliding.id));
    }
    handle
      .prepare(
        `INSERT INTO contactos_asistencia(id,uuid,nombre,direccion,correo,telefono,notas,activo)
         VALUES(?,?,?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET
           uuid=COALESCE(excluded.uuid,contactos_asistencia.uuid),
           nombre=excluded.nombre,
           direccion=excluded.direccion,
           correo=excluded.correo,
           telefono=excluded.telefono,
           notas=excluded.notas,
           activo=excluded.activo`,
      )
      .run(id, uuid, name, department, email, phone, notes, active);
  } else {
    handle
      .prepare(
        `INSERT INTO contactos_asistencia(id,nombre,direccion,correo,telefono,notas,activo)
         VALUES(?,?,?,?,?,?,?)
         ON CONFLICT(id) DO UPDATE SET
           nombre=excluded.nombre,
           direccion=excluded.direccion,
           correo=excluded.correo,
           telefono=excluded.telefono,
           notas=excluded.notas,
           activo=excluded.activo`,
      )
      .run(id, name, department, email, phone, notes, active);
  }
  return true;
}

function applyRemoteContact(
  handle: DatabaseSync,
  id: number,
  payload: Record<string, unknown>,
): boolean {
  if (payload.deleted === true) {
    handle.prepare("UPDATE bitacora_asistencias SET contacto_id=NULL WHERE contacto_id=?").run(id);
    handle.prepare("UPDATE contactos_asistencia SET activo=0 WHERE id=?").run(id);
    return true;
  }
  if (Array.isArray(payload.sourceIds) && payload.targetId !== undefined) {
    const targetId = Number.parseInt(String(payload.targetId), 10);
    if (!Number.isSafeInteger(targetId)) return false;
    let targetRow = handle
      .prepare(
        "SELECT id,nombre,direccion,correo,telefono FROM contactos_asistencia WHERE id=? LIMIT 1",
      )
      .get(targetId) as Record<string, unknown> | undefined;
    if (!targetRow) {
      // Si la fusión incluye el snapshot del contacto destino y aún no existe localmente, se inserta primero.
      const snapshotSource =
        typeof payload.targetContact === "object" &&
        payload.targetContact !== null &&
        !Array.isArray(payload.targetContact)
          ? (payload.targetContact as Record<string, unknown>)
          : payload;
      if (upsertRemoteContact(handle, targetId, snapshotSource)) {
        targetRow = handle
          .prepare(
            "SELECT id,nombre,direccion,correo,telefono FROM contactos_asistencia WHERE id=? LIMIT 1",
          )
          .get(targetId) as Record<string, unknown> | undefined;
      }
    }
    if (!targetRow) return false;
    for (const sourceRaw of payload.sourceIds) {
      const sourceId = Number.parseInt(String(sourceRaw), 10);
      if (!Number.isSafeInteger(sourceId) || sourceId === targetId) continue;
      handle
        .prepare(
          `UPDATE bitacora_asistencias
           SET contacto_id=?,
               solicitante_nombre=?,
               solicitante_direccion=COALESCE(?,solicitante_direccion),
               solicitante_correo=COALESCE(?,solicitante_correo),
               solicitante_telefono=COALESCE(?,solicitante_telefono)
           WHERE contacto_id=?`,
        )
        .run(
          targetId,
          String(targetRow.nombre ?? ""),
          nullableText(targetRow.direccion),
          nullableText(targetRow.correo),
          nullableText(targetRow.telefono),
          sourceId,
        );
      handle.prepare("UPDATE contactos_asistencia SET activo=0 WHERE id=?").run(sourceId);
    }
    return true;
  }
  return upsertRemoteContact(handle, id, payload);
}

function applyRemoteEntry(
  handle: DatabaseSync,
  id: number,
  payload: Record<string, unknown>,
): boolean {
  if (payload.deleted === true) {
    handle.prepare("DELETE FROM bitacora_asistencias WHERE id=?").run(id);
    return true;
  }
  const requesterName = String(payload.solicitante_nombre ?? payload.requesterName ?? "").trim();
  const reason = String(payload.motivo_consulta ?? payload.reason ?? "").trim();
  if (!requesterName || !reason) return false;
  const code =
    nullableText(payload.ticket_codigo ?? payload.code) ?? `AST-SP-${String(id).padStart(4, "0")}`;
  const rawContactId = payload.contacto_id ?? payload.contactId;
  const parsedContactId =
    rawContactId !== null && rawContactId !== undefined && String(rawContactId).trim() !== ""
      ? Number.parseInt(String(rawContactId), 10)
      : NaN;
  let contactId: number | null = null;
  if (Number.isSafeInteger(parsedContactId) && parsedContactId > 0) {
    const contactExists = handle
      .prepare("SELECT id FROM contactos_asistencia WHERE id=? LIMIT 1")
      .get(parsedContactId) as { id?: unknown } | undefined;
    if (contactExists?.id !== undefined) contactId = parsedContactId;
  }
  const occurredAt = nullableText(payload.fecha_hora ?? payload.occurredAt);
  const channel = nullableText(payload.canal ?? payload.channel) ?? "telefono";
  const department = nullableText(payload.solicitante_direccion ?? payload.department);
  const email = nullableText(payload.solicitante_correo ?? payload.email);
  const phone = nullableText(payload.solicitante_telefono ?? payload.phone);
  const category = nullableText(payload.categoria ?? payload.category) ?? "Consultas generales";
  const lobbyFolio = nullableText(payload.folio_lobby ?? payload.lobbyFolio);
  const solution = nullableText(payload.solucion_orientacion ?? payload.solution);
  const status = nullableText(payload.estado ?? payload.status) ?? "resuelta";
  const represented = nullableText(payload.representado ?? payload.represented);
  const createdBy = nullableText(payload.creado_por ?? payload.createdBy);
  const hasUuid = hasTableColumn(handle, "bitacora_asistencias", "uuid");
  const uuid = nullableText(payload.uuid) ?? deterministicUuidV4(`helpdesk_entries:${id}`);
  const collidingCode = handle
    .prepare("SELECT id FROM bitacora_asistencias WHERE ticket_codigo=? AND id<>? LIMIT 1")
    .get(code, id) as { id?: unknown } | undefined;
  if (collidingCode?.id !== undefined) {
    handle.prepare("DELETE FROM bitacora_asistencias WHERE id=?").run(Number(collidingCode.id));
  }
  if (hasUuid) {
    const collidingUuid = handle
      .prepare("SELECT id FROM bitacora_asistencias WHERE uuid=? AND id<>? LIMIT 1")
      .get(uuid, id) as { id?: unknown } | undefined;
    if (collidingUuid?.id !== undefined) {
      handle.prepare("DELETE FROM bitacora_asistencias WHERE id=?").run(Number(collidingUuid.id));
    }
  }
  const columns = [
    "id",
    ...(hasUuid ? ["uuid"] : []),
    "ticket_codigo",
    "contacto_id",
    "fecha_hora",
    "canal",
    "solicitante_nombre",
    "solicitante_direccion",
    "solicitante_correo",
    "solicitante_telefono",
    "categoria",
    "folio_lobby",
    "motivo_consulta",
    "solucion_orientacion",
    "estado",
    "representado",
    "creado_por",
  ];
  const values = [
    id,
    ...(hasUuid ? [uuid] : []),
    code,
    contactId,
    occurredAt,
    channel,
    requesterName,
    department,
    email,
    phone,
    category,
    lobbyFolio,
    reason,
    solution,
    status,
    represented,
    createdBy,
  ];
  const updates = columns
    .filter((col) => col !== "id")
    .map((col) => `${col}=excluded.${col}`)
    .join(",");
  handle
    .prepare(
      `INSERT INTO bitacora_asistencias(${columns.join(",")})
       VALUES(${columns.map(() => "?").join(",")})
       ON CONFLICT(id) DO UPDATE SET ${updates}`,
    )
    .run(...values);
  return true;
}

function applyRemoteAudit(
  handle: DatabaseSync,
  id: number,
  payload: Record<string, unknown>,
): boolean {
  if (payload.deleted === true) {
    handle.prepare("DELETE FROM auditoria_semanal WHERE id=?").run(id);
    return true;
  }
  const date = String(payload.fecha ?? payload.occurredAt ?? "").trim();
  if (!date) return false;
  const toInt = (raw: unknown): number => {
    const n = Number(raw ?? 0);
    return Number.isFinite(n) ? Math.trunc(n) : 0;
  };
  const entered = toInt(payload.ingresada ?? payload.entered);
  const accepted = toInt(payload.aceptada ?? payload.accepted);
  const rejected = toInt(payload.rechazada ?? payload.rejected);
  const suspended = toInt(payload.suspendida ?? payload.suspended);
  const cancelled = toInt(payload.cancelada ?? payload.cancelled);
  const delegated = toInt(payload.encomendada ?? payload.delegated);
  const published = toInt(payload.publicada ?? payload.published);
  const total =
    payload.total !== undefined
      ? toInt(payload.total)
      : entered + accepted + rejected + suspended + cancelled + delegated;
  const user = nullableText(payload.usuario ?? payload.user);
  const status = nullableText(payload.estado ?? payload.status) ?? "Cerrado";
  handle
    .prepare(
      `INSERT INTO auditoria_semanal(
         id,fecha,total,ingresada,aceptada,rechazada,suspendida,cancelada,encomendada,publicada,usuario,estado
       ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(id) DO UPDATE SET
         fecha=excluded.fecha,
         total=excluded.total,
         ingresada=excluded.ingresada,
         aceptada=excluded.aceptada,
         rechazada=excluded.rechazada,
         suspendida=excluded.suspendida,
         cancelada=excluded.cancelada,
         encomendada=excluded.encomendada,
         publicada=excluded.publicada,
         usuario=excluded.usuario,
         estado=excluded.estado`,
    )
    .run(
      id,
      date,
      total,
      entered,
      accepted,
      rejected,
      suspended,
      cancelled,
      delegated,
      published,
      user,
      status,
    );
  return true;
}

function applyRemoteAppMutation(handle: DatabaseSync, record: AppRemoteMutationRecord): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(record.payloadJson);
  } catch {
    return false;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
  const payload = parsed as Record<string, unknown>;

  if (record.entityId === "__order__") {
    return applyRemoteAppOrder(handle, record.collection, payload);
  }

  const numericId = Number.parseInt(record.entityId, 10);
  if (!Number.isSafeInteger(numericId) || numericId <= 0) return false;

  switch (record.collection) {
    case "helpdesk_categories":
      return applyRemoteCategory(handle, numericId, payload);
    case "departments":
      return applyRemoteDepartment(handle, numericId, payload);
    case "helpdesk_contacts":
      return applyRemoteContact(handle, numericId, payload);
    case "helpdesk_entries":
      return applyRemoteEntry(handle, numericId, payload);
    case "audit_weekly":
      return applyRemoteAudit(handle, numericId, payload);
    default:
      return false;
  }
}

export function syncAppEntityEtag(
  conn: SqliteConnectionManager,
  file: string,
  collection: string,
  entityId: string,
  etag: string,
  operationId: string,
): void {
  const startedAt = Date.now();
  assertFileLimit(file, conn.limits);
  const handle = conn.openReadWrite(file);
  try {
    ensureEntityEtagsTable(handle);
    handle.exec("BEGIN IMMEDIATE");
    try {
      writeEntityEtag(handle, collection, entityId, etag, operationId);
      handle.exec("COMMIT");
      assertWithinDeadline(startedAt, conn.limits);
    } catch (error) {
      handle.exec("ROLLBACK");
      throw error;
    }
  } finally {
    handle.close();
  }
}

export function reconcileAppMutations(
  conn: SqliteConnectionManager,
  file: string,
  mutations: readonly AppRemoteMutationRecord[],
): AppReconcileResultRecord {
  const startedAt = Date.now();
  assertFileLimit(file, conn.limits);
  if (mutations.length === 0) return Object.freeze({ applied: 0, skipped: 0 });
  const latestByKey = new Map<string, AppRemoteMutationRecord>();
  for (const item of mutations) {
    const key = `${item.collection}:${item.entityId}`;
    const previous = latestByKey.get(key);
    if (!previous || item.committedAt >= previous.committedAt) {
      latestByKey.set(key, item);
    }
  }
  const phaseRank = (item: AppRemoteMutationRecord): number => {
    if (item.entityId === "__order__") return 5;
    switch (item.collection) {
      case "helpdesk_categories":
        return 0;
      case "departments":
        return 1;
      case "helpdesk_contacts":
        return 2;
      case "helpdesk_entries":
        return 3;
      case "audit_weekly":
        return 4;
      default:
        return 9;
    }
  };
  const ordered: AppRemoteMutationRecord[] = [...latestByKey.values()].sort((a, b) => {
    const rankDiff = phaseRank(a) - phaseRank(b);
    if (rankDiff !== 0) return rankDiff;
    return a.committedAt.localeCompare(b.committedAt);
  });

  const handle = conn.openReadWrite(file);
  let applied = 0;
  let skipped = 0;
  try {
    ensureEntityEtagsTable(handle);
    const existingEtags = readEntityEtagMapWithOperation(handle);
    handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
    try {
      for (const record of ordered) {
        const key = `${record.collection}:${record.entityId}`;
        const current = existingEtags.get(key);
        if (current && current.etag === record.etag && current.operationId === record.operationId) {
          skipped += 1;
          continue;
        }
        const appliedRecord = applyRemoteAppMutation(handle, record);
        if (appliedRecord) {
          writeEntityEtag(
            handle,
            record.collection,
            record.entityId,
            record.etag,
            record.operationId,
          );
          applied += 1;
        } else {
          skipped += 1;
        }
      }
      handle.exec("COMMIT");
      assertWithinDeadline(startedAt, conn.limits);
      return Object.freeze({ applied, skipped });
    } catch (error) {
      handle.exec("ROLLBACK");
      throw error;
    }
  } finally {
    handle.close();
  }
}
