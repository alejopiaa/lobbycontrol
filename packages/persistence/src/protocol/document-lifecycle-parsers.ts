import type {
  ExcelCellInput,
  PdfSectionInput,
  PdfSummaryItemInput,
} from "../document-generators.js";
import {
  DATABASE_NAMES,
  PersistenceError,
  type AppRemoteMutationRecord,
  type DatabaseName,
} from "../types.js";
import {
  databaseField,
  isRecord,
  nonNegativeIntegerField,
  nullableBoundedStringField,
  stringField,
} from "./fields.js";
import type { PersistenceRequest } from "./types.js";

export function parseIsoTodayField(record: Record<string, unknown>): string {
  const today = stringField(record, "today");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) {
    throw new PersistenceError("REQUEST_INVALID", "La fecha de consulta no es válida.");
  }
  return today;
}

export function parseExcelGenerateRequest(
  id: string,
  value: Record<string, unknown>,
): PersistenceRequest {
  const targetPath = stringField(value, "targetPath");
  const sheetName = stringField(value, "sheetName");
  if (!Array.isArray(value.rows) || value.rows.length > 100_000) {
    throw new PersistenceError("REQUEST_INVALID", "Las filas de la planilla Excel no son válidas.");
  }
  const rows: Record<string, ExcelCellInput>[] = value.rows.map((item) => {
    if (!isRecord(item)) {
      throw new PersistenceError("REQUEST_INVALID", "Una fila de Excel no es válida.");
    }
    const row: Record<string, ExcelCellInput> = {};
    for (const [k, v] of Object.entries(item)) {
      if (
        v === null ||
        typeof v === "string" ||
        (typeof v === "number" && Number.isFinite(v)) ||
        typeof v === "boolean"
      ) {
        row[k] = v;
      } else {
        throw new PersistenceError("REQUEST_INVALID", "Una celda de Excel no es válida.");
      }
    }
    return row;
  });
  return {
    id,
    operation: "excel-generate",
    targetPath,
    sheetName,
    rows,
  };
}

export function parsePdfGenerateRequest(
  id: string,
  value: Record<string, unknown>,
): PersistenceRequest {
  const targetPath = stringField(value, "targetPath");
  if (!isRecord(value.documentModel)) {
    throw new PersistenceError("REQUEST_INVALID", "El modelo del documento PDF no es válido.");
  }
  const model = value.documentModel;
  const summaryRaw = Array.isArray(model.summary) ? model.summary : [];
  const summary: PdfSummaryItemInput[] = summaryRaw.map((item) => {
    if (!isRecord(item)) {
      throw new PersistenceError("REQUEST_INVALID", "El resumen del PDF no es válido.");
    }
    return {
      label: stringField(item, "label"),
      value: nullableBoundedStringField(item, "value", 2_000) ?? "",
    };
  });
  if (!Array.isArray(model.sections) || model.sections.length === 0) {
    throw new PersistenceError("REQUEST_INVALID", "Las secciones del PDF no son válidas.");
  }
  const sections: PdfSectionInput[] = model.sections.map((sec) => {
    if (
      !isRecord(sec) ||
      !Array.isArray(sec.columns) ||
      sec.columns.length === 0 ||
      !Array.isArray(sec.rows)
    ) {
      throw new PersistenceError("REQUEST_INVALID", "Una sección del PDF no es válida.");
    }
    return {
      heading: stringField(sec, "heading"),
      columns: sec.columns.map((col) => String(col ?? "")),
      rows: sec.rows.map((row) => {
        if (!Array.isArray(row)) {
          throw new PersistenceError("REQUEST_INVALID", "Una fila del PDF no es válida.");
        }
        return row.map((cell) => String(cell ?? ""));
      }),
    };
  });
  return {
    id,
    operation: "pdf-generate",
    targetPath,
    documentModel: {
      title: stringField(model, "title"),
      subtitle: nullableBoundedStringField(model, "subtitle", 2_000),
      reportCode: nullableBoundedStringField(model, "reportCode", 64),
      generatedAt: nullableBoundedStringField(model, "generatedAt", 64),
      summary,
      sections,
      footerNote: nullableBoundedStringField(model, "footerNote", 500),
    },
  };
}

