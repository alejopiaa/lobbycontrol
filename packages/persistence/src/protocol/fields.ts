import { DATABASE_NAMES, PersistenceError, type DatabaseName } from "../types.js";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function stringField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== "string" || value.length === 0) {
    throw new PersistenceError("REQUEST_INVALID", `El campo ${key} no es válido.`);
  }
  return value;
}

export function nullableStringField(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  if (value === null) return null;
  if (typeof value !== "string" || value.length === 0) {
    throw new PersistenceError("REQUEST_INVALID", `El campo ${key} no es válido.`);
  }
  return value;
}

export function nonNegativeIntegerField(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  if (!Number.isSafeInteger(value) || Number(value) < 0) {
    throw new PersistenceError("REQUEST_INVALID", `El campo ${key} no es válido.`);
  }
  return Number(value);
}

export function queryTextField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== "string" || value.length > 500) {
    throw new PersistenceError("REQUEST_INVALID", `El campo ${key} no es válido.`);
  }
  return value;
}

export function optionalStringField(
  record: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = record[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.length === 0) {
    throw new PersistenceError("REQUEST_INVALID", `El campo ${key} no es válido.`);
  }
  return value;
}

export function nullableBoundedStringField(
  record: Record<string, unknown>,
  key: string,
  maxLength: number,
): string | null {
  const value = record[key];
  if (value === null || value === undefined || value === "") return null;
  if (typeof value !== "string" || value.length > maxLength) {
    throw new PersistenceError("REQUEST_INVALID", `El campo ${key} no es válido.`);
  }
  return value;
}

export function databaseField(record: Record<string, unknown>): DatabaseName {
  const value = stringField(record, "database");
  if (!DATABASE_NAMES.includes(value as DatabaseName)) {
    throw new PersistenceError("REQUEST_INVALID", "La base solicitada no es válida.");
  }
  return value as DatabaseName;
}
