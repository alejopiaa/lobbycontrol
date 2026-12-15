import {
  DATABASE_NAMES,
  INSPECTOR_TABLE_ALLOWLIST,
  PersistenceError,
  type AdminAuditCreateRecord,
  type AdminAuditUpdateRecord,
  type AdminReadQueryRecord,
  type AdminUserMutationInputRecord,
  type DatabaseName,
  type HelpdeskCategoryCreateRecord,
  type HelpdeskCategoryUpdateRecord,
  type HelpdeskContactCreateRecord,
  type HelpdeskContactMergeRecord,
  type HelpdeskContactUpdateRecord,
  type HelpdeskDepartmentCreateRecord,
  type HelpdeskDepartmentUpdateRecord,
  type HelpdeskEntityDeleteRecord,
  type HelpdeskEntryCreateRecord,
  type HelpdeskEntryUpdateRecord,
  type HelpdeskReadQueryRecord,
  type HelpdeskReorderRecord,
  type InspectorTableName,
} from "../types.js";
import {
  isRecord,
  nonNegativeIntegerField,
  nullableBoundedStringField,
  queryTextField,
  stringField,
} from "./fields.js";

export function helpdeskReadQuery(value: unknown): HelpdeskReadQueryRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La consulta no es válida.");
  const page = nonNegativeIntegerField(value, "page");
  const limit = nonNegativeIntegerField(value, "limit");
  const dateFrom = queryTextField(value, "dateFrom");
  const dateTo = queryTextField(value, "dateTo");
  if (page < 1 || page > 1_000_000 || limit < 1 || limit > 100) {
    throw new PersistenceError("REQUEST_INVALID", "La paginación no es válida.");
  }
  if (
    (dateFrom && !/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) ||
    (dateTo && !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) ||
    (dateFrom && dateTo && dateFrom > dateTo)
  ) {
    throw new PersistenceError("REQUEST_INVALID", "El rango de fechas no es válido.");
  }
  return {
    page,
    limit,
    dateFrom,
    dateTo,
    ticketSearch: queryTextField(value, "ticketSearch"),
    channel: queryTextField(value, "channel"),
    category: queryTextField(value, "category"),
    department: typeof value.department === "string" ? queryTextField(value, "department") : "",
    status: queryTextField(value, "status"),
    contactSearch: queryTextField(value, "contactSearch"),
  };
}

export function adminReadQuery(value: unknown): AdminReadQueryRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La consulta no es válida.");
  const auditPage = nonNegativeIntegerField(value, "auditPage");
  const auditLimit = nonNegativeIntegerField(value, "auditLimit");
  const userSearch = queryTextField(value, "userSearch");
  const role = queryTextField(value, "role");
  const roles = ["", "Administrador", "Auditor", "Analista", "Sujeto Pasivo", "Asistente técnico"];
  const inspectorDatabase = stringField(value, "inspectorDatabase") as DatabaseName;
  if (!DATABASE_NAMES.includes(inspectorDatabase)) {
    throw new PersistenceError("REQUEST_INVALID", "La base del inspector no es válida.");
  }
  const inspectorTable = stringField(value, "inspectorTable") as InspectorTableName;
  if (
    !(INSPECTOR_TABLE_ALLOWLIST[inspectorDatabase] as readonly string[]).includes(inspectorTable)
  ) {
    throw new PersistenceError("REQUEST_INVALID", "La tabla del inspector no está permitida.");
  }
  const inspectorSearch = queryTextField(value, "inspectorSearch");
  const inspectorPage = nonNegativeIntegerField(value, "inspectorPage");
  const inspectorLimit = nonNegativeIntegerField(value, "inspectorLimit");
  const logSeverity = stringField(value, "logSeverity") as AdminReadQueryRecord["logSeverity"];
  const severities = ["all", "error", "warn", "auth", "info"];
  const logSearch = queryTextField(value, "logSearch");
  const logPage = nonNegativeIntegerField(value, "logPage");
  const logLimit = nonNegativeIntegerField(value, "logLimit");
  if (
    auditPage < 1 ||
    auditPage > 1_000_000 ||
    auditLimit < 1 ||
    auditLimit > 100 ||
    inspectorPage < 1 ||
    inspectorPage > 1_000_000 ||
    inspectorLimit < 1 ||
    inspectorLimit > 100 ||
    logPage < 1 ||
    logPage > 1_000_000 ||
    logLimit < 1 ||
    logLimit > 100
  ) {
    throw new PersistenceError("REQUEST_INVALID", "La paginación no es válida.");
  }
  if (
    userSearch.length > 200 ||
    inspectorSearch.length > 200 ||
    logSearch.length > 200 ||
    !roles.includes(role) ||
    !severities.includes(logSeverity)
  ) {
    throw new PersistenceError("REQUEST_INVALID", "Los filtros administrativos no son válidos.");
  }
  return {
    userSearch,
    role: role as AdminReadQueryRecord["role"],
    auditPage,
    auditLimit,
    inspectorDatabase,
    inspectorTable,
    inspectorSearch,
    inspectorPage,
    inspectorLimit,
    logSeverity,
    logSearch,
    logPage,
    logLimit,
  };
}

