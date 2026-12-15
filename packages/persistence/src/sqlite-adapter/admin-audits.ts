import type {
  AdminAuditCreateRecord,
  AdminAuditMutationResultRecord,
  AdminAuditUpdateRecord,
  HelpdeskEntityDeleteRecord,
  HelpdeskEntityMutationReceiptRecord,
} from "../types.js";
import { ensureEntityEtagsTable, verifyAndAdvanceEntityEtag, writeEntityEtag } from "./etags.js";
import {
  assertFileLimit,
  assertWithinDeadline,
  nullableText,
  type SqliteConnectionManager,
} from "./shared.js";

export function auditCreate(
  conn: SqliteConnectionManager,
  file: string,
  input: AdminAuditCreateRecord,
  user: string | null,
  operationId: string,
  publishedEtag?: string,
): AdminAuditMutationResultRecord {
  const startedAt = Date.now();
  assertFileLimit(file, conn.limits);
  const handle = conn.openReadWrite(file);
  try {
    ensureEntityEtagsTable(handle);
    handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
    try {
      const total =
        input.entered +
        input.accepted +
        input.rejected +
        input.suspended +
        input.cancelled +
        input.delegated;
      const insertResult = handle
        .prepare(
          `INSERT INTO auditoria_semanal(
             fecha,total,ingresada,aceptada,rechazada,suspendida,
             cancelada,encomendada,publicada,usuario,estado
           ) VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
        )
        .run(
          input.occurredAt.trim(),
          total,
          input.entered,
          input.accepted,
          input.rejected,
          input.suspended,
          input.cancelled,
          input.delegated,
          input.published,
          user?.trim() || null,
          input.status.trim(),
        );
      const id = String(insertResult.lastInsertRowid);
      const etag = publishedEtag?.trim() || "1";
      writeEntityEtag(handle, "audit_weekly", id, etag, operationId);
      const audit = Object.freeze({
        id,
        occurredAt: input.occurredAt.trim(),
        total,
        entered: input.entered,
        accepted: input.accepted,
        rejected: input.rejected,
        suspended: input.suspended,
        cancelled: input.cancelled,
        delegated: input.delegated,
        published: input.published,
        user: user?.trim() || null,
        status: input.status.trim(),
        etag,
      });
      handle.exec("COMMIT");
      assertWithinDeadline(startedAt, conn.limits);
      return Object.freeze({ etag, audit });
    } catch (error) {
      handle.exec("ROLLBACK");
      throw error;
    }
  } finally {
    handle.close();
  }
}

export function auditUpdate(
  conn: SqliteConnectionManager,
  file: string,
  input: AdminAuditUpdateRecord,
  user: string | null,
  operationId: string,
  publishedEtag?: string,
): AdminAuditMutationResultRecord {
  const startedAt = Date.now();
  assertFileLimit(file, conn.limits);
  const handle = conn.openReadWrite(file);
  try {
    ensureEntityEtagsTable(handle);
    handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
    try {
      const existing = handle
        .prepare("SELECT id,usuario FROM auditoria_semanal WHERE CAST(id AS TEXT)=? LIMIT 1")
        .get(input.id) as { id?: unknown; usuario?: unknown } | undefined;
      const id = existing?.id !== undefined ? String(existing.id) : input.id;
      const etag = verifyAndAdvanceEntityEtag(
        handle,
        "audit_weekly",
        id,
        existing !== undefined,
        input.expectedEtag,
        operationId,
        publishedEtag,
      );
      const total =
        input.entered +
        input.accepted +
        input.rejected +
        input.suspended +
        input.cancelled +
        input.delegated;
      const resolvedUser = user?.trim() || nullableText(existing?.usuario);
      handle
        .prepare(
          `UPDATE auditoria_semanal
           SET fecha=?,
               total=?,
               ingresada=?,
               aceptada=?,
               rechazada=?,
               suspendida=?,
               cancelada=?,
               encomendada=?,
               publicada=?,
               usuario=?,
               estado=?
           WHERE CAST(id AS TEXT)=?`,
        )
        .run(
          input.occurredAt.trim(),
          total,
          input.entered,
          input.accepted,
          input.rejected,
          input.suspended,
          input.cancelled,
          input.delegated,
          input.published,
          resolvedUser,
          input.status.trim(),
          id,
        );
      const audit = Object.freeze({
        id,
        occurredAt: input.occurredAt.trim(),
        total,
        entered: input.entered,
        accepted: input.accepted,
        rejected: input.rejected,
        suspended: input.suspended,
        cancelled: input.cancelled,
        delegated: input.delegated,
        published: input.published,
        user: resolvedUser,
        status: input.status.trim(),
        etag,
      });
      handle.exec("COMMIT");
      assertWithinDeadline(startedAt, conn.limits);
      return Object.freeze({ etag, audit });
    } catch (error) {
      handle.exec("ROLLBACK");
      throw error;
    }
  } finally {
    handle.close();
  }
}

export function auditDelete(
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
        .prepare("SELECT id FROM auditoria_semanal WHERE CAST(id AS TEXT)=? LIMIT 1")
        .get(input.id) as { id?: unknown } | undefined;
      const id = existing?.id !== undefined ? String(existing.id) : input.id;
      const etag = verifyAndAdvanceEntityEtag(
        handle,
        "audit_weekly",
        id,
        existing !== undefined,
        input.expectedEtag,
        operationId,
        publishedEtag,
      );
      handle.prepare("DELETE FROM auditoria_semanal WHERE CAST(id AS TEXT)=?").run(id);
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
