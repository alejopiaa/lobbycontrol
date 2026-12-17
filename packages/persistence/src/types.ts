/** Lista cerrada de las cuatro bases SQLite que componen cada generación versionada. */
export const DATABASE_NAMES = ["data", "users", "app", "local"] as const;

/** Nombre lógico de una de las bases SQLite gestionadas por persistencia. */
export type DatabaseName = (typeof DATABASE_NAMES)[number];

/** Límites operativos de tamaño y tiempo de ejecución aplicados a SQLite y snapshots. */
export interface PersistenceLimits {
  readonly maxDatabaseBytes: number;
  readonly maxTotalBytes: number;
  readonly maxDurationMs: number;
}

/** Cuotas por defecto para tamaño individual/total de bases y timeout por operación (120 s). */
export const DEFAULT_PERSISTENCE_LIMITS: PersistenceLimits = Object.freeze({
  maxDatabaseBytes: 512 * 1024 * 1024,
  maxTotalBytes: 1024 * 1024 * 1024,
  maxDurationMs: 120_000,
});

/** Diagnóstico verificado de integridad física, claves foráneas y digest lógico de una base SQLite. */
export interface DatabaseHealth {
  readonly database: DatabaseName;
  readonly userVersion: number;
  readonly bytes: number;
  readonly integrity: "ok";
  readonly foreignKeys: "ok";
  readonly logicalDigest: string;
}

export interface BackupReceipt {
  readonly database: DatabaseName;
  readonly sourceDigest: string;
  readonly backupDigest: string;
  readonly backupSha256: string;
  readonly bytes: number;
}

export interface UserAuthorizationRecord {
  readonly userId: string;
  readonly email: string;
  readonly displayName: string;
  readonly role: string;
  readonly representedRut: string | null;
  readonly representedName: string | null;
}

export interface UserRepresentationRecord {
  readonly rut: string;
  readonly name: string;
}

export interface DashboardSummaryRecord {
  readonly users: number;
  readonly solicitudes: number;
  readonly receivedRequests: number;
  readonly todayHearings: number;
  readonly publishedHearings: number;
  readonly sujetosPasivos: number;
}

export interface DashboardAnalyticsQueryRecord {
  readonly validity: "all" | "current" | "expired";
  readonly sujetoPasivo: string;
  readonly position: string;
  readonly direction?: string | undefined;
  readonly dateFrom: string;
  readonly dateTo: string;
}

export interface DashboardInboxItemRecord {
  readonly id: string;
  readonly folio: string | null;
  readonly entryDate: string | null;
  readonly responseDeadline: string | null;
  readonly daysRemaining: number;
  readonly sujetoPasivo: string | null;
  readonly position: string | null;
  readonly sujetoActivo: string | null;
  readonly sujetoActivoRut: string | null;
  readonly represented: string | null;
  readonly materia: string | null;
  readonly detalleMateria: string | null;
  readonly status: string | null;
  readonly complianceStatus: string | null;
  readonly actionKind?: "pending_response" | "suspended" | "pending_publication" | undefined;
  readonly scheduledDate?: string | null | undefined;
  readonly publicationDeadline?: string | null | undefined;
}

export interface DashboardTodayHearingRecord {
  readonly id: string;
  readonly folio: string | null;
  readonly scheduledAt: string;
  readonly sujetoPasivo: string | null;
  readonly position: string | null;
  readonly sujetoActivo: string | null;
  readonly sujetoActivoRut: string | null;
  readonly represented: string | null;
  readonly materia: string | null;
  readonly detalleMateria: string | null;
  readonly status: string | null;
}

export interface DashboardStatusBreakdownItemRecord {
  readonly status: string;
  readonly count: number;
}

export interface DashboardYearlyPointRecord {
  readonly year: string;
  readonly solicitudes: number;
  readonly published: number;
}

export interface DashboardMonthlyVolumePointRecord {
  readonly month: string;
  readonly solicitudes: number;
  readonly published: number;
}

