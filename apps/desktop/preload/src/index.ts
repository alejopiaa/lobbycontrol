import {
  adminAuditCreateInputSchema,
  adminAuditDeleteInputSchema,
  adminAuditMutationResultSchema,
  adminAuditUpdateInputSchema,
  adminUserCreateInputSchema,
  adminUserDeleteInputSchema,
  adminUserMutationResultSchema,
  adminUserUpdateInputSchema,
  adminReadInputSchema,
  adminReadResultSchema,
  alertsListResultSchema,
  alertsManageInputSchema,
  artifactReferenceSchema,
  calendarEventsInputSchema,
  calendarEventsSchema,
  cancelOperationInputSchema,
  cancelOperationOutputSchema,
  dashboardAnalyticsInputSchema,
  dashboardAnalyticsSchema,
  dashboardFilterCatalogSchema,
  dashboardSummarySchema,
  dataImportInputSchema,
  dataImportResultSchema,
  databaseBackupInputSchema,
  donativoListInputSchema,
  donativoListPageSchema,
  emailDraftOpenInputSchema,
  emailDraftOpenResultSchema,
  excelGenerateInputSchema,
  generatedArtifactResultSchema,
  helpdeskCategoryCreateInputSchema,
  helpdeskCategoryMutationResultSchema,
  helpdeskCategoryUpdateInputSchema,
  helpdeskContactCreateInputSchema,
  helpdeskContactMergeInputSchema,
  helpdeskContactMergeResultSchema,
  helpdeskContactMutationResultSchema,
  helpdeskContactUpdateInputSchema,
  helpdeskDepartmentCreateInputSchema,
  helpdeskDepartmentMutationResultSchema,
  helpdeskDepartmentUpdateInputSchema,
  helpdeskEntityDeleteInputSchema,
  helpdeskEntryCreateInputSchema,
  helpdeskEntryMutationResultSchema,
  helpdeskEntryUpdateInputSchema,
  helpdeskReadInputSchema,
  helpdeskReadResultSchema,
  helpdeskReorderInputSchema,
  fileGrantReferenceSchema,
  emptyPayloadSchema,
  ipcInvokeChannel,
  identityDirectoryStatusSchema,
  mutationOperationReceiptSchema,
  operationReceiptSchema,
  sujetoPasivoIncorporacionListInputSchema,
  sujetoPasivoIncorporacionPageSchema,
  sujetoPasivoListInputSchema,
  sujetoPasivoListPageSchema,
  sujetoPasivoSearchInputSchema,
  sujetoPasivoSearchResultSchema,
  pdfGenerateInputSchema,
  publisherCredentialImportInputSchema,
  publisherCredentialImportOutputSchema,
  publisherCredentialStatusSchema,
  publicadaListInputSchema,
  publicadaListPageSchema,
  releaseFileGrantOutputSchema,
  reportSequenceConsumeInputSchema,
  reportSequenceConsumeResultSchema,
  reportSequenceSchema,
  reportSequenceSetInputSchema,
  reportSequenceSetResultSchema,
  requestIdSchema,
  representationSwitchSchema,
  solicitudListInputSchema,
  solicitudListPageSchema,
  solicitudTabCountsInputSchema,
  solicitudTabCountsSchema,
  representedSubjectsSchema,
  requestEnvelopeSchema,
  resultEnvelopeSchema,
  selectDirectoryInputSchema,
  selectDirectoryOutputSchema,
  selectOpenFileInputSchema,
  selectOpenFileOutputSchema,
  selectSaveTargetInputSchema,
  selectSaveTargetOutputSchema,
  sessionExtensionSchema,
  sessionViewSchema,
  snapshotReceiptSchema,
  telemetryLogInputSchema,
  synchronizationHistoryInputSchema,
  synchronizationHistoryPageSchema,
  synchronizationStatusSchema,
  viajeListInputSchema,
  viajeListPageSchema,
  type AlertsListResult,
  type AlertsManageInput,
  type ArtifactReference,
  type AdminAuditCreateInput,
  type AdminAuditDeleteInput,
  type AdminAuditMutationResult,
  type AdminAuditUpdateInput,
  type AdminUserCreateInput,
  type AdminUserDeleteInput,
  type AdminUserMutationResult,
  type AdminUserUpdateInput,
  type AdminReadInput,
  type AdminReadResult,
  type CalendarEvents,
  type CalendarEventsInput,
  type CancelOperationInput,
  type CancelOperationOutput,
  type DashboardAnalytics,
  type DashboardAnalyticsInput,
  type DashboardFilterCatalog,
  type DashboardSummary,
  type DataImportInput,
  type DataImportResult,
  type DatabaseBackupInput,
  type DonativoListInput,
  type DonativoListPage,
  type EmailDraftOpenInput,
  type EmailDraftOpenResult,
  type ExcelGenerateInput,
  type GeneratedArtifactResult,
  type HelpdeskCategoryCreateInput,
  type HelpdeskCategoryMutationResult,
  type HelpdeskCategoryUpdateInput,
  type HelpdeskContactCreateInput,
  type HelpdeskContactMergeInput,
  type HelpdeskContactMergeResult,
  type HelpdeskContactMutationResult,
  type HelpdeskContactUpdateInput,
  type HelpdeskDepartmentCreateInput,
  type HelpdeskDepartmentMutationResult,
  type HelpdeskDepartmentUpdateInput,
  type HelpdeskEntityDeleteInput,
  type HelpdeskEntryCreateInput,
  type HelpdeskEntryMutationResult,
  type HelpdeskEntryUpdateInput,
  type HelpdeskReadInput,
  type HelpdeskReadResult,
  type HelpdeskReorderInput,
  type FileGrantReference,
  type MutationOperationReceipt,
  type OperationId,
  type OperationReceipt,
  type SujetoPasivoIncorporacionListInput,
  type SujetoPasivoIncorporacionPage,
  type SujetoPasivoListInput,
  type SujetoPasivoListPage,
  type SujetoPasivoSearchInput,
  type SujetoPasivoSearchResult,
  type PdfGenerateInput,
  type PublisherCredentialImportInput,
  type PublisherCredentialImportOutput,
  type PublisherCredentialStatus,
  type PublicadaListInput,
  type PublicadaListPage,
  type ReportSequence,
  type ReportSequenceConsumeInput,
  type ReportSequenceConsumeResult,
  type ReportSequenceSetInput,
  type ReportSequenceSetResult,
  type IdentityDirectoryStatus,
  type RepresentationSwitch,
  type SolicitudListInput,
  type SolicitudListPage,
  type SolicitudTabCounts,
  type SolicitudTabCountsInput,
  type RepresentedSubjects,
  type ReleaseFileGrantOutput,
  type RequestEnvelope,
  type ResultEnvelope,
  type SessionExtension,
  type SessionView,
  type SnapshotReceipt,
  type SelectDirectoryInput,
  type SelectDirectoryOutput,
  type SelectOpenFileInput,
  type SelectOpenFileOutput,
  type SelectSaveTargetInput,
  type SelectSaveTargetOutput,
  type TelemetryLogInput,
  type SynchronizationHistoryInput,
  type SynchronizationHistoryPage,
  type SynchronizationStatus,
  type ViajeListInput,
  type ViajeListPage,
} from "@lobbycontrol/contracts";
import { contextBridge, ipcRenderer } from "electron";

