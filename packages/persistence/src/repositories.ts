import fs from "node:fs";
import path from "node:path";
import {
  importExcelIntoStagingDatabases,
  readExcelWorkbookFile,
  validateExcelWorkbook,
} from "./excel-importer.js";
import { GenerationInstaller } from "./generation-installer.js";
import { NodeSqliteAdapter } from "./sqlite-adapter.js";
import { SnapshotInstaller } from "./snapshot-installer.js";
import {
  PersistenceError,
  type ActiveGeneration,
  type AppReconcileResultRecord,
  type AppRemoteMutationRecord,
  type DataImportInputRecord,
  type DataImportResultRecord,
  type AdminAuditCreateRecord,
  type AdminAuditMutationResultRecord,
  type AdminAuditUpdateRecord,
  type AlertMutationItemRecord,
  type AlertsListResultRecord,
  type BackupReceipt,
  type AdminReadQueryRecord,
  type AdminReadResultRecord,
  type AdminUserMutationInputRecord,
  type StagedAdminUserMutationRecord,
  type CalendarEventsQueryRecord,
  type CalendarEventsRecord,
  type DatabaseHealth,
  type DatabaseName,
  type DashboardAnalyticsQueryRecord,
  type DashboardAnalyticsRecord,
  type DashboardFilterCatalogRecord,
  type DashboardSummaryRecord,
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
  type InstallBootstrapInput,
  type InstallGenerationInput,
  type InstallSnapshotInput,
  type PersistenceLimits,
  type SujetoPasivoIncorporacionListQueryRecord,
  type SujetoPasivoIncorporacionPageRecord,
  type SujetoPasivoListPageRecord,
  type SujetoPasivoListQueryRecord,
  type SujetoPasivoSearchQueryRecord,
  type SujetoPasivoSearchOptionRecord,
  type PublicadaListPageRecord,
  type SolicitudListPageRecord,
  type SolicitudListQueryRecord,
  type SolicitudTabCountsQueryRecord,
  type SolicitudTabCountsRecord,
  type ReportSequenceConsumeResultRecord,
  type ReportSequenceRecord,
  type UserAuthorizationRecord,
  type UserRepresentationRecord,
  type SynchronizationHistoryRecord,
  type SynchronizationStateRecord,
  type ViajeListPageRecord,
  type ViajeListQueryRecord,
} from "./types.js";

/** Contrato mínimo de inspección de integridad y respaldo para cada repositorio de base de datos. */
export interface DatabaseLifecycleRepository {
  readonly database: DatabaseName;
  inspect(rootDirectory: string): DatabaseHealth;
  backup(rootDirectory: string, destination: string): Promise<BackupReceipt>;
}

abstract class ActiveGenerationRepository implements DatabaseLifecycleRepository {
  protected constructor(
    public readonly database: DatabaseName,
    protected readonly sqlite: NodeSqliteAdapter,
    protected readonly generations: GenerationInstaller,
  ) {}