export interface DashboardMonthlyCompliancePointRecord {
  readonly month: string;
  readonly inTime: number;
  readonly overdue: number;
  readonly respondedOverdue?: number | undefined;
  readonly pendingOverdue?: number | undefined;
}

export interface DashboardTopSubjectItemRecord {
  readonly name: string;
  readonly count: number;
}

export interface SujetoPasivoCatalogItemRecord {
  readonly name: string;
  readonly position: string;
  readonly current: boolean;
}

export interface DashboardFilterCatalogRecord {
  readonly items: readonly SujetoPasivoCatalogItemRecord[];
}

export interface DashboardAnalyticsRecord {
  readonly total: number;
  readonly globalTotal?: number | undefined;
  readonly pending: number;
  readonly overduePending: number;
  readonly inTimePending: number;
  readonly suspended: number;
  readonly accepted: number;
  readonly rejected: number;
  readonly cancelled: number;
  readonly delegated: number;
  readonly responded: number;
  readonly respondedInTime: number;
  readonly respondedOverdue: number;
  readonly published: number;
  readonly pendingPublication: number;
  readonly overduePendingPublication: number;
  readonly inTimePendingPublication: number;
  readonly overdueCritical: number;
  readonly nextFutureHearingDate: string | null;
  readonly inbox: readonly DashboardInboxItemRecord[];
  readonly suspendedInbox: readonly DashboardInboxItemRecord[];
  readonly pendingPublicationInbox: readonly DashboardInboxItemRecord[];
  readonly todayHearings: readonly DashboardTodayHearingRecord[];
  readonly statusBreakdown: readonly DashboardStatusBreakdownItemRecord[];
  readonly yearlyEvolution: readonly DashboardYearlyPointRecord[];
  readonly monthlyEvolution?: readonly DashboardMonthlyVolumePointRecord[] | undefined;
  readonly monthlyCompliance: readonly DashboardMonthlyCompliancePointRecord[];
  readonly topSujetosPasivos: readonly DashboardTopSubjectItemRecord[];
  readonly filterCatalog: readonly SujetoPasivoCatalogItemRecord[];
}

export interface CalendarEventsQueryRecord {
  readonly startDate: string;
  readonly endDate: string;
  readonly search: string;
  readonly validity: "all" | "current" | "expired";
}

export interface CalendarEventRecord {
  readonly id: string;
  readonly lobbyId: string | null;
  readonly folio: string | null;
  readonly scheduledAt: string;
  readonly sujetoPasivo: string | null;
  readonly position: string | null;
  readonly cleanPosition: string | null;
  readonly sujetoActivo: string | null;
  readonly sujetoActivoRut: string | null;
  readonly represented: string | null;
  readonly materia: string | null;
  readonly detalleMateria: string | null;
  readonly status: string | null;
  readonly responseDate: string | null;
  readonly current: boolean;
  readonly published: boolean;
  readonly publishedAt: string | null;
  readonly publicationDeadline: string | null;
}

export interface CalendarEventsRecord {
  readonly items: readonly CalendarEventRecord[];
}

export interface SolicitudListQueryRecord {
  readonly page: number;
  readonly limit: number;
  readonly folio: string;
  readonly sujetoPasivo: string;
  readonly sujetoActivo: string;
  readonly materia: string;
  readonly status: string;
  readonly statuses?: readonly string[] | undefined;
  readonly validity: "all" | "current" | "expired";
  readonly dateFrom: string;
  readonly dateTo: string;
  readonly position?: string | undefined;
  readonly direction?: string | undefined;
  readonly compliance?: string | undefined;
  readonly search?: string | undefined;
  readonly pendingPublication?: boolean | undefined;
  readonly pendingPublicationDateMode?: "entry" | "scheduled" | "by_status_deadline" | undefined;
  readonly boardStage?: "scheduled_future" | "pending_publication_past" | undefined;
  readonly includeSummary?: boolean | undefined;
}

