/// <reference types="vite/client" />

import type {
  ActiveRepresentation,
  AdminAuditCreateInput,
  AdminAuditDeleteInput,
  AdminAuditMutationResult,
  AdminAuditUpdateInput,
  AdminReadInput,
  AdminReadResult,
  AdminUserCreateInput,
  AdminUserDeleteInput,
  AdminUserMutationResult,
  AdminUserUpdateInput,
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
  DatabaseBackupInput,
  DonativoListInput,
  DonativoListPage,
  EmailDraftOpenInput,
  EmailDraftOpenResult,
  ExcelGenerateInput,
  ExternalPlatformLinkInput,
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
  SujetoPasivoSearchInput,
  SujetoPasivoSearchResult,
  PdfGenerateInput,
  PublicadaListInput,
  PublicadaListPage,
  PublisherCredentialImportInput,
  PublisherCredentialImportOutput,
  PublisherCredentialStatus,
  ReportSequence,
  ReportSequenceConsumeInput,
  ReportSequenceConsumeResult,
  ReportSequenceSetInput,
  ReportSequenceSetResult,
  RepresentationSwitch,
  RepresentedSubjects,
  ReleaseFileGrantOutput,
  SolicitudListInput,
  SolicitudListPage,
  SolicitudTabCounts,
  SolicitudTabCountsInput,
  ResultEnvelope,
  SelectDirectoryInput,
  SelectDirectoryOutput,
  SelectOpenFileInput,
  SelectOpenFileOutput,
  SelectSaveTargetInput,
  SelectSaveTargetOutput,
  SessionExtension,
  SessionView,
  SnapshotReceipt,
  SynchronizationHistoryInput,
  SynchronizationHistoryPage,
  SynchronizationStatus,
  TelemetryLogInput,
  ViajeListInput,
  ViajeListPage,
} from "@lobbycontrol/contracts";

interface DesktopShellInfo {
  readonly platform: string;
  readonly versions: Readonly<{
    electron: string;
    chrome: string;
  }>;
}

