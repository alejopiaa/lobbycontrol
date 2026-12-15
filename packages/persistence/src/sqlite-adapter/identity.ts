import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  PersistenceError,
  type AdminUserMutationInputRecord,
  type AdminUserRecord,
  type StagedAdminUserMutationRecord,
  type UserAuthorizationRecord,
  type UserRepresentationRecord,
} from "../types.js";
import { backupDatabase } from "./lifecycle.js";
import { scalarNumber, type SqliteConnectionManager } from "./shared.js";

interface UserRow {
  readonly id: string | number;
  readonly correo: string;
  readonly nombres: string | null;
  readonly apellidos: string | null;
  readonly rol: string;
  readonly rut: string | null;
  readonly asistido_rut: string | null;
}

function authorizationRecord(
  row: UserRow,
  representedRut: string | null,
  representedName: string | null,
): UserAuthorizationRecord {
  return Object.freeze({
    userId: String(row.id),
    email: row.correo.trim().toLowerCase(),
    displayName: [row.nombres, row.apellidos].filter(Boolean).join(" ").trim() || row.correo,
    role: row.rol,
    representedRut,
    representedName,
  });
}

function readUserRow(conn: SqliteConnectionManager, file: string, email: string): UserRow | null {
  const handle = conn.openReadOnly(file);
  try {
    return (
      (handle
        .prepare(
          `SELECT id, correo, nombres, apellidos, rol, rut, asistido_rut
           FROM usuarios WHERE lower(trim(correo)) = ? LIMIT 1`,
        )
        .get(email.trim().toLowerCase()) as UserRow | undefined) ?? null
    );
  } finally {
    conn.releaseReadOnly(handle);
  }
}

function readSubjectName(conn: SqliteConnectionManager, file: string, rut: string): string | null {
  const handle = conn.openReadOnly(file);
  try {
    const row = handle
      .prepare("SELECT nombre FROM sujetos_pasivos_sph WHERE rut = ? LIMIT 1")
      .get(rut) as { nombre: string } | undefined;
    return row?.nombre?.trim() || null;
  } finally {
    conn.releaseReadOnly(handle);
  }
}

/**
 * Clona `users.db` a staging y aplica una mutación de usuario validando política mínima de administración y unicidad.
 *
 * @param conn - Gestor de conexiones SQLite.
 * @param source - Ruta de `users.db` activa.
 * @param destination - Ruta temporal `.db` en staging nombrada con UUID de operación.
 * @param input - Operación create/update/delete solicitada y operador actual.
 * @returns Nombre del archivo en staging, usuario resultante y si requiere reautenticación.
 */