export interface SolicitudListItemRecord {
  readonly id: string;
  readonly lobbyId: string | null;
  readonly folio: string | null;
  readonly entryDate: string | null;
  readonly responseDate: string | null;
  readonly scheduledDate: string | null;
  readonly sujetoPasivo: string | null;
  readonly position: string | null;
  readonly sujetoActivo: string | null;
  readonly sujetoActivoRut: string | null;
  readonly represented: string | null;
  readonly gender: string | null;
  readonly materia: string | null;
  readonly detalleMateria: string | null;
  readonly status: string | null;
  readonly cleanPosition: string | null;
  readonly procurementCode: string | null;
  readonly responseDeadline: string | null;
  readonly businessDaysToRespond: number | null;
  readonly complianceStatus: string | null;
  readonly publicationDeadline: string | null;
  readonly delegatedBy: string | null;
  readonly current: boolean;
  readonly pendingPublication?: boolean | undefined;
}

export interface SolicitudListSummaryRecord {
  readonly total: number;
  readonly withoutResponse: number;
  readonly pendingPublication: number;
  readonly overdue: number;
}

export interface SolicitudListPageRecord {
  readonly items: readonly SolicitudListItemRecord[];
  readonly total: number;
  readonly page: number;
  readonly limit: number;
  readonly summary?: SolicitudListSummaryRecord | undefined;
  readonly excludedWithoutDateCount?: number | undefined;
}

export type SolicitudTabCountsQueryRecord = Omit<
  SolicitudListQueryRecord,
  | "page"
  | "limit"
  | "includeSummary"
  | "pendingPublication"
  | "pendingPublicationDateMode"
  | "boardStage"
>;

export interface SolicitudTabCountsRecord {
  readonly solicitudes: number;
  readonly pendingPublication: number;
  readonly board: number;
}

export interface PublicadaListItemRecord {
  readonly id: string;
  readonly lobbyId: string | null;
  readonly folio: string | null;
  readonly status: string | null;
  readonly format: string | null;
  readonly materia: string | null;
  readonly detalleMateria: string | null;
  readonly place: string | null;
  readonly municipality: string | null;
  readonly sujetoPasivo: string | null;
  readonly position: string | null;
  readonly sujetoActivo: string | null;
  readonly sujetoActivoRut: string | null;
  readonly gender: string | null;
  readonly type: string | null;
  readonly represented: string | null;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly duration: string | null;
  readonly publishedAt: string | null;
  readonly compliance: string | null;
  readonly solicitudLobbyId: string | null;
  readonly current: boolean;
}

export interface PublicadaListPageRecord {
  readonly items: readonly PublicadaListItemRecord[];
  readonly total: number;
  readonly page: number;
  readonly limit: number;
}

export interface ViajeListQueryRecord {
  readonly page: number;
  readonly limit: number;
  readonly sujetoPasivo: string;
  readonly position: string;
  readonly direction?: string | undefined;
  readonly funder: string;
  readonly destination: string;
  readonly search?: string | undefined;
  readonly validity: "all" | "current" | "expired";
  readonly dateFrom: string;
  readonly dateTo: string;
}

export interface ViajeListItemRecord {
  readonly id: string;
  readonly sujetoPasivo: string | null;
  readonly position: string | null;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly destination: string | null;
  readonly purpose: string | null;
  readonly items: string | null;
  readonly totalCost: number;
  readonly fundedBy: string | null;
  readonly type: string | null;
  readonly modifiedAt: string | null;
  readonly current: boolean;
}

export interface ViajeListPageRecord {
  readonly items: readonly ViajeListItemRecord[];
  readonly total: number;
  readonly page: number;
  readonly limit: number;
  readonly summary: Readonly<{
    totalTravels: number;
    totalInvestment: number;
    internalFunding: number;
    externalFunding: number;
    totalSubjects: number;
  }>;
}

