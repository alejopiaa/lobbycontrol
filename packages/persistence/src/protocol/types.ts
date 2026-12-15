import type { ExcelCellInput, PdfDocumentModelInput } from "../document-generators.js";
import type {
  AdminAuditCreateRecord,
  AdminAuditUpdateRecord,
  AdminReadQueryRecord,
  AdminUserMutationInputRecord,
  AlertMutationItemRecord,
  AppRemoteMutationRecord,
  CalendarEventsQueryRecord,
  DashboardAnalyticsQueryRecord,
  DatabaseName,
  DonativoListQueryRecord,
  HelpdeskCategoryCreateRecord,
  HelpdeskCategoryUpdateRecord,
  HelpdeskContactCreateRecord,
  HelpdeskContactMergeRecord,
  HelpdeskContactUpdateRecord,
  HelpdeskDepartmentCreateRecord,
  HelpdeskDepartmentUpdateRecord,
  HelpdeskEntityDeleteRecord,
  HelpdeskEntryCreateRecord,
  HelpdeskEntryUpdateRecord,
  HelpdeskReadQueryRecord,
  HelpdeskReorderRecord,
  SolicitudListQueryRecord,
  SolicitudTabCountsQueryRecord,
  SujetoPasivoIncorporacionListQueryRecord,
  SujetoPasivoListQueryRecord,
  SujetoPasivoSearchQueryRecord,
  ViajeListQueryRecord,
} from "../types.js";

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
      readonly userScope: string;
    }
  | {
      readonly id: string;
      readonly operation: "alerts-manage";
      readonly rootDirectory: string;
      readonly items: readonly AlertMutationItemRecord[];
      readonly targetRut: string | null;
      readonly userScope: string;
      readonly today: string;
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
