import { generateExcelWorkbookFile, generateStructuredPdfFile } from "../document-generators.js";
import { PersistenceService } from "../repositories.js";
import { PersistenceError } from "../types.js";
import type { PersistenceRequest } from "./types.js";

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
      return service.local.alertsList(
        request.rootDirectory,
        request.today,
        request.targetRut,
        request.userScope,
      );
    case "alerts-manage":
      return service.local.alertsManage(
        request.rootDirectory,
        request.items,
        request.targetRut,
        request.userScope,
        request.today,
      );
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
