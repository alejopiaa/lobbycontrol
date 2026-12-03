import {
  generateExcelWorkbookFile,
  generateStructuredPdfFile,
  type ExcelCellInput,
  type PdfDocumentModelInput,
  type PdfSectionInput,
  type PdfSummaryItemInput,
} from "./document-generators.js";
import { PersistenceService } from "./repositories.js";
import {
  DATABASE_NAMES,
  INSPECTOR_TABLE_ALLOWLIST,
  type AppRemoteMutationRecord,
  type AdminAuditCreateRecord,
  type AdminAuditUpdateRecord,
  type AdminUserMutationInputRecord,
  type AdminReadQueryRecord,
  type AlertManagedStateRecord,
  type AlertMutationItemRecord,
  type AlertTypeRecord,
  PersistenceError,
  type CalendarEventsQueryRecord,
  type DashboardAnalyticsQueryRecord,
  type DatabaseName,
  type DonativoListQueryRecord,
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
  type SujetoPasivoIncorporacionListQueryRecord,
  type SujetoPasivoListQueryRecord,
  type SujetoPasivoSearchQueryRecord,
  type SolicitudListQueryRecord,
  type SolicitudTabCountsQueryRecord,
  type ViajeListQueryRecord,
} from "./types.js";

/** Unión discriminada de comandos y consultas aceptados por el worker aislado de persistencia. */
export type PersistenceRequest =
  | { readonly id: string; readonly operation: "ping" }
  | { readonly id: string; readonly operation: "recover"; readonly rootDirectory: string }
  | { readonly id: string; readonly operation: "active"; readonly rootDirectory: string }
  | {
      readonly id: string;
      readonly operation: "admin-read";
      readonly rootDirectory: string;
      readonly query: AdminReadQueryRecord;
    }
  | {
      readonly id: string;
      readonly operation: "admin-user-stage";
      readonly rootDirectory: string;
      readonly operationId: string;
      readonly input: AdminUserMutationInputRecord;
    }
  | {
      readonly id: string;
      readonly operation: "audit-create";
      readonly rootDirectory: string;
      readonly input: AdminAuditCreateRecord;
      readonly user: string | null;
      readonly operationId: string;
      readonly publishedEtag: string | undefined;
    }
  | {
      readonly id: string;
      readonly operation: "audit-update";
      readonly rootDirectory: string;
      readonly input: AdminAuditUpdateRecord;
      readonly user: string | null;
      readonly operationId: string;
      readonly publishedEtag: string | undefined;
    }
  | {
      readonly id: string;
      readonly operation: "audit-delete";
      readonly rootDirectory: string;
      readonly input: HelpdeskEntityDeleteRecord;
      readonly operationId: string;
      readonly publishedEtag: string | undefined;
    }
  | { readonly id: string; readonly operation: "sync-status"; readonly rootDirectory: string }
  | {
      readonly id: string;
      readonly operation: "sync-history";
      readonly rootDirectory: string;
      readonly limit: number;
      readonly offset: number;
    }
  | {
      readonly id: string;
      readonly operation: "identity-authorize";
      readonly rootDirectory: string;
      readonly email: string;
    }
  | {
      readonly id: string;
      readonly operation: "identity-directory-status";
      readonly rootDirectory: string;
    }
  | {
      readonly id: string;
      readonly operation: "identity-list-representations";
      readonly rootDirectory: string;
      readonly email: string;
    }
  | {
      readonly id: string;
      readonly operation: "identity-switch-representation";
      readonly rootDirectory: string;
      readonly email: string;
      readonly targetRut: string | null;
      readonly targetName: string | null;
    }
  | {
      readonly id: string;
      readonly operation: "dashboard-summary";
      readonly rootDirectory: string;
      readonly today: string;
      readonly targetRut: string | null;
    }
  | {
      readonly id: string;
      readonly operation: "dashboard-analytics";
      readonly rootDirectory: string;
      readonly today: string;
      readonly query: DashboardAnalyticsQueryRecord;
      readonly targetRut: string | null;
    }
  | {
      readonly id: string;
      readonly operation: "dashboard-catalog";
      readonly rootDirectory: string;
      readonly targetRut: string | null;
    }
  | {
      readonly id: string;
      readonly operation: "calendar-events";
      readonly rootDirectory: string;
      readonly query: CalendarEventsQueryRecord;
      readonly targetRut: string | null;
    }
  | {
      readonly id: string;
      readonly operation: "solicitudes-list";
      readonly rootDirectory: string;
      readonly query: SolicitudListQueryRecord;
      readonly targetRut: string | null;
    }
  | {
      readonly id: string;
      readonly operation: "solicitudes-tab-counts";
      readonly rootDirectory: string;
      readonly query: SolicitudTabCountsQueryRecord;
      readonly targetRut: string | null;
    }
  | {
      readonly id: string;
      readonly operation: "publicadas-list";
      readonly rootDirectory: string;
      readonly query: SolicitudListQueryRecord;
      readonly targetRut: string | null;
    }
  | {
      readonly id: string;
      readonly operation: "viajes-list";
      readonly rootDirectory: string;
      readonly query: ViajeListQueryRecord;
      readonly targetRut: string | null;
    }
  | {
      readonly id: string;
      readonly operation: "donativos-list";
      readonly rootDirectory: string;
      readonly query: DonativoListQueryRecord;
      readonly targetRut: string | null;
    }
  | {
      readonly id: string;
      readonly operation: "sujetos-pasivos-list";
      readonly rootDirectory: string;
      readonly query: SujetoPasivoListQueryRecord;
    }
  | {
      readonly id: string;
      readonly operation: "sujetos-pasivos-incorporaciones-list";
      readonly rootDirectory: string;
      readonly query: SujetoPasivoIncorporacionListQueryRecord;
    }
  | {
      readonly id: string;
      readonly operation: "sujeto-pasivo-search";
      readonly rootDirectory: string;
      readonly query: SujetoPasivoSearchQueryRecord;
    }
  | {
      readonly id: string;
      readonly operation: "helpdesk-read";
      readonly rootDirectory: string;
      readonly query: HelpdeskReadQueryRecord;
    }
  | {
      readonly id: string;
      readonly operation: "helpdesk-entry-create";
      readonly rootDirectory: string;
      readonly input: HelpdeskEntryCreateRecord;
      readonly createdBy: string | null;
      readonly operationId: string;
      readonly publishedEtag: string | undefined;
    }
  | {
      readonly id: string;
      readonly operation: "helpdesk-entry-update";
      readonly rootDirectory: string;
      readonly input: HelpdeskEntryUpdateRecord;
      readonly operationId: string;
      readonly publishedEtag: string | undefined;
    }
  | {
      readonly id: string;
      readonly operation: "helpdesk-entry-delete";
      readonly rootDirectory: string;
      readonly input: HelpdeskEntityDeleteRecord;
      readonly operationId: string;
      readonly publishedEtag: string | undefined;
    }
  | {
      readonly id: string;
      readonly operation: "helpdesk-contact-create";
      readonly rootDirectory: string;
      readonly input: HelpdeskContactCreateRecord;
      readonly operationId: string;
      readonly publishedEtag: string | undefined;
    }
  | {
      readonly id: string;
      readonly operation: "helpdesk-contact-update";
      readonly rootDirectory: string;
      readonly input: HelpdeskContactUpdateRecord;
      readonly operationId: string;
      readonly publishedEtag: string | undefined;
    }
  | {
      readonly id: string;
      readonly operation: "helpdesk-contact-delete";
      readonly rootDirectory: string;
      readonly input: HelpdeskEntityDeleteRecord;
      readonly operationId: string;
      readonly publishedEtag: string | undefined;
    }
  | {
      readonly id: string;
      readonly operation: "helpdesk-contact-merge";
      readonly rootDirectory: string;
      readonly input: HelpdeskContactMergeRecord;
      readonly operationId: string;
      readonly publishedEtag: string | undefined;
    }
  | {
      readonly id: string;
      readonly operation: "helpdesk-category-create";
      readonly rootDirectory: string;
      readonly input: HelpdeskCategoryCreateRecord;
      readonly operationId: string;
      readonly publishedEtag: string | undefined;
    }
  | {
      readonly id: string;
      readonly operation: "helpdesk-category-update";
      readonly rootDirectory: string;
      readonly input: HelpdeskCategoryUpdateRecord;
      readonly operationId: string;
      readonly publishedEtag: string | undefined;
    }
  | {
      readonly id: string;
      readonly operation: "helpdesk-category-delete";
      readonly rootDirectory: string;
      readonly input: HelpdeskEntityDeleteRecord;
      readonly operationId: string;
      readonly publishedEtag: string | undefined;
    }
  | {
      readonly id: string;
      readonly operation: "helpdesk-category-reorder";
      readonly rootDirectory: string;
      readonly input: HelpdeskReorderRecord;
      readonly operationId: string;
      readonly publishedEtag: string | undefined;
    }
  | {
      readonly id: string;
      readonly operation: "helpdesk-department-create";
      readonly rootDirectory: string;
      readonly input: HelpdeskDepartmentCreateRecord;
      readonly operationId: string;
      readonly publishedEtag: string | undefined;
    }
  | {
      readonly id: string;
      readonly operation: "helpdesk-department-update";
      readonly rootDirectory: string;
      readonly input: HelpdeskDepartmentUpdateRecord;
      readonly operationId: string;
      readonly publishedEtag: string | undefined;
    }
  | {
      readonly id: string;
      readonly operation: "helpdesk-department-delete";
      readonly rootDirectory: string;
      readonly input: HelpdeskEntityDeleteRecord;
      readonly operationId: string;
      readonly publishedEtag: string | undefined;
    }
  | {
      readonly id: string;
      readonly operation: "helpdesk-department-reorder";
      readonly rootDirectory: string;
      readonly input: HelpdeskReorderRecord;
      readonly operationId: string;
      readonly publishedEtag: string | undefined;
    }
  | {
      readonly id: string;
      readonly operation: "alerts-list";
      readonly rootDirectory: string;
      readonly today: string;
      readonly targetRut: string | null;
    }
  | {
      readonly id: string;
      readonly operation: "alerts-manage";
      readonly rootDirectory: string;
      readonly items: readonly AlertMutationItemRecord[];
      readonly targetRut: string | null;
    }
  | {
      readonly id: string;
      readonly operation: "reports-sequence-get";
      readonly rootDirectory: string;
      readonly today: string;
    }
  | {
      readonly id: string;
      readonly operation: "reports-sequence-consume";
      readonly rootDirectory: string;
      readonly count: number;
      readonly today: string;
    }
  | {
      readonly id: string;
      readonly operation: "reports-sequence-set";
      readonly rootDirectory: string;
      readonly value: number;
      readonly today: string;
    }
  | {
      readonly id: string;
      readonly operation: "excel-generate";
      readonly targetPath: string;
      readonly sheetName: string;
      readonly rows: readonly Record<string, ExcelCellInput>[];
    }
  | {
      readonly id: string;
      readonly operation: "pdf-generate";
      readonly targetPath: string;
      readonly documentModel: PdfDocumentModelInput;
    }
  | {
      readonly id: string;
      readonly operation: "data-import";
      readonly rootDirectory: string;
      readonly excelPath: string;
      readonly generationId: string;
      readonly operationId: string;
      readonly userEmail: string | null;
    }
  | {
      readonly id: string;
      readonly operation: "inspect";
      readonly rootDirectory: string;
      readonly database: DatabaseName;
    }
  | {
      readonly id: string;
      readonly operation: "backup";
      readonly rootDirectory: string;
      readonly database: DatabaseName;
      readonly destination: string;
    }
  | {
      readonly id: string;
      readonly operation: "install";
      readonly rootDirectory: string;
      readonly generationId: string;
      readonly sources: Readonly<Record<DatabaseName, string>>;
    }
  | {
      readonly id: string;
      readonly operation: "install-snapshot";
      readonly rootDirectory: string;
      readonly database: "data" | "users";
      readonly generationId: string;
      readonly compressedFile: string;
      readonly expectedSha256: string;
      readonly expectedSourceBytes: number;
      readonly expectedCompressedBytes: number;
      readonly remoteGeneration: number;
      readonly etag: string;
      readonly operationId: string;
      readonly direction: "pull" | "push";
    }
  | {
      readonly id: string;
      readonly operation: "install-bootstrap";
      readonly rootDirectory: string;
      readonly generationId: string;
      readonly users: {
        readonly compressedFile: string;
        readonly expectedSha256: string;
        readonly expectedSourceBytes: number;
        readonly expectedCompressedBytes: number;
        readonly remoteGeneration: number;
        readonly etag: string;
        readonly operationId: string;
      };
      readonly data: {
        readonly compressedFile: string;
        readonly expectedSha256: string;
        readonly expectedSourceBytes: number;
        readonly expectedCompressedBytes: number;
        readonly remoteGeneration: number;
        readonly etag: string;
        readonly operationId: string;
      };
    }
  | {
      readonly id: string;
      readonly operation: "app-reconcile";
      readonly rootDirectory: string;
      readonly mutations: readonly AppRemoteMutationRecord[];
    }
  | {
      readonly id: string;
      readonly operation: "app-etag-sync";
      readonly rootDirectory: string;
      readonly collection: string;
      readonly entityId: string;
      readonly etag: string;
      readonly operationId: string;
    };