export interface DonativoListQueryRecord {
  readonly page: number;
  readonly limit: number;
  readonly sujetoPasivo: string;
  readonly position: string;
  readonly direction?: string | undefined;
  readonly source: string;
  readonly type: string;
  readonly occasion: string;
  readonly search?: string | undefined;
  readonly validity: "all" | "current" | "expired";
  readonly dateFrom: string;
  readonly dateTo: string;
}
export interface DonativoListItemRecord {
  readonly id: string;
  readonly sujetoPasivo: string | null;
  readonly position: string | null;
  readonly receivedAt: string | null;
  readonly source: string | null;
  readonly description: string | null;
  readonly occasion: string | null;
  readonly type: string | null;
  readonly modifiedAt: string | null;
  readonly current: boolean;
}
export interface DonativoListPageRecord {
  readonly items: readonly DonativoListItemRecord[];
  readonly total: number;
  readonly page: number;
  readonly limit: number;
  readonly summary: Readonly<{
    totalDonations: number;
    totalSubjects: number;
    totalSources: number;
    currentYearDonations: number;
  }>;
}

export interface SujetoPasivoListQueryRecord {
  readonly page: number;
  readonly limit: number;
  readonly search: string;
  readonly validity: "all" | "current" | "expired";
  readonly direction?: string | undefined;
  readonly dateType: "incorporation" | "end";
  readonly dateFrom: string;
  readonly dateTo: string;
}
export interface SujetoPasivoSearchQueryRecord {
  readonly q: string;
  readonly limit: number;
}
export interface SujetoPasivoSearchOptionRecord {
  readonly rut: string;
  readonly name: string;
  readonly currentCount: number;
  readonly expiredCount: number;
}
export interface SujetoPasivoListItemRecord {
  readonly id: string;
  readonly lobbyId: string | null;
  readonly name: string;
  readonly rut: string | null;
  readonly position: string | null;
  readonly type: string | null;
  readonly zone: string | null;
  readonly legalSupport: string | null;
  readonly technicalAssistant: string | null;
  readonly incorporatedAt: string | null;
  readonly endedAt: string | null;
  readonly current: boolean;
  readonly acceptedRequestsCount: number;
  readonly totalRequestsCount: number;
  readonly lastScheduledAt: string | null;
  readonly nextScheduledAt: string | null;
  readonly travelsCount: number;
  readonly lastTravelAt: string | null;
  readonly totalTravelCost: number;
  readonly donationsCount: number;
  readonly lastDonationAt: string | null;
}
export interface SujetoPasivoListPageRecord {
  readonly items: readonly SujetoPasivoListItemRecord[];
  readonly total: number;
  readonly page: number;
  readonly limit: number;
  readonly summary: Readonly<{
    totalSubjects: number;
    currentSubjects: number;
    expiredSubjects: number;
    uniquePositions: number;
  }>;
}

export interface SujetoPasivoIncorporacionListQueryRecord {
  readonly page: number;
  readonly limit: number;
  readonly search: string;
  readonly status: string;
  readonly dateFrom: string;
  readonly dateTo: string;
}

export interface SujetoPasivoIncorporacionItemRecord {
  readonly id: string;
  readonly folio: string;
  readonly entryDate: string | null;
  readonly deadline: string | null;
  readonly daysRemaining: number | null;
  readonly complianceStatus: string;
  readonly sujetoPasivo: string | null;
  readonly funcion: string | null;
  readonly requesterName: string | null;
  readonly requesterRut: string | null;
  readonly observations: string | null;
  readonly status: string;
}

export interface SujetoPasivoIncorporacionPageRecord {
  readonly items: readonly SujetoPasivoIncorporacionItemRecord[];
  readonly total: number;
  readonly page: number;
  readonly limit: number;
  readonly summary: Readonly<{
    total: number;
    entered: number;
    accepted: number;
    rejected: number;
    finalized: number;
    overdueEntered: number;
  }>;
}