declare global {
  interface Window {
    readonly desktopShell: DesktopShellInfo;
    readonly lobbyControl: Readonly<{
      admin: Readonly<{
        read(input: AdminReadInput): Promise<ResultEnvelope<AdminReadResult>>;
        createAudit(
          input: AdminAuditCreateInput,
        ): Promise<ResultEnvelope<AdminAuditMutationResult>>;
        updateAudit(
          input: AdminAuditUpdateInput,
        ): Promise<ResultEnvelope<AdminAuditMutationResult>>;
        deleteAudit(
          input: AdminAuditDeleteInput,
        ): Promise<ResultEnvelope<MutationOperationReceipt>>;
        createUser(input: AdminUserCreateInput): Promise<ResultEnvelope<AdminUserMutationResult>>;
        updateUser(input: AdminUserUpdateInput): Promise<ResultEnvelope<AdminUserMutationResult>>;
        deleteUser(input: AdminUserDeleteInput): Promise<ResultEnvelope<MutationOperationReceipt>>;
        importData(
          input: DataImportInput,
          requestId?: string,
        ): Promise<ResultEnvelope<DataImportResult>>;
      }>;
      alerts: Readonly<{
        list(): Promise<ResultEnvelope<AlertsListResult>>;
        manage(input: AlertsManageInput): Promise<ResultEnvelope<OperationReceipt>>;
      }>;
      auth: Readonly<{
        login(requestId: string): Promise<ResultEnvelope<SessionView>>;
        logout(): Promise<ResultEnvelope<OperationReceipt>>;
        session(): Promise<ResultEnvelope<SessionView | null>>;
        extend(): Promise<ResultEnvelope<SessionExtension>>;
        directoryStatus(): Promise<ResultEnvelope<IdentityDirectoryStatus>>;
        representations(): Promise<ResultEnvelope<RepresentedSubjects>>;
        switchRepresentation(input: RepresentationSwitch): Promise<ResultEnvelope<SessionView>>;
      }>;
      calendar: Readonly<{
        list(input: CalendarEventsInput): Promise<ResultEnvelope<CalendarEvents>>;
      }>;
      dashboard: Readonly<{
        summary(): Promise<ResultEnvelope<DashboardSummary>>;
        analytics(input: DashboardAnalyticsInput): Promise<ResultEnvelope<DashboardAnalytics>>;
        catalog(): Promise<ResultEnvelope<DashboardFilterCatalog>>;
      }>;
      donativos: Readonly<{
        list(input: DonativoListInput): Promise<ResultEnvelope<DonativoListPage>>;
      }>;
      helpdesk: Readonly<{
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
      desktop: Readonly<{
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
        openExternalLink(
          input: ExternalPlatformLinkInput,
        ): Promise<ResultEnvelope<OperationReceipt>>;
        releaseFileGrant(grantId: string): Promise<ResultEnvelope<ReleaseFileGrantOutput>>;
        revealArtifact(artifactId: string): Promise<ResultEnvelope<OperationReceipt>>;
        selectDirectory(
          input: SelectDirectoryInput,
        ): Promise<ResultEnvelope<SelectDirectoryOutput>>;
        selectOpenFile(input: SelectOpenFileInput): Promise<ResultEnvelope<SelectOpenFileOutput>>;
        selectSaveTarget(
          input: SelectSaveTargetInput,
        ): Promise<ResultEnvelope<SelectSaveTargetOutput>>;
      }>;
      operation: Readonly<{
        cancel(requestId: string): Promise<ResultEnvelope<CancelOperationOutput>>;
      }>;
      sujetosPasivos: Readonly<{
        list(input: SujetoPasivoListInput): Promise<ResultEnvelope<SujetoPasivoListPage>>;
        listIncorporaciones(
          input: SujetoPasivoIncorporacionListInput,
        ): Promise<ResultEnvelope<SujetoPasivoIncorporacionPage>>;
        search(input: SujetoPasivoSearchInput): Promise<ResultEnvelope<SujetoPasivoSearchResult>>;
      }>;
      publication: Readonly<{
        syncData(requestId: string): Promise<ResultEnvelope<SnapshotReceipt>>;
        syncUsers(requestId: string): Promise<ResultEnvelope<SnapshotReceipt>>;
        publishData(requestId: string): Promise<ResultEnvelope<SnapshotReceipt>>;
        publishUsers(requestId: string): Promise<ResultEnvelope<SnapshotReceipt>>;
        status(): Promise<ResultEnvelope<SynchronizationStatus>>;
        history(
          input: SynchronizationHistoryInput,
        ): Promise<ResultEnvelope<SynchronizationHistoryPage>>;
      }>;
      publicadas: Readonly<{
        list(input: PublicadaListInput): Promise<ResultEnvelope<PublicadaListPage>>;
      }>;
      publisher: Readonly<{
        credentialStatus(): Promise<ResultEnvelope<PublisherCredentialStatus>>;
        importCredential(
          input: PublisherCredentialImportInput,
        ): Promise<ResultEnvelope<PublisherCredentialImportOutput>>;
      }>;
      reports: Readonly<{
        getSequence(): Promise<ResultEnvelope<ReportSequence>>;
        consumeSequence(
          input: ReportSequenceConsumeInput,
        ): Promise<ResultEnvelope<ReportSequenceConsumeResult>>;
        setSequence(
          input: ReportSequenceSetInput,
        ): Promise<ResultEnvelope<ReportSequenceSetResult>>;
      }>;
      solicitudes: Readonly<{
        list(input: SolicitudListInput): Promise<ResultEnvelope<SolicitudListPage>>;
        tabCounts(input: SolicitudTabCountsInput): Promise<ResultEnvelope<SolicitudTabCounts>>;
      }>;
      telemetry: Readonly<{
        log(input: TelemetryLogInput): Promise<ResultEnvelope<OperationReceipt>>;
      }>;
      viajes: Readonly<{
        list(input: ViajeListInput): Promise<ResultEnvelope<ViajeListPage>>;
      }>;
    }>;
  }
}

export {};