/** Sobre de respuesta emitido por el worker hacia el proceso principal de Electron. */
export type PersistenceResponse =
  | { readonly id: string; readonly ok: true; readonly value: unknown }
  | {
      readonly id: string;
      readonly ok: false;
      readonly error: { readonly code: string; readonly message: string };
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== "string" || value.length === 0) {
    throw new PersistenceError("REQUEST_INVALID", `El campo ${key} no es válido.`);
  }
  return value;
}

function nullableStringField(record: Record<string, unknown>, key: string): string | null {
  const value = record[key];
  if (value === null) return null;
  if (typeof value !== "string" || value.length === 0) {
    throw new PersistenceError("REQUEST_INVALID", `El campo ${key} no es válido.`);
  }
  return value;
}

function nonNegativeIntegerField(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  if (!Number.isSafeInteger(value) || Number(value) < 0) {
    throw new PersistenceError("REQUEST_INVALID", `El campo ${key} no es válido.`);
  }
  return Number(value);
}

function queryTextField(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== "string" || value.length > 500) {
    throw new PersistenceError("REQUEST_INVALID", `El campo ${key} no es válido.`);
  }
  return value;
}

function solicitudTabCountsQuery(value: unknown): SolicitudTabCountsQueryRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La consulta no es válida.");
  const validity = queryTextField(value, "validity");
  const dateFrom = queryTextField(value, "dateFrom");
  const dateTo = queryTextField(value, "dateTo");
  if (validity !== "all" && validity !== "current" && validity !== "expired") {
    throw new PersistenceError("REQUEST_INVALID", "La vigencia no es válida.");
  }
  if (
    (dateFrom && !/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) ||
    (dateTo && !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) ||
    (dateFrom && dateTo && dateFrom > dateTo)
  ) {
    throw new PersistenceError("REQUEST_INVALID", "El rango de fechas no es válido.");
  }
  const position =
    typeof value.position === "string" ? queryTextField(value, "position") : undefined;
  const direction =
    typeof value.direction === "string" ? queryTextField(value, "direction") : undefined;
  const compliance =
    typeof value.compliance === "string" ? queryTextField(value, "compliance") : undefined;
  const search = typeof value.search === "string" ? queryTextField(value, "search") : undefined;
  let statuses: readonly string[] | undefined;
  if (value.statuses !== undefined) {
    if (
      !Array.isArray(value.statuses) ||
      value.statuses.length > 16 ||
      value.statuses.some((item) => typeof item !== "string" || item.length > 500)
    ) {
      throw new PersistenceError("REQUEST_INVALID", "El filtro de estados no es válido.");
    }
    statuses = value.statuses as readonly string[];
  }
  return {
    folio: queryTextField(value, "folio"),
    sujetoPasivo: queryTextField(value, "sujetoPasivo"),
    sujetoActivo: queryTextField(value, "sujetoActivo"),
    materia: queryTextField(value, "materia"),
    status: queryTextField(value, "status"),
    ...(statuses !== undefined ? { statuses } : {}),
    validity,
    dateFrom,
    dateTo,
    ...(position !== undefined ? { position } : {}),
    ...(direction !== undefined ? { direction } : {}),
    ...(compliance !== undefined ? { compliance } : {}),
    ...(search !== undefined ? { search } : {}),
  };
}