export function helpdeskEntryCreateInput(value: unknown): HelpdeskEntryCreateRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La entrada no es válida.");
  return {
    occurredAt: stringField(value, "occurredAt"),
    channel: stringField(value, "channel"),
    requesterName: stringField(value, "requesterName"),
    department: nullableBoundedStringField(value, "department", 500),
    email: nullableBoundedStringField(value, "email", 500),
    phone: nullableBoundedStringField(value, "phone", 100),
    category: stringField(value, "category"),
    lobbyFolio: nullableBoundedStringField(value, "lobbyFolio", 200),
    reason: stringField(value, "reason"),
    solution: nullableBoundedStringField(value, "solution", 10_000),
    status: stringField(value, "status"),
    represented: nullableBoundedStringField(value, "represented", 500),
    contactId: nullableBoundedStringField(value, "contactId", 64),
  };
}

export function helpdeskEntryUpdateInput(value: unknown): HelpdeskEntryUpdateRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La entrada no es válida.");
  return {
    ...helpdeskEntryCreateInput(value),
    id: stringField(value, "id"),
    expectedEtag: stringField(value, "expectedEtag"),
  };
}

export function helpdeskEntityDeleteInput(value: unknown): HelpdeskEntityDeleteRecord {
  if (!isRecord(value)) {
    throw new PersistenceError("REQUEST_INVALID", "La solicitud de eliminación no es válida.");
  }
  return {
    id: stringField(value, "id"),
    expectedEtag: stringField(value, "expectedEtag"),
  };
}

export function helpdeskContactCreateInput(value: unknown): HelpdeskContactCreateRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "El contacto no es válido.");
  return {
    name: stringField(value, "name"),
    department: nullableBoundedStringField(value, "department", 500),
    email: nullableBoundedStringField(value, "email", 500),
    phone: nullableBoundedStringField(value, "phone", 100),
    notes: nullableBoundedStringField(value, "notes", 10_000),
  };
}

export function helpdeskContactUpdateInput(value: unknown): HelpdeskContactUpdateRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "El contacto no es válido.");
  return {
    ...helpdeskContactCreateInput(value),
    id: stringField(value, "id"),
    expectedEtag: stringField(value, "expectedEtag"),
  };
}

export function helpdeskContactMergeInput(value: unknown): HelpdeskContactMergeRecord {
  if (!isRecord(value)) {
    throw new PersistenceError("REQUEST_INVALID", "La fusión de contactos no es válida.");
  }
  const targetId = stringField(value, "targetId");
  const expectedEtag = stringField(value, "expectedEtag");
  if (
    !Array.isArray(value.sourceIds) ||
    value.sourceIds.length < 1 ||
    value.sourceIds.length > 50
  ) {
    throw new PersistenceError("REQUEST_INVALID", "Los contactos origen no son válidos.");
  }
  const sourceIds = value.sourceIds.map((item) => {
    if (typeof item !== "string" || item.length === 0 || item.length > 64) {
      throw new PersistenceError("REQUEST_INVALID", "El identificador de origen no es válido.");
    }
    return item;
  });
  if (sourceIds.includes(targetId)) {
    throw new PersistenceError(
      "REQUEST_INVALID",
      "El contacto destino no puede estar dentro de los contactos origen.",
    );
  }
  return {
    targetId,
    sourceIds: Object.freeze(sourceIds),
    expectedEtag,
  };
}

export function helpdeskCategoryCreateInput(value: unknown): HelpdeskCategoryCreateRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La categoría no es válida.");
  return {
    name: stringField(value, "name"),
    description: nullableBoundedStringField(value, "description", 2_000),
  };
}

export function helpdeskCategoryUpdateInput(value: unknown): HelpdeskCategoryUpdateRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La categoría no es válida.");
  return {
    ...helpdeskCategoryCreateInput(value),
    id: stringField(value, "id"),
    expectedEtag: stringField(value, "expectedEtag"),
  };
}

