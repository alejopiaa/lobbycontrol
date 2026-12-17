import { auditCreate, auditDelete, auditUpdate } from "./sqlite-adapter/admin-audits.js";
import { adminRead } from "./sqlite-adapter/admin-read.js";
import {
  alertsList,
  alertsManage,
  ensureLocalAlertsMigrated,
  reportSequenceConsume,
  reportSequenceGet,
  reportSequenceSet,
} from "./sqlite-adapter/alerts-reports.js";
import { reconcileAppMutations, syncAppEntityEtag } from "./sqlite-adapter/app-reconcile.js";
import { dashboardAnalytics, dashboardSummary } from "./sqlite-adapter/dashboard-analytics.js";
import { calendarEvents, dashboardCatalog } from "./sqlite-adapter/dashboard-catalog.js";
import { DataSearchCache } from "./sqlite-adapter/filters.js";
import {
  helpdeskCategoryCreate,
  helpdeskCategoryDelete,
  helpdeskCategoryReorder,
  helpdeskCategoryUpdate,
  helpdeskDepartmentCreate,
  helpdeskDepartmentDelete,
  helpdeskDepartmentReorder,
  helpdeskDepartmentUpdate,
} from "./sqlite-adapter/helpdesk-catalogs.js";
import {
  helpdeskContactCreate,
  helpdeskContactDelete,
  helpdeskContactMerge,
  helpdeskContactUpdate,
} from "./sqlite-adapter/helpdesk-contacts.js";
import {
  helpdeskEntryCreate,
  helpdeskEntryDelete,
  helpdeskEntryUpdate,
} from "./sqlite-adapter/helpdesk-entries.js";
import { helpdeskRead } from "./sqlite-adapter/helpdesk-read.js";
import {
  countUsers,
  findUserAuthorization,
  listUserRepresentations,
  stageAdminUserMutation,
  switchUserRepresentation,
} from "./sqlite-adapter/identity.js";
import {
  backupDatabase,
  copyDatabaseConsistent,
  inspectDatabase,
  migrateDatabase,
  recordSynchronization,
  synchronizationHistory,
  synchronizationStates,
} from "./sqlite-adapter/lifecycle.js";
import { SqliteConnectionManager } from "./sqlite-adapter/shared.js";
import { publicadaList, solicitudList, solicitudTabCounts } from "./sqlite-adapter/solicitudes.js";
import {
  sujetoPasivoIncorporacionList,
  sujetoPasivoList,
  sujetoPasivoSearch,
} from "./sqlite-adapter/sujetos-pasivos.js";
import { donativoList, viajeList } from "./sqlite-adapter/viajes-donativos.js";
import {
  DEFAULT_PERSISTENCE_LIMITS,
  type AdminAuditCreateRecord,
  type AdminAuditMutationResultRecord,
  type AdminAuditUpdateRecord,
  type AdminReadQueryRecord,
  type AdminReadResultRecord,
  type AdminUserMutationInputRecord,
  type AlertMutationItemRecord,
  type AlertsListResultRecord,
  type AppReconcileResultRecord,
  type AppRemoteMutationRecord,
  type BackupReceipt,
  type CalendarEventsQueryRecord,
  type CalendarEventsRecord,
  type DashboardAnalyticsQueryRecord,
  type DashboardAnalyticsRecord,
  type DashboardFilterCatalogRecord,
  type DashboardSummaryRecord,
  type DatabaseHealth,
  type DatabaseName,
  type DonativoListPageRecord,
  type DonativoListQueryRecord,
  type HelpdeskCategoryCreateRecord,
  type HelpdeskCategoryMutationResultRecord,
  type HelpdeskCategoryUpdateRecord,
  type HelpdeskContactCreateRecord,
  type HelpdeskContactMergeRecord,
  type HelpdeskContactMergeResultRecord,
  type HelpdeskContactMutationResultRecord,
  type HelpdeskContactUpdateRecord,
  type HelpdeskDepartmentCreateRecord,
  type HelpdeskDepartmentMutationResultRecord,
  type HelpdeskDepartmentUpdateRecord,
  type HelpdeskEntityDeleteRecord,
  type HelpdeskEntityMutationReceiptRecord,
  type HelpdeskEntryCreateRecord,
  type HelpdeskEntryMutationResultRecord,
  type HelpdeskEntryUpdateRecord,
  type HelpdeskReadQueryRecord,
  type HelpdeskReadResultRecord,
  type HelpdeskReorderRecord,
  type PersistenceLimits,
  type PublicadaListPageRecord,
  type ReportSequenceConsumeResultRecord,
  type ReportSequenceRecord,
  type SolicitudListPageRecord,
  type SolicitudListQueryRecord,
  type SolicitudTabCountsQueryRecord,
  type SolicitudTabCountsRecord,
  type StagedAdminUserMutationRecord,
  type SujetoPasivoIncorporacionListQueryRecord,
  type SujetoPasivoIncorporacionPageRecord,
  type SujetoPasivoListPageRecord,
  type SujetoPasivoListQueryRecord,
  type SujetoPasivoSearchOptionRecord,
  type SujetoPasivoSearchQueryRecord,
  type SynchronizationHistoryRecord,
  type SynchronizationStateRecord,
  type UserAuthorizationRecord,
  type UserRepresentationRecord,
  type ViajeListPageRecord,
  type ViajeListQueryRecord,
} from "./types.js";