function solicitudListQuery(value: unknown): SolicitudListQueryRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La consulta no es válida.");
  const page = nonNegativeIntegerField(value, "page");
  const limit = nonNegativeIntegerField(value, "limit");
  if (page < 1 || page > 1_000_000 || limit < 1 || limit > 100) {
    throw new PersistenceError("REQUEST_INVALID", "La paginación no es válida.");
  }
  if (value.pendingPublication !== undefined && typeof value.pendingPublication !== "boolean") {
    throw new PersistenceError("REQUEST_INVALID", "El filtro de publicación no es válido.");
  }
  let pendingPublicationDateMode: "entry" | "scheduled" | "by_status_deadline" | undefined;
  if (value.pendingPublicationDateMode !== undefined) {
    if (
      value.pendingPublicationDateMode !== "entry" &&
      value.pendingPublicationDateMode !== "scheduled" &&
      value.pendingPublicationDateMode !== "by_status_deadline"
    ) {
      throw new PersistenceError(
        "REQUEST_INVALID",
        "El modo de fecha de publicación no es válido.",
      );
    }
    pendingPublicationDateMode = value.pendingPublicationDateMode;
  }
  if (value.includeSummary !== undefined && typeof value.includeSummary !== "boolean") {
    throw new PersistenceError("REQUEST_INVALID", "El indicador de resumen no es válido.");
  }
  let boardStage: "scheduled_future" | "pending_publication_past" | undefined;
  if (value.boardStage !== undefined) {
    if (
      value.boardStage !== "scheduled_future" &&
      value.boardStage !== "pending_publication_past"
    ) {
      throw new PersistenceError("REQUEST_INVALID", "La etapa de tablero no es válida.");
    }
    boardStage = value.boardStage;
  }
  return {
    ...solicitudTabCountsQuery(value),
    page,
    limit,
    ...(value.pendingPublication !== undefined
      ? { pendingPublication: value.pendingPublication }
      : {}),
    ...(pendingPublicationDateMode !== undefined ? { pendingPublicationDateMode } : {}),
    ...(boardStage !== undefined ? { boardStage } : {}),
    ...(value.includeSummary !== undefined ? { includeSummary: value.includeSummary } : {}),
  };
}