export function helpdeskReorderInput(value: unknown): HelpdeskReorderRecord {
  if (!isRecord(value)) {
    throw new PersistenceError("REQUEST_INVALID", "El reordenamiento no es válido.");
  }
  const expectedEtag = stringField(value, "expectedEtag");
  if (!Array.isArray(value.ids) || value.ids.length < 1 || value.ids.length > 200) {
    throw new PersistenceError("REQUEST_INVALID", "La lista de identificadores no es válida.");
  }
  const ids = value.ids.map((item) => {
    if (typeof item !== "string" || item.length === 0 || item.length > 64) {
      throw new PersistenceError("REQUEST_INVALID", "El identificador no es válido.");
    }
    return item;
  });
  return {
    ids: Object.freeze(ids),
    expectedEtag,
  };
}

export function helpdeskDepartmentCreateInput(value: unknown): HelpdeskDepartmentCreateRecord {
  if (!isRecord(value)) {
    throw new PersistenceError("REQUEST_INVALID", "La dirección municipal no es válida.");
  }
  return {
    acronym: stringField(value, "acronym"),
    name: stringField(value, "name"),
  };
}

export function helpdeskDepartmentUpdateInput(value: unknown): HelpdeskDepartmentUpdateRecord {
  if (!isRecord(value)) {
    throw new PersistenceError("REQUEST_INVALID", "La dirección municipal no es válida.");
  }
  return {
    ...helpdeskDepartmentCreateInput(value),
    id: stringField(value, "id"),
    expectedEtag: stringField(value, "expectedEtag"),
  };
}

export function adminAuditCreateInput(value: unknown): AdminAuditCreateRecord {
  if (!isRecord(value)) {
    throw new PersistenceError("REQUEST_INVALID", "La auditoría semanal no es válida.");
  }
  return {
    occurredAt: stringField(value, "occurredAt"),
    entered: nonNegativeIntegerField(value, "entered"),
    accepted: nonNegativeIntegerField(value, "accepted"),
    rejected: nonNegativeIntegerField(value, "rejected"),
    suspended: nonNegativeIntegerField(value, "suspended"),
    cancelled: nonNegativeIntegerField(value, "cancelled"),
    delegated: nonNegativeIntegerField(value, "delegated"),
    published: nonNegativeIntegerField(value, "published"),
    status: stringField(value, "status"),
  };
}

export function adminAuditUpdateInput(value: unknown): AdminAuditUpdateRecord {
  if (!isRecord(value)) {
    throw new PersistenceError("REQUEST_INVALID", "La auditoría semanal no es válida.");
  }
  return {
    ...adminAuditCreateInput(value),
    id: stringField(value, "id"),
    expectedEtag: stringField(value, "expectedEtag"),
  };
}

export function adminUserMutationInput(value: unknown): AdminUserMutationInputRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "El usuario no es válido.");
  const type = stringField(value, "type");
  if (type !== "create" && type !== "update" && type !== "delete") {
    throw new PersistenceError("REQUEST_INVALID", "La operación de usuario no es válida.");
  }
  const output: AdminUserMutationInputRecord = {
    type,
    currentEmail: stringField(value, "currentEmail"),
    ...(typeof value.id === "string" ? { id: value.id } : {}),
    ...(typeof value.email === "string" ? { email: value.email } : {}),
    ...(typeof value.firstNames === "string" ? { firstNames: value.firstNames } : {}),
    ...(typeof value.lastNames === "string" || value.lastNames === null
      ? { lastNames: value.lastNames }
      : {}),
    ...(typeof value.role === "string"
      ? { role: value.role as NonNullable<AdminUserMutationInputRecord["role"]> }
      : {}),
    ...(typeof value.rut === "string" || value.rut === null ? { rut: value.rut } : {}),
    ...(typeof value.assistedRuts === "string" || value.assistedRuts === null
      ? { assistedRuts: value.assistedRuts }
      : {}),
  };
  if (output.currentEmail.length > 254) {
    throw new PersistenceError("REQUEST_INVALID", "La sesión de usuario no es válida.");
  }
  if (type !== "create" && !output.id) {
    throw new PersistenceError("REQUEST_INVALID", "El usuario seleccionado no es válido.");
  }
  if (type !== "delete" && (!output.email || !output.firstNames || !output.role)) {
    throw new PersistenceError("REQUEST_INVALID", "Faltan datos obligatorios del usuario.");
  }
  return output;
}
