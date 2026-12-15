import { z } from "zod";
import {
  adminAuditCreateInputSchema,
  adminAuditDeleteInputSchema,
  adminAuditMutationResultSchema,
  adminAuditUpdateInputSchema,
  adminReadInputSchema,
  adminReadResultSchema,
  adminUserCreateInputSchema,
  adminUserDeleteInputSchema,
  adminUserMutationResultSchema,
  adminUserUpdateInputSchema,
  databaseBackupInputSchema,
} from "./admin.js";
import {
  alertsListResultSchema,
  alertsManageInputSchema,
  reportSequenceConsumeInputSchema,
  reportSequenceConsumeResultSchema,
  reportSequenceSchema,
  reportSequenceSetInputSchema,
  reportSequenceSetResultSchema,
} from "./alerts-reports.js";
import {
  identityDirectoryStatusSchema,
  publisherCredentialImportInputSchema,
  publisherCredentialImportOutputSchema,
  publisherCredentialStatusSchema,
  representationSwitchSchema,
  representedSubjectsSchema,
  sessionExtensionSchema,
  sessionViewSchema,
  snapshotReceiptSchema,
  synchronizationHistoryInputSchema,
  synchronizationHistoryPageSchema,
  synchronizationStatusSchema,
} from "./auth-sync.js";
import {
  calendarEventsInputSchema,
  calendarEventsSchema,
  dashboardAnalyticsInputSchema,
  dashboardAnalyticsSchema,
  dashboardFilterCatalogSchema,
  dashboardSummarySchema,
} from "./dashboard-calendar.js";
import {
  artifactReferenceSchema,
  dataImportInputSchema,
  dataImportResultSchema,
  emailDraftOpenInputSchema,
  emailDraftOpenResultSchema,
  excelGenerateInputSchema,
  externalPlatformLinkInputSchema,
  fileGrantReferenceSchema,
  generatedArtifactResultSchema,
  pdfGenerateInputSchema,
  releaseFileGrantOutputSchema,
  selectDirectoryInputSchema,
  selectDirectoryOutputSchema,
  selectOpenFileInputSchema,
  selectOpenFileOutputSchema,
  selectSaveTargetInputSchema,
  selectSaveTargetOutputSchema,
} from "./desktop-exports.js";
import {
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
} from "./helpdesk.js";
import {
  cancelOperationInputSchema,
  cancelOperationOutputSchema,
  emptyPayloadSchema,
  mutationOperationReceiptSchema,
  operationReceiptSchema,
  telemetryLogInputSchema,
} from "./primitives.js";
import {
  donativoListInputSchema,
  donativoListPageSchema,
  sujetoPasivoIncorporacionListInputSchema,
  sujetoPasivoIncorporacionPageSchema,
  sujetoPasivoListInputSchema,
  sujetoPasivoListPageSchema,
  sujetoPasivoSearchInputSchema,
  sujetoPasivoSearchResultSchema,
  viajeListInputSchema,
  viajeListPageSchema,
} from "./registers.js";
import {
  publicadaListInputSchema,
  publicadaListPageSchema,
  solicitudListInputSchema,
  solicitudListPageSchema,
  solicitudTabCountsInputSchema,
  solicitudTabCountsSchema,
} from "./solicitudes.js";

interface OperationContract {
  readonly kind: "command" | "query" | "cancelable-task";
  readonly timeoutMs: number | null;
  readonly input: z.ZodType;
  readonly output: z.ZodType;
}

