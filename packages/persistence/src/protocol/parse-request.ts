import { PersistenceError } from "../types.js";
import {
  parseAppReconcileRequest,
  parseExcelGenerateRequest,
  parseInstallBootstrapRequest,
  parseInstallRequest,
  parseInstallSnapshotRequest,
  parseIsoTodayField,
  parsePdfGenerateRequest,
} from "./document-lifecycle-parsers.js";
import {
  alertMutationItems,
  calendarEventsQuery,
  dashboardAnalyticsQuery,
  donativoListQuery,
  solicitudListQuery,
  solicitudTabCountsQuery,
  sujetoPasivoIncorporacionListQuery,
  sujetoPasivoListQuery,
  sujetoPasivoSearchQuery,
  viajeListQuery,
} from "./domain-parsers.js";
import {
  databaseField,
  isRecord,
  nonNegativeIntegerField,
  nullableBoundedStringField,
  nullableStringField,
  optionalStringField,
  stringField,
} from "./fields.js";
import {
  adminAuditCreateInput,
  adminAuditUpdateInput,
  adminReadQuery,
  adminUserMutationInput,
  helpdeskCategoryCreateInput,
  helpdeskCategoryUpdateInput,
  helpdeskContactCreateInput,
  helpdeskContactMergeInput,
  helpdeskContactUpdateInput,
  helpdeskDepartmentCreateInput,
  helpdeskDepartmentUpdateInput,
  helpdeskEntityDeleteInput,
  helpdeskEntryCreateInput,
  helpdeskEntryUpdateInput,
  helpdeskReadQuery,
  helpdeskReorderInput,
} from "./helpdesk-admin-parsers.js";
import type { PersistenceRequest } from "./types.js";

/**
 * Valida y normaliza una petición cruda recibida por el canal IPC/worker de persistencia.
 *
 * @param value - Carga útil desconocida deserializada del canal del proceso hijo.
 * @returns Petición fuertemente tipada validada en campos, rangos y listas blancas.
 */
