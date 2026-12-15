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
  externalPlatformLinkInputSchema,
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
  type ExternalPlatformLinkInput,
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

function parseResultEnvelope<TOutput>(raw: unknown): ResultEnvelope<TOutput> {
  if (typeof raw !== "object" || raw === null || !("ok" in raw)) {
    throw new Error("Respuesta IPC inválida.");
  }
  const candidate = raw as { readonly ok: unknown; readonly error?: unknown };
  if (candidate.ok === true && "data" in raw && "correlationId" in raw) {
    return raw as ResultEnvelope<TOutput>;
  }
  if (candidate.ok === false && typeof candidate.error === "object" && candidate.error !== null) {
    return raw as ResultEnvelope<TOutput>;
  }
  throw new Error("Respuesta IPC inválida.");
}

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

// Valida la envolvente de entrada antes de cruzar a main y verifica la estructura de respuesta IPC.
async function invokeOperation<TInput, TOutput>(
  operationId: OperationId,
  requestSchema: RuntimeSchema<RequestEnvelope<TInput>>,
  _resultSchema: RuntimeSchema<ResultEnvelope<TOutput>>,
  payload: TInput,
  explicitRequestId?: string,
): Promise<ResultEnvelope<TOutput>> {
  const request = requestSchema.parse({
    schemaVersion: 1,
    requestId: explicitRequestId ?? globalThis.crypto.randomUUID(),
    payload,
  });
  const result: unknown = await ipcRenderer.invoke(ipcInvokeChannel, { operationId, request });
  return parseResultEnvelope<TOutput>(result);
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
    openExternalLink(input: ExternalPlatformLinkInput): Promise<ResultEnvelope<OperationReceipt>>;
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
const externalLinkOpenRequestSchema = requestEnvelopeSchema(externalPlatformLinkInputSchema);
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
      return invokeOperation(
        "admin.read",
        adminReadRequestSchema,
        adminReadResultEnvelopeSchema,
        input,
      );
    },
    createAudit: (input: AdminAuditCreateInput) => {
      return invokeOperation(
        "audit.create",
        adminAuditCreateRequestSchema,
        adminAuditMutationResultEnvelopeSchema,
        input,
      );
    },
    updateAudit: (input: AdminAuditUpdateInput) => {
      return invokeOperation(
        "audit.update",
        adminAuditUpdateRequestSchema,
        adminAuditMutationResultEnvelopeSchema,
        input,
      );
    },
    deleteAudit: (input: AdminAuditDeleteInput) => {
      return invokeOperation(
        "audit.delete",
        adminAuditDeleteRequestSchema,
        mutationReceiptResultEnvelopeSchema,
        input,
      );
    },
    createUser: (input: AdminUserCreateInput) => {
      return invokeOperation(
        "users.create",
        adminUserCreateRequestSchema,
        adminUserMutationResultEnvelopeSchema,
        input,
      );
    },
    updateUser: (input: AdminUserUpdateInput) => {
      return invokeOperation(
        "users.update",
        adminUserUpdateRequestSchema,
        adminUserMutationResultEnvelopeSchema,
        input,
      );
    },
    deleteUser: (input: AdminUserDeleteInput) => {
      return invokeOperation(
        "users.delete",
        adminUserDeleteRequestSchema,
        mutationReceiptResultEnvelopeSchema,
        input,
      );
    },
    importData: (input: DataImportInput, requestId?: string) => {
      return invokeOperation(
        "data.import",
        dataImportRequestSchema,
        dataImportResultEnvelopeSchema,
        input,
        requestId,
      );
    },
  }),
  alerts: Object.freeze({
    list: () =>
      invokeOperation("alerts.list", emptyRequestSchema, alertsListResultEnvelopeSchema, {}),
    manage: (input: AlertsManageInput) => {
      return invokeOperation(
        "alerts.manage",
        alertsManageRequestSchema,
        receiptResultSchema,
        input,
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
      return invokeOperation(
        "auth.representation.switch",
        representationRequestSchema,
        sessionResultSchema,
        input,
      );
    },
  }),
  calendar: Object.freeze({
    list: (input: CalendarEventsInput) => {
      return invokeOperation(
        "calendar.events.list",
        calendarEventsRequestSchema,
        calendarEventsResultSchema,
        input,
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
      return invokeOperation(
        "dashboard.analytics.get",
        dashboardAnalyticsRequestSchema,
        dashboardAnalyticsResultSchema,
        input,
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
      return invokeOperation(
        "donativos.list",
        donativoListRequestSchema,
        donativoListResultSchema,
        input,
      );
    },
  }),
  helpdesk: Object.freeze({
    read: (input: HelpdeskReadInput) => {
      return invokeOperation(
        "helpdesk.read",
        helpdeskReadRequestSchema,
        helpdeskReadResultEnvelopeSchema,
        input,
      );
    },
    createEntry: (input: HelpdeskEntryCreateInput) => {
      return invokeOperation(
        "helpdesk.entries.create",
        helpdeskEntryCreateRequestSchema,
        helpdeskEntryMutationResultEnvelopeSchema,
        input,
      );
    },
    updateEntry: (input: HelpdeskEntryUpdateInput) => {
      return invokeOperation(
        "helpdesk.entries.update",
        helpdeskEntryUpdateRequestSchema,
        helpdeskEntryMutationResultEnvelopeSchema,
        input,
      );
    },
    deleteEntry: (input: HelpdeskEntityDeleteInput) => {
      return invokeOperation(
        "helpdesk.entries.delete",
        helpdeskEntityDeleteRequestSchema,
        mutationReceiptResultEnvelopeSchema,
        input,
      );
    },
    createContact: (input: HelpdeskContactCreateInput) => {
      return invokeOperation(
        "helpdesk.contacts.create",
        helpdeskContactCreateRequestSchema,
        helpdeskContactMutationResultEnvelopeSchema,
        input,
      );
    },
    updateContact: (input: HelpdeskContactUpdateInput) => {
      return invokeOperation(
        "helpdesk.contacts.update",
        helpdeskContactUpdateRequestSchema,
        helpdeskContactMutationResultEnvelopeSchema,
        input,
      );
    },
    deleteContact: (input: HelpdeskEntityDeleteInput) => {
      return invokeOperation(
        "helpdesk.contacts.delete",
        helpdeskEntityDeleteRequestSchema,
        mutationReceiptResultEnvelopeSchema,
        input,
      );
    },
    mergeContacts: (input: HelpdeskContactMergeInput) => {
      return invokeOperation(
        "helpdesk.contacts.merge",
        helpdeskContactMergeRequestSchema,
        helpdeskContactMergeResultEnvelopeSchema,
        input,
      );
    },
    createCategory: (input: HelpdeskCategoryCreateInput) => {
      return invokeOperation(
        "helpdesk.categories.create",
        helpdeskCategoryCreateRequestSchema,
        helpdeskCategoryMutationResultEnvelopeSchema,
        input,
      );
    },
    updateCategory: (input: HelpdeskCategoryUpdateInput) => {
      return invokeOperation(
        "helpdesk.categories.update",
        helpdeskCategoryUpdateRequestSchema,
        helpdeskCategoryMutationResultEnvelopeSchema,
        input,
      );
    },
    deleteCategory: (input: HelpdeskEntityDeleteInput) => {
      return invokeOperation(
        "helpdesk.categories.delete",
        helpdeskEntityDeleteRequestSchema,
        mutationReceiptResultEnvelopeSchema,
        input,
      );
    },
    reorderCategories: (input: HelpdeskReorderInput) => {
      return invokeOperation(
        "helpdesk.categories.reorder",
        helpdeskReorderRequestSchema,
        mutationReceiptResultEnvelopeSchema,
        input,
      );
    },
    createDepartment: (input: HelpdeskDepartmentCreateInput) => {
      return invokeOperation(
        "departments.create",
        helpdeskDepartmentCreateRequestSchema,
        helpdeskDepartmentMutationResultEnvelopeSchema,
        input,
      );
    },
    updateDepartment: (input: HelpdeskDepartmentUpdateInput) => {
      return invokeOperation(
        "departments.update",
        helpdeskDepartmentUpdateRequestSchema,
        helpdeskDepartmentMutationResultEnvelopeSchema,
        input,
      );
    },
    deleteDepartment: (input: HelpdeskEntityDeleteInput) => {
      return invokeOperation(
        "departments.delete",
        helpdeskEntityDeleteRequestSchema,
        mutationReceiptResultEnvelopeSchema,
        input,
      );
    },
    reorderDepartments: (input: HelpdeskReorderInput) => {
      return invokeOperation(
        "departments.reorder",
        helpdeskReorderRequestSchema,
        mutationReceiptResultEnvelopeSchema,
        input,
      );
    },
  }),
  desktop: Object.freeze({
    generateExcel: (input: ExcelGenerateInput, requestId?: string) => {
      return invokeOperation(
        "desktop.excel.generate",
        excelGenerateRequestSchema,
        generatedArtifactResultEnvelopeSchema,
        input,
        requestId,
      );
    },
    generatePdf: (input: PdfGenerateInput, requestId?: string) => {
      return invokeOperation(
        "desktop.pdf.generate",
        pdfGenerateRequestSchema,
        generatedArtifactResultEnvelopeSchema,
        input,
        requestId,
      );
    },
    backupDatabase: (input: DatabaseBackupInput, requestId?: string) => {
      return invokeOperation(
        "desktop.database.backup",
        databaseBackupRequestSchema,
        generatedArtifactResultEnvelopeSchema,
        input,
        requestId,
      );
    },
    openEmailDraft: (input: EmailDraftOpenInput) => {
      return invokeOperation(
        "desktop.emailDraft.open",
        emailDraftOpenRequestSchema,
        emailDraftOpenResultEnvelopeSchema,
        input,
      );
    },
    openExternalLink: (input: ExternalPlatformLinkInput) => {
      return invokeOperation(
        "desktop.externalLink.open",
        externalLinkOpenRequestSchema,
        receiptResultSchema,
        input,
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
      return invokeOperation(
        "desktop.directory.select",
        directoryRequestSchema,
        directoryResultSchema,
        input,
      );
    },
    selectOpenFile: (input: SelectOpenFileInput) => {
      return invokeOperation(
        "desktop.openFile.select",
        openFileRequestSchema,
        openFileResultSchema,
        input,
      );
    },
    selectSaveTarget: (input: SelectSaveTargetInput) => {
      return invokeOperation(
        "desktop.saveTarget.select",
        saveTargetRequestSchema,
        saveTargetResultSchema,
        input,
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
      return invokeOperation(
        "sujetosPasivos.list",
        sujetoPasivoListRequestSchema,
        sujetoPasivoListResultSchema,
        input,
      );
    },
    listIncorporaciones: (input: SujetoPasivoIncorporacionListInput) => {
      return invokeOperation(
        "sujetosPasivos.incorporacionesList",
        sujetoPasivoIncorporacionListRequestSchema,
        sujetoPasivoIncorporacionListResultSchema,
        input,
      );
    },
    search: (input: SujetoPasivoSearchInput) => {
      return invokeOperation(
        "sujetosPasivos.search",
        sujetoPasivoSearchRequestSchema,
        sujetoPasivoSearchResultEnvelopeSchema,
        input,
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
      return invokeOperation(
        "sync.history.list",
        synchronizationHistoryRequestSchema,
        synchronizationHistoryResultSchema,
        input,
      );
    },
  }),
  publicadas: Object.freeze({
    list: (input: PublicadaListInput) => {
      return invokeOperation(
        "publicadas.list",
        publicadaListRequestSchema,
        publicadaListResultSchema,
        input,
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
      return invokeOperation(
        "publisher.credential.import",
        credentialImportRequestSchema,
        credentialImportResultSchema,
        input,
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
      return invokeOperation(
        "reports.sequence.consume",
        reportSequenceConsumeRequestSchema,
        reportSequenceConsumeResultEnvelopeSchema,
        input,
      );
    },
    setSequence: (input: ReportSequenceSetInput) => {
      return invokeOperation(
        "reports.sequence.set",
        reportSequenceSetRequestSchema,
        reportSequenceSetResultEnvelopeSchema,
        input,
      );
    },
  }),
  solicitudes: Object.freeze({
    list: (input: SolicitudListInput) => {
      return invokeOperation(
        "solicitudes.list",
        solicitudListRequestSchema,
        solicitudListResultSchema,
        input,
      );
    },
    tabCounts: (input: SolicitudTabCountsInput) => {
      return invokeOperation(
        "solicitudes.tabCounts",
        solicitudTabCountsRequestSchema,
        solicitudTabCountsResultSchema,
        input,
      );
    },
  }),
  telemetry: Object.freeze({
    log: (input: TelemetryLogInput) => {
      return invokeOperation("telemetry.log", telemetryRequestSchema, telemetryResultSchema, input);
    },
  }),
  viajes: Object.freeze({
    list: (input: ViajeListInput) => {
      return invokeOperation("viajes.list", viajeListRequestSchema, viajeListResultSchema, input);
    },
  }),
});

// Expone únicamente fachadas congeladas y tipadas; ipcRenderer nunca se expone al contexto web.
contextBridge.exposeInMainWorld("desktopShell", desktopShell);
contextBridge.exposeInMainWorld("lobbyControl", lobbyControl);
