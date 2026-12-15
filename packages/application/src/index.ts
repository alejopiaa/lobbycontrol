import type {
  ActiveRepresentation,
  AdminAuditCreateInput,
  AdminAuditDeleteInput,
  AdminAuditMutationResult,
  AdminAuditUpdateInput,
  AdminUserCreateInput,
  AdminUserDeleteInput,
  AdminUserMutationResult,
  AdminUserUpdateInput,
  DatabaseBackupInput,
  AdminReadInput,
  AdminReadResult,
  AlertsListResult,
  AlertsManageInput,
  CalendarEvents,
  CalendarEventsInput,
  CancelOperationOutput,
  DashboardAnalytics,
  DashboardAnalyticsInput,
  DashboardFilterCatalog,
  DashboardSummary,
  DataImportInput,
  DataImportResult,
  DonativoListInput,
  DonativoListPage,
  EmailDraftOpenInput,
  EmailDraftOpenResult,
  ExcelGenerateInput,
  GeneratedArtifactResult,
  HelpdeskCategoryCreateInput,
  HelpdeskCategoryMutationResult,
  HelpdeskCategoryUpdateInput,
  HelpdeskContactCreateInput,
  HelpdeskContactMergeInput,
  HelpdeskContactMergeResult,
  HelpdeskContactMutationResult,
  HelpdeskContactUpdateInput,
  HelpdeskDepartmentCreateInput,
  HelpdeskDepartmentMutationResult,
  HelpdeskDepartmentUpdateInput,
  HelpdeskEntityDeleteInput,
  HelpdeskEntryCreateInput,
  HelpdeskEntryMutationResult,
  HelpdeskEntryUpdateInput,
  HelpdeskReadInput,
  HelpdeskReadResult,
  HelpdeskReorderInput,
  IdentityDirectoryStatus,
  MutationOperationReceipt,
  OperationReceipt,
  SujetoPasivoIncorporacionListInput,
  SujetoPasivoIncorporacionPage,
  SujetoPasivoListInput,
  SujetoPasivoListPage,
  PdfGenerateInput,
  PublicadaListInput,
  PublicadaListPage,
  PublisherCredentialStatus,
  PublisherCredentialImportInput,
  PublisherCredentialImportOutput,
  SujetoPasivoSearchInput,
  SujetoPasivoSearchResult,
  ReleaseFileGrantOutput,
  ReportSequence,
  ReportSequenceConsumeInput,
  ReportSequenceConsumeResult,
  ReportSequenceSetInput,
  ReportSequenceSetResult,
  RepresentationSwitch,
  RepresentedSubjects,
  SolicitudListInput,
  SolicitudListPage,
  SolicitudTabCounts,
  SolicitudTabCountsInput,
  ResultEnvelope,
  SnapshotReceipt,
  SelectDirectoryInput,
  SelectDirectoryOutput,
  SelectOpenFileInput,
  SelectOpenFileOutput,
  SelectSaveTargetInput,
  SelectSaveTargetOutput,
  SessionExtension,
  SessionView,
  SynchronizationHistoryInput,
  SynchronizationHistoryPage,
  SynchronizationStatus,
  ViajeListInput,
  ViajeListPage,
} from "@lobbycontrol/contracts";

/** Error de aplicación tipado propagado desde la capa de servicios hacia la UI. */
export class ApplicationError extends Error {
  /**
   * Construye un error controlado con código público, bandera de reintento y trazabilidad.
   *
   * @param code - Código máquina identificador de la falla.
   * @param message - Mensaje legible para presentar en interfaz.
   * @param retryable - Indica si el usuario puede reintentar la operación de forma segura.
   * @param correlationId - Identificador de correlación para diagnóstico en registros.
   */
  public constructor(
    public readonly code: string,
    message: string,
    public readonly retryable: boolean,
    public readonly correlationId: string,
  ) {
    super(message);
    this.name = "ApplicationError";
  }
}

/** Puerto de comunicación de autenticación, directorio y representaciones. */
export interface SessionGateway {
  readonly login: (requestId: string) => Promise<ResultEnvelope<SessionView>>;
  readonly logout: () => Promise<ResultEnvelope<OperationReceipt>>;
  readonly session: () => Promise<ResultEnvelope<SessionView | null>>;
  readonly extend: () => Promise<ResultEnvelope<SessionExtension>>;
  readonly directoryStatus: () => Promise<ResultEnvelope<IdentityDirectoryStatus>>;
  readonly representations: () => Promise<ResultEnvelope<RepresentedSubjects>>;
  readonly switchRepresentation: (
    input: RepresentationSwitch,
  ) => Promise<ResultEnvelope<SessionView>>;
  readonly cancel: (requestId: string) => Promise<ResultEnvelope<CancelOperationOutput>>;
}