export async function stageAdminUserMutation(
  conn: SqliteConnectionManager,
  source: string,
  destination: string,
  input: AdminUserMutationInputRecord,
): Promise<StagedAdminUserMutationRecord> {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      path.basename(destination, ".db"),
    )
  ) {
    throw new PersistenceError("REQUEST_INVALID", "El identificador de operación no es válido.");
  }
  await backupDatabase(conn, "users", source, destination);
  const handle = new DatabaseSync(destination);
  const currentEmail = input.currentEmail.trim().toLowerCase();
  let committed = false;
  let closed = false;
  try {
    handle.exec("PRAGMA foreign_keys=ON; BEGIN IMMEDIATE");
    let previous: Record<string, unknown> | undefined;
    if (input.type !== "create") {
      if (!input.id || !/^[1-9][0-9]{0,17}$/.test(input.id)) {
        throw new PersistenceError("USER_INVALID", "El usuario seleccionado no es válido.");
      }
      previous = handle
        .prepare("SELECT id,correo,nombres,apellidos,rol,rut,asistido_rut FROM usuarios WHERE id=?")
        .get(Number(input.id)) as Record<string, unknown> | undefined;
      if (!previous) throw new PersistenceError("USER_NOT_FOUND", "No se encontró el usuario.");
    }
    if (input.type === "delete") {
      if (String(previous?.correo).trim().toLowerCase() === currentEmail) {
        throw new PersistenceError("USER_INVALID", "No puedes eliminar tu propio usuario.");
      }
      handle.prepare("DELETE FROM usuarios WHERE id=?").run(Number(input.id));
    } else {
      const email = (input.email ?? "").trim().toLowerCase();
      const firstNames = (input.firstNames ?? "").trim();
      const lastNames = input.lastNames?.trim() ?? "";
      const role = input.role;
      const rut = input.rut?.trim() ?? "";
      const assistedRuts = input.assistedRuts?.trim() ?? "";
      if (
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        email.length > 254 ||
        !firstNames ||
        firstNames.length > 254 ||
        lastNames.length > 254 ||
        !role ||
        !["Administrador", "Auditor", "Analista", "Sujeto Pasivo", "Asistente técnico"].includes(
          role,
        ) ||
        rut.length > 32 ||
        assistedRuts.length > 4096
      ) {
        throw new PersistenceError("USER_INVALID", "Revisa los datos del usuario.");
      }
      if (input.type === "create") {
        const result = handle
          .prepare(
            "INSERT INTO usuarios(correo,nombres,apellidos,rol,rut,asistido_rut) VALUES(?,?,?,?,?,?)",
          )
          .run(email, firstNames, lastNames, role, rut, assistedRuts);
        input = { ...input, id: String(result.lastInsertRowid) };
      } else {
        handle
          .prepare(
            "UPDATE usuarios SET correo=?,nombres=?,apellidos=?,rol=?,rut=?,asistido_rut=? WHERE id=?",
          )
          .run(email, firstNames, lastNames, role, rut, assistedRuts, Number(input.id));
      }
    }
    const policy = handle
      .prepare("SELECT id,correo FROM usuarios WHERE rol='Administrador'")
      .all() as Record<string, unknown>[];
    const duplicate = handle
      .prepare("SELECT 1 FROM usuarios GROUP BY lower(trim(correo)) HAVING count(*)>1 LIMIT 1")
      .get();
    const invalidAdmin = policy.some(
      (admin) =>
        typeof admin.correo !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(admin.correo),
    );
    if (policy.length < 1 || invalidAdmin || duplicate) {
      throw new PersistenceError(
        "USERS_POLICY_INVALID",
        "La operación debe conservar al menos un administrador y correos únicos.",
      );
    }
    handle.exec("COMMIT");
    committed = true;
    const row =
      input.type === "delete"
        ? undefined
        : (handle
            .prepare(
              "SELECT id,correo,nombres,apellidos,rol,rut,asistido_rut FROM usuarios WHERE id=?",
            )
            .get(Number(input.id)) as Record<string, unknown> | undefined);
    const email = row ? String(row.correo) : "";
    const role = row ? String(row.rol) : "";
    const user = row
      ? Object.freeze({
          id: String(row.id),
          email,
          firstNames: String(row.nombres ?? "") || null,
          lastNames: String(row.apellidos ?? "") || null,
          name: `${String(row.nombres ?? "")} ${String(row.apellidos ?? "")}`.trim() || email,
          role: role as AdminUserRecord["role"],
          rut: String(row.rut ?? "") || null,
          assistedRuts: String(row.asistido_rut ?? "") || null,
        })
      : null;
    return Object.freeze({
      fileName: path.basename(destination),
      user,
      requiresLogin: Boolean(
        previous &&
        String(previous.correo).trim().toLowerCase() === currentEmail &&
        user &&
        (user.email.toLowerCase() !== currentEmail || user.role !== "Administrador"),
      ),
    });
  } catch (error) {
    if (!committed) {
      try {
        handle.exec("ROLLBACK");
      } catch {
        /* transaction may not have started */
      }
    }
    handle.close();
    closed = true;
    fs.rmSync(destination, { force: true });
    throw error;
  } finally {
    if (!closed) handle.close();
  }
}