/** Metadatos de plataforma y versiones de runtime expuestos al renderer mediante `window.desktopShell`. */
export interface DesktopShellInfo {
  /** Identificador del sistema operativo subyacente. */
  readonly platform: NodeJS.Platform;
  /** Versiones exactas de Electron y Chromium del proceso en ejecución. */
  readonly versions: Readonly<{
    electron: string;
    chrome: string;
  }>;
}

const desktopShell: DesktopShellInfo = Object.freeze({
  platform: process.platform,
  versions: Object.freeze({
    electron: process.versions.electron ?? "unknown",
    chrome: process.versions.chrome ?? "unknown",
  }),
});

interface RuntimeSchema<T> {
  parse(value: unknown): T;
}

// Valida entrada y salida con esquemas Zod en ambos extremos del puente para impedir mensajes malformados.
async function invokeOperation<TInput, TOutput>(
  operationId: OperationId,
  requestSchema: RuntimeSchema<RequestEnvelope<TInput>>,
  resultSchema: RuntimeSchema<ResultEnvelope<TOutput>>,
  payload: TInput,
  explicitRequestId?: string,
): Promise<ResultEnvelope<TOutput>> {
  const request = requestSchema.parse({
    schemaVersion: 1,
    requestId: explicitRequestId ?? globalThis.crypto.randomUUID(),
    payload,
  });
  const result: unknown = await ipcRenderer.invoke(ipcInvokeChannel, { operationId, request });
  return resultSchema.parse(result);
}