/** Adaptador de acceso SQLite basado en `node:sqlite` con validación, migraciones, consultas de dominio y caché NFD. */
export class NodeSqliteAdapter {
  private readonly conn: SqliteConnectionManager;
  private readonly searchCache = new DataSearchCache();

  public constructor(
    limits: PersistenceLimits = DEFAULT_PERSISTENCE_LIMITS,
    options?: { readonly enableReadOnlyPool?: boolean | undefined },
  ) {
    this.conn = new SqliteConnectionManager(limits, options);
  }

  /** Cierra todas las conexiones `readOnly` en caché o solo aquellas cuya ruta coincida con `pathPrefix`. */
  public closeReadOnlyHandles(pathPrefix?: string): void {
    this.conn.closeReadOnlyHandles(pathPrefix);
  }

  public inspect(database: DatabaseName, file: string): DatabaseHealth {
    return inspectDatabase(this.conn, database, file);
  }

  public migrate(database: DatabaseName, file: string): DatabaseHealth {
    return migrateDatabase(this.conn, database, file);
  }

  public backup(
    database: DatabaseName,
    source: string,
    destination: string,
  ): Promise<BackupReceipt> {
    return backupDatabase(this.conn, database, source, destination);
  }

  public copyConsistent(source: string, destination: string): Promise<void> {
    return copyDatabaseConsistent(this.conn, source, destination);
  }

  /**
   * Clona `users.db` a staging y aplica una mutación de usuario validando política mínima de administración y unicidad.
   *
   * @param source - Ruta de `users.db` activa.
   * @param destination - Ruta temporal `.db` en staging nombrada con UUID de operación.
   * @param input - Operación create/update/delete solicitada y operador actual.
   * @returns Nombre del archivo en staging, usuario resultante y si requiere reautenticación.
   */
  public stageAdminUserMutation(
    source: string,
    destination: string,
    input: AdminUserMutationInputRecord,
  ): Promise<StagedAdminUserMutationRecord> {
    return stageAdminUserMutation(this.conn, source, destination, input);
  }

  public sha256(file: string): string {
    return this.conn.sha256(file);
  }

  public findUserAuthorization(
    usersFile: string,
    dataFile: string,
    email: string,
  ): UserAuthorizationRecord | null {
    return findUserAuthorization(this.conn, usersFile, dataFile, email);
  }

  public switchUserRepresentation(
    usersFile: string,
    dataFile: string,
    email: string,
    targetRut: string | null,
    targetName: string | null,
  ): UserAuthorizationRecord | null {
    return switchUserRepresentation(this.conn, usersFile, dataFile, email, targetRut, targetName);
  }

  public listUserRepresentations(
    usersFile: string,
    dataFile: string,
    email: string,
  ): readonly UserRepresentationRecord[] {
    return listUserRepresentations(this.conn, usersFile, dataFile, email);
  }

  public countUsers(file: string): number {
    return countUsers(this.conn, file);
  }

  public dashboardSummary(
    dataFile: string,
    usersFile: string,
    today: string,
    targetRut: string | null,
  ): DashboardSummaryRecord {
    return dashboardSummary(this.conn, dataFile, usersFile, today, targetRut);
  }

  public dashboardAnalytics(
    dataFile: string,
    today: string,
    query: DashboardAnalyticsQueryRecord,
    targetRut: string | null,
  ): DashboardAnalyticsRecord {
    return dashboardAnalytics(this.conn, dataFile, today, query, targetRut);
  }

  public dashboardCatalog(
    dataFile: string,
    targetRut: string | null,
  ): DashboardFilterCatalogRecord {
    return dashboardCatalog(this.conn, dataFile, targetRut);
  }