/** Estado inicial devuelto al arrancar la aplicación con directorio y sesión vigente. */
export interface SessionBootstrap {
  readonly directory: IdentityDirectoryStatus;
  readonly session: SessionView | null;
}

const sessionExpiredListeners = new Set<(error: ApplicationError) => void>();

/** Suscribe un callback global para detectar errores de sesión expirada en operaciones IPC. */
export function subscribeSessionExpired(listener: (error: ApplicationError) => void): () => void {
  sessionExpiredListeners.add(listener);
  return () => {
    sessionExpiredListeners.delete(listener);
  };
}

/** Notifica a los suscriptores globales que la sesión activa requiere reautenticación. */
export function reportSessionExpired(error: ApplicationError): void {
  for (const listener of sessionExpiredListeners) {
    listener(error);
  }
}

// Convierte los sobres fallidos del contrato IPC en excepciones tipadas para los hooks React.
function unwrap<T>(result: ResultEnvelope<T>): T {
  if (result.ok) return result.data;
  const error = new ApplicationError(
    result.error.code,
    result.error.message,
    result.error.retryable,
    result.error.correlationId,
  );
  if (error.code === "AUTH_REAUTH_REQUIRED" || error.code === "AUTH_SESSION_EXPIRED") {
    reportSessionExpired(error);
  }
  throw error;
}

/** Servicio de aplicación para arranque de sesión, acceso SSO, renovación y cambio de representación. */
export class SessionApplicationService {
  public constructor(private readonly gateway: SessionGateway) {}

  public async bootstrap(): Promise<SessionBootstrap> {
    const [directory, session] = await Promise.all([
      this.gateway.directoryStatus().then(unwrap),
      this.gateway.session().then(unwrap),
    ]);
    return Object.freeze({ directory, session });
  }

  public async login(requestId: string): Promise<SessionView> {
    return unwrap(await this.gateway.login(requestId));
  }

  public async cancelLogin(requestId: string): Promise<CancelOperationOutput> {
    return unwrap(await this.gateway.cancel(requestId));
  }

  public async logout(): Promise<void> {
    unwrap(await this.gateway.logout());
  }

  public async extend(session: SessionView): Promise<SessionView> {
    const extension = unwrap(await this.gateway.extend());
    return Object.freeze({ ...session, expiresAt: extension.expiresAt });
  }

  public async listRepresentations(): Promise<readonly ActiveRepresentation[]> {
    return unwrap(await this.gateway.representations());
  }

  public async switchRepresentation(target: ActiveRepresentation | null): Promise<SessionView> {
    return unwrap(
      await this.gateway.switchRepresentation({
        targetRut: target?.rut ?? null,
        targetName: target?.name ?? null,
      }),
    );
  }
}

/** Puerto de lectura de métricas, analítica y catálogo del tablero principal. */
export interface DashboardGateway {
  readonly summary: () => Promise<ResultEnvelope<DashboardSummary>>;
  readonly analytics?: (
    input: DashboardAnalyticsInput,
  ) => Promise<ResultEnvelope<DashboardAnalytics>>;
  readonly catalog?: () => Promise<ResultEnvelope<DashboardFilterCatalog>>;
}

/** Servicio de aplicación para consultas agregadas y catálogos compartidos del tablero. */
export class DashboardApplicationService {
  public constructor(private readonly gateway: DashboardGateway) {}

  public async loadSummary(): Promise<DashboardSummary> {
    return unwrap(await this.gateway.summary());
  }

  public async loadAnalytics(input: DashboardAnalyticsInput): Promise<DashboardAnalytics> {
    if (!this.gateway.analytics) {
      throw new ApplicationError(
        "DASHBOARD_ANALYTICS_UNAVAILABLE",
        "La analítica del escritorio no está disponible en este entorno.",
        true,
        "",
      );
    }
    return unwrap(await this.gateway.analytics(input));
  }

  public async loadCatalog(): Promise<DashboardFilterCatalog> {
    if (!this.gateway.catalog) {
      return { items: [] };
    }
    return unwrap(await this.gateway.catalog());
  }
}

/** Puerto de consulta paginada para donativos. */
export interface DonativosGateway {
  readonly list: (input: DonativoListInput) => Promise<ResultEnvelope<DonativoListPage>>;
}
/** Servicio de aplicación para el listado de donativos. */
export class DonativosApplicationService {
  public constructor(private readonly gateway: DonativosGateway) {}
  public async list(input: DonativoListInput): Promise<DonativoListPage> {
    return unwrap(await this.gateway.list(input));
  }
}

