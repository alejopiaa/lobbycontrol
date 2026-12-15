import {
  PersistenceError,
  type HelpdeskCategoryCreateRecord,
  type HelpdeskCategoryMutationResultRecord,
  type HelpdeskCategoryUpdateRecord,
  type HelpdeskDepartmentCreateRecord,
  type HelpdeskDepartmentMutationResultRecord,
  type HelpdeskDepartmentUpdateRecord,
  type HelpdeskEntityDeleteRecord,
  type HelpdeskEntityMutationReceiptRecord,
  type HelpdeskReorderRecord,
} from "../types.js";
import { ensureEntityEtagsTable, verifyAndAdvanceEntityEtag, writeEntityEtag } from "./etags.js";
import { assertFileLimit, assertWithinDeadline, type SqliteConnectionManager } from "./shared.js";

export function helpdeskCategoryCreate(
  conn: SqliteConnectionManager,
  file: string,
  input: HelpdeskCategoryCreateRecord,
  operationId: string,
  publishedEtag?: string,
): HelpdeskCategoryMutationResultRecord {
  const startedAt = Date.now();
  assertFileLimit(file, conn.limits);
  const handle = conn.openReadWrite(file);
  try {
    ensureEntityEtagsTable(handle);
    handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
    try {
      const duplicate = handle
        .prepare(
          "SELECT id,activo FROM asistencia_categorias WHERE lower(trim(nombre))=lower(trim(?)) LIMIT 1",
        )
        .get(input.name) as { id?: unknown; activo?: unknown } | undefined;
      if (duplicate && Number(duplicate.activo ?? 0) === 1) {
        throw new PersistenceError(
          "DUPLICATE_ENTITY",
          "Ya existe una categoría activa con ese nombre.",
        );
      }
      const orderRow = handle
        .prepare(
          "SELECT COALESCE(MAX(orden),0)+1 next_order FROM asistencia_categorias WHERE activo=1",
        )
        .get() as { next_order?: unknown } | undefined;
      const nextOrder = Number(orderRow?.next_order ?? 1);
      let id: string;
      if (duplicate?.id !== undefined) {
        id = String(duplicate.id);
        handle
          .prepare(
            "UPDATE asistencia_categorias SET nombre=?,descripcion=?,activo=1,orden=? WHERE CAST(id AS TEXT)=?",
          )
          .run(input.name.trim(), input.description?.trim() || null, nextOrder, id);
      } else {
        const insertResult = handle
          .prepare(
            "INSERT INTO asistencia_categorias(nombre,descripcion,activo,orden) VALUES(?,?,1,?)",
          )
          .run(input.name.trim(), input.description?.trim() || null, nextOrder);
        id = String(insertResult.lastInsertRowid);
      }
      const etag = publishedEtag?.trim() || "1";
      writeEntityEtag(handle, "helpdesk_categories", id, etag, operationId);
      const category = Object.freeze({
        id,
        name: input.name.trim(),
        description: input.description?.trim() || null,
        order: nextOrder,
        etag,
      });
      handle.exec("COMMIT");
      assertWithinDeadline(startedAt, conn.limits);
      return Object.freeze({ etag, category });
    } catch (error) {
      handle.exec("ROLLBACK");
      throw error;
    }
  } finally {
    handle.close();
  }
}