export interface HelpdeskReadQueryRecord {
  readonly page: number;
  readonly limit: number;
  readonly ticketSearch: string;
  readonly channel: string;
  readonly category: string;
  readonly department?: string | undefined;
  readonly status: string;
  readonly dateFrom: string;
  readonly dateTo: string;
  readonly contactSearch: string;
}
export interface AppRemoteMutationRecord {
  readonly operationId: string;
  readonly collection: string;
  readonly entityId: string;
  readonly payloadJson: string;
  readonly etag: string;
  readonly committedAt: string;
}
export interface AppReconcileResultRecord {
  readonly applied: number;
  readonly skipped: number;
}
export interface HelpdeskTicketRecord {
  readonly id: string;
  readonly code: string;
  readonly occurredAt: string | null;
  readonly channel: string;
  readonly requesterName: string;
  readonly department: string | null;
  readonly email: string | null;
  readonly phone: string | null;
  readonly category: string;
  readonly lobbyFolio: string | null;
  readonly reason: string;
  readonly solution: string | null;
  readonly status: string;
  readonly represented: string | null;
  readonly createdBy: string | null;
  readonly etag: string;
}
export interface HelpdeskContactRecord {
  readonly id: string;
  readonly name: string;
  readonly department: string | null;
  readonly email: string | null;
  readonly phone: string | null;
  readonly notes: string | null;
  readonly totalTickets: number;
  readonly lastAssistanceAt: string | null;
  readonly etag: string;
}
export interface HelpdeskCatalogRecord {
  readonly id: string;
  readonly name: string;
  readonly description: string | null;
  readonly order: number;
  readonly etag: string;
}
export interface HelpdeskDepartmentRecord extends HelpdeskCatalogRecord {
  readonly acronym: string;
}
export interface HelpdeskReadResultRecord {
  readonly tickets: readonly HelpdeskTicketRecord[];
  readonly total: number;
  readonly page: number;
  readonly limit: number;
  readonly summary: Readonly<{
    totalTickets: number;
    currentMonthTickets: number;
    resolvedTickets: number;
    pendingTickets: number;
    totalContacts: number;
    topDepartment: string | null;
  }>;
  readonly contacts: readonly HelpdeskContactRecord[];
  readonly categories: readonly HelpdeskCatalogRecord[];
  readonly departments: readonly HelpdeskDepartmentRecord[];
  readonly categoriesOrderEtag: string;
  readonly departmentsOrderEtag: string;
}
export interface HelpdeskEntryCreateRecord {
  readonly occurredAt: string;
  readonly channel: string;
  readonly requesterName: string;
  readonly department: string | null;
  readonly email: string | null;
  readonly phone: string | null;
  readonly category: string;
  readonly lobbyFolio: string | null;
  readonly reason: string;
  readonly solution: string | null;
  readonly status: string;
  readonly represented: string | null;
  readonly contactId: string | null;
}
export interface HelpdeskEntryUpdateRecord extends HelpdeskEntryCreateRecord {
  readonly id: string;
  readonly expectedEtag: string;
}
export interface HelpdeskEntityDeleteRecord {
  readonly id: string;
  readonly expectedEtag: string;
}
export interface HelpdeskEntryMutationResultRecord {
  readonly etag: string;
  readonly ticket: HelpdeskTicketRecord;
}
export interface HelpdeskContactCreateRecord {
  readonly name: string;
  readonly department: string | null;
  readonly email: string | null;
  readonly phone: string | null;
  readonly notes: string | null;
}
export interface HelpdeskContactUpdateRecord extends HelpdeskContactCreateRecord {
  readonly id: string;
  readonly expectedEtag: string;
}
export interface HelpdeskContactMutationResultRecord {
  readonly etag: string;
  readonly contact: HelpdeskContactRecord;
}
export interface HelpdeskContactMergeRecord {
  readonly targetId: string;
  readonly sourceIds: readonly string[];
  readonly expectedEtag: string;
}
export interface HelpdeskContactMergeResultRecord {
  readonly etag: string;
  readonly targetId: string;
  readonly mergedCount: number;
}
export interface HelpdeskCategoryCreateRecord {
  readonly name: string;
  readonly description: string | null;
}
export interface HelpdeskCategoryUpdateRecord extends HelpdeskCategoryCreateRecord {
  readonly id: string;
  readonly expectedEtag: string;
}
export interface HelpdeskCategoryMutationResultRecord {
  readonly etag: string;
  readonly category: HelpdeskCatalogRecord;
}
export interface HelpdeskReorderRecord {
  readonly ids: readonly string[];
  readonly expectedEtag: string;
}
export interface HelpdeskDepartmentCreateRecord {
  readonly acronym: string;
  readonly name: string;
}
export interface HelpdeskDepartmentUpdateRecord extends HelpdeskDepartmentCreateRecord {
  readonly id: string;
  readonly expectedEtag: string;
}
export interface HelpdeskDepartmentMutationResultRecord {
  readonly etag: string;
  readonly department: HelpdeskDepartmentRecord;
}
export interface HelpdeskEntityMutationReceiptRecord {
  readonly etag: string;
}