/** Puerto de consulta para directorio e incorporaciones de sujetos pasivos. */
export interface SujetosPasivosGateway {
  readonly list: (input: SujetoPasivoListInput) => Promise<ResultEnvelope<SujetoPasivoListPage>>;
  readonly listIncorporaciones?: (
    input: SujetoPasivoIncorporacionListInput,
  ) => Promise<ResultEnvelope<SujetoPasivoIncorporacionPage>>;
}
function unavailableCorrelationId(): string {
  const runtimeCrypto = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  return typeof runtimeCrypto?.randomUUID === "function"
    ? runtimeCrypto.randomUUID()
    : "local-unavailable";
}

/** Servicio de aplicación para directorio e incorporaciones de sujetos pasivos. */
export class SujetosPasivosApplicationService {
  public constructor(private readonly gateway: SujetosPasivosGateway) {}
  public async list(input: SujetoPasivoListInput): Promise<SujetoPasivoListPage> {
    return unwrap(await this.gateway.list(input));
  }
  public async listIncorporaciones(
    input: SujetoPasivoIncorporacionListInput,
  ): Promise<SujetoPasivoIncorporacionPage> {
    if (!this.gateway.listIncorporaciones) {
      throw new ApplicationError(
        "PASSIVE_SUBJECTS_UNAVAILABLE",
        "La consulta de solicitudes de incorporación no está disponible.",
        false,
        unavailableCorrelationId(),
      );
    }
    return unwrap(await this.gateway.listIncorporaciones(input));
  }
}

/** Puerto de operaciones de lectura, mantención de catálogos y exportación en mesa de ayuda. */
export interface HelpdeskGateway {
  readonly read: (input: HelpdeskReadInput) => Promise<ResultEnvelope<HelpdeskReadResult>>;
  readonly createEntry?: (
    input: HelpdeskEntryCreateInput,
  ) => Promise<ResultEnvelope<HelpdeskEntryMutationResult>>;
  readonly updateEntry?: (
    input: HelpdeskEntryUpdateInput,
  ) => Promise<ResultEnvelope<HelpdeskEntryMutationResult>>;
  readonly deleteEntry?: (
    input: HelpdeskEntityDeleteInput,
  ) => Promise<ResultEnvelope<MutationOperationReceipt>>;
  readonly createContact?: (
    input: HelpdeskContactCreateInput,
  ) => Promise<ResultEnvelope<HelpdeskContactMutationResult>>;
  readonly updateContact?: (
    input: HelpdeskContactUpdateInput,
  ) => Promise<ResultEnvelope<HelpdeskContactMutationResult>>;
  readonly deleteContact?: (
    input: HelpdeskEntityDeleteInput,
  ) => Promise<ResultEnvelope<MutationOperationReceipt>>;
  readonly mergeContacts?: (
    input: HelpdeskContactMergeInput,
  ) => Promise<ResultEnvelope<HelpdeskContactMergeResult>>;
  readonly createCategory?: (
    input: HelpdeskCategoryCreateInput,
  ) => Promise<ResultEnvelope<HelpdeskCategoryMutationResult>>;
  readonly updateCategory?: (
    input: HelpdeskCategoryUpdateInput,
  ) => Promise<ResultEnvelope<HelpdeskCategoryMutationResult>>;
  readonly deleteCategory?: (
    input: HelpdeskEntityDeleteInput,
  ) => Promise<ResultEnvelope<MutationOperationReceipt>>;
  readonly reorderCategories?: (
    input: HelpdeskReorderInput,
  ) => Promise<ResultEnvelope<MutationOperationReceipt>>;
  readonly createDepartment?: (
    input: HelpdeskDepartmentCreateInput,
  ) => Promise<ResultEnvelope<HelpdeskDepartmentMutationResult>>;
  readonly updateDepartment?: (
    input: HelpdeskDepartmentUpdateInput,
  ) => Promise<ResultEnvelope<HelpdeskDepartmentMutationResult>>;
  readonly deleteDepartment?: (
    input: HelpdeskEntityDeleteInput,
  ) => Promise<ResultEnvelope<MutationOperationReceipt>>;
  readonly reorderDepartments?: (
    input: HelpdeskReorderInput,
  ) => Promise<ResultEnvelope<MutationOperationReceipt>>;
  readonly selectSaveTarget?: (
    input: SelectSaveTargetInput,
  ) => Promise<ResultEnvelope<SelectSaveTargetOutput>>;
  readonly generateExcel?: (
    input: ExcelGenerateInput,
  ) => Promise<ResultEnvelope<GeneratedArtifactResult>>;
  readonly generatePdf?: (
    input: PdfGenerateInput,
  ) => Promise<ResultEnvelope<GeneratedArtifactResult>>;
  readonly revealArtifact?: (artifactId: string) => Promise<ResultEnvelope<OperationReceipt>>;
  readonly openEmailDraft?: (
    input: EmailDraftOpenInput,
  ) => Promise<ResultEnvelope<EmailDraftOpenResult>>;
}