export function helpdeskCategoryUpdate(
  conn: SqliteConnectionManager,
  file: string,
  input: HelpdeskCategoryUpdateRecord,
  operationId: string,
  publishedEtag?: string,
): HelpdeskCategoryMutationResultRecord {
  const startedAt = Date.now();
  assertFileLimit(file, conn.limits);
  const handle = conn.openReadWrite(file);
  try {
    ensureEntityEtagsTable(handle);
    handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
    try {
      const existing = handle
        .prepare(
          "SELECT id,nombre,orden FROM asistencia_categorias WHERE CAST(id AS TEXT)=? AND activo=1 LIMIT 1",
        )
        .get(input.id) as { id?: unknown; nombre?: unknown; orden?: unknown } | undefined;
      const id = existing?.id !== undefined ? String(existing.id) : input.id;
      const etag = verifyAndAdvanceEntityEtag(
        handle,
        "helpdesk_categories",
        id,
        existing !== undefined,
        input.expectedEtag,
        operationId,
        publishedEtag,
      );
      const duplicate = handle
        .prepare(
          "SELECT id FROM asistencia_categorias WHERE activo=1 AND lower(trim(nombre))=lower(trim(?)) AND CAST(id AS TEXT)<>? LIMIT 1",
        )
        .get(input.name, id) as { id?: unknown } | undefined;
      if (duplicate?.id !== undefined) {
        throw new PersistenceError(
          "DUPLICATE_ENTITY",
          "Ya existe otra categoría activa con ese nombre.",
        );
      }
      const previousName = String(existing?.nombre ?? "");
      handle
        .prepare("UPDATE asistencia_categorias SET nombre=?,descripcion=? WHERE CAST(id AS TEXT)=?")
        .run(input.name.trim(), input.description?.trim() || null, id);
      if (previousName && previousName.toLowerCase() !== input.name.trim().toLowerCase()) {
        handle
          .prepare(
            "UPDATE bitacora_asistencias SET categoria=? WHERE lower(trim(categoria))=lower(trim(?))",
          )
          .run(input.name.trim(), previousName);
      }
      const category = Object.freeze({
        id,
        name: input.name.trim(),
        description: input.description?.trim() || null,
        order: Number(existing?.orden ?? 1),
        etag,
      });
      handle.exec("COMMIT");
      assertWithinDeadline(startedAt, conn.limits);
      return Object.freeze({ etag, category });
    } catch (error) {
      handle.exec("ROLLBACK");
      throw error;
    }
  } finally {
    handle.close();
  }
}

export function helpdeskCategoryDelete(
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
          "SELECT id FROM asistencia_categorias WHERE CAST(id AS TEXT)=? AND activo=1 LIMIT 1",
        )
        .get(input.id) as { id?: unknown } | undefined;
      const id = existing?.id !== undefined ? String(existing.id) : input.id;
      const etag = verifyAndAdvanceEntityEtag(
        handle,
        "helpdesk_categories",
        id,
        existing !== undefined,
        input.expectedEtag,
        operationId,
        publishedEtag,
      );
      handle.prepare("UPDATE asistencia_categorias SET activo=0 WHERE CAST(id AS TEXT)=?").run(id);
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