/** Superficie IPC completa expuesta al renderer en `window.lobbyControl` con validación de entrada y salida. */
export interface LobbyControlApi {
  readonly admin: Readonly<{
    read(input: AdminReadInput): Promise<ResultEnvelope<AdminReadResult>>;
    createAudit(input: AdminAuditCreateInput): Promise<ResultEnvelope<AdminAuditMutationResult>>;
    updateAudit(input: AdminAuditUpdateInput): Promise<ResultEnvelope<AdminAuditMutationResult>>;
    deleteAudit(input: AdminAuditDeleteInput): Promise<ResultEnvelope<MutationOperationReceipt>>;
    createUser(input: AdminUserCreateInput): Promise<ResultEnvelope<AdminUserMutationResult>>;
    updateUser(input: AdminUserUpdateInput): Promise<ResultEnvelope<AdminUserMutationResult>>;
    deleteUser(input: AdminUserDeleteInput): Promise<ResultEnvelope<MutationOperationReceipt>>;
    importData(
      input: DataImportInput,
      requestId?: string,
    ): Promise<ResultEnvelope<DataImportResult>>;
  }>;
  readonly alerts: Readonly<{
    list(): Promise<ResultEnvelope<AlertsListResult>>;
    manage(input: AlertsManageInput): Promise<ResultEnvelope<OperationReceipt>>;
  }>;
  readonly auth: Readonly<{
    login(requestId: string): Promise<ResultEnvelope<SessionView>>;
    logout(): Promise<ResultEnvelope<OperationReceipt>>;
    session(): Promise<ResultEnvelope<SessionView | null>>;
    extend(): Promise<ResultEnvelope<SessionExtension>>;
    directoryStatus(): Promise<ResultEnvelope<IdentityDirectoryStatus>>;
    representations(): Promise<ResultEnvelope<RepresentedSubjects>>;
    switchRepresentation(input: RepresentationSwitch): Promise<ResultEnvelope<SessionView>>;
  }>;
  readonly calendar: Readonly<{
    list(input: CalendarEventsInput): Promise<ResultEnvelope<CalendarEvents>>;
  }>;
  readonly desktop: Readonly<{
    generateExcel(
      input: ExcelGenerateInput,
      requestId?: string,
    ): Promise<ResultEnvelope<GeneratedArtifactResult>>;
    generatePdf(
      input: PdfGenerateInput,
      requestId?: string,
    ): Promise<ResultEnvelope<GeneratedArtifactResult>>;
    backupDatabase(
      input: DatabaseBackupInput,
      requestId?: string,
    ): Promise<ResultEnvelope<GeneratedArtifactResult>>;
    openEmailDraft(input: EmailDraftOpenInput): Promise<ResultEnvelope<EmailDraftOpenResult>>;
    releaseFileGrant(grantId: string): Promise<ResultEnvelope<ReleaseFileGrantOutput>>;
    revealArtifact(artifactId: string): Promise<ResultEnvelope<OperationReceipt>>;
    selectDirectory(input: SelectDirectoryInput): Promise<ResultEnvelope<SelectDirectoryOutput>>;
    selectOpenFile(input: SelectOpenFileInput): Promise<ResultEnvelope<SelectOpenFileOutput>>;
    selectSaveTarget(input: SelectSaveTargetInput): Promise<ResultEnvelope<SelectSaveTargetOutput>>;
  }>;
  readonly dashboard: Readonly<{
    summary(): Promise<ResultEnvelope<DashboardSummary>>;
    analytics(input: DashboardAnalyticsInput): Promise<ResultEnvelope<DashboardAnalytics>>;
    catalog(): Promise<ResultEnvelope<DashboardFilterCatalog>>;
  }>;
  readonly donativos: Readonly<{
    list(input: DonativoListInput): Promise<ResultEnvelope<DonativoListPage>>;
  }>;
  readonly helpdesk: Readonly<{
    read(input: HelpdeskReadInput): Promise<ResultEnvelope<HelpdeskReadResult>>;
    createEntry(
      input: HelpdeskEntryCreateInput,
    ): Promise<ResultEnvelope<HelpdeskEntryMutationResult>>;
    updateEntry(
      input: HelpdeskEntryUpdateInput,
    ): Promise<ResultEnvelope<HelpdeskEntryMutationResult>>;
    deleteEntry(
      input: HelpdeskEntityDeleteInput,
    ): Promise<ResultEnvelope<MutationOperationReceipt>>;
    createContact(
      input: HelpdeskContactCreateInput,
    ): Promise<ResultEnvelope<HelpdeskContactMutationResult>>;
    updateContact(
      input: HelpdeskContactUpdateInput,
    ): Promise<ResultEnvelope<HelpdeskContactMutationResult>>;
    deleteContact(
      input: HelpdeskEntityDeleteInput,
    ): Promise<ResultEnvelope<MutationOperationReceipt>>;
    mergeContacts(
      input: HelpdeskContactMergeInput,
    ): Promise<ResultEnvelope<HelpdeskContactMergeResult>>;
    createCategory(
      input: HelpdeskCategoryCreateInput,
    ): Promise<ResultEnvelope<HelpdeskCategoryMutationResult>>;
    updateCategory(
      input: HelpdeskCategoryUpdateInput,
    ): Promise<ResultEnvelope<HelpdeskCategoryMutationResult>>;
    deleteCategory(
      input: HelpdeskEntityDeleteInput,
    ): Promise<ResultEnvelope<MutationOperationReceipt>>;
    reorderCategories(
      input: HelpdeskReorderInput,
    ): Promise<ResultEnvelope<MutationOperationReceipt>>;
    createDepartment(
      input: HelpdeskDepartmentCreateInput,
    ): Promise<ResultEnvelope<HelpdeskDepartmentMutationResult>>;
    updateDepartment(
      input: HelpdeskDepartmentUpdateInput,
    ): Promise<ResultEnvelope<HelpdeskDepartmentMutationResult>>;
    deleteDepartment(
      input: HelpdeskEntityDeleteInput,
    ): Promise<ResultEnvelope<MutationOperationReceipt>>;
    reorderDepartments(
      input: HelpdeskReorderInput,
    ): Promise<ResultEnvelope<MutationOperationReceipt>>;
  }>;
  readonly operation: Readonly<{
    cancel(requestId: string): Promise<ResultEnvelope<CancelOperationOutput>>;
  }>;
  readonly sujetosPasivos: Readonly<{
    list(input: SujetoPasivoListInput): Promise<ResultEnvelope<SujetoPasivoListPage>>;
    listIncorporaciones(
      input: SujetoPasivoIncorporacionListInput,
    ): Promise<ResultEnvelope<SujetoPasivoIncorporacionPage>>;
    search(input: SujetoPasivoSearchInput): Promise<ResultEnvelope<SujetoPasivoSearchResult>>;
  }>;
  readonly publication: Readonly<{
    syncData(requestId: string): Promise<ResultEnvelope<SnapshotReceipt>>;
    syncUsers(requestId: string): Promise<ResultEnvelope<SnapshotReceipt>>;
    publishData(requestId: string): Promise<ResultEnvelope<SnapshotReceipt>>;
    publishUsers(requestId: string): Promise<ResultEnvelope<SnapshotReceipt>>;
    status(): Promise<ResultEnvelope<SynchronizationStatus>>;
    history(
      input: SynchronizationHistoryInput,
    ): Promise<ResultEnvelope<SynchronizationHistoryPage>>;
  }>;
  readonly publicadas: Readonly<{
    list(input: PublicadaListInput): Promise<ResultEnvelope<PublicadaListPage>>;
  }>;
  readonly publisher: Readonly<{
    credentialStatus(): Promise<ResultEnvelope<PublisherCredentialStatus>>;
    importCredential(
      input: PublisherCredentialImportInput,
    ): Promise<ResultEnvelope<PublisherCredentialImportOutput>>;
  }>;
  readonly reports: Readonly<{
    getSequence(): Promise<ResultEnvelope<ReportSequence>>;
    consumeSequence(
      input: ReportSequenceConsumeInput,
    ): Promise<ResultEnvelope<ReportSequenceConsumeResult>>;
    setSequence(input: ReportSequenceSetInput): Promise<ResultEnvelope<ReportSequenceSetResult>>;
  }>;
  readonly solicitudes: Readonly<{
    list(input: SolicitudListInput): Promise<ResultEnvelope<SolicitudListPage>>;
    tabCounts(input: SolicitudTabCountsInput): Promise<ResultEnvelope<SolicitudTabCounts>>;
  }>;
  readonly telemetry: Readonly<{
    log(input: TelemetryLogInput): Promise<ResultEnvelope<OperationReceipt>>;
  }>;
  readonly viajes: Readonly<{
    list(input: ViajeListInput): Promise<ResultEnvelope<ViajeListPage>>;
  }>;
}