function requireGatewayMethod<TGateway extends object, TArgs extends readonly unknown[], TResult>(
  gateway: TGateway,
  method: ((...args: TArgs) => Promise<ResultEnvelope<TResult>>) | undefined,
  code: string,
  message: string,
): (...args: TArgs) => Promise<ResultEnvelope<TResult>> {
  if (!method) {
    return () =>
      Promise.reject(
        new ApplicationError(code, message, false, "00000000-0000-0000-0000-000000000000"),
      );
  }
  return method.bind(gateway);
}

/** Servicio de aplicación de mesa de ayuda y sus operaciones auxiliares de archivo/correo. */
export class HelpdeskApplicationService {
  public constructor(private readonly gateway: HelpdeskGateway) {}
  public async read(input: HelpdeskReadInput): Promise<HelpdeskReadResult> {
    return unwrap(await this.gateway.read(input));
  }
  public async createEntry(input: HelpdeskEntryCreateInput): Promise<HelpdeskEntryMutationResult> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.createEntry,
      "HELPDESK_GATEWAY_MISSING",
      "La creación de atenciones no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async updateEntry(input: HelpdeskEntryUpdateInput): Promise<HelpdeskEntryMutationResult> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.updateEntry,
      "HELPDESK_GATEWAY_MISSING",
      "La edición de atenciones no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async deleteEntry(input: HelpdeskEntityDeleteInput): Promise<MutationOperationReceipt> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.deleteEntry,
      "HELPDESK_GATEWAY_MISSING",
      "La eliminación de atenciones no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async createContact(
    input: HelpdeskContactCreateInput,
  ): Promise<HelpdeskContactMutationResult> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.createContact,
      "HELPDESK_GATEWAY_MISSING",
      "La creación de contactos no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async updateContact(
    input: HelpdeskContactUpdateInput,
  ): Promise<HelpdeskContactMutationResult> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.updateContact,
      "HELPDESK_GATEWAY_MISSING",
      "La edición de contactos no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async deleteContact(input: HelpdeskEntityDeleteInput): Promise<MutationOperationReceipt> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.deleteContact,
      "HELPDESK_GATEWAY_MISSING",
      "La eliminación de contactos no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async mergeContacts(
    input: HelpdeskContactMergeInput,
  ): Promise<HelpdeskContactMergeResult> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.mergeContacts,
      "HELPDESK_GATEWAY_MISSING",
      "La fusión de contactos no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async createCategory(
    input: HelpdeskCategoryCreateInput,
  ): Promise<HelpdeskCategoryMutationResult> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.createCategory,
      "HELPDESK_GATEWAY_MISSING",
      "La creación de categorías no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async updateCategory(
    input: HelpdeskCategoryUpdateInput,
  ): Promise<HelpdeskCategoryMutationResult> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.updateCategory,
      "HELPDESK_GATEWAY_MISSING",
      "La edición de categorías no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async deleteCategory(input: HelpdeskEntityDeleteInput): Promise<MutationOperationReceipt> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.deleteCategory,
      "HELPDESK_GATEWAY_MISSING",
      "La eliminación de categorías no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async reorderCategories(input: HelpdeskReorderInput): Promise<MutationOperationReceipt> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.reorderCategories,
      "HELPDESK_GATEWAY_MISSING",
      "El reordenamiento de categorías no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async createDepartment(
    input: HelpdeskDepartmentCreateInput,
  ): Promise<HelpdeskDepartmentMutationResult> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.createDepartment,
      "HELPDESK_GATEWAY_MISSING",
      "La creación de direcciones municipales no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async updateDepartment(
    input: HelpdeskDepartmentUpdateInput,
  ): Promise<HelpdeskDepartmentMutationResult> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.updateDepartment,
      "HELPDESK_GATEWAY_MISSING",
      "La edición de direcciones municipales no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async deleteDepartment(
    input: HelpdeskEntityDeleteInput,
  ): Promise<MutationOperationReceipt> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.deleteDepartment,
      "HELPDESK_GATEWAY_MISSING",
      "La eliminación de direcciones municipales no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async reorderDepartments(input: HelpdeskReorderInput): Promise<MutationOperationReceipt> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.reorderDepartments,
      "HELPDESK_GATEWAY_MISSING",
      "El reordenamiento de direcciones municipales no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async selectSaveTarget(input: SelectSaveTargetInput): Promise<SelectSaveTargetOutput> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.selectSaveTarget,
      "DESKTOP_EXPORT_GATEWAY_MISSING",
      "El selector de destino de archivo no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async generateExcel(input: ExcelGenerateInput): Promise<GeneratedArtifactResult> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.generateExcel,
      "DESKTOP_EXPORT_GATEWAY_MISSING",
      "La generación de planillas Excel no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async generatePdf(input: PdfGenerateInput): Promise<GeneratedArtifactResult> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.generatePdf,
      "DESKTOP_EXPORT_GATEWAY_MISSING",
      "La generación de reportes PDF no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async revealArtifact(artifactId: string): Promise<OperationReceipt> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.revealArtifact,
      "DESKTOP_EXPORT_GATEWAY_MISSING",
      "La apertura de artefactos generados no está disponible.",
    );
    return unwrap(await fn(artifactId));
  }
  public async openEmailDraft(input: EmailDraftOpenInput): Promise<EmailDraftOpenResult> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.openEmailDraft,
      "DESKTOP_EMAIL_GATEWAY_MISSING",
      "La apertura de borradores de correo no está disponible.",
    );
    return unwrap(await fn(input));
  }
}