export function helpdeskCategoryReorder(
  conn: SqliteConnectionManager,
  file: string,
  input: HelpdeskReorderRecord,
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
      const etag = verifyAndAdvanceEntityEtag(
        handle,
        "helpdesk_categories",
        "__order__",
        true,
        input.expectedEtag,
        operationId,
        publishedEtag,
      );
      const updateOrder = handle.prepare(
        "UPDATE asistencia_categorias SET orden=? WHERE CAST(id AS TEXT)=? AND activo=1",
      );
      for (const [index, categoryId] of input.ids.entries()) {
        updateOrder.run(index + 1, categoryId);
      }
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

export function helpdeskDepartmentCreate(
  conn: SqliteConnectionManager,
  file: string,
  input: HelpdeskDepartmentCreateRecord,
  operationId: string,
  publishedEtag?: string,
): HelpdeskDepartmentMutationResultRecord {
  const startedAt = Date.now();
  assertFileLimit(file, conn.limits);
  const handle = conn.openReadWrite(file);
  try {
    ensureEntityEtagsTable(handle);
    handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
    try {
      const duplicate = handle
        .prepare(
          `SELECT id,activo FROM direcciones_municipales
           WHERE lower(trim(acronimo))=lower(trim(?)) OR lower(trim(nombre))=lower(trim(?))
           LIMIT 1`,
        )
        .get(input.acronym, input.name) as { id?: unknown; activo?: unknown } | undefined;
      if (duplicate && Number(duplicate.activo ?? 0) === 1) {
        throw new PersistenceError(
          "DUPLICATE_ENTITY",
          "Ya existe una dirección municipal activa con ese acrónimo o nombre.",
        );
      }
      const orderRow = handle
        .prepare(
          "SELECT COALESCE(MAX(orden),0)+1 next_order FROM direcciones_municipales WHERE activo=1",
        )
        .get() as { next_order?: unknown } | undefined;
      const nextOrder = Number(orderRow?.next_order ?? 1);
      let id: string;
      if (duplicate?.id !== undefined) {
        id = String(duplicate.id);
        handle
          .prepare(
            "UPDATE direcciones_municipales SET acronimo=?,nombre=?,orden=?,activo=1 WHERE CAST(id AS TEXT)=?",
          )
          .run(input.acronym.trim(), input.name.trim(), nextOrder, id);
      } else {
        const insertResult = handle
          .prepare(
            "INSERT INTO direcciones_municipales(acronimo,nombre,orden,activo) VALUES(?,?,?,1)",
          )
          .run(input.acronym.trim(), input.name.trim(), nextOrder);
        id = String(insertResult.lastInsertRowid);
      }
      const etag = publishedEtag?.trim() || "1";
      writeEntityEtag(handle, "departments", id, etag, operationId);
      const department = Object.freeze({
        id,
        acronym: input.acronym.trim(),
        name: input.name.trim(),
        description: null,
        order: nextOrder,
        etag,
      });
      handle.exec("COMMIT");
      assertWithinDeadline(startedAt, conn.limits);
      return Object.freeze({ etag, department });
    } catch (error) {
      handle.exec("ROLLBACK");
      throw error;
    }
  } finally {
    handle.close();
  }
}

export function helpdeskDepartmentUpdate(
  conn: SqliteConnectionManager,
  file: string,
  input: HelpdeskDepartmentUpdateRecord,
  operationId: string,
  publishedEtag?: string,
): HelpdeskDepartmentMutationResultRecord {
  const startedAt = Date.now();
  assertFileLimit(file, conn.limits);
  const handle = conn.openReadWrite(file);
  try {
    ensureEntityEtagsTable(handle);
    handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
    try {
      const existing = handle
        .prepare(
          "SELECT id,orden FROM direcciones_municipales WHERE CAST(id AS TEXT)=? AND activo=1 LIMIT 1",
        )
        .get(input.id) as { id?: unknown; orden?: unknown } | undefined;
      const id = existing?.id !== undefined ? String(existing.id) : input.id;
      const etag = verifyAndAdvanceEntityEtag(
        handle,
        "departments",
        id,
        existing !== undefined,
        input.expectedEtag,
        operationId,
        publishedEtag,
      );
      const duplicate = handle
        .prepare(
          `SELECT id FROM direcciones_municipales
           WHERE activo=1 AND (lower(trim(acronimo))=lower(trim(?)) OR lower(trim(nombre))=lower(trim(?)))
             AND CAST(id AS TEXT)<>?
           LIMIT 1`,
        )
        .get(input.acronym, input.name, id) as { id?: unknown } | undefined;
      if (duplicate?.id !== undefined) {
        throw new PersistenceError(
          "DUPLICATE_ENTITY",
          "Ya existe otra dirección municipal activa con ese acrónimo o nombre.",
        );
      }
      handle
        .prepare("UPDATE direcciones_municipales SET acronimo=?,nombre=? WHERE CAST(id AS TEXT)=?")
        .run(input.acronym.trim(), input.name.trim(), id);
      const department = Object.freeze({
        id,
        acronym: input.acronym.trim(),
        name: input.name.trim(),
        description: null,
        order: Number(existing?.orden ?? 1),
        etag,
      });
      handle.exec("COMMIT");
      assertWithinDeadline(startedAt, conn.limits);
      return Object.freeze({ etag, department });
    } catch (error) {
      handle.exec("ROLLBACK");
      throw error;
    }
  } finally {
    handle.close();
  }
}

export function helpdeskDepartmentDelete(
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
          "SELECT id FROM direcciones_municipales WHERE CAST(id AS TEXT)=? AND activo=1 LIMIT 1",
        )
        .get(input.id) as { id?: unknown } | undefined;
      const id = existing?.id !== undefined ? String(existing.id) : input.id;
      const etag = verifyAndAdvanceEntityEtag(
        handle,
        "departments",
        id,
        existing !== undefined,
        input.expectedEtag,
        operationId,
        publishedEtag,
      );
      handle
        .prepare("UPDATE direcciones_municipales SET activo=0 WHERE CAST(id AS TEXT)=?")
        .run(id);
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

export function helpdeskDepartmentReorder(
  conn: SqliteConnectionManager,
  file: string,
  input: HelpdeskReorderRecord,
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
      const etag = verifyAndAdvanceEntityEtag(
        handle,
        "departments",
        "__order__",
        true,
        input.expectedEtag,
        operationId,
        publishedEtag,
      );
      const updateOrder = handle.prepare(
        "UPDATE direcciones_municipales SET orden=? WHERE CAST(id AS TEXT)=? AND activo=1",
      );
      for (const [index, departmentId] of input.ids.entries()) {
        updateOrder.run(index + 1, departmentId);
      }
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