export function parsePersistenceRequest(value: unknown): PersistenceRequest {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La solicitud no es válida.");
  const id = stringField(value, "id");
  const operation = stringField(value, "operation");

  if (operation === "ping") return { id, operation };
  if (operation === "recover") {
    return { id, operation, rootDirectory: stringField(value, "rootDirectory") };
  }
  if (operation === "active") {
    return { id, operation, rootDirectory: stringField(value, "rootDirectory") };
  }
  if (operation === "admin-read") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      query: adminReadQuery(value.query),
    };
  }
  if (operation === "admin-user-stage") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      operationId: stringField(value, "operationId"),
      input: adminUserMutationInput(value.input),
    };
  }
  if (operation === "audit-create") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: adminAuditCreateInput(value.input),
      user: nullableBoundedStringField(value, "user", 500),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  }
  if (operation === "audit-update") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: adminAuditUpdateInput(value.input),
      user: nullableBoundedStringField(value, "user", 500),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  }
  if (operation === "audit-delete") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskEntityDeleteInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  }
  if (operation === "sync-status") {
    return { id, operation, rootDirectory: stringField(value, "rootDirectory") };
  }
  if (operation === "sync-history") {
    const limit = nonNegativeIntegerField(value, "limit");
    const offset = nonNegativeIntegerField(value, "offset");
    if (limit < 1 || limit > 200) {
      throw new PersistenceError("REQUEST_INVALID", "El límite no es válido.");
    }
    return { id, operation, rootDirectory: stringField(value, "rootDirectory"), limit, offset };
  }
  if (operation === "identity-authorize") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      email: stringField(value, "email"),
    };
  }
  if (operation === "identity-directory-status") {
    return { id, operation, rootDirectory: stringField(value, "rootDirectory") };
  }
  if (operation === "identity-list-representations") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      email: stringField(value, "email"),
    };
  }
  if (operation === "identity-switch-representation") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      email: stringField(value, "email"),
      targetRut: nullableStringField(value, "targetRut"),
      targetName: nullableStringField(value, "targetName"),
    };
  }
  if (operation === "dashboard-summary") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      today: parseIsoTodayField(value),
      targetRut: nullableStringField(value, "targetRut"),
    };
  }
  if (operation === "dashboard-analytics") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      today: parseIsoTodayField(value),
      query: dashboardAnalyticsQuery(value.query),
      targetRut: nullableStringField(value, "targetRut"),
    };
  }
  if (operation === "dashboard-catalog") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      targetRut: nullableStringField(value, "targetRut"),
    };
  }
  if (operation === "calendar-events") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      query: calendarEventsQuery(value.query),
      targetRut: nullableStringField(value, "targetRut"),
    };
  }
  if (operation === "solicitudes-list") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      query: solicitudListQuery(value.query),
      targetRut: nullableStringField(value, "targetRut"),
    };
  }
  if (operation === "solicitudes-tab-counts") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      query: solicitudTabCountsQuery(value.query),
      targetRut: nullableStringField(value, "targetRut"),
    };
  }
  if (operation === "publicadas-list") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      query: solicitudListQuery(value.query),
      targetRut: nullableStringField(value, "targetRut"),
    };
  }
  if (operation === "viajes-list") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      query: viajeListQuery(value.query),
      targetRut: nullableStringField(value, "targetRut"),
    };
  }
  if (operation === "donativos-list") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      query: donativoListQuery(value.query),
      targetRut: nullableStringField(value, "targetRut"),
    };
  }
  if (operation === "sujetos-pasivos-list") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      query: sujetoPasivoListQuery(value.query),
    };
  }
  if (operation === "sujetos-pasivos-incorporaciones-list") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      query: sujetoPasivoIncorporacionListQuery(value.query),
    };
  }
  if (operation === "sujeto-pasivo-search") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      query: sujetoPasivoSearchQuery(value.query),
    };
  }
  if (operation === "helpdesk-read") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      query: helpdeskReadQuery(value.query),
    };
  }
  if (operation === "helpdesk-entry-create") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskEntryCreateInput(value.input),
      createdBy: nullableBoundedStringField(value, "createdBy", 500),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  }
  if (operation === "helpdesk-entry-update") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskEntryUpdateInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  }
  if (operation === "helpdesk-entry-delete") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskEntityDeleteInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  }
  if (operation === "helpdesk-contact-create") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskContactCreateInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  }
  if (operation === "helpdesk-contact-update") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskContactUpdateInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  }
  if (operation === "helpdesk-contact-delete") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskEntityDeleteInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  }
  if (operation === "helpdesk-contact-merge") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskContactMergeInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  }
  if (operation === "helpdesk-category-create") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskCategoryCreateInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  }
  if (operation === "helpdesk-category-update") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskCategoryUpdateInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  }
  if (operation === "helpdesk-category-delete") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskEntityDeleteInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  }
  if (operation === "helpdesk-category-reorder") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskReorderInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  }
  if (operation === "helpdesk-department-create") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskDepartmentCreateInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  }
  if (operation === "helpdesk-department-update") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskDepartmentUpdateInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  }
  if (operation === "helpdesk-department-delete") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskEntityDeleteInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  }
  if (operation === "helpdesk-department-reorder") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskReorderInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  }
  if (operation === "alerts-list") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      today: parseIsoTodayField(value),
      targetRut: nullableStringField(value, "targetRut"),
      userScope: optionalStringField(value, "userScope") ?? "global",
    };
  }
  if (operation === "alerts-manage") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      items: alertMutationItems(value.items),
      targetRut: nullableStringField(value, "targetRut"),
      userScope: optionalStringField(value, "userScope") ?? "global",
      today: parseIsoTodayField(value),
    };
  }
  if (operation === "reports-sequence-get") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      today: parseIsoTodayField(value),
    };
  }
  if (operation === "reports-sequence-consume") {
    const count = nonNegativeIntegerField(value, "count");
    const today = parseIsoTodayField(value);
    if (count < 1 || count > 1_000) {
      throw new PersistenceError("REQUEST_INVALID", "La reserva de correlativos no es válida.");
    }
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      count,
      today,
    };
  }
  if (operation === "reports-sequence-set") {
    const nextValue = nonNegativeIntegerField(value, "value");
    const today = parseIsoTodayField(value);
    if (nextValue < 1 || nextValue > 1_000_000_000) {
      throw new PersistenceError("REQUEST_INVALID", "El correlativo indicado no es válido.");
    }
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      value: nextValue,
      today,
    };
  }
  if (operation === "excel-generate") return parseExcelGenerateRequest(id, value);
  if (operation === "pdf-generate") return parsePdfGenerateRequest(id, value);
  if (operation === "data-import") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      excelPath: stringField(value, "excelPath"),
      generationId: stringField(value, "generationId"),
      operationId: stringField(value, "operationId"),
      userEmail: nullableStringField(value, "userEmail"),
    };
  }
  if (operation === "inspect" || operation === "backup") {
    const common = {
      id,
      rootDirectory: stringField(value, "rootDirectory"),
      database: databaseField(value),
    };
    return operation === "backup"
      ? { ...common, operation, destination: stringField(value, "destination") }
      : { ...common, operation };
  }
  if (operation === "install") return parseInstallRequest(id, value);
  if (operation === "install-snapshot") return parseInstallSnapshotRequest(id, value);
  if (operation === "install-bootstrap") return parseInstallBootstrapRequest(id, value);
  if (operation === "app-reconcile") return parseAppReconcileRequest(id, value);
  if (operation === "app-etag-sync") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      collection: stringField(value, "collection"),
      entityId: stringField(value, "entityId"),
      etag: stringField(value, "etag"),
      operationId: stringField(value, "operationId"),
    };
  }
  throw new PersistenceError("OPERATION_NOT_ALLOWED", "La operación no está permitida.");
}
