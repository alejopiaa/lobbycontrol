import crypto from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import {
  PersistenceError,
  type HelpdeskContactCreateRecord,
  type HelpdeskContactMergeRecord,
  type HelpdeskContactMergeResultRecord,
  type HelpdeskContactMutationResultRecord,
  type HelpdeskContactUpdateRecord,
  type HelpdeskEntityDeleteRecord,
  type HelpdeskEntityMutationReceiptRecord,
} from "../types.js";
import { ensureEntityEtagsTable, verifyAndAdvanceEntityEtag, writeEntityEtag } from "./etags.js";
import { readHelpdeskContactById } from "./helpdesk-read.js";
import {
  assertFileLimit,
  assertWithinDeadline,
  hasTableColumn,
  nullableText,
  type SqliteConnectionManager,
} from "./shared.js";

export function insertHelpdeskContactRow(
  handle: DatabaseSync,
  row: {
    readonly name: string;
    readonly department: string | null;
    readonly email: string | null;
    readonly phone: string | null;
    readonly notes: string | null;
  },
): string {
  const hasUuid = hasTableColumn(handle, "contactos_asistencia", "uuid");
  const columns = [
    ...(hasUuid ? ["uuid"] : []),
    "nombre",
    "direccion",
    "correo",
    "telefono",
    "notas",
    "activo",
  ];
  const values = [
    ...(hasUuid ? [crypto.randomUUID()] : []),
    row.name,
    row.department,
    row.email,
    row.phone,
    row.notes,
    1,
  ];
  const result = handle
    .prepare(
      `INSERT INTO contactos_asistencia(${columns.join(",")})
       VALUES(${columns.map(() => "?").join(",")})`,
    )
    .run(...values);
  return String(result.lastInsertRowid);
}

export function helpdeskContactCreate(
  conn: SqliteConnectionManager,
  file: string,
  input: HelpdeskContactCreateRecord,
  operationId: string,
  publishedEtag?: string,
): HelpdeskContactMutationResultRecord {
  const startedAt = Date.now();
  assertFileLimit(file, conn.limits);
  const handle = conn.openReadWrite(file);
  try {
    ensureEntityEtagsTable(handle);
    handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
    try {
      const duplicate = handle
        .prepare(
          "SELECT id FROM contactos_asistencia WHERE activo=1 AND lower(trim(nombre))=lower(trim(?)) LIMIT 1",
        )
        .get(input.name) as { id?: unknown } | undefined;
      if (duplicate?.id !== undefined) {
        throw new PersistenceError(
          "DUPLICATE_ENTITY",
          "Ya existe un contacto activo con ese nombre.",
        );
      }
      const id = insertHelpdeskContactRow(handle, {
        name: input.name.trim(),
        department: input.department?.trim() || null,
        email: input.email?.trim() || null,
        phone: input.phone?.trim() || null,
        notes: input.notes?.trim() || null,
      });
      const etag = publishedEtag?.trim() || "1";
      writeEntityEtag(handle, "helpdesk_contacts", id, etag, operationId);
      const contact = readHelpdeskContactById(handle, id, etag);
      handle.exec("COMMIT");
      assertWithinDeadline(startedAt, conn.limits);
      return Object.freeze({ etag, contact });
    } catch (error) {
      handle.exec("ROLLBACK");
      throw error;
    }
  } finally {
    handle.close();
  }
}

export function helpdeskContactUpdate(
  conn: SqliteConnectionManager,
  file: string,
  input: HelpdeskContactUpdateRecord,
  operationId: string,
  publishedEtag?: string,
): HelpdeskContactMutationResultRecord {
  const startedAt = Date.now();
  assertFileLimit(file, conn.limits);
  const handle = conn.openReadWrite(file);
  try {
    ensureEntityEtagsTable(handle);
    handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
    try {
      const existing = handle
        .prepare(
          "SELECT id FROM contactos_asistencia WHERE CAST(id AS TEXT)=? AND activo=1 LIMIT 1",
        )
        .get(input.id) as { id?: unknown } | undefined;
      const id = existing?.id !== undefined ? String(existing.id) : input.id;
      const etag = verifyAndAdvanceEntityEtag(
        handle,
        "helpdesk_contacts",
        id,
        existing !== undefined,
        input.expectedEtag,
        operationId,
        publishedEtag,
      );
      const duplicate = handle
        .prepare(
          "SELECT id FROM contactos_asistencia WHERE activo=1 AND lower(trim(nombre))=lower(trim(?)) AND CAST(id AS TEXT)<>? LIMIT 1",
        )
        .get(input.name, id) as { id?: unknown } | undefined;
      if (duplicate?.id !== undefined) {
        throw new PersistenceError(
          "DUPLICATE_ENTITY",
          "Ya existe otro contacto activo con ese nombre.",
        );
      }
      const hasUpdatedAt = hasTableColumn(handle, "contactos_asistencia", "updated_at");
      handle
        .prepare(
          hasUpdatedAt
            ? `UPDATE contactos_asistencia
               SET nombre=?,direccion=?,correo=?,telefono=?,notas=?,updated_at=strftime('%Y-%m-%dT%H:%M:%SZ', 'now')
               WHERE CAST(id AS TEXT)=?`
            : `UPDATE contactos_asistencia
               SET nombre=?,direccion=?,correo=?,telefono=?,notas=?
               WHERE CAST(id AS TEXT)=?`,
        )
        .run(
          input.name.trim(),
          input.department?.trim() || null,
          input.email?.trim() || null,
          input.phone?.trim() || null,
          input.notes?.trim() || null,
          id,
        );
      handle
        .prepare(
          `UPDATE bitacora_asistencias
           SET solicitante_nombre=?,
               solicitante_direccion=?,
               solicitante_correo=?,
               solicitante_telefono=?
           WHERE CAST(contacto_id AS TEXT)=?`,
        )
        .run(
          input.name.trim(),
          input.department?.trim() || null,
          input.email?.trim() || null,
          input.phone?.trim() || null,
          id,
        );
      const contact = readHelpdeskContactById(handle, id, etag);
      handle.exec("COMMIT");
      assertWithinDeadline(startedAt, conn.limits);
      return Object.freeze({ etag, contact });
    } catch (error) {
      handle.exec("ROLLBACK");
      throw error;
    }
  } finally {
    handle.close();
  }
}

