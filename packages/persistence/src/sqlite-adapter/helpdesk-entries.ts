import crypto from "node:crypto";
import type {
  HelpdeskEntityDeleteRecord,
  HelpdeskEntityMutationReceiptRecord,
  HelpdeskEntryCreateRecord,
  HelpdeskEntryMutationResultRecord,
  HelpdeskEntryUpdateRecord,
} from "../types.js";
import { ensureEntityEtagsTable, verifyAndAdvanceEntityEtag, writeEntityEtag } from "./etags.js";
import { insertHelpdeskContactRow } from "./helpdesk-contacts.js";
import { readHelpdeskTicketById } from "./helpdesk-read.js";
import {
  assertFileLimit,
  assertWithinDeadline,
  hasTableColumn,
  type SqliteConnectionManager,
} from "./shared.js";

export function helpdeskEntryCreate(
  conn: SqliteConnectionManager,
  file: string,
  input: HelpdeskEntryCreateRecord,
  createdBy: string | null,
  operationId: string,
  publishedEtag?: string,
): HelpdeskEntryMutationResultRecord {
  const startedAt = Date.now();
  assertFileLimit(file, conn.limits);
  const handle = conn.openReadWrite(file);
  try {
    ensureEntityEtagsTable(handle);
    handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
    try {
      const yearMatch = /^(\d{4})/.exec(input.occurredAt.trim());
      const year = yearMatch?.[1] ?? String(new Date().getFullYear());
      const maxRow = handle
        .prepare(
          `SELECT MAX(CAST(substr(ticket_codigo, 10) AS INTEGER)) AS max_seq
           FROM bitacora_asistencias
           WHERE ticket_codigo LIKE ?
             AND length(ticket_codigo) > 9
             AND substr(ticket_codigo, 10) GLOB '[0-9]*'
             AND substr(ticket_codigo, 10) NOT GLOB '*[^0-9]*'`,
        )
        .get(`AST-${year}-%`) as { max_seq?: unknown } | undefined;
      const parsedSeq = Number(maxRow?.max_seq ?? 0);
      const maxSequence = Number.isSafeInteger(parsedSeq) && parsedSeq > 0 ? parsedSeq : 0;
      const ticketCode = `AST-${year}-${String(maxSequence + 1).padStart(4, "0")}`;
      let resolvedContactId: number | string | null = input.contactId;
      if (!resolvedContactId && input.requesterName.trim()) {
        const existingContact = handle
          .prepare(
            "SELECT id FROM contactos_asistencia WHERE activo=1 AND lower(trim(nombre))=lower(trim(?)) LIMIT 1",
          )
          .get(input.requesterName) as { id?: unknown } | undefined;
        if (existingContact?.id !== undefined) {
          resolvedContactId = String(existingContact.id);
        } else {
          const newContactId = insertHelpdeskContactRow(handle, {
            name: input.requesterName.trim(),
            department: input.department?.trim() || null,
            email: input.email?.trim() || null,
            phone: input.phone?.trim() || null,
            notes: null,
          });
          resolvedContactId = newContactId;
          writeEntityEtag(handle, "helpdesk_contacts", newContactId, "1", operationId);
        }
      }
      const hasEntryUuid = hasTableColumn(handle, "bitacora_asistencias", "uuid");
      const entryColumns = [
        ...(hasEntryUuid ? ["uuid"] : []),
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
      const entryValues = [
        ...(hasEntryUuid ? [crypto.randomUUID()] : []),
        ticketCode,
        resolvedContactId,
        input.occurredAt.trim(),
        input.channel.trim(),
        input.requesterName.trim(),
        input.department?.trim() || null,
        input.email?.trim() || null,
        input.phone?.trim() || null,
        input.category.trim(),
        input.lobbyFolio?.trim() || null,
        input.reason.trim(),
        input.solution?.trim() || null,
        input.status.trim(),
        input.represented?.trim() || null,
        createdBy?.trim() || null,
      ];
      const insertResult = handle
        .prepare(
          `INSERT INTO bitacora_asistencias(${entryColumns.join(",")})
           VALUES(${entryColumns.map(() => "?").join(",")})`,
        )
        .run(...entryValues);
      const id = String(insertResult.lastInsertRowid);
      const etag = publishedEtag?.trim() || "1";
      writeEntityEtag(handle, "helpdesk_entries", id, etag, operationId);
      const ticket = readHelpdeskTicketById(handle, id, etag);
      handle.exec("COMMIT");
      assertWithinDeadline(startedAt, conn.limits);
      return Object.freeze({ etag, ticket });
    } catch (error) {
      handle.exec("ROLLBACK");
      throw error;
    }
  } finally {
    handle.close();
  }
}

export function helpdeskEntryUpdate(
  conn: SqliteConnectionManager,
  file: string,
  input: HelpdeskEntryUpdateRecord,
  operationId: string,
  publishedEtag?: string,
): HelpdeskEntryMutationResultRecord {
  const startedAt = Date.now();
  assertFileLimit(file, conn.limits);
  const handle = conn.openReadWrite(file);
  try {
    ensureEntityEtagsTable(handle);
    handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
    try {
      const existing = handle
        .prepare("SELECT id,contacto_id FROM bitacora_asistencias WHERE CAST(id AS TEXT)=? LIMIT 1")
        .get(input.id) as { id?: unknown; contacto_id?: unknown } | undefined;
      const id = existing?.id !== undefined ? String(existing.id) : input.id;
      const etag = verifyAndAdvanceEntityEtag(
        handle,
        "helpdesk_entries",
        id,
        existing !== undefined,
        input.expectedEtag,
        operationId,
        publishedEtag,
      );
      const contactId =
        input.contactId ??
        (existing?.contacto_id !== undefined && existing.contacto_id !== null
          ? String(existing.contacto_id)
          : null);
      handle
        .prepare(
          `UPDATE bitacora_asistencias
           SET contacto_id=?,
               fecha_hora=?,
               canal=?,
               solicitante_nombre=?,
               solicitante_direccion=?,
               solicitante_correo=?,
               solicitante_telefono=?,
               categoria=?,
               folio_lobby=?,
               motivo_consulta=?,
               solucion_orientacion=?,
               estado=?,
               representado=?
           WHERE CAST(id AS TEXT)=?`,
        )
        .run(
          contactId,
          input.occurredAt.trim(),
          input.channel.trim(),
          input.requesterName.trim(),
          input.department?.trim() || null,
          input.email?.trim() || null,
          input.phone?.trim() || null,
          input.category.trim(),
          input.lobbyFolio?.trim() || null,
          input.reason.trim(),
          input.solution?.trim() || null,
          input.status.trim(),
          input.represented?.trim() || null,
          id,
        );
      const ticket = readHelpdeskTicketById(handle, id, etag);
      handle.exec("COMMIT");
      assertWithinDeadline(startedAt, conn.limits);
      return Object.freeze({ etag, ticket });
    } catch (error) {
      handle.exec("ROLLBACK");
      throw error;
    }
  } finally {
    handle.close();
  }
}

export function helpdeskEntryDelete(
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
        .prepare("SELECT id FROM bitacora_asistencias WHERE CAST(id AS TEXT)=? LIMIT 1")
        .get(input.id) as { id?: unknown } | undefined;
      const id = existing?.id !== undefined ? String(existing.id) : input.id;
      const etag = verifyAndAdvanceEntityEtag(
        handle,
        "helpdesk_entries",
        id,
        existing !== undefined,
        input.expectedEtag,
        operationId,
        publishedEtag,
      );
      handle.prepare("DELETE FROM bitacora_asistencias WHERE CAST(id AS TEXT)=?").run(id);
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