export function findUserAuthorization(
  conn: SqliteConnectionManager,
  usersFile: string,
  dataFile: string,
  email: string,
): UserAuthorizationRecord | null {
  const row = readUserRow(conn, usersFile, email);
  if (!row) return null;
  const representedRut =
    row.rol === "Sujeto Pasivo"
      ? row.rut?.trim() || null
      : row.rol === "Asistente técnico"
        ? row.asistido_rut?.split(",")[0]?.trim() || null
        : null;
  const representedName = representedRut ? readSubjectName(conn, dataFile, representedRut) : null;
  if (representedRut && !representedName) {
    throw new PersistenceError("REPRESENTATION_INVALID", "La representación inicial no existe.");
  }
  return authorizationRecord(row, representedRut, representedName);
}

export function switchUserRepresentation(
  conn: SqliteConnectionManager,
  usersFile: string,
  dataFile: string,
  email: string,
  targetRut: string | null,
  targetName: string | null,
): UserAuthorizationRecord | null {
  const row = readUserRow(conn, usersFile, email);
  if (!row) return null;
  if (!targetRut) {
    return row.rol === "Administrador" ? authorizationRecord(row, null, null) : null;
  }
  const allowed =
    row.rol === "Administrador" ||
    (row.rol === "Sujeto Pasivo" && row.rut?.trim() === targetRut) ||
    (row.rol === "Asistente técnico" &&
      (row.asistido_rut ?? "")
        .split(",")
        .map((rut) => rut.trim())
        .includes(targetRut));
  if (!allowed) return null;
  const authoritativeName = readSubjectName(conn, dataFile, targetRut);
  if (!authoritativeName || (targetName && authoritativeName !== targetName.trim())) return null;
  return authorizationRecord(row, targetRut, authoritativeName);
}

export function listUserRepresentations(
  conn: SqliteConnectionManager,
  usersFile: string,
  dataFile: string,
  email: string,
): readonly UserRepresentationRecord[] {
  const row = readUserRow(conn, usersFile, email);
  if (!row) return [];

  const isAdmin = row.rol === "Administrador";
  const isAssistant = row.rol === "Asistente técnico";
  if (!isAdmin && !isAssistant) return [];

  const allowed = isAssistant
    ? [
        ...new Set(
          (row.asistido_rut ?? "")
            .split(",")
            .map((rut) => rut.trim())
            .filter(Boolean),
        ),
      ].slice(0, 1_000)
    : [];
  if (isAssistant && allowed.length === 0) return [];

  const handle = conn.openReadOnly(dataFile);
  try {
    const scopeCondition = isAdmin
      ? "TRIM(COALESCE(rut, '')) <> '' AND TRIM(COALESCE(nombre, '')) <> ''"
      : `TRIM(COALESCE(rut, '')) <> '' AND TRIM(COALESCE(nombre, '')) <> '' AND rut IN (${allowed.map(() => "?").join(", ")})`;
    const rows = handle
      .prepare(
        `SELECT rut, nombre FROM sujetos_pasivos_sph
         WHERE rowid IN (
           SELECT MIN(rowid)
           FROM sujetos_pasivos_sph
           WHERE ${scopeCondition}
           GROUP BY rut
         )
         ORDER BY TRIM(nombre) COLLATE NOCASE ASC, TRIM(rut) ASC
         LIMIT 10000`,
      )
      .all(...allowed) as { rut: string; nombre: string }[];
    return rows
      .map((subject) => Object.freeze({ rut: subject.rut.trim(), name: subject.nombre.trim() }))
      .sort(
        (a, b) =>
          a.name
            .replace(/\s+/g, " ")
            .trim()
            .localeCompare(b.name.replace(/\s+/g, " ").trim(), "es", { sensitivity: "base" }) ||
          a.rut.localeCompare(b.rut),
      );
  } finally {
    conn.releaseReadOnly(handle);
  }
}

export function countUsers(conn: SqliteConnectionManager, file: string): number {
  const handle = conn.openReadOnly(file);
  try {
    return scalarNumber(handle, "SELECT COUNT(*) FROM usuarios");
  } finally {
    conn.releaseReadOnly(handle);
  }
}