  public calendarEvents(
    dataFile: string,
    query: CalendarEventsQueryRecord,
    targetRut: string | null,
  ): CalendarEventsRecord {
    return calendarEvents(this.conn, dataFile, query, targetRut);
  }

  public solicitudList(
    dataFile: string,
    query: SolicitudListQueryRecord,
    targetRut: string | null,
  ): SolicitudListPageRecord {
    return solicitudList(this.conn, this.searchCache, dataFile, query, targetRut);
  }

  public solicitudTabCounts(
    dataFile: string,
    query: SolicitudTabCountsQueryRecord,
    targetRut: string | null,
  ): SolicitudTabCountsRecord {
    return solicitudTabCounts(this.conn, this.searchCache, dataFile, query, targetRut);
  }

  public publicadaList(
    dataFile: string,
    query: SolicitudListQueryRecord,
    targetRut: string | null,
  ): PublicadaListPageRecord {
    return publicadaList(this.conn, this.searchCache, dataFile, query, targetRut);
  }

  public viajeList(
    dataFile: string,
    query: ViajeListQueryRecord,
    targetRut: string | null,
  ): ViajeListPageRecord {
    return viajeList(this.conn, dataFile, query, targetRut);
  }

  public donativoList(
    dataFile: string,
    query: DonativoListQueryRecord,
    targetRut: string | null,
  ): DonativoListPageRecord {
    return donativoList(this.conn, dataFile, query, targetRut);
  }

  public sujetoPasivoList(
    dataFile: string,
    query: SujetoPasivoListQueryRecord,
  ): SujetoPasivoListPageRecord {
    return sujetoPasivoList(this.conn, dataFile, query);
  }

  public sujetoPasivoIncorporacionList(
    dataFile: string,
    query: SujetoPasivoIncorporacionListQueryRecord,
  ): SujetoPasivoIncorporacionPageRecord {
    return sujetoPasivoIncorporacionList(this.conn, dataFile, query);
  }

  public sujetoPasivoSearch(
    file: string,
    query: SujetoPasivoSearchQueryRecord,
  ): readonly SujetoPasivoSearchOptionRecord[] {
    return sujetoPasivoSearch(this.conn, file, query);
  }

  public helpdeskRead(file: string, query: HelpdeskReadQueryRecord): HelpdeskReadResultRecord {
    return helpdeskRead(this.conn, file, query);
  }

  public adminRead(
    appFile: string,
    usersFile: string,
    dataFile: string,
    localFile: string,
    rootDirectory: string,
    query: AdminReadQueryRecord,
  ): AdminReadResultRecord {
    return adminRead(this.conn, appFile, usersFile, dataFile, localFile, rootDirectory, query);
  }

  public recordSynchronization(
    file: string,
    record: SynchronizationStateRecord,
    historyId: string,
    direction: "pull" | "push",
  ): void {
    recordSynchronization(this.conn, file, record, historyId, direction);
  }

  public synchronizationStates(file: string): readonly SynchronizationStateRecord[] {
    return synchronizationStates(this.conn, file);
  }

  public synchronizationHistory(
    file: string,
    limit: number,
    offset: number,
  ): readonly SynchronizationHistoryRecord[] {
    return synchronizationHistory(this.conn, file, limit, offset);
  }

  public ensureLocalAlertsMigrated(localFile: string): boolean {
    return ensureLocalAlertsMigrated(this.conn, localFile);
  }

  public alertsList(
    dataFile: string,
    localFile: string,
    today: string,
    targetRut: string | null,
    userScope = "global",
  ): AlertsListResultRecord {
    return alertsList(this.conn, dataFile, localFile, today, targetRut, userScope);
  }

  public alertsManage(
    dataFile: string,
    localFile: string,
    items: readonly AlertMutationItemRecord[],
    targetRut: string | null,
    userScope = "global",
    today?: string,
  ): void {
    alertsManage(this.conn, dataFile, localFile, items, targetRut, userScope, today);
  }

  public reportSequenceGet(localFile: string, today: string): ReportSequenceRecord {
    return reportSequenceGet(this.conn, localFile, today);
  }

  public reportSequenceConsume(
    localFile: string,
    count: number,
    today: string,
  ): ReportSequenceConsumeResultRecord {
    return reportSequenceConsume(this.conn, localFile, count, today);
  }

  public reportSequenceSet(localFile: string, value: number, today: string): ReportSequenceRecord {
    return reportSequenceSet(this.conn, localFile, value, today);
  }