/** Catálogo canónico de operaciones IPC con su clasificación, timeout y esquemas de validación. */
export const operationContracts = {
  "alerts.list": {
    kind: "query",
    timeoutMs: 15_000,
    input: emptyPayloadSchema,
    output: alertsListResultSchema,
  },
  "alerts.manage": {
    kind: "command",
    timeoutMs: 15_000,
    input: alertsManageInputSchema,
    output: operationReceiptSchema,
  },
  "auth.login": {
    kind: "cancelable-task",
    timeoutMs: 5 * 60_000,
    input: emptyPayloadSchema,
    output: sessionViewSchema,
  },
  "auth.directory.status": {
    kind: "query",
    timeoutMs: 15_000,
    input: emptyPayloadSchema,
    output: identityDirectoryStatusSchema,
  },
  "admin.read": {
    kind: "query",
    timeoutMs: 15_000,
    input: adminReadInputSchema,
    output: adminReadResultSchema,
  },
  "audit.create": {
    kind: "command",
    timeoutMs: 30_000,
    input: adminAuditCreateInputSchema,
    output: adminAuditMutationResultSchema,
  },
  "audit.update": {
    kind: "command",
    timeoutMs: 30_000,
    input: adminAuditUpdateInputSchema,
    output: adminAuditMutationResultSchema,
  },
  "audit.delete": {
    kind: "command",
    timeoutMs: 30_000,
    input: adminAuditDeleteInputSchema,
    output: mutationOperationReceiptSchema,
  },
  "auth.logout": {
    kind: "command",
    timeoutMs: 30_000,
    input: emptyPayloadSchema,
    output: operationReceiptSchema,
  },
  "auth.session.extend": {
    kind: "command",
    timeoutMs: 30_000,
    input: emptyPayloadSchema,
    output: sessionExtensionSchema,
  },
  "auth.session.get": {
    kind: "query",
    timeoutMs: 15_000,
    input: emptyPayloadSchema,
    output: sessionViewSchema.nullable(),
  },
  "auth.representation.switch": {
    kind: "command",
    timeoutMs: 15_000,
    input: representationSwitchSchema,
    output: sessionViewSchema,
  },
  "database.backup.deprecated": {
    kind: "command",
    timeoutMs: 15_000,
    input: emptyPayloadSchema,
    output: z.never(),
  },
  "data.import": {
    kind: "cancelable-task",
    timeoutMs: 5 * 60_000,
    input: dataImportInputSchema,
    output: dataImportResultSchema,
  },
  "data.remote.publish": {
    kind: "cancelable-task",
    timeoutMs: 5 * 60_000,
    input: emptyPayloadSchema,
    output: snapshotReceiptSchema,
  },
  "data.remote.sync": {
    kind: "cancelable-task",
    timeoutMs: 5 * 60_000,
    input: emptyPayloadSchema,
    output: snapshotReceiptSchema,
  },
  "data.sync": {
    kind: "cancelable-task",
    timeoutMs: 5 * 60_000,
    input: emptyPayloadSchema,
    output: snapshotReceiptSchema,
  },
  "dashboard.summary.get": {
    kind: "query",
    timeoutMs: 15_000,
    input: emptyPayloadSchema,
    output: dashboardSummarySchema,
  },
  "dashboard.analytics.get": {
    kind: "query",
    timeoutMs: 30_000,
    input: dashboardAnalyticsInputSchema,
    output: dashboardAnalyticsSchema,
  },
  "dashboard.catalog.get": {
    kind: "query",
    timeoutMs: 30_000,
    input: emptyPayloadSchema,
    output: dashboardFilterCatalogSchema,
  },
  "donativos.list": {
    kind: "query",
    timeoutMs: 15_000,
    input: donativoListInputSchema,
    output: donativoListPageSchema,
  },
  "calendar.events.list": {
    kind: "query",
    timeoutMs: 15_000,
    input: calendarEventsInputSchema,
    output: calendarEventsSchema,
  },
  "desktop.artifact.reveal": {
    kind: "command",
    timeoutMs: 15_000,
    input: artifactReferenceSchema,
    output: operationReceiptSchema,
  },
  "desktop.database.backup": {
    kind: "cancelable-task",
    timeoutMs: 60_000,
    input: databaseBackupInputSchema,
    output: generatedArtifactResultSchema,
  },
  "desktop.directory.select": {
    kind: "command",
    // timeoutMs nulo porque la duración depende de interacción humana en el diálogo nativo del sistema operativo.
    timeoutMs: null,
    input: selectDirectoryInputSchema,
    output: selectDirectoryOutputSchema,
  },
  "desktop.openFile.select": {
    kind: "command",
    timeoutMs: null,
    input: selectOpenFileInputSchema,
    output: selectOpenFileOutputSchema,
  },
  "desktop.fileGrant.release": {
    kind: "command",
    timeoutMs: 15_000,
    input: fileGrantReferenceSchema,
    output: releaseFileGrantOutputSchema,
  },
  "desktop.saveTarget.select": {
    kind: "command",
    timeoutMs: null,
    input: selectSaveTargetInputSchema,
    output: selectSaveTargetOutputSchema,
  },
  "desktop.excel.generate": {
    kind: "cancelable-task",
    timeoutMs: 60_000,
    input: excelGenerateInputSchema,
    output: generatedArtifactResultSchema,
  },
  "desktop.pdf.generate": {
    kind: "cancelable-task",
    timeoutMs: 60_000,
    input: pdfGenerateInputSchema,
    output: generatedArtifactResultSchema,
  },
  "desktop.emailDraft.open": {
    kind: "command",
    timeoutMs: 30_000,
    input: emailDraftOpenInputSchema,
    output: emailDraftOpenResultSchema,
  },
  "desktop.externalLink.open": {
    kind: "command",
    timeoutMs: 15_000,
    input: externalPlatformLinkInputSchema,
    output: operationReceiptSchema,
  },
  "operation.cancel": {
    kind: "command",
    timeoutMs: 15_000,
    input: cancelOperationInputSchema,
    output: cancelOperationOutputSchema,
  },
  "helpdesk.remote.backup": {
    kind: "cancelable-task",
    timeoutMs: 15_000,
    input: emptyPayloadSchema,
    output: z.never(),
  },
  "helpdesk.read": {
    kind: "query",
    timeoutMs: 15_000,
    input: helpdeskReadInputSchema,
    output: helpdeskReadResultSchema,
  },
  "helpdesk.entries.create": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskEntryCreateInputSchema,
    output: helpdeskEntryMutationResultSchema,
  },
  "helpdesk.entries.update": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskEntryUpdateInputSchema,
    output: helpdeskEntryMutationResultSchema,
  },
  "helpdesk.entries.delete": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskEntityDeleteInputSchema,
    output: mutationOperationReceiptSchema,
  },
  "helpdesk.contacts.create": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskContactCreateInputSchema,
    output: helpdeskContactMutationResultSchema,
  },
  "helpdesk.contacts.update": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskContactUpdateInputSchema,
    output: helpdeskContactMutationResultSchema,
  },
  "helpdesk.contacts.delete": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskEntityDeleteInputSchema,
    output: mutationOperationReceiptSchema,
  },
  "helpdesk.contacts.merge": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskContactMergeInputSchema,
    output: helpdeskContactMergeResultSchema,
  },
  "helpdesk.categories.create": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskCategoryCreateInputSchema,
    output: helpdeskCategoryMutationResultSchema,
  },
  "helpdesk.categories.update": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskCategoryUpdateInputSchema,
    output: helpdeskCategoryMutationResultSchema,
  },
  "helpdesk.categories.delete": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskEntityDeleteInputSchema,
    output: mutationOperationReceiptSchema,
  },
  "helpdesk.categories.reorder": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskReorderInputSchema,
    output: mutationOperationReceiptSchema,
  },
  "departments.create": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskDepartmentCreateInputSchema,
    output: helpdeskDepartmentMutationResultSchema,
  },
  "departments.update": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskDepartmentUpdateInputSchema,
    output: helpdeskDepartmentMutationResultSchema,
  },
  "departments.delete": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskEntityDeleteInputSchema,
    output: mutationOperationReceiptSchema,
  },
  "departments.reorder": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskReorderInputSchema,
    output: mutationOperationReceiptSchema,
  },
  "helpdesk.remote.sync": {
    kind: "cancelable-task",
    timeoutMs: 15_000,
    input: emptyPayloadSchema,
    output: z.never(),
  },
  "publication.push.all": {
    kind: "cancelable-task",
    timeoutMs: 15_000,
    input: emptyPayloadSchema,
    output: z.never(),
  },
  "profile.update.deprecated": {
    kind: "command",
    timeoutMs: 15_000,
    input: z.unknown(),
    output: z.never(),
  },
  "publicadas.list": {
    kind: "query",
    timeoutMs: 15_000,
    input: publicadaListInputSchema,
    output: publicadaListPageSchema,
  },
  "sujetosPasivos.list": {
    kind: "query",
    timeoutMs: 15_000,
    input: sujetoPasivoListInputSchema,
    output: sujetoPasivoListPageSchema,
  },
  "sujetosPasivos.incorporacionesList": {
    kind: "query",
    timeoutMs: 15_000,
    input: sujetoPasivoIncorporacionListInputSchema,
    output: sujetoPasivoIncorporacionPageSchema,
  },
  "sujetosPasivos.search": {
    kind: "query",
    timeoutMs: 15_000,
    input: sujetoPasivoSearchInputSchema,
    output: sujetoPasivoSearchResultSchema,
  },
  "viajes.list": {
    kind: "query",
    timeoutMs: 15_000,
    input: viajeListInputSchema,
    output: viajeListPageSchema,
  },
  "solicitudes.list": {
    kind: "query",
    timeoutMs: 15_000,
    input: solicitudListInputSchema,
    output: solicitudListPageSchema,
  },
  "solicitudes.tabCounts": {
    kind: "query",
    timeoutMs: 15_000,
    input: solicitudTabCountsInputSchema,
    output: solicitudTabCountsSchema,
  },
  "reports.sequence.get": {
    kind: "query",
    timeoutMs: 15_000,
    input: emptyPayloadSchema,
    output: reportSequenceSchema,
  },
  "reports.sequence.consume": {
    kind: "command",
    timeoutMs: 15_000,
    input: reportSequenceConsumeInputSchema,
    output: reportSequenceConsumeResultSchema,
  },
  "reports.sequence.set": {
    kind: "command",
    timeoutMs: 15_000,
    input: reportSequenceSetInputSchema,
    output: reportSequenceSetResultSchema,
  },
  "publisher.credential.import": {
    kind: "command",
    timeoutMs: 2 * 60_000,
    input: publisherCredentialImportInputSchema,
    output: publisherCredentialImportOutputSchema,
  },
  "publisher.credential.status": {
    kind: "query",
    timeoutMs: 15_000,
    input: emptyPayloadSchema,
    output: publisherCredentialStatusSchema,
  },
  "sync.history.list": {
    kind: "query",
    timeoutMs: 15_000,
    input: synchronizationHistoryInputSchema,
    output: synchronizationHistoryPageSchema,
  },
  "sync.status.get": {
    kind: "query",
    timeoutMs: 15_000,
    input: emptyPayloadSchema,
    output: synchronizationStatusSchema,
  },
  "users.represented.list": {
    kind: "query",
    timeoutMs: 15_000,
    input: emptyPayloadSchema,
    output: representedSubjectsSchema,
  },
  "users.create": {
    kind: "command",
    timeoutMs: 30_000,
    input: adminUserCreateInputSchema,
    output: adminUserMutationResultSchema,
  },
  "users.update": {
    kind: "command",
    timeoutMs: 30_000,
    input: adminUserUpdateInputSchema,
    output: adminUserMutationResultSchema,
  },
  "users.delete": {
    kind: "command",
    timeoutMs: 30_000,
    input: adminUserDeleteInputSchema,
    output: mutationOperationReceiptSchema,
  },
  "users.remote.publish": {
    kind: "cancelable-task",
    timeoutMs: 5 * 60_000,
    input: emptyPayloadSchema,
    output: snapshotReceiptSchema,
  },
  "users.remote.sync": {
    kind: "cancelable-task",
    timeoutMs: 5 * 60_000,
    input: emptyPayloadSchema,
    output: snapshotReceiptSchema,
  },
  "telemetry.log": {
    kind: "command",
    timeoutMs: 30_000,
    input: telemetryLogInputSchema,
    output: operationReceiptSchema,
  },
} as const satisfies Readonly<Record<string, OperationContract>>;

/** Unión literal de identificadores válidos registrados en {@link operationContracts}. */
export type OperationId = keyof typeof operationContracts;

export const operationIdSchema = z.enum(
  Object.keys(operationContracts) as [OperationId, ...OperationId[]],
);

/** Canal único de Electron IPC usado por el dispatcher centralizado. */
export const ipcInvokeChannel = "lobbycontrol:invoke";
export const invokeMessageSchema = z
  .object({
    operationId: operationIdSchema,
    request: z.unknown(),
  })
  .strict();