const cancelRequestSchema = requestEnvelopeSchema(cancelOperationInputSchema);
const adminReadRequestSchema = requestEnvelopeSchema(adminReadInputSchema);
const adminReadResultEnvelopeSchema = resultEnvelopeSchema(adminReadResultSchema);
const adminAuditCreateRequestSchema = requestEnvelopeSchema(adminAuditCreateInputSchema);
const adminAuditUpdateRequestSchema = requestEnvelopeSchema(adminAuditUpdateInputSchema);
const adminAuditDeleteRequestSchema = requestEnvelopeSchema(adminAuditDeleteInputSchema);
const adminAuditMutationResultEnvelopeSchema = resultEnvelopeSchema(adminAuditMutationResultSchema);
const adminUserCreateRequestSchema = requestEnvelopeSchema(adminUserCreateInputSchema);
const adminUserUpdateRequestSchema = requestEnvelopeSchema(adminUserUpdateInputSchema);
const adminUserDeleteRequestSchema = requestEnvelopeSchema(adminUserDeleteInputSchema);
const adminUserMutationResultEnvelopeSchema = resultEnvelopeSchema(adminUserMutationResultSchema);
const alertsListResultEnvelopeSchema = resultEnvelopeSchema(alertsListResultSchema);
const alertsManageRequestSchema = requestEnvelopeSchema(alertsManageInputSchema);
const reportSequenceResultEnvelopeSchema = resultEnvelopeSchema(reportSequenceSchema);
const reportSequenceConsumeRequestSchema = requestEnvelopeSchema(reportSequenceConsumeInputSchema);
const reportSequenceConsumeResultEnvelopeSchema = resultEnvelopeSchema(
  reportSequenceConsumeResultSchema,
);
const reportSequenceSetRequestSchema = requestEnvelopeSchema(reportSequenceSetInputSchema);
const reportSequenceSetResultEnvelopeSchema = resultEnvelopeSchema(reportSequenceSetResultSchema);
const cancelResultSchema = resultEnvelopeSchema(cancelOperationOutputSchema);
const telemetryRequestSchema = requestEnvelopeSchema(telemetryLogInputSchema);
const telemetryResultSchema = resultEnvelopeSchema(operationReceiptSchema);
const directoryRequestSchema = requestEnvelopeSchema(selectDirectoryInputSchema);
const directoryResultSchema = resultEnvelopeSchema(selectDirectoryOutputSchema);
const openFileRequestSchema = requestEnvelopeSchema(selectOpenFileInputSchema);
const openFileResultSchema = resultEnvelopeSchema(selectOpenFileOutputSchema);
const dataImportRequestSchema = requestEnvelopeSchema(dataImportInputSchema);
const dataImportResultEnvelopeSchema = resultEnvelopeSchema(dataImportResultSchema);
const databaseBackupRequestSchema = requestEnvelopeSchema(databaseBackupInputSchema);
const saveTargetRequestSchema = requestEnvelopeSchema(selectSaveTargetInputSchema);
const saveTargetResultSchema = resultEnvelopeSchema(selectSaveTargetOutputSchema);
const excelGenerateRequestSchema = requestEnvelopeSchema(excelGenerateInputSchema);
const pdfGenerateRequestSchema = requestEnvelopeSchema(pdfGenerateInputSchema);
const generatedArtifactResultEnvelopeSchema = resultEnvelopeSchema(generatedArtifactResultSchema);
const emailDraftOpenRequestSchema = requestEnvelopeSchema(emailDraftOpenInputSchema);
const emailDraftOpenResultEnvelopeSchema = resultEnvelopeSchema(emailDraftOpenResultSchema);
const releaseGrantRequestSchema = requestEnvelopeSchema(fileGrantReferenceSchema);
const releaseGrantResultSchema = resultEnvelopeSchema(releaseFileGrantOutputSchema);
const revealArtifactRequestSchema = requestEnvelopeSchema(artifactReferenceSchema);
const revealArtifactResultSchema = resultEnvelopeSchema(operationReceiptSchema);
const emptyRequestSchema = requestEnvelopeSchema(emptyPayloadSchema);
const sessionResultSchema = resultEnvelopeSchema(sessionViewSchema);
const nullableSessionResultSchema = resultEnvelopeSchema(sessionViewSchema.nullable());
const extensionResultSchema = resultEnvelopeSchema(sessionExtensionSchema);
const receiptResultSchema = resultEnvelopeSchema(operationReceiptSchema);
const directoryStatusResultSchema = resultEnvelopeSchema(identityDirectoryStatusSchema);
const representationRequestSchema = requestEnvelopeSchema(representationSwitchSchema);
const representationsResultSchema = resultEnvelopeSchema(representedSubjectsSchema);
const snapshotResultSchema = resultEnvelopeSchema(snapshotReceiptSchema);
const synchronizationStatusResultSchema = resultEnvelopeSchema(synchronizationStatusSchema);
const synchronizationHistoryRequestSchema = requestEnvelopeSchema(
  synchronizationHistoryInputSchema,
);
const synchronizationHistoryResultSchema = resultEnvelopeSchema(synchronizationHistoryPageSchema);
const credentialStatusResultSchema = resultEnvelopeSchema(publisherCredentialStatusSchema);
const credentialImportRequestSchema = requestEnvelopeSchema(publisherCredentialImportInputSchema);
const credentialImportResultSchema = resultEnvelopeSchema(publisherCredentialImportOutputSchema);
const dashboardSummaryResultSchema = resultEnvelopeSchema(dashboardSummarySchema);
const dashboardAnalyticsRequestSchema = requestEnvelopeSchema(dashboardAnalyticsInputSchema);
const dashboardAnalyticsResultSchema = resultEnvelopeSchema(dashboardAnalyticsSchema);
const dashboardFilterCatalogResultSchema = resultEnvelopeSchema(dashboardFilterCatalogSchema);
const donativoListRequestSchema = requestEnvelopeSchema(donativoListInputSchema);
const donativoListResultSchema = resultEnvelopeSchema(donativoListPageSchema);
const helpdeskReadRequestSchema = requestEnvelopeSchema(helpdeskReadInputSchema);
const helpdeskReadResultEnvelopeSchema = resultEnvelopeSchema(helpdeskReadResultSchema);
const mutationReceiptResultEnvelopeSchema = resultEnvelopeSchema(mutationOperationReceiptSchema);
const helpdeskEntryCreateRequestSchema = requestEnvelopeSchema(helpdeskEntryCreateInputSchema);
const helpdeskEntryUpdateRequestSchema = requestEnvelopeSchema(helpdeskEntryUpdateInputSchema);
const helpdeskEntryMutationResultEnvelopeSchema = resultEnvelopeSchema(
  helpdeskEntryMutationResultSchema,
);
const helpdeskEntityDeleteRequestSchema = requestEnvelopeSchema(helpdeskEntityDeleteInputSchema);
const helpdeskContactCreateRequestSchema = requestEnvelopeSchema(helpdeskContactCreateInputSchema);
const helpdeskContactUpdateRequestSchema = requestEnvelopeSchema(helpdeskContactUpdateInputSchema);
const helpdeskContactMutationResultEnvelopeSchema = resultEnvelopeSchema(
  helpdeskContactMutationResultSchema,
);
const helpdeskContactMergeRequestSchema = requestEnvelopeSchema(helpdeskContactMergeInputSchema);
const helpdeskContactMergeResultEnvelopeSchema = resultEnvelopeSchema(
  helpdeskContactMergeResultSchema,
);
const helpdeskCategoryCreateRequestSchema = requestEnvelopeSchema(
  helpdeskCategoryCreateInputSchema,
);
const helpdeskCategoryUpdateRequestSchema = requestEnvelopeSchema(
  helpdeskCategoryUpdateInputSchema,
);
const helpdeskCategoryMutationResultEnvelopeSchema = resultEnvelopeSchema(
  helpdeskCategoryMutationResultSchema,
);
const helpdeskReorderRequestSchema = requestEnvelopeSchema(helpdeskReorderInputSchema);
const helpdeskDepartmentCreateRequestSchema = requestEnvelopeSchema(
  helpdeskDepartmentCreateInputSchema,
);
const helpdeskDepartmentUpdateRequestSchema = requestEnvelopeSchema(
  helpdeskDepartmentUpdateInputSchema,
);
const helpdeskDepartmentMutationResultEnvelopeSchema = resultEnvelopeSchema(
  helpdeskDepartmentMutationResultSchema,
);
const sujetoPasivoListRequestSchema = requestEnvelopeSchema(sujetoPasivoListInputSchema);
const sujetoPasivoListResultSchema = resultEnvelopeSchema(sujetoPasivoListPageSchema);
const sujetoPasivoIncorporacionListRequestSchema = requestEnvelopeSchema(
  sujetoPasivoIncorporacionListInputSchema,
);
const sujetoPasivoIncorporacionListResultSchema = resultEnvelopeSchema(
  sujetoPasivoIncorporacionPageSchema,
);
const sujetoPasivoSearchRequestSchema = requestEnvelopeSchema(sujetoPasivoSearchInputSchema);
const sujetoPasivoSearchResultEnvelopeSchema = resultEnvelopeSchema(sujetoPasivoSearchResultSchema);
const calendarEventsRequestSchema = requestEnvelopeSchema(calendarEventsInputSchema);
const calendarEventsResultSchema = resultEnvelopeSchema(calendarEventsSchema);
const solicitudListRequestSchema = requestEnvelopeSchema(solicitudListInputSchema);
const solicitudListResultSchema = resultEnvelopeSchema(solicitudListPageSchema);
const solicitudTabCountsRequestSchema = requestEnvelopeSchema(solicitudTabCountsInputSchema);
const solicitudTabCountsResultSchema = resultEnvelopeSchema(solicitudTabCountsSchema);
const publicadaListRequestSchema = requestEnvelopeSchema(publicadaListInputSchema);
const publicadaListResultSchema = resultEnvelopeSchema(publicadaListPageSchema);
const viajeListRequestSchema = requestEnvelopeSchema(viajeListInputSchema);
const viajeListResultSchema = resultEnvelopeSchema(viajeListPageSchema);