export function helpdeskContactDelete(
  conn: SqliteConnectionManager,
  file: string,
  input: HelpdeskEntityDeleteRecord,
  operationId: string,
  publishedEtag?: string,
): HelpdeskEntityMutationReceiptRecord {
  const startedAt = Date.now();
  assertFileLimit(file, conn.limits);
  const handle = conn.openReadWrite(file);
  try {
    ensureEntityEtagsTable(handle);
    handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
    try {
      const existing = handle
        .prepare(
          "SELECT id FROM contactos_asistencia WHERE CAST(id AS TEXT)=? AND activo=1 LIMIT 1",
        )
        .get(input.id) as { id?: unknown } | undefined;
      const id = existing?.id !== undefined ? String(existing.id) : input.id;
      const etag = verifyAndAdvanceEntityEtag(
        handle,
        "helpdesk_contacts",
        id,
        existing !== undefined,
        input.expectedEtag,
        operationId,
        publishedEtag,
      );
      handle
        .prepare(
          "UPDATE bitacora_asistencias SET contacto_id=NULL WHERE CAST(contacto_id AS TEXT)=?",
        )
        .run(id);
      handle.prepare("UPDATE contactos_asistencia SET activo=0 WHERE CAST(id AS TEXT)=?").run(id);
      handle.exec("COMMIT");
      assertWithinDeadline(startedAt, conn.limits);
      return Object.freeze({ etag });
    } catch (error) {
      handle.exec("ROLLBACK");
      throw error;
    }
  } finally {
    handle.close();
  }
}

export function helpdeskContactMerge(
  conn: SqliteConnectionManager,
  file: string,
  input: HelpdeskContactMergeRecord,
  operationId: string,
  publishedEtag?: string,
): HelpdeskContactMergeResultRecord {
  const startedAt = Date.now();
  assertFileLimit(file, conn.limits);
  const handle = conn.openReadWrite(file);
  try {
    ensureEntityEtagsTable(handle);
    handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
    try {
      const target = handle
        .prepare(
          "SELECT id,nombre,direccion,correo,telefono FROM contactos_asistencia WHERE CAST(id AS TEXT)=? AND activo=1 LIMIT 1",
        )
        .get(input.targetId) as
        | {
            id?: unknown;
            nombre?: unknown;
            direccion?: unknown;
            correo?: unknown;
            telefono?: unknown;
          }
        | undefined;
      const targetId = target?.id !== undefined ? String(target.id) : input.targetId;
      const etag = verifyAndAdvanceEntityEtag(
        handle,
        "helpdesk_contacts",
        targetId,
        target !== undefined,
        input.expectedEtag,
        operationId,
        publishedEtag,
      );
      const uniqueSources = [...new Set(input.sourceIds.filter((id) => id !== targetId))];
      let mergedCount = 0;
      for (const sourceId of uniqueSources) {
        const sourceRow = handle
          .prepare(
            "SELECT id FROM contactos_asistencia WHERE CAST(id AS TEXT)=? AND activo=1 LIMIT 1",
          )
          .get(sourceId) as { id?: unknown } | undefined;
        if (!sourceRow) {
          throw new PersistenceError(
            "ENTITY_NOT_FOUND",
            `El contacto origen ${sourceId} no existe o ya fue inactivado.`,
          );
        }
        handle
          .prepare(
            `UPDATE bitacora_asistencias
             SET contacto_id=?,
                 solicitante_nombre=?,
                 solicitante_direccion=COALESCE(?,solicitante_direccion),
                 solicitante_correo=COALESCE(?,solicitante_correo),
                 solicitante_telefono=COALESCE(?,solicitante_telefono)
             WHERE CAST(contacto_id AS TEXT)=?`,
          )
          .run(
            targetId,
            String(target?.nombre ?? ""),
            nullableText(target?.direccion),
            nullableText(target?.correo),
            nullableText(target?.telefono),
            sourceId,
          );
        handle
          .prepare("UPDATE contactos_asistencia SET activo=0 WHERE CAST(id AS TEXT)=?")
          .run(sourceId);
        mergedCount += 1;
      }
      handle.exec("COMMIT");
      assertWithinDeadline(startedAt, conn.limits);
      return Object.freeze({ etag, targetId, mergedCount });
    } catch (error) {
      handle.exec("ROLLBACK");
      throw error;
    }
  } finally {
    handle.close();
  }
}