function calendarEventsQuery(value: unknown): CalendarEventsQueryRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La consulta no es válida.");
  const startDate = queryTextField(value, "startDate");
  const endDate = queryTextField(value, "endDate");
  const validity = queryTextField(value, "validity");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(endDate) ||
    startDate > endDate
  ) {
    throw new PersistenceError("REQUEST_INVALID", "El rango de fechas no es válido.");
  }
  if (validity !== "all" && validity !== "current" && validity !== "expired") {
    throw new PersistenceError("REQUEST_INVALID", "La vigencia no es válida.");
  }
  return { startDate, endDate, search: queryTextField(value, "search"), validity };
}

function viajeListQuery(value: unknown): ViajeListQueryRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La consulta no es válida.");
  const page = nonNegativeIntegerField(value, "page");
  const limit = nonNegativeIntegerField(value, "limit");
  const validity = queryTextField(value, "validity");
  const dateFrom = queryTextField(value, "dateFrom");
  const dateTo = queryTextField(value, "dateTo");
  if (page < 1 || page > 1_000_000 || limit < 1 || limit > 100)
    throw new PersistenceError("REQUEST_INVALID", "La paginación no es válida.");
  if (validity !== "all" && validity !== "current" && validity !== "expired")
    throw new PersistenceError("REQUEST_INVALID", "La vigencia no es válida.");
  if (
    (dateFrom && !/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) ||
    (dateTo && !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) ||
    (dateFrom && dateTo && dateFrom > dateTo)
  )
    throw new PersistenceError("REQUEST_INVALID", "El rango de fechas no es válido.");
  const search = typeof value.search === "string" ? queryTextField(value, "search") : undefined;
  const direction =
    typeof value.direction === "string" ? queryTextField(value, "direction") : undefined;
  return {
    page,
    limit,
    validity,
    dateFrom,
    dateTo,
    sujetoPasivo: queryTextField(value, "sujetoPasivo"),
    position: queryTextField(value, "position"),
    funder: queryTextField(value, "funder"),
    destination: queryTextField(value, "destination"),
    ...(direction !== undefined ? { direction } : {}),
    ...(search !== undefined ? { search } : {}),
  };
}

function donativoListQuery(value: unknown): DonativoListQueryRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La consulta no es válida.");
  const page = nonNegativeIntegerField(value, "page");
  const limit = nonNegativeIntegerField(value, "limit");
  const validity = queryTextField(value, "validity");
  const dateFrom = queryTextField(value, "dateFrom");
  const dateTo = queryTextField(value, "dateTo");
  if (page < 1 || page > 1_000_000 || limit < 1 || limit > 100)
    throw new PersistenceError("REQUEST_INVALID", "La paginación no es válida.");
  if (validity !== "all" && validity !== "current" && validity !== "expired")
    throw new PersistenceError("REQUEST_INVALID", "La vigencia no es válida.");
  if (
    (dateFrom && !/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) ||
    (dateTo && !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) ||
    (dateFrom && dateTo && dateFrom > dateTo)
  )
    throw new PersistenceError("REQUEST_INVALID", "El rango de fechas no es válido.");
  const search = typeof value.search === "string" ? queryTextField(value, "search") : undefined;
  const direction =
    typeof value.direction === "string" ? queryTextField(value, "direction") : undefined;
  return {
    page,
    limit,
    validity,
    dateFrom,
    dateTo,
    sujetoPasivo: queryTextField(value, "sujetoPasivo"),
    position: queryTextField(value, "position"),
    source: queryTextField(value, "source"),
    type: queryTextField(value, "type"),
    occasion: queryTextField(value, "occasion"),
    ...(direction !== undefined ? { direction } : {}),
    ...(search !== undefined ? { search } : {}),
  };
}

function sujetoPasivoListQuery(value: unknown): SujetoPasivoListQueryRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La consulta no es válida.");
  const page = nonNegativeIntegerField(value, "page");
  const limit = nonNegativeIntegerField(value, "limit");
  const validity = queryTextField(value, "validity");
  const dateType = queryTextField(value, "dateType");
  const dateFrom = queryTextField(value, "dateFrom");
  const dateTo = queryTextField(value, "dateTo");
  if (page < 1 || page > 1_000_000 || limit < 1 || limit > 100)
    throw new PersistenceError("REQUEST_INVALID", "La paginación no es válida.");
  if (validity !== "all" && validity !== "current" && validity !== "expired")
    throw new PersistenceError("REQUEST_INVALID", "La vigencia no es válida.");
  if (dateType !== "incorporation" && dateType !== "end")
    throw new PersistenceError("REQUEST_INVALID", "El tipo de fecha no es válido.");
  if (
    (dateFrom && !/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) ||
    (dateTo && !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) ||
    (dateFrom && dateTo && dateFrom > dateTo)
  )
    throw new PersistenceError("REQUEST_INVALID", "El rango de fechas no es válido.");
  const direction =
    typeof value.direction === "string" ? queryTextField(value, "direction") : undefined;
  return {
    page,
    limit,
    validity,
    dateType,
    dateFrom,
    dateTo,
    search: queryTextField(value, "search"),
    ...(direction !== undefined ? { direction } : {}),
  };
}