/** Puerto de administración del sistema, auditoría, sincronización y respaldos. */
export interface AdminGateway {
  readonly read: (input: AdminReadInput) => Promise<ResultEnvelope<AdminReadResult>>;
  readonly createAudit?: (
    input: AdminAuditCreateInput,
  ) => Promise<ResultEnvelope<AdminAuditMutationResult>>;
  readonly updateAudit?: (
    input: AdminAuditUpdateInput,
  ) => Promise<ResultEnvelope<AdminAuditMutationResult>>;
  readonly deleteAudit?: (
    input: AdminAuditDeleteInput,
  ) => Promise<ResultEnvelope<MutationOperationReceipt>>;
  readonly createUser?: (
    input: AdminUserCreateInput,
  ) => Promise<ResultEnvelope<AdminUserMutationResult>>;
  readonly updateUser?: (
    input: AdminUserUpdateInput,
  ) => Promise<ResultEnvelope<AdminUserMutationResult>>;
  readonly deleteUser?: (
    input: AdminUserDeleteInput,
  ) => Promise<ResultEnvelope<MutationOperationReceipt>>;
  readonly selectOpenFile?: (
    input: SelectOpenFileInput,
  ) => Promise<ResultEnvelope<SelectOpenFileOutput>>;
  readonly importData?: (
    input: DataImportInput,
    requestId?: string,
  ) => Promise<ResultEnvelope<DataImportResult>>;
  readonly syncStatus?: () => Promise<ResultEnvelope<SynchronizationStatus>>;
  readonly syncData?: () => Promise<ResultEnvelope<SnapshotReceipt>>;
  readonly syncUsers?: () => Promise<ResultEnvelope<SnapshotReceipt>>;
  readonly publishData?: () => Promise<ResultEnvelope<SnapshotReceipt>>;
  readonly publishUsers?: () => Promise<ResultEnvelope<SnapshotReceipt>>;
  readonly syncHistory?: (
    input: SynchronizationHistoryInput,
  ) => Promise<ResultEnvelope<SynchronizationHistoryPage>>;
  readonly credentialStatus?: () => Promise<ResultEnvelope<PublisherCredentialStatus>>;
  readonly importCredential?: (
    input: PublisherCredentialImportInput,
  ) => Promise<ResultEnvelope<PublisherCredentialImportOutput>>;
  readonly selectBackupTarget?: (
    input: SelectSaveTargetInput,
  ) => Promise<ResultEnvelope<SelectSaveTargetOutput>>;
  readonly backupDatabase?: (
    input: DatabaseBackupInput,
  ) => Promise<ResultEnvelope<GeneratedArtifactResult>>;
  readonly searchSubjects?: (
    input: SujetoPasivoSearchInput,
  ) => Promise<ResultEnvelope<SujetoPasivoSearchResult>>;
}
/** Instantánea agregada del estado de sincronización, historial y credencial de publicación. */
export interface AdminOperationsSnapshot {
  readonly syncStatus: SynchronizationStatus;
  readonly syncHistory: SynchronizationHistoryPage;
  readonly credentialStatus: PublisherCredentialStatus;
}
/** Servicio de aplicación para administración de usuarios, auditorías, base de datos y sincronización. */
export class AdminApplicationService {
  public constructor(private readonly gateway: AdminGateway) {}
  public async read(input: AdminReadInput): Promise<AdminReadResult> {
    return unwrap(await this.gateway.read(input));
  }
  public async createAudit(input: AdminAuditCreateInput): Promise<AdminAuditMutationResult> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.createAudit,
      "ADMIN_AUDIT_GATEWAY_MISSING",
      "El registro de auditorías semanales no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async updateAudit(input: AdminAuditUpdateInput): Promise<AdminAuditMutationResult> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.updateAudit,
      "ADMIN_AUDIT_GATEWAY_MISSING",
      "La edición de auditorías semanales no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async deleteAudit(input: AdminAuditDeleteInput): Promise<MutationOperationReceipt> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.deleteAudit,
      "ADMIN_AUDIT_GATEWAY_MISSING",
      "La eliminación de auditorías semanales no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async createUser(input: AdminUserCreateInput): Promise<AdminUserMutationResult> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.createUser,
      "ADMIN_USER_GATEWAY_MISSING",
      "La creación de usuarios no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async updateUser(input: AdminUserUpdateInput): Promise<AdminUserMutationResult> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.updateUser,
      "ADMIN_USER_GATEWAY_MISSING",
      "La actualización de usuarios no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async deleteUser(input: AdminUserDeleteInput): Promise<MutationOperationReceipt> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.deleteUser,
      "ADMIN_USER_GATEWAY_MISSING",
      "La eliminación de usuarios no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async selectOpenFile(input: SelectOpenFileInput): Promise<SelectOpenFileOutput> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.selectOpenFile,
      "DESKTOP_IMPORT_GATEWAY_MISSING",
      "El selector de archivos Excel no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async importData(input: DataImportInput, requestId?: string): Promise<DataImportResult> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.importData,
      "DESKTOP_IMPORT_GATEWAY_MISSING",
      "La importación de libros Excel no está disponible.",
    );
    return unwrap(await fn(input, requestId));
  }
  public async readOperations(
    historyInput: SynchronizationHistoryInput = { limit: 20, offset: 0 },
  ): Promise<AdminOperationsSnapshot> {
    const [syncStatus, syncHistory, credentialEnvelope] = await Promise.all([
      this.gateway.syncStatus
        ? this.gateway.syncStatus().then(unwrap)
        : Promise.resolve({ states: [] }),
      this.gateway.syncHistory
        ? this.gateway.syncHistory(historyInput).then(unwrap)
        : Promise.resolve({ items: [], hasMore: false }),
      this.gateway.credentialStatus ? this.gateway.credentialStatus() : Promise.resolve(null),
    ]);
    let credentialStatus: PublisherCredentialStatus = {
      publisherEmail: null,
      encryptionAvailable: false,
      credentialReady: false,
      credentialBusy: false,
      keyId: null,
      fingerprint: null,
    };
    if (credentialEnvelope) {
      if (credentialEnvelope.ok) {
        credentialStatus = credentialEnvelope.data;
      } else if (credentialEnvelope.error.code !== "PUBLISHER_FORBIDDEN") {
        // Tolera PUBLISHER_FORBIDDEN cuando el usuario no es publicador para mantener operativo el resto del panel.
        unwrap(credentialEnvelope);
      }
    }
    return Object.freeze({
      syncStatus,
      syncHistory,
      credentialStatus,
    });
  }
  public async syncUsers(): Promise<SnapshotReceipt> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.syncUsers,
      "ADMIN_USER_SYNC_GATEWAY_MISSING",
      "La sincronización de usuarios no está disponible.",
    );
    return unwrap(await fn());
  }
  public async syncData(): Promise<SnapshotReceipt> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.syncData,
      "ADMIN_DATA_SYNC_GATEWAY_MISSING",
      "La sincronización de la base Lobby no está disponible.",
    );
    return unwrap(await fn());
  }
  public async publishUsers(): Promise<SnapshotReceipt> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.publishUsers,
      "ADMIN_USER_PUBLISH_GATEWAY_MISSING",
      "La publicación de usuarios no está disponible.",
    );
    return unwrap(await fn());
  }
  public async publishData(): Promise<SnapshotReceipt> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.publishData,
      "ADMIN_DATA_PUBLISH_GATEWAY_MISSING",
      "La publicación de la base Lobby no está disponible.",
    );
    return unwrap(await fn());
  }
  public async importCredential(
    input: PublisherCredentialImportInput,
  ): Promise<PublisherCredentialImportOutput> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.importCredential,
      "PUBLISHER_CREDENTIAL_GATEWAY_MISSING",
      "La importación de credencial no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async selectBackupTarget(input: SelectSaveTargetInput): Promise<SelectSaveTargetOutput> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.selectBackupTarget,
      "DATABASE_BACKUP_GATEWAY_MISSING",
      "El selector de destino del respaldo no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async backupDatabase(input: DatabaseBackupInput): Promise<GeneratedArtifactResult> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.backupDatabase,
      "DATABASE_BACKUP_GATEWAY_MISSING",
      "La generación del respaldo no está disponible.",
    );
    return unwrap(await fn(input));
  }
  public async searchSubjects(input: SujetoPasivoSearchInput): Promise<SujetoPasivoSearchResult> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.searchSubjects,
      "PASSIVE_SUBJECT_SEARCH_GATEWAY_MISSING",
      "La búsqueda de sujetos pasivos no está disponible.",
    );
    return unwrap(await fn(input));
  }
}

