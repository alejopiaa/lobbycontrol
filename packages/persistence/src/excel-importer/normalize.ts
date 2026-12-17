import crypto from "node:crypto";
import {
  getChileanBusinessDaysDiff,
  getLastChileanBusinessDayOfMonth,
  parseIsoDateAsUtc,
} from "@lobbycontrol/contracts";
import type { ParsedExcelCellValue } from "./types.js";

export function parseExcelDate(serial: ParsedExcelCellValue): string {
  if (serial === undefined || serial === null || serial === "") return "";
  if (typeof serial === "number") {
    if (!Number.isFinite(serial)) return "";
    // 25569 corresponde a los días transcurridos entre la época 1900 de Excel y el 1970-01-01 Unix.
    const utcDays = serial - 25569;
    const date = new Date(Math.round(utcDays * 86_400_000));
    if (Number.isNaN(date.getTime())) return "";
    const yyyy = date.getUTCFullYear();
    const mm = String(date.getUTCMonth() + 1).padStart(2, "0");
    const dd = String(date.getUTCDate()).padStart(2, "0");
    const hh = String(date.getUTCHours()).padStart(2, "0");
    const min = String(date.getUTCMinutes()).padStart(2, "0");
    if (serial % 1 !== 0) {
      return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
    }
    return `${yyyy}-${mm}-${dd}`;
  }
  const str = String(serial).trim();
  if (!str) return "";
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[\sT]+(\d{1,2}):(\d{1,2}))?/.exec(str);
  if (isoMatch) {
    const y = isoMatch[1];
    const m = String(isoMatch[2]).padStart(2, "0");
    const d = String(isoMatch[3]).padStart(2, "0");
    if (isoMatch[4] !== undefined) {
      const hh = String(isoMatch[4]).padStart(2, "0");
      const min = String(isoMatch[5] || "00").padStart(2, "0");
      return `${y}-${m}-${d} ${hh}:${min}`;
    }
    return `${y}-${m}-${d}`;
  }
  const latinMatch = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[\sT]+(\d{1,2}):(\d{1,2}))?/.exec(str);
  if (latinMatch) {
    const d = String(latinMatch[1]).padStart(2, "0");
    const m = String(latinMatch[2]).padStart(2, "0");
    const y = latinMatch[3];
    if (latinMatch[4] !== undefined) {
      const hh = String(latinMatch[4]).padStart(2, "0");
      const min = String(latinMatch[5] || "00").padStart(2, "0");
      return `${y}-${m}-${d} ${hh}:${min}`;
    }
    return `${y}-${m}-${d}`;
  }
  return str;
}

export function normalizeStatus(statusString: ParsedExcelCellValue): string {
  if (statusString === undefined || statusString === null) return "Pendiente";
  const clean = String(statusString).trim().toLowerCase();
  if (clean === "") return "Pendiente";
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

export function getCargoClean(cargoString: ParsedExcelCellValue): string {
  if (cargoString === undefined || cargoString === null) return "No definido";
  const str = String(cargoString).trim();
  if (str === "") return "No definido";
  const parts = str.split(" - ");
  if (parts.length > 1) {
    return parts.slice(0, -1).join(" - ").trim();
  }
  return str;
}

export function getPublishedDelay(startDate: string, fechaPublicacion: string): number {
  const startUtc = parseIsoDateAsUtc(startDate);
  const pubUtc = parseIsoDateAsUtc(fechaPublicacion);
  if (!startUtc || !pubUtc) return 0;
  const deadline = getLastChileanBusinessDayOfMonth(
    startUtc.getUTCFullYear(),
    startUtc.getUTCMonth(),
  );
  const diff = getChileanBusinessDaysDiff(deadline, pubUtc);
  return diff > 0 ? diff : 0;
}

export function parseMonto(val: ParsedExcelCellValue): number {
  if (typeof val === "number") return Number.isNaN(val) ? 0 : Math.round(val);
  if (!val) return 0;
  const clean = String(val).replace(/[^\d-]/g, "");
  const num = Number.parseInt(clean, 10);
  return Number.isNaN(num) ? 0 : num;
}

export function parseIntegerOrNull(val: ParsedExcelCellValue): number | null {
  if (val === null || val === undefined || val === "") return null;
  const num = Number.parseInt(String(val), 10);
  return Number.isNaN(num) ? null : num;
}

export function calculateHashFromValues(valuesArray: readonly unknown[]): string {
  const hash = crypto.createHash("md5");
  for (let i = 0; i < valuesArray.length; i += 1) {
    if (i > 0) hash.update("|");
    const v = valuesArray[i];
    if (v !== null && v !== undefined) {
      hash.update(typeof v === "string" ? v.trim() : String(v).trim());
    }
  }
  return hash.digest("hex");
}

export function computeSheetHash(rows: readonly unknown[]): string {
  if (!Array.isArray(rows) || rows.length === 0) return "empty";
  const hash = crypto.createHash("sha256");
  hash.update("[");
  for (let i = 0; i < rows.length; i += 1) {
    if (i > 0) hash.update(",");
    hash.update(JSON.stringify(rows[i]) ?? "null");
  }
  hash.update("]");
  return hash.digest("hex");
}