  public helpdeskEntryCreate(
    file: string,
    input: HelpdeskEntryCreateRecord,
    createdBy: string | null,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntryMutationResultRecord {
    return helpdeskEntryCreate(this.conn, file, input, createdBy, operationId, publishedEtag);
  }

  public helpdeskEntryUpdate(
    file: string,
    input: HelpdeskEntryUpdateRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntryMutationResultRecord {
    return helpdeskEntryUpdate(this.conn, file, input, operationId, publishedEtag);
  }

  public helpdeskEntryDelete(
    file: string,
    input: HelpdeskEntityDeleteRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntityMutationReceiptRecord {
    return helpdeskEntryDelete(this.conn, file, input, operationId, publishedEtag);
  }

  public helpdeskContactCreate(
    file: string,
    input: HelpdeskContactCreateRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskContactMutationResultRecord {
    return helpdeskContactCreate(this.conn, file, input, operationId, publishedEtag);
  }

  public helpdeskContactUpdate(
    file: string,
    input: HelpdeskContactUpdateRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskContactMutationResultRecord {
    return helpdeskContactUpdate(this.conn, file, input, operationId, publishedEtag);
  }

  public helpdeskContactDelete(
    file: string,
    input: HelpdeskEntityDeleteRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntityMutationReceiptRecord {
    return helpdeskContactDelete(this.conn, file, input, operationId, publishedEtag);
  }

  public helpdeskContactMerge(
    file: string,
    input: HelpdeskContactMergeRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskContactMergeResultRecord {
    return helpdeskContactMerge(this.conn, file, input, operationId, publishedEtag);
  }

  public helpdeskCategoryCreate(
    file: string,
    input: HelpdeskCategoryCreateRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskCategoryMutationResultRecord {
    return helpdeskCategoryCreate(this.conn, file, input, operationId, publishedEtag);
  }

  public helpdeskCategoryUpdate(
    file: string,
    input: HelpdeskCategoryUpdateRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskCategoryMutationResultRecord {
    return helpdeskCategoryUpdate(this.conn, file, input, operationId, publishedEtag);
  }

  public helpdeskCategoryDelete(
    file: string,
    input: HelpdeskEntityDeleteRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntityMutationReceiptRecord {
    return helpdeskCategoryDelete(this.conn, file, input, operationId, publishedEtag);
  }

  public helpdeskCategoryReorder(
    file: string,
    input: HelpdeskReorderRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntityMutationReceiptRecord {
    return helpdeskCategoryReorder(this.conn, file, input, operationId, publishedEtag);
  }

  public helpdeskDepartmentCreate(
    file: string,
    input: HelpdeskDepartmentCreateRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskDepartmentMutationResultRecord {
    return helpdeskDepartmentCreate(this.conn, file, input, operationId, publishedEtag);
  }

  public helpdeskDepartmentUpdate(
    file: string,
    input: HelpdeskDepartmentUpdateRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskDepartmentMutationResultRecord {
    return helpdeskDepartmentUpdate(this.conn, file, input, operationId, publishedEtag);
  }

  public helpdeskDepartmentDelete(
    file: string,
    input: HelpdeskEntityDeleteRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntityMutationReceiptRecord {
    return helpdeskDepartmentDelete(this.conn, file, input, operationId, publishedEtag);
  }

  public helpdeskDepartmentReorder(
    file: string,
    input: HelpdeskReorderRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntityMutationReceiptRecord {
    return helpdeskDepartmentReorder(this.conn, file, input, operationId, publishedEtag);
  }

  public auditCreate(
    file: string,
    input: AdminAuditCreateRecord,
    user: string | null,
    operationId: string,
    publishedEtag?: string,
  ): AdminAuditMutationResultRecord {
    return auditCreate(this.conn, file, input, user, operationId, publishedEtag);
  }

  public auditUpdate(
    file: string,
    input: AdminAuditUpdateRecord,
    user: string | null,
    operationId: string,
    publishedEtag?: string,
  ): AdminAuditMutationResultRecord {
    return auditUpdate(this.conn, file, input, user, operationId, publishedEtag);
  }

  public auditDelete(
    file: string,
    input: HelpdeskEntityDeleteRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntityMutationReceiptRecord {
    return auditDelete(this.conn, file, input, operationId, publishedEtag);
  }

  public syncAppEntityEtag(
    file: string,
    collection: string,
    entityId: string,
    etag: string,
    operationId: string,
  ): void {
    syncAppEntityEtag(this.conn, file, collection, entityId, etag, operationId);
  }

  public reconcileAppMutations(
    file: string,
    mutations: readonly AppRemoteMutationRecord[],
  ): AppReconcileResultRecord {
    return reconcileAppMutations(this.conn, file, mutations);
  }
}