/** Puerto de lectura de eventos agendados para la vista de calendario. */
export interface CalendarGateway {
  readonly list: (input: CalendarEventsInput) => Promise<ResultEnvelope<CalendarEvents>>;
}

/** Servicio de aplicación para consultar eventos del calendario. */
export class CalendarApplicationService {
  public constructor(private readonly gateway: CalendarGateway) {}

  public async list(input: CalendarEventsInput): Promise<CalendarEvents> {
    return unwrap(await this.gateway.list(input));
  }
}

/** Puerto de consulta de solicitudes, conteos por pestaña y generación de artefactos. */
export interface SolicitudesGateway {
  readonly list: (input: SolicitudListInput) => Promise<ResultEnvelope<SolicitudListPage>>;
  readonly tabCounts?: (
    input: SolicitudTabCountsInput,
  ) => Promise<ResultEnvelope<SolicitudTabCounts>>;
  readonly selectDirectory?: (
    input: SelectDirectoryInput,
  ) => Promise<ResultEnvelope<SelectDirectoryOutput>>;
  readonly selectSaveTarget?: (
    input: SelectSaveTargetInput,
  ) => Promise<ResultEnvelope<SelectSaveTargetOutput>>;
  readonly releaseFileGrant?: (grantId: string) => Promise<ResultEnvelope<ReleaseFileGrantOutput>>;
  readonly generateExcel?: (
    input: ExcelGenerateInput,
  ) => Promise<ResultEnvelope<GeneratedArtifactResult>>;
  readonly generatePdf?: (
    input: PdfGenerateInput,
  ) => Promise<ResultEnvelope<GeneratedArtifactResult>>;
  readonly revealArtifact?: (artifactId: string) => Promise<ResultEnvelope<OperationReceipt>>;
}