function sujetoPasivoIncorporacionListQuery(
  value: unknown,
): SujetoPasivoIncorporacionListQueryRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La consulta no es válida.");
  const page = nonNegativeIntegerField(value, "page");
  const limit = nonNegativeIntegerField(value, "limit");
  const status = queryTextField(value, "status");
  const dateFrom = queryTextField(value, "dateFrom");
  const dateTo = queryTextField(value, "dateTo");
  if (page < 1 || page > 1_000_000 || limit < 1 || limit > 100)
    throw new PersistenceError("REQUEST_INVALID", "La paginación no es válida.");
  if (
    status !== "" &&
    status !== "Ingresada" &&
    status !== "Aceptada" &&
    status !== "Rechazada" &&
    status !== "Finalizada"
  ) {
    throw new PersistenceError("REQUEST_INVALID", "El estado no es válido.");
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
    search: queryTextField(value, "search"),
    status,
    dateFrom,
    dateTo,
  };
}

function dashboardAnalyticsQuery(value: unknown): DashboardAnalyticsQueryRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La consulta no es válida.");
  const validity = stringField(value, "validity");
  if (validity !== "all" && validity !== "current" && validity !== "expired") {
    throw new PersistenceError("REQUEST_INVALID", "La vigencia no es válida.");
  }
  const dateFrom = queryTextField(value, "dateFrom");
  const dateTo = queryTextField(value, "dateTo");
  if (
    (dateFrom && !/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) ||
    (dateTo && !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) ||
    (dateFrom && dateTo && dateFrom > dateTo)
  ) {
    throw new PersistenceError("REQUEST_INVALID", "El rango de fechas no es válido.");
  }
  const direction =
    typeof value.direction === "string" ? queryTextField(value, "direction") : undefined;
  return {
    validity,
    sujetoPasivo: queryTextField(value, "sujetoPasivo"),
    position: queryTextField(value, "position"),
    dateFrom,
    dateTo,
    ...(direction !== undefined ? { direction } : {}),
  };
}

function sujetoPasivoSearchQuery(value: unknown): SujetoPasivoSearchQueryRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La búsqueda no es válida.");
  const q = stringField(value, "q");
  const limit = nonNegativeIntegerField(value, "limit");
  if (q.length > 200 || limit < 1 || limit > 100) {
    throw new PersistenceError("REQUEST_INVALID", "La búsqueda no es válida.");
  }
  return { q, limit };
}

function helpdeskReadQuery(value: unknown): HelpdeskReadQueryRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La consulta no es válida.");
  const page = nonNegativeIntegerField(value, "page");
  const limit = nonNegativeIntegerField(value, "limit");
  const dateFrom = queryTextField(value, "dateFrom");
  const dateTo = queryTextField(value, "dateTo");
  if (page < 1 || page > 1_000_000 || limit < 1 || limit > 100)
    throw new PersistenceError("REQUEST_INVALID", "La paginación no es válida.");
  if (
    (dateFrom && !/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) ||
    (dateTo && !/^\d{4}-\d{2}-\d{2}$/.test(dateTo)) ||
    (dateFrom && dateTo && dateFrom > dateTo)
  )
    throw new PersistenceError("REQUEST_INVALID", "El rango de fechas no es válido.");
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

function adminReadQuery(value: unknown): AdminReadQueryRecord {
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

function alertMutationItems(value: unknown): readonly AlertMutationItemRecord[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 200) {
    throw new PersistenceError("REQUEST_INVALID", "Las alertas a gestionar no son válidas.");
  }
  const allowedTypes: readonly AlertTypeRecord[] = ["solicitud", "publicacion", "agenda"];
  const allowedStates: readonly AlertManagedStateRecord[] = ["leida", "no_leida", "borrada"];
  return Object.freeze(
    value.map((raw) => {
      if (!isRecord(raw)) {
        throw new PersistenceError("REQUEST_INVALID", "El elemento de alerta no es válido.");
      }
      const type = stringField(raw, "type") as AlertTypeRecord;
      if (!allowedTypes.includes(type)) {
        throw new PersistenceError("REQUEST_INVALID", "El tipo de alerta no es válido.");
      }
      const requestId = stringField(raw, "requestId");
      if (requestId.length > 64) {
        throw new PersistenceError(
          "REQUEST_INVALID",
          "El identificador de solicitud no es válido.",
        );
      }
      const state = nullableStringField(raw, "state") as AlertManagedStateRecord | null;
      if (state !== null && !allowedStates.includes(state)) {
        throw new PersistenceError("REQUEST_INVALID", "El estado de alerta no es válido.");
      }
      return Object.freeze({ type, requestId, state });
    }),
  );
}

function optionalStringField(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  if (value === undefined) return undefined;
  if (typeof value !== "string" || value.length === 0) {
    throw new PersistenceError("REQUEST_INVALID", `El campo ${key} no es válido.`);
  }
  return value;
}