/** Lista blanca estricta de tablas consultables por el inspector administrativo en cada base. */
export const INSPECTOR_TABLE_ALLOWLIST = {
  data: [
    "solicitudes_sh",
    "publicadas_ph",
    "sujetos_pasivos_sph",
    "sujetos_pasivos_vigentes",
    "viajes_vh",
    "donativos_dh",
    "solicitudes_incorporacion_sisph",
  ],
  users: ["usuarios"],
  app: [
    "auditoria_semanal",
    "bitacora_asistencias",
    "contactos_asistencia",
    "asistencia_categorias",
    "direcciones_municipales",
    "configuracion",
    "historial_sincronizaciones",
  ],
  local: ["alertas_gestionadas", "configuracion_local", "local_database_sync"],
} as const satisfies Readonly<Record<DatabaseName, readonly string[]>>;

export type InspectorTableName = (typeof INSPECTOR_TABLE_ALLOWLIST)[DatabaseName][number];
export type AdminLogSeverityFilter = "all" | "error" | "warn" | "auth" | "info";
export type AdminLogSeverity = "error" | "warn" | "auth" | "info";
export type InspectorScalarValue = string | number | boolean | null;

export interface AdminReadQueryRecord {
  readonly userSearch: string;
  readonly role:
    "" | "Administrador" | "Auditor" | "Analista" | "Sujeto Pasivo" | "Asistente técnico";
  readonly auditPage: number;
  readonly auditLimit: number;
  readonly inspectorDatabase: DatabaseName;
  readonly inspectorTable: InspectorTableName;
  readonly inspectorSearch: string;
  readonly inspectorPage: number;
  readonly inspectorLimit: number;
  readonly logSeverity: AdminLogSeverityFilter;
  readonly logSearch: string;
  readonly logPage: number;
  readonly logLimit: number;
}
export interface AdminUserRecord {
  readonly id: string;
  readonly email: string;
  readonly firstNames: string | null;
  readonly lastNames: string | null;
  readonly name: string;
  readonly role: "Administrador" | "Auditor" | "Analista" | "Sujeto Pasivo" | "Asistente técnico";
  readonly rut: string | null;
  readonly assistedRuts: string | null;
}
export interface AdminUserMutationInputRecord {
  readonly type: "create" | "update" | "delete";
  readonly id?: string;
  readonly email?: string;
  readonly firstNames?: string;
  readonly lastNames?: string | null;
  readonly role?: AdminUserRecord["role"];
  readonly rut?: string | null;
  readonly assistedRuts?: string | null;
  readonly currentEmail: string;
}
export interface StagedAdminUserMutationRecord {
  readonly fileName: string;
  readonly user: AdminUserRecord | null;
  readonly requiresLogin: boolean;
}
export interface AdminAuditRecord {
  readonly id: string;
  readonly occurredAt: string;
  readonly total: number;
  readonly entered: number;
  readonly accepted: number;
  readonly rejected: number;
  readonly suspended: number;
  readonly cancelled: number;
  readonly delegated: number;
  readonly published: number;
  readonly user: string | null;
  readonly status: string;
  readonly etag: string;
}
export interface AdminAuditCreateRecord {
  readonly occurredAt: string;
  readonly entered: number;
  readonly accepted: number;
  readonly rejected: number;
  readonly suspended: number;
  readonly cancelled: number;
  readonly delegated: number;
  readonly published: number;
  readonly status: string;
}
export interface AdminAuditUpdateRecord extends AdminAuditCreateRecord {
  readonly id: string;
  readonly expectedEtag: string;
}
export interface AdminAuditMutationResultRecord {
  readonly etag: string;
  readonly audit: AdminAuditRecord;
}
export interface AdminDatabaseHealthRecord {
  readonly database: DatabaseName;
  readonly fileName: "data.db" | "users.db" | "app.db" | "local.db";
  readonly userVersion: number;
  readonly bytes: number;
  readonly integrity: "ok";
  readonly foreignKeys: "ok";
  readonly tableCount: number;
  readonly tables: readonly InspectorTableName[];
}
export interface AdminInspectorRecord {
  readonly database: DatabaseName;
  readonly table: InspectorTableName;
  readonly availableTables: Readonly<Record<DatabaseName, readonly InspectorTableName[]>>;
  readonly columns: readonly string[];
  readonly rows: readonly Readonly<Record<string, InspectorScalarValue>>[];
  readonly total: number;
  readonly page: number;
  readonly limit: number;
}
export interface AdminLogEntryRecord {
  readonly id: string;
  readonly occurredAt: string | null;
  readonly code: string;
  readonly severity: AdminLogSeverity;
  readonly message: string;
  readonly details: string | null;
}
export interface AdminLogsPageRecord {
  readonly items: readonly AdminLogEntryRecord[];
  readonly total: number;
  readonly page: number;
  readonly limit: number;
  readonly summary?: Readonly<{
    total: number;
    error: number;
    warn: number;
    auth: number;
    info: number;
  }>;
}
export interface AdminLastImportRecord {
  readonly occurredAt: string;
  readonly user: string | null;
  readonly status: string;
  readonly fileName: string | null;
  readonly insertedCount: number | null;
  readonly updatedCount: number | null;
}
export interface AdminReadResultRecord {
  readonly users: readonly AdminUserRecord[];
  readonly userSummary: Readonly<{
    total: number;
    administrators: number;
    analysts?: number;
    auditors?: number;
    technicalAssistants: number;
    sujetosPasivos: number;
  }>;
  readonly audits: readonly AdminAuditRecord[];
  readonly auditMonthly?: readonly AdminAuditRecord[] | undefined;
  readonly auditTotal: number;
  readonly auditPage: number;
  readonly auditLimit: number;
  readonly auditSnapshot: Readonly<{
    entered: number;
    accepted: number;
    rejected: number;
    suspended: number;
    cancelled: number;
    delegated: number;
    published: number;
  }>;
  readonly databaseHealth: readonly AdminDatabaseHealthRecord[];
  readonly inspector: AdminInspectorRecord;
  readonly logs: AdminLogsPageRecord;
  readonly lastImport?: AdminLastImportRecord | null;
}