export function parseInstallRequest(
  id: string,
  value: Record<string, unknown>,
): PersistenceRequest {
  if (!isRecord(value.sources)) {
    throw new PersistenceError("REQUEST_INVALID", "Los orígenes no son válidos.");
  }
  const sources = {} as Record<DatabaseName, string>;
  for (const name of DATABASE_NAMES) sources[name] = stringField(value.sources, name);
  return {
    id,
    operation: "install",
    rootDirectory: stringField(value, "rootDirectory"),
    generationId: stringField(value, "generationId"),
    sources,
  };
}

export function parseInstallSnapshotRequest(
  id: string,
  value: Record<string, unknown>,
): PersistenceRequest {
  const database = databaseField(value);
  if (database !== "data" && database !== "users") {
    throw new PersistenceError("REQUEST_INVALID", "El snapshot solicitado no es válido.");
  }
  const direction = stringField(value, "direction");
  if (direction !== "pull" && direction !== "push") {
    throw new PersistenceError("REQUEST_INVALID", "La dirección no es válida.");
  }
  return {
    id,
    operation: "install-snapshot",
    rootDirectory: stringField(value, "rootDirectory"),
    database,
    generationId: stringField(value, "generationId"),
    compressedFile: stringField(value, "compressedFile"),
    expectedSha256: stringField(value, "expectedSha256"),
    expectedSourceBytes: nonNegativeIntegerField(value, "expectedSourceBytes"),
    expectedCompressedBytes: nonNegativeIntegerField(value, "expectedCompressedBytes"),
    remoteGeneration: nonNegativeIntegerField(value, "remoteGeneration"),
    etag: stringField(value, "etag"),
    operationId: stringField(value, "operationId"),
    direction,
  };
}

export function parseInstallBootstrapRequest(
  id: string,
  value: Record<string, unknown>,
): PersistenceRequest {
  const parseSnap = (key: "users" | "data") => {
    const raw = value[key];
    if (!isRecord(raw)) {
      throw new PersistenceError(
        "REQUEST_INVALID",
        `El snapshot ${key} de bootstrap no es válido.`,
      );
    }
    return {
      compressedFile: stringField(raw, "compressedFile"),
      expectedSha256: stringField(raw, "expectedSha256"),
      expectedSourceBytes: nonNegativeIntegerField(raw, "expectedSourceBytes"),
      expectedCompressedBytes: nonNegativeIntegerField(raw, "expectedCompressedBytes"),
      remoteGeneration: nonNegativeIntegerField(raw, "remoteGeneration"),
      etag: stringField(raw, "etag"),
      operationId: stringField(raw, "operationId"),
    };
  };
  return {
    id,
    operation: "install-bootstrap",
    rootDirectory: stringField(value, "rootDirectory"),
    generationId: stringField(value, "generationId"),
    users: parseSnap("users"),
    data: parseSnap("data"),
  };
}

export function parseAppReconcileRequest(
  id: string,
  value: Record<string, unknown>,
): PersistenceRequest {
  if (!Array.isArray(value.mutations)) {
    throw new PersistenceError("REQUEST_INVALID", "Las mutaciones remotas no son válidas.");
  }
  const mutations: AppRemoteMutationRecord[] = value.mutations.map((item) => {
    if (!isRecord(item)) {
      throw new PersistenceError("REQUEST_INVALID", "La mutación remota no es válida.");
    }
    return {
      operationId: stringField(item, "operationId"),
      collection: stringField(item, "collection"),
      entityId: stringField(item, "entityId"),
      payloadJson: stringField(item, "payloadJson"),
      etag: stringField(item, "etag"),
      committedAt: stringField(item, "committedAt"),
    };
  });
  return {
    id,
    operation: "app-reconcile",
    rootDirectory: stringField(value, "rootDirectory"),
    mutations,
  };
}