function nullableBoundedStringField(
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

function helpdeskEntryCreateInput(value: unknown): HelpdeskEntryCreateRecord {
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

function helpdeskEntryUpdateInput(value: unknown): HelpdeskEntryUpdateRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La entrada no es válida.");
  return {
    ...helpdeskEntryCreateInput(value),
    id: stringField(value, "id"),
    expectedEtag: stringField(value, "expectedEtag"),
  };
}

function helpdeskEntityDeleteInput(value: unknown): HelpdeskEntityDeleteRecord {
  if (!isRecord(value))
    throw new PersistenceError("REQUEST_INVALID", "La solicitud de eliminación no es válida.");
  return {
    id: stringField(value, "id"),
    expectedEtag: stringField(value, "expectedEtag"),
  };
}

function helpdeskContactCreateInput(value: unknown): HelpdeskContactCreateRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "El contacto no es válido.");
  return {
    name: stringField(value, "name"),
    department: nullableBoundedStringField(value, "department", 500),
    email: nullableBoundedStringField(value, "email", 500),
    phone: nullableBoundedStringField(value, "phone", 100),
    notes: nullableBoundedStringField(value, "notes", 10_000),
  };
}

function helpdeskContactUpdateInput(value: unknown): HelpdeskContactUpdateRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "El contacto no es válido.");
  return {
    ...helpdeskContactCreateInput(value),
    id: stringField(value, "id"),
    expectedEtag: stringField(value, "expectedEtag"),
  };
}

function helpdeskContactMergeInput(value: unknown): HelpdeskContactMergeRecord {
  if (!isRecord(value))
    throw new PersistenceError("REQUEST_INVALID", "La fusión de contactos no es válida.");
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

function helpdeskCategoryCreateInput(value: unknown): HelpdeskCategoryCreateRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La categoría no es válida.");
  return {
    name: stringField(value, "name"),
    description: nullableBoundedStringField(value, "description", 2_000),
  };
}

function helpdeskCategoryUpdateInput(value: unknown): HelpdeskCategoryUpdateRecord {
  if (!isRecord(value)) throw new PersistenceError("REQUEST_INVALID", "La categoría no es válida.");
  return {
    ...helpdeskCategoryCreateInput(value),
    id: stringField(value, "id"),
    expectedEtag: stringField(value, "expectedEtag"),
  };
}