/** Servicio de aplicación de solicitudes, conteos agregados y exportación de documentos. */
export class SolicitudesApplicationService {
  public constructor(private readonly gateway: SolicitudesGateway) {}

  public async list(input: SolicitudListInput): Promise<SolicitudListPage> {
    return unwrap(await this.gateway.list(input));
  }

  /**
   * Obtiene los totales por pestaña usando el endpoint optimizado o consultas mínimas de respaldo.
   *
   * @param input - Filtros compartidos sin paginación.
   * @returns Totales calculados para solicitudes, pendientes de publicación y tablero.
   */
  public async tabCounts(input: SolicitudTabCountsInput): Promise<SolicitudTabCounts> {
    if (this.gateway.tabCounts) {
      return unwrap(await this.gateway.tabCounts(input));
    }
    // Respaldo paralelo con limit=1 cuando un entorno o doble de pruebas no implementa tabCounts.
    const base: Omit<SolicitudListInput, "status"> = {
      ...input,
      page: 1,
      limit: 1,
    };
    const [solicitudes, pendingPublication, pending, agenda, suspended, toPublish] =
      await Promise.all([
        this.list({ ...base, status: input.status }),
        this.list({ ...base, status: "", pendingPublication: true }),
        this.list({ ...base, status: "Ingresada" }),
        this.list({ ...base, status: "", boardStage: "scheduled_future" }),
        this.list({ ...base, status: "Suspendida" }),
        this.list({ ...base, status: "", boardStage: "pending_publication_past" }),
      ]);
    return {
      solicitudes: solicitudes.total,
      pendingPublication: pendingPublication.total,
      board: pending.total + agenda.total + suspended.total + toPublish.total,
    };
  }