const lobbyControl: LobbyControlApi = Object.freeze({
  admin: Object.freeze({
    read: (input: AdminReadInput) => {
      const payload = adminReadInputSchema.parse(input);
      return invokeOperation(
        "admin.read",
        adminReadRequestSchema,
        adminReadResultEnvelopeSchema,
        payload,
      );
    },
    createAudit: (input: AdminAuditCreateInput) => {
      const payload = adminAuditCreateInputSchema.parse(input);
      return invokeOperation(
        "audit.create",
        adminAuditCreateRequestSchema,
        adminAuditMutationResultEnvelopeSchema,
        payload,
      );
    },
    updateAudit: (input: AdminAuditUpdateInput) => {
      const payload = adminAuditUpdateInputSchema.parse(input);
      return invokeOperation(
        "audit.update",
        adminAuditUpdateRequestSchema,
        adminAuditMutationResultEnvelopeSchema,
        payload,
      );
    },
    deleteAudit: (input: AdminAuditDeleteInput) => {
      const payload = adminAuditDeleteInputSchema.parse(input);
      return invokeOperation(
        "audit.delete",
        adminAuditDeleteRequestSchema,
        mutationReceiptResultEnvelopeSchema,
        payload,
      );
    },
    createUser: (input: AdminUserCreateInput) => {
      const payload = adminUserCreateInputSchema.parse(input);
      return invokeOperation(
        "users.create",
        adminUserCreateRequestSchema,
        adminUserMutationResultEnvelopeSchema,
        payload,
      );
    },
    updateUser: (input: AdminUserUpdateInput) => {
      const payload = adminUserUpdateInputSchema.parse(input);
      return invokeOperation(
        "users.update",
        adminUserUpdateRequestSchema,
        adminUserMutationResultEnvelopeSchema,
        payload,
      );
    },
    deleteUser: (input: AdminUserDeleteInput) => {
      const payload = adminUserDeleteInputSchema.parse(input);
      return invokeOperation(
        "users.delete",
        adminUserDeleteRequestSchema,
        mutationReceiptResultEnvelopeSchema,
        payload,
      );
    },
    importData: (input: DataImportInput, requestId?: string) => {
      const payload = dataImportInputSchema.parse(input);
      return invokeOperation(
        "data.import",
        dataImportRequestSchema,
        dataImportResultEnvelopeSchema,
        payload,
        requestId,
      );
    },
  }),
  alerts: Object.freeze({
    list: () =>
      invokeOperation("alerts.list", emptyRequestSchema, alertsListResultEnvelopeSchema, {}),
    manage: (input: AlertsManageInput) => {
      const payload = alertsManageInputSchema.parse(input);
      return invokeOperation(
        "alerts.manage",
        alertsManageRequestSchema,
        receiptResultSchema,
        payload,
      );
    },
  }),
  auth: Object.freeze({
    login: (requestId: string) => {
      const id = requestIdSchema.parse(requestId);
      return invokeOperation("auth.login", emptyRequestSchema, sessionResultSchema, {}, id);
    },
    logout: () => invokeOperation("auth.logout", emptyRequestSchema, receiptResultSchema, {}),
    session: () =>
      invokeOperation("auth.session.get", emptyRequestSchema, nullableSessionResultSchema, {}),
    extend: () =>
      invokeOperation("auth.session.extend", emptyRequestSchema, extensionResultSchema, {}),
    directoryStatus: () =>
      invokeOperation("auth.directory.status", emptyRequestSchema, directoryStatusResultSchema, {}),
    representations: () =>
      invokeOperation(
        "users.represented.list",
        emptyRequestSchema,
        representationsResultSchema,
        {},
      ),
    switchRepresentation: (input: RepresentationSwitch) => {
      const payload = representationSwitchSchema.parse(input);
      return invokeOperation(
        "auth.representation.switch",
        representationRequestSchema,
        sessionResultSchema,
        payload,
      );
    },
  }),
  calendar: Object.freeze({
    list: (input: CalendarEventsInput) => {
      const payload = calendarEventsInputSchema.parse(input);
      return invokeOperation(
        "calendar.events.list",
        calendarEventsRequestSchema,
        calendarEventsResultSchema,
        payload,
      );
    },
  }),
  dashboard: Object.freeze({
    summary: () =>
      invokeOperation(
        "dashboard.summary.get",
        emptyRequestSchema,
        dashboardSummaryResultSchema,
        {},
      ),
    analytics: (input: DashboardAnalyticsInput) => {
      const payload = dashboardAnalyticsInputSchema.parse(input);
      return invokeOperation(
        "dashboard.analytics.get",
        dashboardAnalyticsRequestSchema,
        dashboardAnalyticsResultSchema,
        payload,
      );
    },
    catalog: () =>
      invokeOperation(
        "dashboard.catalog.get",
        emptyRequestSchema,
        dashboardFilterCatalogResultSchema,
        {},
      ),
  }),
  donativos: Object.freeze({
    list: (input: DonativoListInput) => {
      const payload = donativoListInputSchema.parse(input);
      return invokeOperation(
        "donativos.list",
        donativoListRequestSchema,
        donativoListResultSchema,
        payload,
      );
    },
  }),
  helpdesk: Object.freeze({
    read: (input: HelpdeskReadInput) => {
      const payload = helpdeskReadInputSchema.parse(input);
      return invokeOperation(
        "helpdesk.read",
        helpdeskReadRequestSchema,
        helpdeskReadResultEnvelopeSchema,
        payload,
      );
    },
    createEntry: (input: HelpdeskEntryCreateInput) => {
      const payload = helpdeskEntryCreateInputSchema.parse(input);
      return invokeOperation(
        "helpdesk.entries.create",
        helpdeskEntryCreateRequestSchema,
        helpdeskEntryMutationResultEnvelopeSchema,
        payload,
      );
    },
    updateEntry: (input: HelpdeskEntryUpdateInput) => {
      const payload = helpdeskEntryUpdateInputSchema.parse(input);
      return invokeOperation(
        "helpdesk.entries.update",
        helpdeskEntryUpdateRequestSchema,
        helpdeskEntryMutationResultEnvelopeSchema,
        payload,
      );
    },
    deleteEntry: (input: HelpdeskEntityDeleteInput) => {
      const payload = helpdeskEntityDeleteInputSchema.parse(input);
      return invokeOperation(
        "helpdesk.entries.delete",
        helpdeskEntityDeleteRequestSchema,
        mutationReceiptResultEnvelopeSchema,
        payload,
      );
    },
    createContact: (input: HelpdeskContactCreateInput) => {
      const payload = helpdeskContactCreateInputSchema.parse(input);
      return invokeOperation(
        "helpdesk.contacts.create",
        helpdeskContactCreateRequestSchema,
        helpdeskContactMutationResultEnvelopeSchema,
        payload,
      );
    },
    updateContact: (input: HelpdeskContactUpdateInput) => {
      const payload = helpdeskContactUpdateInputSchema.parse(input);
      return invokeOperation(
        "helpdesk.contacts.update",
        helpdeskContactUpdateRequestSchema,
        helpdeskContactMutationResultEnvelopeSchema,
        payload,
      );
    },
    deleteContact: (input: HelpdeskEntityDeleteInput) => {
      const payload = helpdeskEntityDeleteInputSchema.parse(input);
      return invokeOperation(
        "helpdesk.contacts.delete",
        helpdeskEntityDeleteRequestSchema,
        mutationReceiptResultEnvelopeSchema,
        payload,
      );
    },
    mergeContacts: (input: HelpdeskContactMergeInput) => {
      const payload = helpdeskContactMergeInputSchema.parse(input);
      return invokeOperation(
        "helpdesk.contacts.merge",
        helpdeskContactMergeRequestSchema,
        helpdeskContactMergeResultEnvelopeSchema,
        payload,
      );
    },
    createCategory: (input: HelpdeskCategoryCreateInput) => {
      const payload = helpdeskCategoryCreateInputSchema.parse(input);
      return invokeOperation(
        "helpdesk.categories.create",
        helpdeskCategoryCreateRequestSchema,
        helpdeskCategoryMutationResultEnvelopeSchema,
        payload,
      );
    },
    updateCategory: (input: HelpdeskCategoryUpdateInput) => {
      const payload = helpdeskCategoryUpdateInputSchema.parse(input);
      return invokeOperation(
        "helpdesk.categories.update",
        helpdeskCategoryUpdateRequestSchema,
        helpdeskCategoryMutationResultEnvelopeSchema,
        payload,
      );
    },
    deleteCategory: (input: HelpdeskEntityDeleteInput) => {
      const payload = helpdeskEntityDeleteInputSchema.parse(input);
      return invokeOperation(
        "helpdesk.categories.delete",
        helpdeskEntityDeleteRequestSchema,
        mutationReceiptResultEnvelopeSchema,
        payload,
      );
    },
    reorderCategories: (input: HelpdeskReorderInput) => {
      const payload = helpdeskReorderInputSchema.parse(input);
      return invokeOperation(
        "helpdesk.categories.reorder",
        helpdeskReorderRequestSchema,
        mutationReceiptResultEnvelopeSchema,
        payload,
      );
    },
    createDepartment: (input: HelpdeskDepartmentCreateInput) => {
      const payload = helpdeskDepartmentCreateInputSchema.parse(input);
      return invokeOperation(
        "departments.create",
        helpdeskDepartmentCreateRequestSchema,
        helpdeskDepartmentMutationResultEnvelopeSchema,
        payload,
      );
    },
    updateDepartment: (input: HelpdeskDepartmentUpdateInput) => {
      const payload = helpdeskDepartmentUpdateInputSchema.parse(input);
      return invokeOperation(
        "departments.update",
        helpdeskDepartmentUpdateRequestSchema,
        helpdeskDepartmentMutationResultEnvelopeSchema,
        payload,
      );
    },
    deleteDepartment: (input: HelpdeskEntityDeleteInput) => {
      const payload = helpdeskEntityDeleteInputSchema.parse(input);
      return invokeOperation(
        "departments.delete",
        helpdeskEntityDeleteRequestSchema,
        mutationReceiptResultEnvelopeSchema,
        payload,
      );
    },
    reorderDepartments: (input: HelpdeskReorderInput) => {
      const payload = helpdeskReorderInputSchema.parse(input);
      return invokeOperation(
        "departments.reorder",
        helpdeskReorderRequestSchema,
        mutationReceiptResultEnvelopeSchema,
        payload,
      );
    },
  }),
  desktop: Object.freeze({
    generateExcel: (input: ExcelGenerateInput, requestId?: string) => {
      const payload = excelGenerateInputSchema.parse(input);
      return invokeOperation(
        "desktop.excel.generate",
        excelGenerateRequestSchema,
        generatedArtifactResultEnvelopeSchema,
        payload,
        requestId,
      );
    },
    generatePdf: (input: PdfGenerateInput, requestId?: string) => {
      const payload = pdfGenerateInputSchema.parse(input);
      return invokeOperation(
        "desktop.pdf.generate",
        pdfGenerateRequestSchema,
        generatedArtifactResultEnvelopeSchema,
        payload,
        requestId,
      );
    },
    backupDatabase: (input: DatabaseBackupInput, requestId?: string) => {
      const payload = databaseBackupInputSchema.parse(input);
      return invokeOperation(
        "desktop.database.backup",
        databaseBackupRequestSchema,
        generatedArtifactResultEnvelopeSchema,
        payload,
        requestId,
      );
    },
    openEmailDraft: (input: EmailDraftOpenInput) => {
      const payload = emailDraftOpenInputSchema.parse(input);
      return invokeOperation(
        "desktop.emailDraft.open",
        emailDraftOpenRequestSchema,
        emailDraftOpenResultEnvelopeSchema,
        payload,
      );
    },
    releaseFileGrant: (grantId: string) => {
      const input: FileGrantReference = fileGrantReferenceSchema.parse({ grantId });
      return invokeOperation(
        "desktop.fileGrant.release",
        releaseGrantRequestSchema,
        releaseGrantResultSchema,
        input,
      );
    },
    revealArtifact: (artifactId: string) => {
      const input: ArtifactReference = artifactReferenceSchema.parse({ artifactId });
      return invokeOperation(
        "desktop.artifact.reveal",
        revealArtifactRequestSchema,
        revealArtifactResultSchema,
        input,
      );
    },
    selectDirectory: (input: SelectDirectoryInput) => {
      const payload = selectDirectoryInputSchema.parse(input);
      return invokeOperation(
        "desktop.directory.select",
        directoryRequestSchema,
        directoryResultSchema,
        payload,
      );
    },
    selectOpenFile: (input: SelectOpenFileInput) => {
      const payload = selectOpenFileInputSchema.parse(input);
      return invokeOperation(
        "desktop.openFile.select",
        openFileRequestSchema,
        openFileResultSchema,
        payload,
      );
    },
    selectSaveTarget: (input: SelectSaveTargetInput) => {
      const payload = selectSaveTargetInputSchema.parse(input);
      return invokeOperation(
        "desktop.saveTarget.select",
        saveTargetRequestSchema,
        saveTargetResultSchema,
        payload,
      );
    },
  }),
  operation: Object.freeze({
    cancel: (requestId: string) => {
      const input: CancelOperationInput = cancelOperationInputSchema.parse({ requestId });
      return invokeOperation("operation.cancel", cancelRequestSchema, cancelResultSchema, input);
    },
  }),
  sujetosPasivos: Object.freeze({
    list: (input: SujetoPasivoListInput) => {
      const payload = sujetoPasivoListInputSchema.parse(input);
      return invokeOperation(
        "sujetosPasivos.list",
        sujetoPasivoListRequestSchema,
        sujetoPasivoListResultSchema,
        payload,
      );
    },
    listIncorporaciones: (input: SujetoPasivoIncorporacionListInput) => {
      const payload = sujetoPasivoIncorporacionListInputSchema.parse(input);
      return invokeOperation(
        "sujetosPasivos.incorporacionesList",
        sujetoPasivoIncorporacionListRequestSchema,
        sujetoPasivoIncorporacionListResultSchema,
        payload,
      );
    },
    search: (input: SujetoPasivoSearchInput) => {
      const payload = sujetoPasivoSearchInputSchema.parse(input);
      return invokeOperation(
        "sujetosPasivos.search",
        sujetoPasivoSearchRequestSchema,
        sujetoPasivoSearchResultEnvelopeSchema,
        payload,
      );
    },
  }),
  publication: Object.freeze({
    syncData: (requestId: string) => {
      const id = requestIdSchema.parse(requestId);
      return invokeOperation("data.remote.sync", emptyRequestSchema, snapshotResultSchema, {}, id);
    },
    syncUsers: (requestId: string) => {
      const id = requestIdSchema.parse(requestId);
      return invokeOperation("users.remote.sync", emptyRequestSchema, snapshotResultSchema, {}, id);
    },
    publishData: (requestId: string) => {
      const id = requestIdSchema.parse(requestId);
      return invokeOperation(
        "data.remote.publish",
        emptyRequestSchema,
        snapshotResultSchema,
        {},
        id,
      );
    },
    publishUsers: (requestId: string) => {
      const id = requestIdSchema.parse(requestId);
      return invokeOperation(
        "users.remote.publish",
        emptyRequestSchema,
        snapshotResultSchema,
        {},
        id,
      );
    },
    status: () =>
      invokeOperation("sync.status.get", emptyRequestSchema, synchronizationStatusResultSchema, {}),
    history: (input: SynchronizationHistoryInput) => {
      const payload = synchronizationHistoryInputSchema.parse(input);
      return invokeOperation(
        "sync.history.list",
        synchronizationHistoryRequestSchema,
        synchronizationHistoryResultSchema,
        payload,
      );
    },
  }),
  publicadas: Object.freeze({
    list: (input: PublicadaListInput) => {
      const payload = publicadaListInputSchema.parse(input);
      return invokeOperation(
        "publicadas.list",
        publicadaListRequestSchema,
        publicadaListResultSchema,
        payload,
      );
    },
  }),
  publisher: Object.freeze({
    credentialStatus: () =>
      invokeOperation(
        "publisher.credential.status",
        emptyRequestSchema,
        credentialStatusResultSchema,
        {},
      ),
    importCredential: (input: PublisherCredentialImportInput) => {
      const payload = publisherCredentialImportInputSchema.parse(input);
      return invokeOperation(
        "publisher.credential.import",
        credentialImportRequestSchema,
        credentialImportResultSchema,
        payload,
      );
    },
  }),
  reports: Object.freeze({
    getSequence: () =>
      invokeOperation(
        "reports.sequence.get",
        emptyRequestSchema,
        reportSequenceResultEnvelopeSchema,
        {},
      ),
    consumeSequence: (input: ReportSequenceConsumeInput) => {
      const payload = reportSequenceConsumeInputSchema.parse(input);
      return invokeOperation(
        "reports.sequence.consume",
        reportSequenceConsumeRequestSchema,
        reportSequenceConsumeResultEnvelopeSchema,
        payload,
      );
    },
    setSequence: (input: ReportSequenceSetInput) => {
      const payload = reportSequenceSetInputSchema.parse(input);
      return invokeOperation(
        "reports.sequence.set",
        reportSequenceSetRequestSchema,
        reportSequenceSetResultEnvelopeSchema,
        payload,
      );
    },
  }),
  solicitudes: Object.freeze({
    list: (input: SolicitudListInput) => {
      const payload = solicitudListInputSchema.parse(input);
      return invokeOperation(
        "solicitudes.list",
        solicitudListRequestSchema,
        solicitudListResultSchema,
        payload,
      );
    },
    tabCounts: (input: SolicitudTabCountsInput) => {
      const payload = solicitudTabCountsInputSchema.parse(input);
      return invokeOperation(
        "solicitudes.tabCounts",
        solicitudTabCountsRequestSchema,
        solicitudTabCountsResultSchema,
        payload,
      );
    },
  }),
  telemetry: Object.freeze({
    log: (input: TelemetryLogInput) => {
      const payload = telemetryLogInputSchema.parse(input);
      return invokeOperation(
        "telemetry.log",
        telemetryRequestSchema,
        telemetryResultSchema,
        payload,
      );
    },
  }),
  viajes: Object.freeze({
    list: (input: ViajeListInput) => {
      const payload = viajeListInputSchema.parse(input);
      return invokeOperation("viajes.list", viajeListRequestSchema, viajeListResultSchema, payload);
    },
  }),
});

// Expone únicamente fachadas congeladas y tipadas; ipcRenderer nunca se expone al contexto web.
contextBridge.exposeInMainWorld("desktopShell", desktopShell);
contextBridge.exposeInMainWorld("lobbyControl", lobbyControl);