function helpdeskReorderInput(value: unknown): HelpdeskReorderRecord {
  if (!isRecord(value))
    throw new PersistenceError("REQUEST_INVALID", "El reordenamiento no es válido.");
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

function helpdeskDepartmentCreateInput(value: unknown): HelpdeskDepartmentCreateRecord {
  if (!isRecord(value))
    throw new PersistenceError("REQUEST_INVALID", "La dirección municipal no es válida.");
  return {
    acronym: stringField(value, "acronym"),
    name: stringField(value, "name"),
  };
}

function helpdeskDepartmentUpdateInput(value: unknown): HelpdeskDepartmentUpdateRecord {
  if (!isRecord(value))
    throw new PersistenceError("REQUEST_INVALID", "La dirección municipal no es válida.");
  return {
    ...helpdeskDepartmentCreateInput(value),
    id: stringField(value, "id"),
    expectedEtag: stringField(value, "expectedEtag"),
  };
}

function adminAuditCreateInput(value: unknown): AdminAuditCreateRecord {
  if (!isRecord(value))
    throw new PersistenceError("REQUEST_INVALID", "La auditoría semanal no es válida.");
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

function adminAuditUpdateInput(value: unknown): AdminAuditUpdateRecord {
  if (!isRecord(value))
    throw new PersistenceError("REQUEST_INVALID", "La auditoría semanal no es válida.");
  return {
    ...adminAuditCreateInput(value),
    id: stringField(value, "id"),
    expectedEtag: stringField(value, "expectedEtag"),
  };
}

function adminUserMutationInput(value: unknown): AdminUserMutationInputRecord {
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

function databaseField(record: Record<string, unknown>): DatabaseName {
  const value = stringField(record, "database");
  if (!DATABASE_NAMES.includes(value as DatabaseName)) {
    throw new PersistenceError("REQUEST_INVALID", "La base solicitada no es válida.");
  }
  return value as DatabaseName;
}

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
    const today = stringField(value, "today");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) {
      throw new PersistenceError("REQUEST_INVALID", "La fecha de consulta no es válida.");
    }
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      today,
      targetRut: nullableStringField(value, "targetRut"),
    };
  }
  if (operation === "dashboard-analytics") {
    const today = stringField(value, "today");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) {
      throw new PersistenceError("REQUEST_INVALID", "La fecha de consulta no es válida.");
    }
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      today,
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
  if (operation === "donativos-list")
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      query: donativoListQuery(value.query),
      targetRut: nullableStringField(value, "targetRut"),
    };
  if (operation === "sujetos-pasivos-list")
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      query: sujetoPasivoListQuery(value.query),
    };
  if (operation === "sujetos-pasivos-incorporaciones-list")
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      query: sujetoPasivoIncorporacionListQuery(value.query),
    };
  if (operation === "sujeto-pasivo-search")
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      query: sujetoPasivoSearchQuery(value.query),
    };
  if (operation === "helpdesk-read")
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      query: helpdeskReadQuery(value.query),
    };
  if (operation === "helpdesk-entry-create")
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskEntryCreateInput(value.input),
      createdBy: nullableBoundedStringField(value, "createdBy", 500),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  if (operation === "helpdesk-entry-update")
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskEntryUpdateInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  if (operation === "helpdesk-entry-delete")
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskEntityDeleteInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  if (operation === "helpdesk-contact-create")
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskContactCreateInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  if (operation === "helpdesk-contact-update")
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskContactUpdateInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  if (operation === "helpdesk-contact-delete")
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskEntityDeleteInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  if (operation === "helpdesk-contact-merge")
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskContactMergeInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  if (operation === "helpdesk-category-create")
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskCategoryCreateInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  if (operation === "helpdesk-category-update")
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskCategoryUpdateInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  if (operation === "helpdesk-category-delete")
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskEntityDeleteInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  if (operation === "helpdesk-category-reorder")
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskReorderInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  if (operation === "helpdesk-department-create")
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskDepartmentCreateInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  if (operation === "helpdesk-department-update")
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskDepartmentUpdateInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  if (operation === "helpdesk-department-delete")
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskEntityDeleteInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  if (operation === "helpdesk-department-reorder")
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      input: helpdeskReorderInput(value.input),
      operationId: stringField(value, "operationId"),
      publishedEtag: optionalStringField(value, "publishedEtag"),
    };
  if (operation === "alerts-list") {
    const today = stringField(value, "today");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) {
      throw new PersistenceError("REQUEST_INVALID", "La fecha de consulta no es válida.");
    }
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      today,
      targetRut: nullableStringField(value, "targetRut"),
    };
  }
  if (operation === "alerts-manage") {
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      items: alertMutationItems(value.items),
      targetRut: nullableStringField(value, "targetRut"),
    };
  }
  if (operation === "reports-sequence-get") {
    const today = stringField(value, "today");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(today)) {
      throw new PersistenceError("REQUEST_INVALID", "La fecha de consulta no es válida.");
    }
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      today,
    };
  }
  if (operation === "reports-sequence-consume") {
    const count = nonNegativeIntegerField(value, "count");
    const today = stringField(value, "today");
    if (count < 1 || count > 1_000 || !/^\d{4}-\d{2}-\d{2}$/.test(today)) {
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
    const today = stringField(value, "today");
    if (nextValue < 1 || nextValue > 1_000_000_000 || !/^\d{4}-\d{2}-\d{2}$/.test(today)) {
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
  if (operation === "excel-generate") {
    const targetPath = stringField(value, "targetPath");
    const sheetName = stringField(value, "sheetName");
    if (!Array.isArray(value.rows) || value.rows.length > 100_000) {
      throw new PersistenceError(
        "REQUEST_INVALID",
        "Las filas de la planilla Excel no son válidas.",
      );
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
      operation,
      targetPath,
      sheetName,
      rows,
    };
  }
  if (operation === "pdf-generate") {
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
        value: optionalStringField(item, "value") ?? "",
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
      operation,
      targetPath,
      documentModel: {
        title: stringField(model, "title"),
        subtitle: nullableStringField(model, "subtitle"),
        reportCode: nullableStringField(model, "reportCode"),
        generatedAt: nullableStringField(model, "generatedAt"),
        summary,
        sections,
        footerNote: nullableStringField(model, "footerNote"),
      },
    };
  }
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
  if (operation === "install") {
    if (!isRecord(value.sources)) {
      throw new PersistenceError("REQUEST_INVALID", "Los orígenes no son válidos.");
    }
    const sources = {} as Record<DatabaseName, string>;
    for (const name of DATABASE_NAMES) sources[name] = stringField(value.sources, name);
    return {
      id,
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      generationId: stringField(value, "generationId"),
      sources,
    };
  }
  if (operation === "install-snapshot") {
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
      operation,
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
  if (operation === "install-bootstrap") {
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
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      generationId: stringField(value, "generationId"),
      users: parseSnap("users"),
      data: parseSnap("data"),
    };
  }
  if (operation === "app-reconcile") {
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
      operation,
      rootDirectory: stringField(value, "rootDirectory"),
      mutations,
    };
  }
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

/**
 * Enruta una petición validada hacia el repositorio o generador de archivos correspondiente.
 *
 * @param service - Fachada {@link PersistenceService} con los repositorios activos.
 * @param request - Petición previamente validada por {@link parsePersistenceRequest}.
 * @returns Resultado de dominio serializable devuelto al proceso principal.
 */
export async function executePersistenceRequest(
  service: PersistenceService,
  request: PersistenceRequest,
): Promise<unknown> {
  switch (request.operation) {
    case "ping":
      return Object.freeze({ ready: true, driver: "node:sqlite" });
    case "recover":
      return service.recover(request.rootDirectory);
    case "active":
      return service.active(request.rootDirectory);
    case "admin-read":
      return service.admin.read(request.rootDirectory, request.query);
    case "admin-user-stage":
      return service.users.stageMutation(request.rootDirectory, request.operationId, request.input);
    case "audit-create":
      return service.admin.createAudit(
        request.rootDirectory,
        request.input,
        request.user,
        request.operationId,
        request.publishedEtag,
      );
    case "audit-update":
      return service.admin.updateAudit(
        request.rootDirectory,
        request.input,
        request.user,
        request.operationId,
        request.publishedEtag,
      );
    case "audit-delete":
      return service.admin.deleteAudit(
        request.rootDirectory,
        request.input,
        request.operationId,
        request.publishedEtag,
      );
    case "sync-status":
      return service.local.synchronizationStates(request.rootDirectory);
    case "sync-history":
      return service.local.synchronizationHistory(
        request.rootDirectory,
        request.limit,
        request.offset,
      );
    case "identity-authorize":
      return service.users.authorize(request.rootDirectory, request.email);
    case "identity-directory-status":
      return Object.freeze({ userCount: service.users.count(request.rootDirectory) });
    case "identity-list-representations":
      return service.users.listRepresentations(request.rootDirectory, request.email);
    case "identity-switch-representation":
      return service.users.switchRepresentation(
        request.rootDirectory,
        request.email,
        request.targetRut,
        request.targetName,
      );
    case "dashboard-summary":
      return service.data.dashboardSummary(request.rootDirectory, request.today, request.targetRut);
    case "dashboard-analytics":
      return service.data.dashboardAnalytics(
        request.rootDirectory,
        request.today,
        request.query,
        request.targetRut,
      );
    case "dashboard-catalog":
      return service.data.dashboardCatalog(request.rootDirectory, request.targetRut);
    case "calendar-events":
      return service.data.calendarEvents(request.rootDirectory, request.query, request.targetRut);
    case "solicitudes-list":
      return service.data.solicitudList(request.rootDirectory, request.query, request.targetRut);
    case "solicitudes-tab-counts":
      return service.data.solicitudTabCounts(
        request.rootDirectory,
        request.query,
        request.targetRut,
      );
    case "publicadas-list":
      return service.data.publicadaList(request.rootDirectory, request.query, request.targetRut);
    case "viajes-list":
      return service.data.viajeList(request.rootDirectory, request.query, request.targetRut);
    case "donativos-list":
      return service.data.donativoList(request.rootDirectory, request.query, request.targetRut);
    case "sujetos-pasivos-list":
      return service.data.sujetoPasivoList(request.rootDirectory, request.query);
    case "sujetos-pasivos-incorporaciones-list":
      return service.data.sujetoPasivoIncorporacionList(request.rootDirectory, request.query);
    case "sujeto-pasivo-search":
      return service.data.sujetoPasivoSearch(request.rootDirectory, request.query);
    case "helpdesk-read":
      return service.app.read(request.rootDirectory, request.query);
    case "helpdesk-entry-create":
      return service.app.createEntry(
        request.rootDirectory,
        request.input,
        request.createdBy,
        request.operationId,
        request.publishedEtag,
      );
    case "helpdesk-entry-update":
      return service.app.updateEntry(
        request.rootDirectory,
        request.input,
        request.operationId,
        request.publishedEtag,
      );
    case "helpdesk-entry-delete":
      return service.app.deleteEntry(
        request.rootDirectory,
        request.input,
        request.operationId,
        request.publishedEtag,
      );
    case "helpdesk-contact-create":
      return service.app.createContact(
        request.rootDirectory,
        request.input,
        request.operationId,
        request.publishedEtag,
      );
    case "helpdesk-contact-update":
      return service.app.updateContact(
        request.rootDirectory,
        request.input,
        request.operationId,
        request.publishedEtag,
      );
    case "helpdesk-contact-delete":
      return service.app.deleteContact(
        request.rootDirectory,
        request.input,
        request.operationId,
        request.publishedEtag,
      );
    case "helpdesk-contact-merge":
      return service.app.mergeContacts(
        request.rootDirectory,
        request.input,
        request.operationId,
        request.publishedEtag,
      );
    case "helpdesk-category-create":
      return service.app.createCategory(
        request.rootDirectory,
        request.input,
        request.operationId,
        request.publishedEtag,
      );
    case "helpdesk-category-update":
      return service.app.updateCategory(
        request.rootDirectory,
        request.input,
        request.operationId,
        request.publishedEtag,
      );
    case "helpdesk-category-delete":
      return service.app.deleteCategory(
        request.rootDirectory,
        request.input,
        request.operationId,
        request.publishedEtag,
      );
    case "helpdesk-category-reorder":
      return service.app.reorderCategories(
        request.rootDirectory,
        request.input,
        request.operationId,
        request.publishedEtag,
      );
    case "helpdesk-department-create":
      return service.app.createDepartment(
        request.rootDirectory,
        request.input,
        request.operationId,
        request.publishedEtag,
      );
    case "helpdesk-department-update":
      return service.app.updateDepartment(
        request.rootDirectory,
        request.input,
        request.operationId,
        request.publishedEtag,
      );
    case "helpdesk-department-delete":
      return service.app.deleteDepartment(
        request.rootDirectory,
        request.input,
        request.operationId,
        request.publishedEtag,
      );
    case "helpdesk-department-reorder":
      return service.app.reorderDepartments(
        request.rootDirectory,
        request.input,
        request.operationId,
        request.publishedEtag,
      );
    case "alerts-list":
      return service.local.alertsList(request.rootDirectory, request.today, request.targetRut);
    case "alerts-manage":
      return service.local.alertsManage(request.rootDirectory, request.items, request.targetRut);
    case "reports-sequence-get":
      return service.local.reportSequenceGet(request.rootDirectory, request.today);
    case "reports-sequence-consume":
      return service.local.reportSequenceConsume(
        request.rootDirectory,
        request.count,
        request.today,
      );
    case "reports-sequence-set":
      return service.local.reportSequenceSet(request.rootDirectory, request.value, request.today);
    case "excel-generate":
      generateExcelWorkbookFile(request.targetPath, request.sheetName, request.rows);
      return Object.freeze({ generated: true });
    case "pdf-generate":
      generateStructuredPdfFile(request.targetPath, request.documentModel);
      return Object.freeze({ generated: true });
    case "data-import":
      return service.importExcel(request);
    case "inspect":
      return service[request.database].inspect(request.rootDirectory);
    case "backup":
      return service[request.database].backup(request.rootDirectory, request.destination);
    case "install":
      return service.install(request);
    case "install-snapshot":
      return service.installSnapshot(request);
    case "install-bootstrap":
      return service.installBootstrap(request);
    case "app-reconcile":
      return service.app.reconcileMutations(request.rootDirectory, request.mutations);
    case "app-etag-sync":
      service.app.syncEntityEtag(
        request.rootDirectory,
        request.collection,
        request.entityId,
        request.etag,
        request.operationId,
      );
      return Object.freeze({ ok: true });
  }
}

/**
 * Convierte errores internos de SQLite o persistencia en un par código/mensaje seguro para IPC.
 *
 * @param error - Excepción capturada durante el parseo o ejecución de una petición.
 * @returns Objeto `{ code, message }` apto para respuesta hacia el proceso llamador.
 */
export function publicPersistenceError(error: unknown): { code: string; message: string } {
  if (error instanceof PersistenceError) return { code: error.code, message: error.message };
  if (error instanceof Error && error.message.trim()) {
    return {
      code: "PERSISTENCE_FAILED",
      message: `La operación de persistencia falló: ${error.message.trim()}`,
    };
  }
  return { code: "PERSISTENCE_FAILED", message: "La operación de persistencia falló." };
}