  public async selectDirectory(input: SelectDirectoryInput): Promise<SelectDirectoryOutput> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.selectDirectory,
      "DESKTOP_EXPORT_GATEWAY_MISSING",
      "El selector de carpeta no está disponible.",
    );
    return unwrap(await fn(input));
  }

  public async selectSaveTarget(input: SelectSaveTargetInput): Promise<SelectSaveTargetOutput> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.selectSaveTarget,
      "DESKTOP_EXPORT_GATEWAY_MISSING",
      "El selector de destino de archivo no está disponible.",
    );
    return unwrap(await fn(input));
  }

  public async releaseFileGrant(grantId: string): Promise<ReleaseFileGrantOutput> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.releaseFileGrant,
      "DESKTOP_EXPORT_GATEWAY_MISSING",
      "La liberación de permisos de archivo no está disponible.",
    );
    return unwrap(await fn(grantId));
  }

  public async generateExcel(input: ExcelGenerateInput): Promise<GeneratedArtifactResult> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.generateExcel,
      "DESKTOP_EXPORT_GATEWAY_MISSING",
      "La generación de planillas Excel no está disponible.",
    );
    return unwrap(await fn(input));
  }

  public async generatePdf(input: PdfGenerateInput): Promise<GeneratedArtifactResult> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.generatePdf,
      "DESKTOP_EXPORT_GATEWAY_MISSING",
      "La generación de reportes PDF no está disponible.",
    );
    return unwrap(await fn(input));
  }

  public async revealArtifact(artifactId: string): Promise<OperationReceipt> {
    const fn = requireGatewayMethod(
      this.gateway,
      this.gateway.revealArtifact,
      "DESKTOP_EXPORT_GATEWAY_MISSING",
      "La apertura de artefactos generados no está disponible.",
    );
    return unwrap(await fn(artifactId));
  }
}

/** Puerto de consulta paginada para audiencias publicadas. */
export interface PublicadasGateway {
  readonly list: (input: PublicadaListInput) => Promise<ResultEnvelope<PublicadaListPage>>;
}

/** Servicio de aplicación para audiencias publicadas. */
export class PublicadasApplicationService {
  public constructor(private readonly gateway: PublicadasGateway) {}

  public async list(input: PublicadaListInput): Promise<PublicadaListPage> {
    return unwrap(await this.gateway.list(input));
  }
}

/** Puerto de consulta paginada para el registro de viajes. */
export interface ViajesGateway {
  readonly list: (input: ViajeListInput) => Promise<ResultEnvelope<ViajeListPage>>;
}

/** Servicio de aplicación para el módulo de viajes. */
export class ViajesApplicationService {
  public constructor(private readonly gateway: ViajesGateway) {}

  public async list(input: ViajeListInput): Promise<ViajeListPage> {
    return unwrap(await this.gateway.list(input));
  }
}

/** Puerto de gestión de alertas y correlativos RAP para reportes. */
export interface AlertsGateway {
  readonly list: () => Promise<ResultEnvelope<AlertsListResult>>;
  readonly manage: (input: AlertsManageInput) => Promise<ResultEnvelope<OperationReceipt>>;
  readonly getSequence: () => Promise<ResultEnvelope<ReportSequence>>;
  readonly consumeSequence: (
    input: ReportSequenceConsumeInput,
  ) => Promise<ResultEnvelope<ReportSequenceConsumeResult>>;
  readonly setSequence: (
    input: ReportSequenceSetInput,
  ) => Promise<ResultEnvelope<ReportSequenceSetResult>>;
}

/** Servicio de aplicación para consultar/marcar alertas y administrar la secuencia de folios RAP. */
export class AlertsApplicationService {
  public constructor(private readonly gateway: AlertsGateway) {}

  public async list(): Promise<AlertsListResult> {
    return unwrap(await this.gateway.list());
  }

  public async manage(input: AlertsManageInput): Promise<OperationReceipt> {
    return unwrap(await this.gateway.manage(input));
  }

  public async getSequence(): Promise<ReportSequence> {
    return unwrap(await this.gateway.getSequence());
  }

  public async consumeSequence(
    input: ReportSequenceConsumeInput,
  ): Promise<ReportSequenceConsumeResult> {
    return unwrap(await this.gateway.consumeSequence(input));
  }

  public async setSequence(input: ReportSequenceSetInput): Promise<ReportSequenceSetResult> {
    return unwrap(await this.gateway.setSequence(input));
  }
}