  public inspect(rootDirectory: string): DatabaseHealth {
    const active = this.generations.validateActive(rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    return this.sqlite.inspect(
      this.database,
      path.join(rootDirectory, "generations", active.generationId, `${this.database}.db`),
    );
  }

  public backup(rootDirectory: string, destination: string): Promise<BackupReceipt> {
    const active = this.generations.validateActive(rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    return this.sqlite.backup(
      this.database,
      path.join(rootDirectory, "generations", active.generationId, `${this.database}.db`),
      destination,
    );
  }
}

/** Repositorio de solo lectura sobre la generación activa de `data.db` (tablero, listados y búsquedas). */
export class DataSnapshotRepository extends ActiveGenerationRepository {
  public constructor(sqlite: NodeSqliteAdapter, generations: GenerationInstaller) {
    super("data", sqlite, generations);
  }

  public dashboardSummary(
    rootDirectory: string,
    today: string,
    targetRut: string | null,
  ): DashboardSummaryRecord {
    const active = this.generations.validateActive(rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    const directory = path.join(rootDirectory, "generations", active.generationId);
    return this.sqlite.dashboardSummary(
      path.join(directory, "data.db"),
      path.join(directory, "users.db"),
      today,
      targetRut,
    );
  }

  public dashboardAnalytics(
    rootDirectory: string,
    today: string,
    query: DashboardAnalyticsQueryRecord,
    targetRut: string | null,
  ): DashboardAnalyticsRecord {
    const active = this.generations.validateActive(rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    const directory = path.join(rootDirectory, "generations", active.generationId);
    return this.sqlite.dashboardAnalytics(path.join(directory, "data.db"), today, query, targetRut);
  }

  public dashboardCatalog(
    rootDirectory: string,
    targetRut: string | null,
  ): DashboardFilterCatalogRecord {
    const active = this.generations.validateActive(rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    const directory = path.join(rootDirectory, "generations", active.generationId);
    return this.sqlite.dashboardCatalog(path.join(directory, "data.db"), targetRut);
  }

  public solicitudList(
    rootDirectory: string,
    query: SolicitudListQueryRecord,
    targetRut: string | null,
  ): SolicitudListPageRecord {
    const active = this.generations.validateActive(rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    return this.sqlite.solicitudList(
      path.join(rootDirectory, "generations", active.generationId, "data.db"),
      query,
      targetRut,
    );
  }

  public solicitudTabCounts(
    rootDirectory: string,
    query: SolicitudTabCountsQueryRecord,
    targetRut: string | null,
  ): SolicitudTabCountsRecord {
    const active = this.generations.validateActive(rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    return this.sqlite.solicitudTabCounts(
      path.join(rootDirectory, "generations", active.generationId, "data.db"),
      query,
      targetRut,
    );
  }

  public calendarEvents(
    rootDirectory: string,
    query: CalendarEventsQueryRecord,
    targetRut: string | null,
  ): CalendarEventsRecord {
    const active = this.generations.validateActive(rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    return this.sqlite.calendarEvents(
      path.join(rootDirectory, "generations", active.generationId, "data.db"),
      query,
      targetRut,
    );
  }

  public publicadaList(
    rootDirectory: string,
    query: SolicitudListQueryRecord,
    targetRut: string | null,
  ): PublicadaListPageRecord {
    const active = this.generations.validateActive(rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    return this.sqlite.publicadaList(
      path.join(rootDirectory, "generations", active.generationId, "data.db"),
      query,
      targetRut,
    );
  }

  public viajeList(
    rootDirectory: string,
    query: ViajeListQueryRecord,
    targetRut: string | null,
  ): ViajeListPageRecord {
    const active = this.generations.validateActive(rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    return this.sqlite.viajeList(
      path.join(rootDirectory, "generations", active.generationId, "data.db"),
      query,
      targetRut,
    );
  }

  public donativoList(
    rootDirectory: string,
    query: DonativoListQueryRecord,
    targetRut: string | null,
  ): DonativoListPageRecord {
    const active = this.generations.validateActive(rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    return this.sqlite.donativoList(
      path.join(rootDirectory, "generations", active.generationId, "data.db"),
      query,
      targetRut,
    );
  }

  public sujetoPasivoList(
    rootDirectory: string,
    query: SujetoPasivoListQueryRecord,
  ): SujetoPasivoListPageRecord {
    const active = this.generations.validateActive(rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    return this.sqlite.sujetoPasivoList(
      path.join(rootDirectory, "generations", active.generationId, "data.db"),
      query,
    );
  }

  public sujetoPasivoIncorporacionList(
    rootDirectory: string,
    query: SujetoPasivoIncorporacionListQueryRecord,
  ): SujetoPasivoIncorporacionPageRecord {
    const active = this.generations.validateActive(rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    return this.sqlite.sujetoPasivoIncorporacionList(
      path.join(rootDirectory, "generations", active.generationId, "data.db"),
      query,
    );
  }

  public sujetoPasivoSearch(
    rootDirectory: string,
    query: SujetoPasivoSearchQueryRecord,
  ): readonly SujetoPasivoSearchOptionRecord[] {
    if (
      !Number.isInteger(query.limit) ||
      query.limit < 1 ||
      query.limit > 100 ||
      query.q.length > 200
    ) {
      throw new PersistenceError("REQUEST_INVALID", "La búsqueda de sujetos pasivos no es válida.");
    }
    const active = this.generations.validateActive(rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    return this.sqlite.sujetoPasivoSearch(
      path.join(rootDirectory, "generations", active.generationId, "data.db"),
      query,
    );
  }
}

/** Repositorio de identidad sobre `users.db` para autorización, representaciones y staging de usuarios. */
export class UserDirectoryRepository extends ActiveGenerationRepository {
  public constructor(sqlite: NodeSqliteAdapter, generations: GenerationInstaller) {
    super("users", sqlite, generations);
  }

  public authorize(rootDirectory: string, email: string): UserAuthorizationRecord | null {
    const active = this.generations.validateActive(rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    const directory = path.join(rootDirectory, "generations", active.generationId);
    return this.sqlite.findUserAuthorization(
      path.join(directory, "users.db"),
      path.join(directory, "data.db"),
      email,
    );
  }

  public switchRepresentation(
    rootDirectory: string,
    email: string,
    targetRut: string | null,
    targetName: string | null,
  ): UserAuthorizationRecord | null {
    const active = this.generations.validateActive(rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    const directory = path.join(rootDirectory, "generations", active.generationId);
    return this.sqlite.switchUserRepresentation(
      path.join(directory, "users.db"),
      path.join(directory, "data.db"),
      email,
      targetRut,
      targetName,
    );
  }

  public listRepresentations(
    rootDirectory: string,
    email: string,
  ): readonly UserRepresentationRecord[] {
    const active = this.generations.validateActive(rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    const directory = path.join(rootDirectory, "generations", active.generationId);
    return this.sqlite.listUserRepresentations(
      path.join(directory, "users.db"),
      path.join(directory, "data.db"),
      email,
    );
  }

  public count(rootDirectory: string): number {
    const active = this.generations.validateActive(rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    return this.sqlite.countUsers(
      path.join(rootDirectory, "generations", active.generationId, "users.db"),
    );
  }

  public async stageMutation(
    rootDirectory: string,
    operationId: string,
    input: AdminUserMutationInputRecord,
  ): Promise<StagedAdminUserMutationRecord> {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(operationId)) {
      throw new PersistenceError("REQUEST_INVALID", "El identificador de operación no es válido.");
    }
    const active = this.generations.validateActive(rootDirectory);
    if (!active) {
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    }
    const source = path.join(rootDirectory, "generations", active.generationId, "users.db");
    const destination = path.join(rootDirectory, "staging", "users", `${operationId}.db`);
    return this.sqlite.stageAdminUserMutation(source, destination, input);
  }
}

/** Repositorio transaccional sobre `app.db` con refresco de recibo criptográfico tras cada escritura. */
export class HelpdeskRepository extends ActiveGenerationRepository {
  public constructor(sqlite: NodeSqliteAdapter, generations: GenerationInstaller) {
    super("app", sqlite, generations);
  }

  public read(rootDirectory: string, query: HelpdeskReadQueryRecord): HelpdeskReadResultRecord {
    return this.sqlite.helpdeskRead(this.activeFile(rootDirectory), query);
  }

  public reconcileMutations(
    rootDirectory: string,
    mutations: readonly AppRemoteMutationRecord[],
  ): AppReconcileResultRecord {
    const result = this.sqlite.reconcileAppMutations(this.activeFile(rootDirectory), mutations);
    if (result.applied > 0) {
      this.generations.refreshDatabaseReceipt(rootDirectory, "app");
    }
    return result;
  }

  public syncEntityEtag(
    rootDirectory: string,
    collection: string,
    entityId: string,
    etag: string,
    operationId: string,
  ): void {
    this.sqlite.syncAppEntityEtag(
      this.activeFile(rootDirectory),
      collection,
      entityId,
      etag,
      operationId,
    );
    this.generations.refreshDatabaseReceipt(rootDirectory, "app");
  }

  public createEntry(
    rootDirectory: string,
    input: HelpdeskEntryCreateRecord,
    createdBy: string | null,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntryMutationResultRecord {
    const result = this.sqlite.helpdeskEntryCreate(
      this.activeFile(rootDirectory),
      input,
      createdBy,
      operationId,
      publishedEtag,
    );
    this.generations.refreshDatabaseReceipt(rootDirectory, "app");
    return result;
  }

  public updateEntry(
    rootDirectory: string,
    input: HelpdeskEntryUpdateRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntryMutationResultRecord {
    const result = this.sqlite.helpdeskEntryUpdate(
      this.activeFile(rootDirectory),
      input,
      operationId,
      publishedEtag,
    );
    this.generations.refreshDatabaseReceipt(rootDirectory, "app");
    return result;
  }

  public deleteEntry(
    rootDirectory: string,
    input: HelpdeskEntityDeleteRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntityMutationReceiptRecord {
    const result = this.sqlite.helpdeskEntryDelete(
      this.activeFile(rootDirectory),
      input,
      operationId,
      publishedEtag,
    );
    this.generations.refreshDatabaseReceipt(rootDirectory, "app");
    return result;
  }

  public createContact(
    rootDirectory: string,
    input: HelpdeskContactCreateRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskContactMutationResultRecord {
    const result = this.sqlite.helpdeskContactCreate(
      this.activeFile(rootDirectory),
      input,
      operationId,
      publishedEtag,
    );
    this.generations.refreshDatabaseReceipt(rootDirectory, "app");
    return result;
  }

  public updateContact(
    rootDirectory: string,
    input: HelpdeskContactUpdateRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskContactMutationResultRecord {
    const result = this.sqlite.helpdeskContactUpdate(
      this.activeFile(rootDirectory),
      input,
      operationId,
      publishedEtag,
    );
    this.generations.refreshDatabaseReceipt(rootDirectory, "app");
    return result;
  }

  public deleteContact(
    rootDirectory: string,
    input: HelpdeskEntityDeleteRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntityMutationReceiptRecord {
    const result = this.sqlite.helpdeskContactDelete(
      this.activeFile(rootDirectory),
      input,
      operationId,
      publishedEtag,
    );
    this.generations.refreshDatabaseReceipt(rootDirectory, "app");
    return result;
  }

  public mergeContacts(
    rootDirectory: string,
    input: HelpdeskContactMergeRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskContactMergeResultRecord {
    const result = this.sqlite.helpdeskContactMerge(
      this.activeFile(rootDirectory),
      input,
      operationId,
      publishedEtag,
    );
    this.generations.refreshDatabaseReceipt(rootDirectory, "app");
    return result;
  }

  public createCategory(
    rootDirectory: string,
    input: HelpdeskCategoryCreateRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskCategoryMutationResultRecord {
    const result = this.sqlite.helpdeskCategoryCreate(
      this.activeFile(rootDirectory),
      input,
      operationId,
      publishedEtag,
    );
    this.generations.refreshDatabaseReceipt(rootDirectory, "app");
    return result;
  }

  public updateCategory(
    rootDirectory: string,
    input: HelpdeskCategoryUpdateRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskCategoryMutationResultRecord {
    const result = this.sqlite.helpdeskCategoryUpdate(
      this.activeFile(rootDirectory),
      input,
      operationId,
      publishedEtag,
    );
    this.generations.refreshDatabaseReceipt(rootDirectory, "app");
    return result;
  }

  public deleteCategory(
    rootDirectory: string,
    input: HelpdeskEntityDeleteRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntityMutationReceiptRecord {
    const result = this.sqlite.helpdeskCategoryDelete(
      this.activeFile(rootDirectory),
      input,
      operationId,
      publishedEtag,
    );
    this.generations.refreshDatabaseReceipt(rootDirectory, "app");
    return result;
  }

  public reorderCategories(
    rootDirectory: string,
    input: HelpdeskReorderRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntityMutationReceiptRecord {
    const result = this.sqlite.helpdeskCategoryReorder(
      this.activeFile(rootDirectory),
      input,
      operationId,
      publishedEtag,
    );
    this.generations.refreshDatabaseReceipt(rootDirectory, "app");
    return result;
  }

  public createDepartment(
    rootDirectory: string,
    input: HelpdeskDepartmentCreateRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskDepartmentMutationResultRecord {
    const result = this.sqlite.helpdeskDepartmentCreate(
      this.activeFile(rootDirectory),
      input,
      operationId,
      publishedEtag,
    );
    this.generations.refreshDatabaseReceipt(rootDirectory, "app");
    return result;
  }

  public updateDepartment(
    rootDirectory: string,
    input: HelpdeskDepartmentUpdateRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskDepartmentMutationResultRecord {
    const result = this.sqlite.helpdeskDepartmentUpdate(
      this.activeFile(rootDirectory),
      input,
      operationId,
      publishedEtag,
    );
    this.generations.refreshDatabaseReceipt(rootDirectory, "app");
    return result;
  }

  public deleteDepartment(
    rootDirectory: string,
    input: HelpdeskEntityDeleteRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntityMutationReceiptRecord {
    const result = this.sqlite.helpdeskDepartmentDelete(
      this.activeFile(rootDirectory),
      input,
      operationId,
      publishedEtag,
    );
    this.generations.refreshDatabaseReceipt(rootDirectory, "app");
    return result;
  }

  public reorderDepartments(
    rootDirectory: string,
    input: HelpdeskReorderRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntityMutationReceiptRecord {
    const result = this.sqlite.helpdeskDepartmentReorder(
      this.activeFile(rootDirectory),
      input,
      operationId,
      publishedEtag,
    );
    this.generations.refreshDatabaseReceipt(rootDirectory, "app");
    return result;
  }

  private activeFile(rootDirectory: string): string {
    const active = this.generations.validateActive(rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    return path.join(rootDirectory, "generations", active.generationId, "app.db");
  }
}

/** Repositorio sobre `local.db` para estado de sincronización, alertas gestionadas y correlativos RAP. */
export class LocalMetadataRepository extends ActiveGenerationRepository {
  public constructor(sqlite: NodeSqliteAdapter, generations: GenerationInstaller) {
    super("local", sqlite, generations);
  }

  public synchronizationStates(rootDirectory: string): readonly SynchronizationStateRecord[] {
    return this.sqlite.synchronizationStates(this.activeFile(rootDirectory));
  }

  public synchronizationHistory(
    rootDirectory: string,
    limit: number,
    offset: number,
  ): readonly SynchronizationHistoryRecord[] {
    return this.sqlite.synchronizationHistory(this.activeFile(rootDirectory), limit, offset);
  }

  public alertsList(
    rootDirectory: string,
    today: string,
    targetRut: string | null,
    userScope = "global",
  ): AlertsListResultRecord {
    const active = this.generations.validateActive(rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    const directory = path.join(rootDirectory, "generations", active.generationId);
    const localFile = path.join(directory, "local.db");
    if (this.sqlite.ensureLocalAlertsMigrated(localFile)) {
      this.generations.refreshDatabaseReceipt(rootDirectory, "local");
    }
    return this.sqlite.alertsList(
      path.join(directory, "data.db"),
      localFile,
      today,
      targetRut,
      userScope,
    );
  }

  public alertsManage(
    rootDirectory: string,
    items: readonly AlertMutationItemRecord[],
    targetRut: string | null,
    userScope = "global",
    today?: string,
  ): void {
    const active = this.generations.validateActive(rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    const directory = path.join(rootDirectory, "generations", active.generationId);
    const localFile = path.join(directory, "local.db");
    this.sqlite.ensureLocalAlertsMigrated(localFile);
    this.sqlite.alertsManage(
      path.join(directory, "data.db"),
      localFile,
      items,
      targetRut,
      userScope,
      today,
    );
    this.generations.refreshDatabaseReceipt(rootDirectory, "local");
  }

  public reportSequenceGet(rootDirectory: string, today: string): ReportSequenceRecord {
    return this.sqlite.reportSequenceGet(this.activeFile(rootDirectory), today);
  }

  public reportSequenceConsume(
    rootDirectory: string,
    count: number,
    today: string,
  ): ReportSequenceConsumeResultRecord {
    const result = this.sqlite.reportSequenceConsume(this.activeFile(rootDirectory), count, today);
    this.generations.refreshDatabaseReceipt(rootDirectory, "local");
    return result;
  }

  public reportSequenceSet(
    rootDirectory: string,
    value: number,
    today: string,
  ): ReportSequenceRecord {
    const result = this.sqlite.reportSequenceSet(this.activeFile(rootDirectory), value, today);
    this.generations.refreshDatabaseReceipt(rootDirectory, "local");
    return result;
  }

  private activeFile(rootDirectory: string): string {
    const active = this.generations.validateActive(rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    return path.join(rootDirectory, "generations", active.generationId, "local.db");
  }
}

/** Repositorio administrativo para inspección segura multi-base, lectura de logs y auditorías semanales. */
export class AdministrativeRepository {
  public constructor(
    private readonly sqlite: NodeSqliteAdapter,
    private readonly generations: GenerationInstaller,
  ) {}

  public read(rootDirectory: string, query: AdminReadQueryRecord): AdminReadResultRecord {
    const active = this.generations.validateActive(rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    const directory = path.join(rootDirectory, "generations", active.generationId);
    return this.sqlite.adminRead(
      path.join(directory, "app.db"),
      path.join(directory, "users.db"),
      path.join(directory, "data.db"),
      path.join(directory, "local.db"),
      rootDirectory,
      query,
    );
  }

  public createAudit(
    rootDirectory: string,
    input: AdminAuditCreateRecord,
    user: string | null,
    operationId: string,
    publishedEtag?: string,
  ): AdminAuditMutationResultRecord {
    const result = this.sqlite.auditCreate(
      this.activeAppFile(rootDirectory),
      input,
      user,
      operationId,
      publishedEtag,
    );
    this.generations.refreshDatabaseReceipt(rootDirectory, "app");
    return result;
  }

  public updateAudit(
    rootDirectory: string,
    input: AdminAuditUpdateRecord,
    user: string | null,
    operationId: string,
    publishedEtag?: string,
  ): AdminAuditMutationResultRecord {
    const result = this.sqlite.auditUpdate(
      this.activeAppFile(rootDirectory),
      input,
      user,
      operationId,
      publishedEtag,
    );
    this.generations.refreshDatabaseReceipt(rootDirectory, "app");
    return result;
  }

  public deleteAudit(
    rootDirectory: string,
    input: HelpdeskEntityDeleteRecord,
    operationId: string,
    publishedEtag?: string,
  ): HelpdeskEntityMutationReceiptRecord {
    const result = this.sqlite.auditDelete(
      this.activeAppFile(rootDirectory),
      input,
      operationId,
      publishedEtag,
    );
    this.generations.refreshDatabaseReceipt(rootDirectory, "app");
    return result;
  }

  private activeAppFile(rootDirectory: string): string {
    const active = this.generations.validateActive(rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    return path.join(rootDirectory, "generations", active.generationId, "app.db");
  }
}

/** Fachada principal que agrupa repositorios por base, instalación de generaciones, snapshots e importación Excel. */
export class PersistenceService {
  public readonly data: DataSnapshotRepository;
  public readonly users: UserDirectoryRepository;
  public readonly app: HelpdeskRepository;
  public readonly local: LocalMetadataRepository;
  public readonly admin: AdministrativeRepository;
  private readonly sqlite: NodeSqliteAdapter;
  private readonly generations: GenerationInstaller;
  private readonly snapshots: SnapshotInstaller;

  public constructor(
    limits?: PersistenceLimits,
    options?: { readonly enableReadOnlyPool?: boolean | undefined },
  ) {
    const sqlite = new NodeSqliteAdapter(limits, options);
    this.sqlite = sqlite;
    this.generations = new GenerationInstaller(limits, sqlite);
    this.snapshots = new SnapshotInstaller(this.generations, sqlite, limits);
    this.data = new DataSnapshotRepository(sqlite, this.generations);
    this.users = new UserDirectoryRepository(sqlite, this.generations);
    this.app = new HelpdeskRepository(sqlite, this.generations);
    this.local = new LocalMetadataRepository(sqlite, this.generations);
    this.admin = new AdministrativeRepository(sqlite, this.generations);
  }

  /** Libera conexiones SQLite de solo lectura cacheadas en memoria antes de cerrar el proceso. */
  public close(): void {
    this.sqlite.closeReadOnlyHandles();
  }

  public install(input: InstallGenerationInput): Promise<ActiveGeneration> {
    return this.generations.install(input);
  }

  public recover(rootDirectory: string): ActiveGeneration | null {
    return this.generations.recover(rootDirectory);
  }

  public async installSnapshot(input: InstallSnapshotInput): Promise<ActiveGeneration> {
    return this.snapshots.install(input);
  }

  public async installBootstrap(input: InstallBootstrapInput): Promise<ActiveGeneration> {
    return this.snapshots.installBootstrap(input);
  }

  /**
   * Valida un libro `.xlsx`, clona la generación activa en staging, importa las hojas y promueve una nueva generación.
   *
   * @param input - Rutas de trabajo, archivo Excel autorizado, identificador de generación y operador.
   * @returns Identificador promovido, SHA-256 de `data.db` y estadísticas por hoja.
   */
  public async importExcel(input: DataImportInputRecord): Promise<DataImportResultRecord> {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(input.generationId)) {
      throw new PersistenceError(
        "GENERATION_INVALID",
        "El identificador de generación para la importación no es válido.",
      );
    }
    const active = this.generations.validateActive(input.rootDirectory);
    if (!active) {
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    }
    const workbook = readExcelWorkbookFile(input.excelPath);
    const validationErrors = validateExcelWorkbook(workbook);
    if (validationErrors.length > 0) {
      throw new PersistenceError(
        "IMPORT_INVALID",
        `Estructura Excel no válida:\n${validationErrors.join("\n")}`,
      );
    }

    const stagingDirectory = path.join(input.rootDirectory, ".import-staging", input.generationId);
    await fs.promises.mkdir(stagingDirectory, { recursive: true });
    try {
      const activeDirectory = path.join(input.rootDirectory, "generations", active.generationId);
      // Solo clona `data` y `app` porque la importación Excel no modifica `users` ni `local`.
      const sources: Record<DatabaseName, string> = {
        data: path.join(stagingDirectory, "data.db"),
        users: path.join(activeDirectory, "users.db"),
        app: path.join(stagingDirectory, "app.db"),
        local: path.join(activeDirectory, "local.db"),
      };
      await this.sqlite.copyConsistent(path.join(activeDirectory, "data.db"), sources.data);
      await this.sqlite.copyConsistent(path.join(activeDirectory, "app.db"), sources.app);

      const stats = importExcelIntoStagingDatabases(
        sources.data,
        sources.app,
        workbook,
        input.userEmail,
        path.basename(input.excelPath),
      );
      const installed = await this.generations.install({
        rootDirectory: input.rootDirectory,
        generationId: input.generationId,
        sources,
      });

      return Object.freeze({
        generationId: installed.generationId,
        sha256: installed.databases.data.sha256,
        stats,
      });
    } finally {
      this.sqlite.closeReadOnlyHandles(stagingDirectory);
      await fs.promises.rm(stagingDirectory, { recursive: true, force: true });
    }
  }

  public active(rootDirectory: string): ActiveGeneration | null {
    return this.generations.validateActive(rootDirectory);
  }
}