export interface ActiveDatabaseReceipt extends DatabaseHealth {
  readonly sha256: string;
}

/** Descriptor raíz `active.json` que identifica la generación vigente y los recibos de sus cuatro bases. */
export interface ActiveGeneration {
  readonly generationId: string;
  readonly activatedAt: string;
  readonly databases: Readonly<Record<DatabaseName, ActiveDatabaseReceipt>>;
}

/** Puntos de fallo inyectables en pruebas de recuperación ante caídas del instalador de generaciones. */
export type InstallationCrashPoint =
  | "after-journal"
  | "after-data"
  | "after-users"
  | "after-app"
  | "after-local"
  | "after-generation"
  | "after-switch";

export interface InstallGenerationInput {
  readonly rootDirectory: string;
  readonly generationId: string;
  readonly sources: Readonly<Record<DatabaseName, string>>;
  readonly crashAt?: InstallationCrashPoint;
}

export interface InstallSnapshotInput {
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

export interface InstallBootstrapSnapshotInput {
  readonly compressedFile: string;
  readonly expectedSha256: string;
  readonly expectedSourceBytes: number;
  readonly expectedCompressedBytes: number;
  readonly remoteGeneration: number;
  readonly etag: string;
  readonly operationId: string;
}

export interface InstallBootstrapInput {
  readonly rootDirectory: string;
  readonly generationId: string;
  readonly users: InstallBootstrapSnapshotInput;
  readonly data: InstallBootstrapSnapshotInput;
}

export interface SynchronizationStateRecord {
  readonly kind: "data" | "users";
  readonly generation: number;
  readonly etag: string;
  readonly sha256: string;
  readonly operationId: string;
  readonly updatedAt: string;
}

export interface SynchronizationHistoryRecord {
  readonly id: string;
  readonly kind: "data" | "users" | "app";
  readonly direction: "pull" | "push" | "mutation";
  readonly state: "confirmed" | "conflict" | "failed" | "recovered";
  readonly generation: number | null;
  readonly etag: string | null;
  readonly sha256: string | null;
  readonly operationId: string;
  readonly createdAt: string;
}

export type AlertTypeRecord = "solicitud" | "publicacion" | "agenda";
export type AlertManagedStateRecord = "leida" | "pospuesta" | "activa";
export type AlertSeverityRecord = "danger" | "warning" | "info";

export interface AlertItemRecord {
  readonly id: string;
  readonly type: AlertTypeRecord;
  readonly folio: string | null;
  readonly sujetoPasivo: string | null;
  readonly sujetoActivo: string | null;
  readonly materia: string | null;
  readonly detalleMateria: string | null;
  readonly deadline: string | null;
  readonly daysRemaining: number;
  readonly severity: AlertSeverityRecord;
  readonly message: string;
  readonly managedState: "leida" | "pospuesta" | null;
  readonly snoozedUntil?: string | null | undefined;
  readonly escalated?: boolean | undefined;
}

export interface AlertsListResultRecord {
  readonly items: readonly AlertItemRecord[];
  readonly summary: Readonly<{
    total: number;
    pending: number;
    snoozed: number;
    read: number;
    solicitud: number;
    publicacion: number;
    agenda: number;
  }>;
}

export interface AlertMutationItemRecord {
  readonly type: AlertTypeRecord;
  readonly requestId: string;
  readonly state: AlertManagedStateRecord | null;
  readonly snoozedUntil?: string | null | undefined;
}

export interface ReportSequenceRecord {
  readonly current: number;
  readonly formattedNext: string;
}

export interface ReportSequenceConsumeResultRecord {
  readonly start: number;
  readonly count: number;
  readonly next: number;
  readonly firstCode: string;
  readonly codes: readonly string[];
}

export interface SheetImportStatsRecord {
  readonly inserts: number;
  readonly updates: number;
  readonly skipped: number;
  readonly deletes: number;
}

export interface DataImportStatsRecord {
  readonly sh: SheetImportStatsRecord;
  readonly ph: SheetImportStatsRecord;
  readonly sph: SheetImportStatsRecord;
  readonly vh: SheetImportStatsRecord;
  readonly dh: SheetImportStatsRecord;
  readonly sisph: SheetImportStatsRecord;
}

export interface DataImportInputRecord {
  readonly rootDirectory: string;
  readonly excelPath: string;
  readonly generationId: string;
  readonly operationId: string;
  readonly userEmail: string | null;
}

export interface DataImportResultRecord {
  readonly generationId: string;
  readonly sha256: string;
  readonly stats: DataImportStatsRecord;
}

/** Error controlado de la capa de persistencia con código máquina y mensaje sanitizado. */
export class PersistenceError extends Error {
  public constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "PersistenceError";
  }
}
