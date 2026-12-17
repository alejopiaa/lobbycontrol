import {
  adminAuditCreateInputSchema,
  adminAuditDeleteInputSchema,
  adminAuditMutationResultSchema,
  adminAuditUpdateInputSchema,
  adminUserCreateInputSchema,
  adminUserDeleteInputSchema,
  adminUserMutationResultSchema,
  adminUserSchema,
  adminUserUpdateInputSchema,
  adminReadInputSchema,
  alertsManageInputSchema,
  artifactReferenceSchema,
  calendarEventsInputSchema,
  dashboardAnalyticsInputSchema,
  dataImportInputSchema,
  dataImportResultSchema,
  databaseBackupInputSchema,
  donativoListInputSchema,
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
  helpdeskReorderInputSchema,
  fileGrantReferenceSchema,
  mutationOperationReceiptSchema,
  operationReceiptSchema,
  sujetoPasivoIncorporacionListInputSchema,
  sujetoPasivoListInputSchema,
  sujetoPasivoSearchInputSchema,
  sujetoPasivoSearchResultSchema,
  pdfGenerateInputSchema,
  releaseFileGrantOutputSchema,
  publisherCredentialImportInputSchema,
  publisherCredentialImportOutputSchema,
  publicadaListInputSchema,
  reportSequenceConsumeInputSchema,
  reportSequenceConsumeResultSchema,
  reportSequenceSchema,
  reportSequenceSetInputSchema,
  reportSequenceSetResultSchema,
  representationSwitchSchema,
  solicitudListInputSchema,
  solicitudTabCountsInputSchema,
  selectDirectoryInputSchema,
  selectDirectoryOutputSchema,
  selectOpenFileInputSchema,
  selectOpenFileOutputSchema,
  selectSaveTargetInputSchema,
  selectSaveTargetOutputSchema,
  telemetryLogInputSchema,
  synchronizationHistoryInputSchema,
  viajeListInputSchema,
  type OperationId,
} from "@lobbycontrol/contracts";
import {
  BrowserWindow,
  dialog,
  shell,
  webContents,
  type OpenDialogOptions,
  type SaveDialogOptions,
} from "electron";
import { IdentityError } from "@lobbycontrol/identity";
import { MAX_PUBLISHER_CREDENTIAL_BYTES, PublicationError } from "@lobbycontrol/publication";
import fs from "node:fs";
import path from "node:path";
import { ArtifactGrantRegistry, FileGrantRegistry } from "./capability-registry.js";
import { PublicOperationError, type OperationHandler } from "./dispatch-core.js";
import { getServiceRuntime } from "../services.js";

const saveTargetConfiguration = {
  "database-backup": { extension: ".db", filterName: "Base de datos SQLite" },
  "email-draft": { extension: ".eml", filterName: "Borrador de correo" },
  "excel-report": { extension: ".xlsx", filterName: "Libro Excel" },
  "pdf-report": { extension: ".pdf", filterName: "Documento PDF" },
} as const;

const severityMethod = {
  debug: console.debug,
  error: console.error,
  info: console.info,
  warning: console.warn,
} as const;

const MAX_LOG_FILE_BYTES = 5 * 1024 * 1024;
const MAX_QUEUED_LOGS = 200;
const TELEMETRY_WINDOW_MS = 10_000;
const TELEMETRY_MAX_EVENTS_PER_WINDOW = 30;
const ensuredLogDirectories = new Set<string>();
const telemetryRateByOwner = new Map<
  number,
  { windowStart: number; count: number; throttledReported: boolean }
>();
let logWriteQueue: Promise<void> = Promise.resolve();
let pendingLogWrites = 0;

/** Registro compartido de permisos efímeros sobre rutas de carpetas/archivos autorizadas por diálogo nativo. */
export const fileGrantRegistry = new FileGrantRegistry();
/** Registro compartido de tokens opacos para revelar artefactos recién generados sin exponer rutas al renderer. */
export const artifactGrantRegistry = new ArtifactGrantRegistry();

async function writeLogLineAsync(logDirectory: string, line: string): Promise<void> {
  try {
    if (!ensuredLogDirectories.has(logDirectory)) {
      await fs.promises.mkdir(logDirectory, { recursive: true });
      ensuredLogDirectories.add(logDirectory);
    }
    const logPath = path.join(logDirectory, "app.log");
    const stat = await fs.promises.stat(logPath).catch(() => null);
    if (stat && stat.size >= MAX_LOG_FILE_BYTES) {
      await fs.promises.rename(logPath, `${logPath}.1`).catch(() => undefined);
    }
    await fs.promises.appendFile(logPath, line, "utf8");
  } catch {
    // El registro persistente es opcional cuando el runtime aún no está inicializado.
  }
}

function appendPersistentLog(
  severity: keyof typeof severityMethod,
  code: string,
  message: string,
  details?: Readonly<Record<string, unknown>>,
  source = "main",
): void {
  const cleanMessage = message.replace(/\r?\n+/g, " ").trim();
  severityMethod[severity](`[${source}] ${code}: ${cleanMessage}`);
  if (pendingLogWrites >= MAX_QUEUED_LOGS) return;
  let logDirectory: string;
  try {
    logDirectory = path.join(getServiceRuntime().persistenceRoot, "logs");
  } catch {
    return;
  }
  const detailText = details ? ` | Detalle: ${JSON.stringify(details)}` : "";
  const line = `[${new Date().toISOString()}] [${code}] ${cleanMessage}${detailText}\n`;
  pendingLogWrites += 1;
  logWriteQueue = logWriteQueue
    .then(() => writeLogLineAsync(logDirectory, line))
    .catch(() => undefined)
    .finally(() => {
      pendingLogWrites = Math.max(0, pendingLogWrites - 1);
    });
}

function asPublicIdentityError(error: unknown): never {
  if (error instanceof IdentityError) {
    throw new PublicOperationError(error.code, error.message, error.retryable);
  }
  throw error;
}

function asPublicPublicationError(error: unknown): never {
  if (error instanceof PublicationError || error instanceof IdentityError) {
    throw new PublicOperationError(error.code, error.message, error.retryable);
  }
  throw error;
}

const APP_SYNC_TTL_MS = 30_000;
let lastAppSyncAt: number | null = null;
let appSyncEpoch = 0;
let inFlightAppSync: Promise<void> | null = null;
let inFlightAppSyncController: AbortController | null = null;

function invalidateAppSyncState(): void {
  appSyncEpoch += 1;
  lastAppSyncAt = null;
  inFlightAppSyncController?.abort();
  inFlightAppSyncController = null;
  inFlightAppSync = null;
}

function awaitWithSignal<T>(task: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(
      new PublicationError("PUBLICATION_CANCELLED", "La sincronización fue cancelada."),
    );
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () =>
      reject(new PublicationError("PUBLICATION_CANCELLED", "La sincronización fue cancelada."));
    signal.addEventListener("abort", onAbort, { once: true });
    task.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
}

/**
 * Reconcilia mutaciones remotas de `app.db` desde SharePoint respetando un TTL de caché
 * y deduplicando descargas concurrentes mediante `inFlightAppSync`.
 *
 * @param signal - Señal de cancelación de la operación invocadora.
 * @param force - Si es `true`, ignora el TTL vigente y propaga errores de sincronización al llamador.
 */
async function syncAppFromSharePoint(signal: AbortSignal, force = false): Promise<void> {
  if (!force && lastAppSyncAt !== null && Date.now() - lastAppSyncAt < APP_SYNC_TTL_MS) {
    return;
  }
  if (!inFlightAppSync) {
    const runtime = getServiceRuntime();
    const syncEpoch = appSyncEpoch;
    const controller = new AbortController();
    inFlightAppSyncController = controller;
    inFlightAppSync = (async () => {
      const mutations = await runtime.publication.listMutations(controller.signal);
      if (syncEpoch !== appSyncEpoch) return;
      if (mutations.length > 0) {
        await runtime.persistence.request({
          operation: "app-reconcile",
          rootDirectory: runtime.persistenceRoot,
          mutations: mutations.map((item) => ({
            operationId: item.operationId,
            collection: item.collection,
            entityId: item.entityId,
            payloadJson: item.payloadJson,
            etag: item.etag,
            committedAt: item.committedAt,
          })),
        });
      }
      if (syncEpoch === appSyncEpoch) {
        lastAppSyncAt = Date.now();
      }
    })().finally(() => {
      if (inFlightAppSyncController === controller) {
        inFlightAppSyncController = null;
        inFlightAppSync = null;
      }
    });
  }
  try {
    await awaitWithSignal(inFlightAppSync, signal);
  } catch (error) {
    if (force) throw error;
  }
}

/**
 * Publica una mutación sobre `app.db` con control optimista por `ETag` y sincroniza el ETag local tras confirmar.
 *
 * @param collection - Nombre de la colección o tabla lógica modificada.
 * @param entityId - Identificador único de la entidad dentro de la colección.
 * @param operationId - Identificador idempotente de la operación en curso.
 * @param payload - Carga serializada de la mutación a publicar.
 * @param expectedEtag - Versión ETag esperada para prevenir sobreescrituras concurrentes.
 * @param signal - Señal de cancelación de la operación.
 * @param markCommitted - Callback que marca la operación IPC como no cancelable antes de escribir en remoto.
 * @param syncLocalEtag - Si es `true`, persiste inmediatamente el nuevo ETag confirmado en la base local.
 * @returns Nuevo `ETag` confirmado por el backend remoto.
 */
async function syncPublishedAppMutation(
  collection: string,
  entityId: string,
  operationId: string,
  payload: unknown,
  expectedEtag: string,
  signal: AbortSignal,
  markCommitted: () => void,
  syncLocalEtag = true,
): Promise<string> {
  const runtime = getServiceRuntime();
  let receipt;
  try {
    receipt = await runtime.publication.mutate(
      { operationId, collection, entityId, expectedEtag, payload },
      signal,
      markCommitted,
    );
  } catch (error) {
    // Ante conflicto optimista invalida el TTL y fuerza reconciliación para que la siguiente lectura refleje el estado remoto.
    if (error instanceof PublicationError && error.code === "PUBLICATION_CONFLICT") {
      lastAppSyncAt = null;
      await syncAppFromSharePoint(signal, true).catch(() => undefined);
    }
    throw error;
  }
  if (syncLocalEtag) {
    await runtime.persistence.request({
      operation: "app-etag-sync",
      rootDirectory: runtime.persistenceRoot,
      collection,
      entityId,
      etag: receipt.etag,
      operationId,
    });
  }
  lastAppSyncAt = Date.now();
  return receipt.etag;
}

const authLogin: OperationHandler = async (context) => {
  try {
    const session = await getServiceRuntime().identity.session.login(context.signal);
    invalidateAppSyncState();
    context.markCommitted();
    return session;
  } catch (error) {
    return asPublicIdentityError(error);
  }
};

const adminRead: OperationHandler = async (context, payload) => {
  const input = adminReadInputSchema.parse(payload);
  const { forceSync, skipRemoteSync, ...query } = input;
  const { runtime } = requireAdminSession("consultar la administración");
  try {
    if (forceSync || !skipRemoteSync) {
      await syncAppFromSharePoint(context.signal, Boolean(forceSync));
    }
    return await runtime.persistence.request({
      operation: "admin-read",
      rootDirectory: runtime.persistenceRoot,
      query,
    });
  } catch (error) {
    if (error instanceof PublicationError || error instanceof IdentityError) {
      return asPublicPublicationError(error);
    }
    throw new PublicOperationError(
      "ADMIN_READ_UNAVAILABLE",
      "No fue posible cargar la información administrativa.",
      true,
    );
  }
};

const auditCreate: OperationHandler = async (context, payload) => {
  const input = adminAuditCreateInputSchema.parse(payload);
  const { runtime, session } = requireAdminSession("registrar auditorías administrativas");
  const operatorName = session.displayName || session.email;
  let created: { etag: string; audit: { id: string; [key: string]: unknown } } | null = null;
  let remoteCommitted = false;
  try {
    await syncAppFromSharePoint(context.signal);
    const raw = (await runtime.persistence.request({
      operation: "audit-create",
      rootDirectory: runtime.persistenceRoot,
      input,
      user: operatorName,
      operationId: context.requestId,
      publishedEtag: undefined,
    })) as { etag: string; audit: { id: string; [key: string]: unknown } };
    created = raw;
    const etag = await syncPublishedAppMutation(
      "audit_weekly",
      raw.audit.id,
      context.requestId,
      { ...input, id: raw.audit.id, user: operatorName },
      "*",
      context.signal,
      () => {
        remoteCommitted = true;
        context.markCommitted();
      },
    );
    return adminAuditMutationResultSchema.parse({
      operationId: context.requestId,
      committed: true,
      etag,
      audit: { ...raw.audit, etag },
    });
  } catch (error) {
    // Revierte la inserción local si la publicación remota falló antes de confirmar compromiso.
    if (created && !remoteCommitted) {
      await runtime.persistence
        .request({
          operation: "audit-delete",
          rootDirectory: runtime.persistenceRoot,
          input: { id: created.audit.id, expectedEtag: created.etag },
          operationId: `${context.requestId}-rollback`,
          publishedEtag: undefined,
        })
        .catch(() => undefined);
    }
    return asPublicAppMutationError(
      error,
      "AUDIT_CREATE_FAILED",
      "No fue posible registrar el control de auditoría semanal.",
    );
  }
};

const auditUpdate: OperationHandler = async (context, payload) => {
  const input = adminAuditUpdateInputSchema.parse(payload);
  const { runtime, session } = requireAdminSession("actualizar auditorías administrativas");
  const operatorName = session.displayName || session.email;
  try {
    // Publicar primero en SharePoint evita corromper el ETag local si el remoto rechaza con conflicto.
    const etag = await syncPublishedAppMutation(
      "audit_weekly",
      input.id,
      context.requestId,
      { ...input, user: operatorName },
      input.expectedEtag,
      context.signal,
      () => context.markCommitted(),
      false,
    );
    const raw = (await runtime.persistence.request({
      operation: "audit-update",
      rootDirectory: runtime.persistenceRoot,
      input,
      user: operatorName,
      operationId: context.requestId,
      publishedEtag: etag,
    })) as { etag: string; audit: { [key: string]: unknown } };
    return adminAuditMutationResultSchema.parse({
      operationId: context.requestId,
      committed: true,
      etag,
      audit: { ...raw.audit, etag },
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("PUBLICATION_CONFLICT:")) {
      lastAppSyncAt = null;
      await syncAppFromSharePoint(context.signal, true).catch(() => undefined);
    }
    return asPublicAppMutationError(
      error,
      "AUDIT_UPDATE_FAILED",
      "No fue posible actualizar el control de auditoría semanal.",
    );
  }
};

const auditDelete: OperationHandler = async (context, payload) => {
  const input = adminAuditDeleteInputSchema.parse(payload);
  const { runtime } = requireAdminSession("eliminar auditorías administrativas");
  try {
    const etag = await syncPublishedAppMutation(
      "audit_weekly",
      input.id,
      context.requestId,
      { id: input.id, deleted: true },
      input.expectedEtag,
      context.signal,
      () => context.markCommitted(),
      false,
    );
    await runtime.persistence.request({
      operation: "audit-delete",
      rootDirectory: runtime.persistenceRoot,
      input,
      operationId: context.requestId,
      publishedEtag: etag,
    });
    return mutationOperationReceiptSchema.parse({
      operationId: context.requestId,
      committed: true,
      etag,
    });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("PUBLICATION_CONFLICT:")) {
      lastAppSyncAt = null;
      await syncAppFromSharePoint(context.signal, true).catch(() => undefined);
    }
    return asPublicAppMutationError(
      error,
      "AUDIT_DELETE_FAILED",
      "No fue posible eliminar el control de auditoría semanal.",
    );
  }
};

const authLogout: OperationHandler = async (context) => {
  try {
    await getServiceRuntime().identity.session.logout();
    invalidateAppSyncState();
    fileGrantRegistry.clearAll();
    artifactGrantRegistry.clearAll();
    context.markCommitted();
    return operationReceiptSchema.parse({ operationId: context.requestId, committed: true });
  } catch (error) {
    return asPublicIdentityError(error);
  }
};

const authSessionGet: OperationHandler = () => getServiceRuntime().identity.session.getSession();

const authSessionExtend: OperationHandler = async (context) => {
  try {
    const result = await getServiceRuntime().identity.session.refresh(context.signal);
    context.markCommitted();
    return result;
  } catch (error) {
    return asPublicIdentityError(error);
  }
};

const authDirectoryStatus: OperationHandler = () => getServiceRuntime().identity.directoryStatus();

const authRepresentationsList: OperationHandler = async () => {
  try {
    return await getServiceRuntime().identity.session.listRepresentations();
  } catch (error) {
    return asPublicIdentityError(error);
  }
};

const authRepresentationSwitch: OperationHandler = async (context, payload) => {
  const input = representationSwitchSchema.parse(payload);
  try {
    const session = await getServiceRuntime().identity.session.switchRepresentation(
      input.targetRut === null || input.targetName === null
        ? null
        : { rut: input.targetRut, name: input.targetName },
    );
    context.markCommitted();
    return session;
  } catch (error) {
    return asPublicIdentityError(error);
  }
};

function localDate(now = new Date()): string {
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}

const dashboardSummary: OperationHandler = async () => {
  const runtime = getServiceRuntime();
  const session = runtime.identity.session.getSession();
  if (!session) {
    throw new PublicOperationError("AUTH_SESSION_EXPIRED", "Debes volver a iniciar sesión.", true);
  }
  try {
    return await runtime.persistence.request({
      operation: "dashboard-summary",
      rootDirectory: runtime.persistenceRoot,
      today: localDate(),
      targetRut: session.representation?.rut ?? null,
    });
  } catch {
    throw new PublicOperationError(
      "DASHBOARD_UNAVAILABLE",
      "No fue posible cargar el resumen del escritorio.",
      true,
    );
  }
};

const dashboardAnalytics: OperationHandler = async (_context, payload) => {
  const input = dashboardAnalyticsInputSchema.parse(payload);
  const runtime = getServiceRuntime();
  const session = runtime.identity.session.getSession();
  if (!session) {
    throw new PublicOperationError("AUTH_SESSION_EXPIRED", "Debes volver a iniciar sesión.", true);
  }
  try {
    return await runtime.persistence.request({
      operation: "dashboard-analytics",
      rootDirectory: runtime.persistenceRoot,
      today: localDate(),
      query: input,
      targetRut: session.representation?.rut ?? null,
    });
  } catch {
    throw new PublicOperationError(
      "DASHBOARD_ANALYTICS_UNAVAILABLE",
      "No fue posible calcular la analítica del escritorio.",
      true,
    );
  }
};

const dashboardCatalog: OperationHandler = async () => {
  const runtime = getServiceRuntime();
  const session = runtime.identity.session.getSession();
  if (!session) {
    throw new PublicOperationError("AUTH_SESSION_EXPIRED", "Debes volver a iniciar sesión.", true);
  }
  try {
    return await runtime.persistence.request({
      operation: "dashboard-catalog",
      rootDirectory: runtime.persistenceRoot,
      targetRut: session.representation?.rut ?? null,
    });
  } catch {
    throw new PublicOperationError(
      "DASHBOARD_CATALOG_UNAVAILABLE",
      "No fue posible cargar el catálogo de filtros.",
      true,
    );
  }
};

const donativosList: OperationHandler = async (_context, payload) => {
  const input = donativoListInputSchema.parse(payload);
  const runtime = getServiceRuntime();
  const session = runtime.identity.session.getSession();
  if (!session)
    throw new PublicOperationError("AUTH_SESSION_EXPIRED", "Debes volver a iniciar sesión.", true);
  try {
    return await runtime.persistence.request({
      operation: "donativos-list",
      rootDirectory: runtime.persistenceRoot,
      query: input,
      targetRut: session.representation?.rut ?? null,
    });
  } catch {
    throw new PublicOperationError(
      "DONATIONS_UNAVAILABLE",
      "No fue posible cargar los donativos.",
      true,
    );
  }
};

function requireSession() {
  const runtime = getServiceRuntime();
  const session = runtime.identity.session.getSession();
  if (!session) {
    throw new PublicOperationError("AUTH_SESSION_EXPIRED", "Debes volver a iniciar sesión.", true);
  }
  return { runtime, session };
}

function requireAdminSession(scope: string) {
  const { runtime, session } = requireSession();
  if (session.role !== "Administrador") {
    throw new PublicOperationError(
      "AUTH_FORBIDDEN",
      `Se requiere rol de Administrador para ${scope}.`,
      false,
    );
  }
  return { runtime, session };
}

function asPublicAppMutationError(
  error: unknown,
  fallbackCode: string,
  fallbackMessage: string,
): never {
  if (error instanceof PublicOperationError) throw error;
  if (error instanceof PublicationError || error instanceof IdentityError) {
    throw new PublicOperationError(error.code, error.message, error.retryable);
  }
  if (error instanceof Error) {
    const match = /^([A-Z][A-Z0-9_]{2,63}):\s*(.+)$/.exec(error.message);
    if (match) {
      const code = match[1] ?? fallbackCode;
      const message = match[2] ?? fallbackMessage;
      if (
        code === "PUBLICATION_CONFLICT" ||
        code === "ENTITY_NOT_FOUND" ||
        code === "DUPLICATE_ENTITY" ||
        code === "REQUEST_INVALID" ||
        code === "USER_INVALID" ||
        code === "USER_NOT_FOUND" ||
        code === "USERS_POLICY_INVALID" ||
        code === "PUBLISHER_FORBIDDEN"
      ) {
        throw new PublicOperationError(code, message, false);
      }
    }
  }
  throw new PublicOperationError(fallbackCode, fallbackMessage, true);
}

function adminUserMutation(type: "create" | "update" | "delete"): OperationHandler {
  return async (context, payload) => {
    const input = (
      type === "create"
        ? adminUserCreateInputSchema
        : type === "update"
          ? adminUserUpdateInputSchema
          : adminUserDeleteInputSchema
    ).parse(payload);
    const { runtime, session } = requireAdminSession("administrar usuarios del directorio");
    if (!session.canPublish) {
      throw new PublicOperationError(
        "PUBLISHER_FORBIDDEN",
        "La gestión de usuarios requiere la cuenta publicadora autorizada.",
        false,
      );
    }
    const filePath = path.join(
      runtime.persistenceRoot,
      "staging",
      "users",
      `${context.requestId}.db`,
    );
    try {
      const current = await runtime.publication.synchronize("users", context.signal);
      const staged = (await runtime.persistence.request({
        operation: "admin-user-stage",
        rootDirectory: runtime.persistenceRoot,
        operationId: context.requestId,
        input: { ...input, type, currentEmail: session.email },
      })) as { fileName: string; user: unknown; requiresLogin: boolean };
      if (staged.fileName !== `${context.requestId}.db`) {
        throw new Error("USER_STAGE_INVALID: El archivo preparado no es válido.");
      }
      const user = staged.user === null ? null : adminUserSchema.parse(staged.user);
      const published = await runtime.publication.publishSnapshot(
        "users",
        filePath,
        context.requestId,
        context.signal,
        () => context.markCommitted(),
        current.etag,
      );
      if (staged.requiresLogin) {
        await runtime.identity.session.logout();
        invalidateAppSyncState();
        fileGrantRegistry.clearAll();
        artifactGrantRegistry.clearAll();
      }
      if (type === "delete") {
        return mutationOperationReceiptSchema.parse({
          operationId: context.requestId,
          committed: true,
          etag: published.etag,
        });
      }
      if (!user) throw new Error("USER_STAGE_INVALID: No se obtuvo el usuario guardado.");
      return adminUserMutationResultSchema.parse({
        operationId: context.requestId,
        committed: true,
        requiresLogin: staged.requiresLogin,
        user,
      });
    } catch (error) {
      return asPublicAppMutationError(
        error,
        `USER_${type.toUpperCase()}_FAILED`,
        type === "delete"
          ? "No fue posible eliminar el usuario."
          : type === "update"
            ? "No fue posible actualizar el usuario."
            : "No fue posible crear el usuario.",
      );
    } finally {
      await fs.promises.rm(filePath, { force: true }).catch(() => undefined);
    }
  };
}

const helpdeskRead: OperationHandler = async (context, payload) => {
  const input = helpdeskReadInputSchema.parse(payload);
  const { forceSync, ...query } = input;
  const { runtime } = requireAdminSession("consultar la mesa de ayuda");
  try {
    await syncAppFromSharePoint(context.signal, Boolean(forceSync));
    return await runtime.persistence.request({
      operation: "helpdesk-read",
      rootDirectory: runtime.persistenceRoot,
      query,
    });
  } catch (error) {
    if (error instanceof PublicationError || error instanceof IdentityError) {
      return asPublicPublicationError(error);
    }
    throw new PublicOperationError(
      "HELPDESK_UNAVAILABLE",
      "No fue posible cargar la mesa de ayuda.",
      true,
    );
  }
};

const helpdeskEntryCreate: OperationHandler = async (context, payload) => {
  const input = helpdeskEntryCreateInputSchema.parse(payload);
  const { runtime, session } = requireAdminSession("registrar atenciones en la mesa de ayuda");
  let created: {
    etag: string;
    ticket: { id: string; code: string; [key: string]: unknown };
  } | null = null;
  let remoteCommitted = false;
  try {
    const raw = (await runtime.persistence.request({
      operation: "helpdesk-entry-create",
      rootDirectory: runtime.persistenceRoot,
      input,
      createdBy: session.displayName || session.email,
      operationId: context.requestId,
      publishedEtag: undefined,
    })) as { etag: string; ticket: { id: string; code: string; [key: string]: unknown } };
    created = raw;
    const etag = await syncPublishedAppMutation(
      "helpdesk_entries",
      raw.ticket.id,
      context.requestId,
      { ...input, id: raw.ticket.id, code: raw.ticket.code },
      "*",
      context.signal,
      () => {
        remoteCommitted = true;
        context.markCommitted();
      },
    );
    return helpdeskEntryMutationResultSchema.parse({
      operationId: context.requestId,
      committed: true,
      etag,
      ticket: { ...raw.ticket, etag },
    });
  } catch (error) {
    if (created && !remoteCommitted) {
      await runtime.persistence
        .request({
          operation: "helpdesk-entry-delete",
          rootDirectory: runtime.persistenceRoot,
          input: { id: created.ticket.id, expectedEtag: created.etag },
          operationId: `${context.requestId}-rollback`,
          publishedEtag: undefined,
        })
        .catch(() => undefined);
    }
    return asPublicAppMutationError(
      error,
      "HELPDESK_ENTRY_CREATE_FAILED",
      "No fue posible registrar la atención de mesa de ayuda.",
    );
  }
};

const helpdeskEntryUpdate: OperationHandler = async (context, payload) => {
  const input = helpdeskEntryUpdateInputSchema.parse(payload);
  const { runtime } = requireAdminSession("actualizar atenciones en la mesa de ayuda");
  try {
    const etag = await syncPublishedAppMutation(
      "helpdesk_entries",
      input.id,
      context.requestId,
      input,
      input.expectedEtag,
      context.signal,
      () => context.markCommitted(),
      false,
    );
    const raw = (await runtime.persistence.request({
      operation: "helpdesk-entry-update",
      rootDirectory: runtime.persistenceRoot,
      input,
      operationId: context.requestId,
      publishedEtag: etag,
    })) as { etag: string; ticket: { [key: string]: unknown } };
    return helpdeskEntryMutationResultSchema.parse({
      operationId: context.requestId,
      committed: true,
      etag,
      ticket: { ...raw.ticket, etag },
    });
  } catch (error) {
    return asPublicAppMutationError(
      error,
      "HELPDESK_ENTRY_UPDATE_FAILED",
      "No fue posible actualizar la atención de mesa de ayuda.",
    );
  }
};

const helpdeskEntryDelete: OperationHandler = async (context, payload) => {
  const input = helpdeskEntityDeleteInputSchema.parse(payload);
  const { runtime } = requireAdminSession("eliminar atenciones en la mesa de ayuda");
  try {
    const etag = await syncPublishedAppMutation(
      "helpdesk_entries",
      input.id,
      context.requestId,
      { id: input.id, deleted: true },
      input.expectedEtag,
      context.signal,
      () => context.markCommitted(),
      false,
    );
    await runtime.persistence.request({
      operation: "helpdesk-entry-delete",
      rootDirectory: runtime.persistenceRoot,
      input,
      operationId: context.requestId,
      publishedEtag: etag,
    });
    return mutationOperationReceiptSchema.parse({
      operationId: context.requestId,
      committed: true,
      etag,
    });
  } catch (error) {
    return asPublicAppMutationError(
      error,
      "HELPDESK_ENTRY_DELETE_FAILED",
      "No fue posible eliminar la atención de mesa de ayuda.",
    );
  }
};

const helpdeskContactCreate: OperationHandler = async (context, payload) => {
  const input = helpdeskContactCreateInputSchema.parse(payload);
  const { runtime } = requireAdminSession("crear contactos en la mesa de ayuda");
  let created: { etag: string; contact: { id: string; [key: string]: unknown } } | null = null;
  let remoteCommitted = false;
  try {
    const raw = (await runtime.persistence.request({
      operation: "helpdesk-contact-create",
      rootDirectory: runtime.persistenceRoot,
      input,
      operationId: context.requestId,
      publishedEtag: undefined,
    })) as { etag: string; contact: { id: string; [key: string]: unknown } };
    created = raw;
    const etag = await syncPublishedAppMutation(
      "helpdesk_contacts",
      raw.contact.id,
      context.requestId,
      { ...input, id: raw.contact.id },
      "*",
      context.signal,
      () => {
        remoteCommitted = true;
        context.markCommitted();
      },
    );
    return helpdeskContactMutationResultSchema.parse({
      operationId: context.requestId,
      committed: true,
      etag,
      contact: { ...raw.contact, etag },
    });
  } catch (error) {
    if (created && !remoteCommitted) {
      await runtime.persistence
        .request({
          operation: "helpdesk-contact-delete",
          rootDirectory: runtime.persistenceRoot,
          input: { id: created.contact.id, expectedEtag: created.etag },
          operationId: `${context.requestId}-rollback`,
          publishedEtag: undefined,
        })
        .catch(() => undefined);
    }
    return asPublicAppMutationError(
      error,
      "HELPDESK_CONTACT_CREATE_FAILED",
      "No fue posible crear el contacto de asistencia.",
    );
  }
};

const helpdeskContactUpdate: OperationHandler = async (context, payload) => {
  const input = helpdeskContactUpdateInputSchema.parse(payload);
  const { runtime } = requireAdminSession("actualizar contactos en la mesa de ayuda");
  try {
    const etag = await syncPublishedAppMutation(
      "helpdesk_contacts",
      input.id,
      context.requestId,
      input,
      input.expectedEtag,
      context.signal,
      () => context.markCommitted(),
      false,
    );
    const raw = (await runtime.persistence.request({
      operation: "helpdesk-contact-update",
      rootDirectory: runtime.persistenceRoot,
      input,
      operationId: context.requestId,
      publishedEtag: etag,
    })) as { etag: string; contact: { [key: string]: unknown } };
    return helpdeskContactMutationResultSchema.parse({
      operationId: context.requestId,
      committed: true,
      etag,
      contact: { ...raw.contact, etag },
    });
  } catch (error) {
    return asPublicAppMutationError(
      error,
      "HELPDESK_CONTACT_UPDATE_FAILED",
      "No fue posible actualizar el contacto de asistencia.",
    );
  }
};

const helpdeskContactDelete: OperationHandler = async (context, payload) => {
  const input = helpdeskEntityDeleteInputSchema.parse(payload);
  const { runtime } = requireAdminSession("eliminar contactos en la mesa de ayuda");
  try {
    const etag = await syncPublishedAppMutation(
      "helpdesk_contacts",
      input.id,
      context.requestId,
      { id: input.id, deleted: true },
      input.expectedEtag,
      context.signal,
      () => context.markCommitted(),
      false,
    );
    await runtime.persistence.request({
      operation: "helpdesk-contact-delete",
      rootDirectory: runtime.persistenceRoot,
      input,
      operationId: context.requestId,
      publishedEtag: etag,
    });
    return mutationOperationReceiptSchema.parse({
      operationId: context.requestId,
      committed: true,
      etag,
    });
  } catch (error) {
    return asPublicAppMutationError(
      error,
      "HELPDESK_CONTACT_DELETE_FAILED",
      "No fue posible eliminar el contacto de asistencia.",
    );
  }
};

const helpdeskContactMerge: OperationHandler = async (context, payload) => {
  const input = helpdeskContactMergeInputSchema.parse(payload);
  const { runtime } = requireAdminSession("fusionar contactos en la mesa de ayuda");
  const { targetContact, ...persistenceInput } = input;
  try {
    const remotePayload = targetContact
      ? {
          ...persistenceInput,
          targetContact,
          name: targetContact.name,
          department: targetContact.department,
          email: targetContact.email,
          phone: targetContact.phone,
          notes: targetContact.notes,
        }
      : persistenceInput;
    const etag = await syncPublishedAppMutation(
      "helpdesk_contacts",
      persistenceInput.targetId,
      context.requestId,
      remotePayload,
      persistenceInput.expectedEtag,
      context.signal,
      () => context.markCommitted(),
      false,
    );
    const raw = (await runtime.persistence.request({
      operation: "helpdesk-contact-merge",
      rootDirectory: runtime.persistenceRoot,
      input: persistenceInput,
      operationId: context.requestId,
      publishedEtag: etag,
    })) as Record<string, unknown>;
    return helpdeskContactMergeResultSchema.parse({
      operationId: context.requestId,
      committed: true,
      ...raw,
      etag,
    });
  } catch (error) {
    return asPublicAppMutationError(
      error,
      "HELPDESK_CONTACT_MERGE_FAILED",
      "No fue posible fusionar los contactos seleccionados.",
    );
  }
};

const helpdeskCategoryCreate: OperationHandler = async (context, payload) => {
  const input = helpdeskCategoryCreateInputSchema.parse(payload);
  const { runtime } = requireAdminSession("crear categorías en la mesa de ayuda");
  let created: { etag: string; category: { id: string; [key: string]: unknown } } | null = null;
  let remoteCommitted = false;
  try {
    const raw = (await runtime.persistence.request({
      operation: "helpdesk-category-create",
      rootDirectory: runtime.persistenceRoot,
      input,
      operationId: context.requestId,
      publishedEtag: undefined,
    })) as { etag: string; category: { id: string; [key: string]: unknown } };
    created = raw;
    const etag = await syncPublishedAppMutation(
      "helpdesk_categories",
      raw.category.id,
      context.requestId,
      { ...input, id: raw.category.id },
      "*",
      context.signal,
      () => {
        remoteCommitted = true;
        context.markCommitted();
      },
    );
    return helpdeskCategoryMutationResultSchema.parse({
      operationId: context.requestId,
      committed: true,
      etag,
      category: { ...raw.category, etag },
    });
  } catch (error) {
    if (created && !remoteCommitted) {
      await runtime.persistence
        .request({
          operation: "helpdesk-category-delete",
          rootDirectory: runtime.persistenceRoot,
          input: { id: created.category.id, expectedEtag: created.etag },
          operationId: `${context.requestId}-rollback`,
          publishedEtag: undefined,
        })
        .catch(() => undefined);
    }
    return asPublicAppMutationError(
      error,
      "HELPDESK_CATEGORY_CREATE_FAILED",
      "No fue posible crear la categoría de asistencia.",
    );
  }
};

const helpdeskCategoryUpdate: OperationHandler = async (context, payload) => {
  const input = helpdeskCategoryUpdateInputSchema.parse(payload);
  const { runtime } = requireAdminSession("actualizar categorías en la mesa de ayuda");
  try {
    const etag = await syncPublishedAppMutation(
      "helpdesk_categories",
      input.id,
      context.requestId,
      input,
      input.expectedEtag,
      context.signal,
      () => context.markCommitted(),
      false,
    );
    const raw = (await runtime.persistence.request({
      operation: "helpdesk-category-update",
      rootDirectory: runtime.persistenceRoot,
      input,
      operationId: context.requestId,
      publishedEtag: etag,
    })) as { etag: string; category: { [key: string]: unknown } };
    return helpdeskCategoryMutationResultSchema.parse({
      operationId: context.requestId,
      committed: true,
      etag,
      category: { ...raw.category, etag },
    });
  } catch (error) {
    return asPublicAppMutationError(
      error,
      "HELPDESK_CATEGORY_UPDATE_FAILED",
      "No fue posible actualizar la categoría de asistencia.",
    );
  }
};

const helpdeskCategoryDelete: OperationHandler = async (context, payload) => {
  const input = helpdeskEntityDeleteInputSchema.parse(payload);
  const { runtime } = requireAdminSession("eliminar categorías en la mesa de ayuda");
  try {
    const etag = await syncPublishedAppMutation(
      "helpdesk_categories",
      input.id,
      context.requestId,
      { id: input.id, deleted: true },
      input.expectedEtag,
      context.signal,
      () => context.markCommitted(),
      false,
    );
    await runtime.persistence.request({
      operation: "helpdesk-category-delete",
      rootDirectory: runtime.persistenceRoot,
      input,
      operationId: context.requestId,
      publishedEtag: etag,
    });
    return mutationOperationReceiptSchema.parse({
      operationId: context.requestId,
      committed: true,
      etag,
    });
  } catch (error) {
    return asPublicAppMutationError(
      error,
      "HELPDESK_CATEGORY_DELETE_FAILED",
      "No fue posible eliminar la categoría de asistencia.",
    );
  }
};

const helpdeskCategoryReorder: OperationHandler = async (context, payload) => {
  const input = helpdeskReorderInputSchema.parse(payload);
  const { runtime } = requireAdminSession("reordenar categorías en la mesa de ayuda");
  try {
    const etag = await syncPublishedAppMutation(
      "helpdesk_categories",
      "__order__",
      context.requestId,
      input,
      input.expectedEtag,
      context.signal,
      () => context.markCommitted(),
      false,
    );
    await runtime.persistence.request({
      operation: "helpdesk-category-reorder",
      rootDirectory: runtime.persistenceRoot,
      input,
      operationId: context.requestId,
      publishedEtag: etag,
    });
    return mutationOperationReceiptSchema.parse({
      operationId: context.requestId,
      committed: true,
      etag,
    });
  } catch (error) {
    return asPublicAppMutationError(
      error,
      "HELPDESK_CATEGORY_REORDER_FAILED",
      "No fue posible reordenar las categorías de asistencia.",
    );
  }
};

const departmentCreate: OperationHandler = async (context, payload) => {
  const input = helpdeskDepartmentCreateInputSchema.parse(payload);
  const { runtime } = requireAdminSession("crear direcciones en la mesa de ayuda");
  let created: { etag: string; department: { id: string; [key: string]: unknown } } | null = null;
  let remoteCommitted = false;
  try {
    const raw = (await runtime.persistence.request({
      operation: "helpdesk-department-create",
      rootDirectory: runtime.persistenceRoot,
      input,
      operationId: context.requestId,
      publishedEtag: undefined,
    })) as { etag: string; department: { id: string; [key: string]: unknown } };
    created = raw;
    const etag = await syncPublishedAppMutation(
      "departments",
      raw.department.id,
      context.requestId,
      { ...input, id: raw.department.id },
      "*",
      context.signal,
      () => {
        remoteCommitted = true;
        context.markCommitted();
      },
    );
    return helpdeskDepartmentMutationResultSchema.parse({
      operationId: context.requestId,
      committed: true,
      etag,
      department: { ...raw.department, etag },
    });
  } catch (error) {
    if (created && !remoteCommitted) {
      await runtime.persistence
        .request({
          operation: "helpdesk-department-delete",
          rootDirectory: runtime.persistenceRoot,
          input: { id: created.department.id, expectedEtag: created.etag },
          operationId: `${context.requestId}-rollback`,
          publishedEtag: undefined,
        })
        .catch(() => undefined);
    }
    return asPublicAppMutationError(
      error,
      "DEPARTMENT_CREATE_FAILED",
      "No fue posible crear la dirección municipal.",
    );
  }
};

const departmentUpdate: OperationHandler = async (context, payload) => {
  const input = helpdeskDepartmentUpdateInputSchema.parse(payload);
  const { runtime } = requireAdminSession("actualizar direcciones en la mesa de ayuda");
  try {
    const etag = await syncPublishedAppMutation(
      "departments",
      input.id,
      context.requestId,
      input,
      input.expectedEtag,
      context.signal,
      () => context.markCommitted(),
      false,
    );
    const raw = (await runtime.persistence.request({
      operation: "helpdesk-department-update",
      rootDirectory: runtime.persistenceRoot,
      input,
      operationId: context.requestId,
      publishedEtag: etag,
    })) as { etag: string; department: { [key: string]: unknown } };
    return helpdeskDepartmentMutationResultSchema.parse({
      operationId: context.requestId,
      committed: true,
      etag,
      department: { ...raw.department, etag },
    });
  } catch (error) {
    return asPublicAppMutationError(
      error,
      "DEPARTMENT_UPDATE_FAILED",
      "No fue posible actualizar la dirección municipal.",
    );
  }
};

const departmentDelete: OperationHandler = async (context, payload) => {
  const input = helpdeskEntityDeleteInputSchema.parse(payload);
  const { runtime } = requireAdminSession("eliminar direcciones en la mesa de ayuda");
  try {
    const etag = await syncPublishedAppMutation(
      "departments",
      input.id,
      context.requestId,
      { id: input.id, deleted: true },
      input.expectedEtag,
      context.signal,
      () => context.markCommitted(),
      false,
    );
    await runtime.persistence.request({
      operation: "helpdesk-department-delete",
      rootDirectory: runtime.persistenceRoot,
      input,
      operationId: context.requestId,
      publishedEtag: etag,
    });
    return mutationOperationReceiptSchema.parse({
      operationId: context.requestId,
      committed: true,
      etag,
    });
  } catch (error) {
    return asPublicAppMutationError(
      error,
      "DEPARTMENT_DELETE_FAILED",
      "No fue posible eliminar la dirección municipal.",
    );
  }
};

const departmentReorder: OperationHandler = async (context, payload) => {
  const input = helpdeskReorderInputSchema.parse(payload);
  const { runtime } = requireAdminSession("reordenar direcciones en la mesa de ayuda");
  try {
    const etag = await syncPublishedAppMutation(
      "departments",
      "__order__",
      context.requestId,
      input,
      input.expectedEtag,
      context.signal,
      () => context.markCommitted(),
      false,
    );
    await runtime.persistence.request({
      operation: "helpdesk-department-reorder",
      rootDirectory: runtime.persistenceRoot,
      input,
      operationId: context.requestId,
      publishedEtag: etag,
    });
    return mutationOperationReceiptSchema.parse({
      operationId: context.requestId,
      committed: true,
      etag,
    });
  } catch (error) {
    return asPublicAppMutationError(
      error,
      "DEPARTMENT_REORDER_FAILED",
      "No fue posible reordenar las direcciones municipales.",
    );
  }
};

const calendarEventsList: OperationHandler = async (_context, payload) => {
  const input = calendarEventsInputSchema.parse(payload);
  const runtime = getServiceRuntime();
  const session = runtime.identity.session.getSession();
  if (!session) {
    throw new PublicOperationError("AUTH_SESSION_EXPIRED", "Debes volver a iniciar sesión.", true);
  }
  try {
    return await runtime.persistence.request({
      operation: "calendar-events",
      rootDirectory: runtime.persistenceRoot,
      query: input,
      targetRut: session.representation?.rut ?? null,
    });
  } catch {
    throw new PublicOperationError(
      "CALENDAR_UNAVAILABLE",
      "No fue posible cargar el calendario.",
      true,
    );
  }
};

const solicitudesList: OperationHandler = async (_context, payload) => {
  const input = solicitudListInputSchema.parse(payload);
  const runtime = getServiceRuntime();
  const session = runtime.identity.session.getSession();
  if (!session) {
    throw new PublicOperationError("AUTH_SESSION_EXPIRED", "Debes volver a iniciar sesión.", true);
  }
  try {
    return await runtime.persistence.request({
      operation: "solicitudes-list",
      rootDirectory: runtime.persistenceRoot,
      query: input,
      targetRut: session.representation?.rut ?? null,
    });
  } catch {
    throw new PublicOperationError(
      "REQUESTS_UNAVAILABLE",
      "No fue posible cargar las solicitudes.",
      true,
    );
  }
};

const solicitudesTabCounts: OperationHandler = async (_context, payload) => {
  const input = solicitudTabCountsInputSchema.parse(payload);
  const runtime = getServiceRuntime();
  const session = runtime.identity.session.getSession();
  if (!session) {
    throw new PublicOperationError("AUTH_SESSION_EXPIRED", "Debes volver a iniciar sesión.", true);
  }
  try {
    return await runtime.persistence.request({
      operation: "solicitudes-tab-counts",
      rootDirectory: runtime.persistenceRoot,
      query: input,
      targetRut: session.representation?.rut ?? null,
    });
  } catch {
    throw new PublicOperationError(
      "REQUESTS_UNAVAILABLE",
      "No fue posible calcular los conteos de solicitudes.",
      true,
    );
  }
};

const publicadasList: OperationHandler = async (_context, payload) => {
  const input = publicadaListInputSchema.parse(payload);
  const runtime = getServiceRuntime();
  const session = runtime.identity.session.getSession();
  if (!session) {
    throw new PublicOperationError("AUTH_SESSION_EXPIRED", "Debes volver a iniciar sesión.", true);
  }
  try {
    return await runtime.persistence.request({
      operation: "publicadas-list",
      rootDirectory: runtime.persistenceRoot,
      query: input,
      targetRut: session.representation?.rut ?? null,
    });
  } catch {
    throw new PublicOperationError(
      "PUBLISHED_UNAVAILABLE",
      "No fue posible cargar las audiencias publicadas.",
      true,
    );
  }
};

function requirePassiveSubjectReadRuntime() {
  const runtime = getServiceRuntime();
  const session = runtime.identity.session.getSession();
  if (!session)
    throw new PublicOperationError("AUTH_SESSION_EXPIRED", "Debes volver a iniciar sesión.", true);
  if (session.role === "Sujeto Pasivo" || session.role === "Asistente técnico")
    throw new PublicOperationError(
      "AUTH_FORBIDDEN",
      "No tienes autorización para consultar sujetos pasivos.",
      false,
    );
  return runtime;
}

const sujetosPasivosList: OperationHandler = async (_context, payload) => {
  const input = sujetoPasivoListInputSchema.parse(payload);
  const runtime = requirePassiveSubjectReadRuntime();
  try {
    return await runtime.persistence.request({
      operation: "sujetos-pasivos-list",
      rootDirectory: runtime.persistenceRoot,
      query: input,
    });
  } catch {
    throw new PublicOperationError(
      "PASSIVE_SUBJECTS_UNAVAILABLE",
      "No fue posible cargar los sujetos pasivos.",
      true,
    );
  }
};

const sujetosPasivosIncorporacionesList: OperationHandler = async (_context, payload) => {
  const input = sujetoPasivoIncorporacionListInputSchema.parse(payload);
  const runtime = requirePassiveSubjectReadRuntime();
  try {
    return await runtime.persistence.request({
      operation: "sujetos-pasivos-incorporaciones-list",
      rootDirectory: runtime.persistenceRoot,
      query: input,
    });
  } catch {
    throw new PublicOperationError(
      "PASSIVE_SUBJECTS_UNAVAILABLE",
      "No fue posible cargar las solicitudes de incorporación.",
      true,
    );
  }
};

const sujetosPasivosSearch: OperationHandler = async (_context, payload) => {
  const input = sujetoPasivoSearchInputSchema.parse(payload);
  const { runtime } = requireAdminSession("buscar sujetos pasivos en la mesa de ayuda");
  try {
    const items = await runtime.persistence.request({
      operation: "sujeto-pasivo-search",
      rootDirectory: runtime.persistenceRoot,
      query: input,
    });
    return sujetoPasivoSearchResultSchema.parse({ items });
  } catch {
    throw new PublicOperationError(
      "PASSIVE_SUBJECT_SEARCH_FAILED",
      "No fue posible buscar sujetos pasivos.",
      true,
    );
  }
};

const viajesList: OperationHandler = async (_context, payload) => {
  const input = viajeListInputSchema.parse(payload);
  const runtime = getServiceRuntime();
  const session = runtime.identity.session.getSession();
  if (!session)
    throw new PublicOperationError("AUTH_SESSION_EXPIRED", "Debes volver a iniciar sesión.", true);
  try {
    return await runtime.persistence.request({
      operation: "viajes-list",
      rootDirectory: runtime.persistenceRoot,
      query: input,
      targetRut: session.representation?.rut ?? null,
    });
  } catch {
    throw new PublicOperationError(
      "TRAVELS_UNAVAILABLE",
      "No fue posible cargar los viajes.",
      true,
    );
  }
};

const synchronizeSnapshot =
  (kind: "data" | "users"): OperationHandler =>
  async (context) => {
    try {
      requireAdminSession(`sincronizar instantáneas de ${kind}`);
      const result = await getServiceRuntime().publication.synchronize(kind, context.signal);
      context.markCommitted();
      return result;
    } catch (error) {
      return asPublicPublicationError(error);
    }
  };

/**
 * Genera una copia consistente de la base `data` o `users` en staging antes de publicarla como snapshot firmado,
 * asegurando la eliminación del archivo temporal al finalizar.
 *
 * @param kind - Base objetivo (`data` o `users`).
 * @param operationId - Identificador único de la operación usado para nombrar el archivo temporal.
 * @param signal - Señal de cancelación.
 * @param markCommitted - Callback que fija el punto de no retorno antes de subir el snapshot.
 * @returns Resultado de la publicación remota del snapshot.
 */
async function stageAndPublishSnapshot(
  kind: "data" | "users",
  operationId: string,
  signal: AbortSignal,
  markCommitted: () => void,
) {
  const runtime = getServiceRuntime();
  const stagedFile = path.join(runtime.persistenceRoot, "staging", kind, `${operationId}.db`);
  await fs.promises.mkdir(path.dirname(stagedFile), { recursive: true });
  try {
    await runtime.persistence.request({
      operation: "backup",
      rootDirectory: runtime.persistenceRoot,
      database: kind,
      destination: stagedFile,
    });
    return await runtime.publication.publishSnapshot(
      kind,
      stagedFile,
      operationId,
      signal,
      markCommitted,
    );
  } finally {
    await fs.promises.rm(stagedFile, { force: true }).catch(() => undefined);
  }
}

async function stageFileAndPublishSnapshot(
  kind: "data" | "users",
  sourceFile: string,
  operationId: string,
  signal: AbortSignal,
  markCommitted: () => void,
) {
  const runtime = getServiceRuntime();
  const stagedFile = path.join(runtime.persistenceRoot, "staging", kind, `${operationId}.db`);
  await fs.promises.mkdir(path.dirname(stagedFile), { recursive: true });
  try {
    // Copia directa sobre snapshot recién instalado e íntegro sin repetir escaneos lógicos en SQLite.
    await fs.promises.copyFile(sourceFile, stagedFile);
    return await runtime.publication.publishSnapshot(
      kind,
      stagedFile,
      operationId,
      signal,
      markCommitted,
    );
  } finally {
    await fs.promises.rm(stagedFile, { force: true }).catch(() => undefined);
  }
}

const publishSnapshot =
  (kind: "data" | "users"): OperationHandler =>
  async (context) => {
    try {
      const { session } = requireAdminSession(`publicar instantáneas de ${kind}`);
      if (!session.canPublish) {
        throw new PublicOperationError(
          "PUBLISHER_FORBIDDEN",
          "La publicación de snapshots requiere la cuenta publicadora autorizada.",
          false,
        );
      }
      return await stageAndPublishSnapshot(kind, context.requestId, context.signal, () =>
        context.markCommitted(),
      );
    } catch (error) {
      return asPublicPublicationError(error);
    }
  };

const synchronizationStatus: OperationHandler = async () => {
  try {
    const { runtime } = requireSession();
    return { states: await runtime.publication.status() };
  } catch (error) {
    return asPublicPublicationError(error);
  }
};

const synchronizationHistory: OperationHandler = async (_context, payload) => {
  const input = synchronizationHistoryInputSchema.parse(payload);
  try {
    const { runtime } = requireAdminSession("consultar el historial de sincronización");
    const value = await runtime.publication.history(input.limit + 1, input.offset);
    if (!Array.isArray(value)) {
      throw new PublicOperationError("SYNC_HISTORY_INVALID", "El historial no está disponible.");
    }
    return { items: value.slice(0, input.limit), hasMore: value.length > input.limit };
  } catch (error) {
    return asPublicPublicationError(error);
  }
};

const publisherCredentialStatus: OperationHandler = async () => {
  try {
    return await getServiceRuntime().publication.credentialStatus();
  } catch (error) {
    return asPublicPublicationError(error);
  }
};

const publisherCredentialImport: OperationHandler = async (context, payload) => {
  const input = publisherCredentialImportInputSchema.parse(payload);
  try {
    const { runtime } = requireAdminSession("importar credenciales de publicador");
    const options: OpenDialogOptions = {
      title: "Importar credencial de publicación",
      properties: ["openFile"],
      filters: [{ name: "Credencial cifrada", extensions: ["json"] }],
    };
    const window = ownerWindow(context.ownerId);
    const selection = window
      ? await dialog.showOpenDialog(window, options)
      : await dialog.showOpenDialog(options);
    const selectedPath = selection.filePaths[0];
    if (selection.canceled || selectedPath === undefined) {
      return publisherCredentialImportOutputSchema.parse({ cancelled: true });
    }
    const stat = await fs.promises.lstat(selectedPath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_PUBLISHER_CREDENTIAL_BYTES) {
      throw new PublicationError("CREDENTIAL_INVALID", "El archivo de credencial no es válido.");
    }
    const imported = await runtime.publication.importCredential(
      await fs.promises.readFile(selectedPath),
      input.password,
    );
    await runtime.identity.session.reevaluatePublication();
    context.markCommitted();
    return publisherCredentialImportOutputSchema.parse({ cancelled: false, ...imported });
  } catch (error) {
    return asPublicPublicationError(error);
  } finally {
    input.password = "";
  }
};

const retiredPublicationOperation: OperationHandler = () => {
  throw new PublicOperationError(
    "OPERATION_RETIRED",
    "La publicación de la base completa fue retirada por la estrategia de concurrencia.",
  );
};

function ownerWindow(ownerId: number): BrowserWindow | undefined {
  const contents = webContents.fromId(ownerId);
  if (!contents || contents.isDestroyed()) return undefined;
  return BrowserWindow.fromWebContents(contents) ?? undefined;
}

function withRequiredExtension(defaultName: string, extension: string): string {
  return defaultName.toLowerCase().endsWith(extension) ? defaultName : `${defaultName}${extension}`;
}

const selectDirectory: OperationHandler = async (context, payload) => {
  const input = selectDirectoryInputSchema.parse(payload);
  requireSession();
  const options: OpenDialogOptions = {
    title: "Seleccionar carpeta",
    properties: ["openDirectory", "createDirectory"],
  };
  const window = ownerWindow(context.ownerId);
  const selection = window
    ? await dialog.showOpenDialog(window, options)
    : await dialog.showOpenDialog(options);
  const selectedPath = selection.filePaths[0];
  if (selection.canceled || selectedPath === undefined) {
    return selectDirectoryOutputSchema.parse({ cancelled: true });
  }
  const grantId = fileGrantRegistry.issue(context.ownerId, input.purpose, selectedPath);
  context.markCommitted();
  return selectDirectoryOutputSchema.parse({ cancelled: false, grantId });
};

const MAX_EXCEL_IMPORT_BYTES = 64 * 1024 * 1024;

const selectOpenFile: OperationHandler = async (context, payload) => {
  const input = selectOpenFileInputSchema.parse(payload);
  requireAdminSession("seleccionar archivos para importar");
  const options: OpenDialogOptions = {
    title: "Seleccionar libro Excel de Ley del Lobby",
    properties: ["openFile"],
    filters: [{ name: "Libro Excel (.xlsx)", extensions: ["xlsx"] }],
  };
  const window = ownerWindow(context.ownerId);
  const selection = window
    ? await dialog.showOpenDialog(window, options)
    : await dialog.showOpenDialog(options);
  const selectedPath = selection.filePaths[0];
  if (selection.canceled || selectedPath === undefined) {
    return selectOpenFileOutputSchema.parse({ cancelled: true });
  }
  let stat: fs.Stats;
  try {
    stat = await fs.promises.lstat(selectedPath);
  } catch {
    throw new PublicOperationError(
      "IMPORT_INVALID",
      "No fue posible acceder al archivo Excel seleccionado.",
      false,
    );
  }
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    stat.size === 0 ||
    stat.size > MAX_EXCEL_IMPORT_BYTES
  ) {
    throw new PublicOperationError(
      "IMPORT_INVALID",
      "Selecciona un archivo Excel válido de hasta 64 MB.",
      false,
    );
  }
  const grantId = fileGrantRegistry.issue(context.ownerId, input.purpose, selectedPath);
  context.markCommitted();
  return selectOpenFileOutputSchema.parse({
    cancelled: false,
    fileName: path.basename(selectedPath),
    grantId,
  });
};

function asDataImportError(error: unknown): never {
  if (error instanceof PublicOperationError) throw error;

  const rawMessage = error instanceof Error ? error.message : String(error);
  const errorCode =
    error instanceof Error && "code" in error && typeof error.code === "string" ? error.code : null;
  appendPersistentLog("error", "DATA_IMPORT_FAILED", rawMessage, {
    ...(errorCode ? { errno: errorCode } : {}),
  });

  if (error instanceof PublicationError || error instanceof IdentityError) {
    throw new PublicOperationError(error.code, error.message, error.retryable);
  }

  const persistenceMatch = /^([A-Z0-9_]+):\s*(.+)$/s.exec(rawMessage);
  if (persistenceMatch?.[1] && persistenceMatch[2]) {
    const code = persistenceMatch[1];
    const detail = persistenceMatch[2].trim();
    if (code === "IMPORT_INVALID") {
      throw new PublicOperationError("IMPORT_INVALID", detail, false);
    }
    if (
      code === "GENERATION_TOO_LARGE" ||
      code === "GENERATION_EXISTS" ||
      code === "NO_ACTIVE_GENERATION" ||
      code === "BACKUP_MISMATCH" ||
      code === "DATABASE_INVALID" ||
      code === "PERSISTENCE_FAILED"
    ) {
      throw new PublicOperationError(code, detail, code !== "GENERATION_TOO_LARGE");
    }
  }

  if (rawMessage.includes("excedió el tiempo permitido")) {
    throw new PublicOperationError(
      "IMPORT_TIMEOUT",
      "La importación tardó más de 5 minutos en procesarse. Verifica el tamaño del archivo e inténtalo nuevamente.",
      true,
    );
  }
  if (
    rawMessage.includes("proceso aislado de persistencia terminó") ||
    rawMessage.includes("Persistencia no está iniciada")
  ) {
    throw new PublicOperationError(
      "IMPORT_WORKER_RESTARTED",
      "El proceso de base de datos se detuvo durante la importación (posible archivo muy pesado). Inténtalo nuevamente.",
      true,
    );
  }
  if (
    errorCode === "EPERM" ||
    errorCode === "EBUSY" ||
    errorCode === "EACCES" ||
    rawMessage.includes("SQLITE_BUSY") ||
    rawMessage.includes("EPERM") ||
    rawMessage.includes("EBUSY")
  ) {
    throw new PublicOperationError(
      "IMPORT_FILE_LOCKED",
      "Otro proceso retuvo temporalmente un archivo de la base local durante la instalación. Inténtalo nuevamente.",
      true,
    );
  }

  throw new PublicOperationError(
    "IMPORT_FAILED",
    "No fue posible completar la importación del libro Excel.",
    true,
  );
}

const dataImport: OperationHandler = async (context, payload) => {
  const input = dataImportInputSchema.parse(payload);
  const { runtime, session } = requireAdminSession("importar planillas de datos");
  const excelPath = fileGrantRegistry.claim(context.ownerId, input.grantId, "excel-import");
  if (!excelPath) {
    throw new PublicOperationError(
      "FILE_GRANT_INVALID",
      "El permiso del archivo Excel seleccionado no es válido o expiró.",
      false,
    );
  }
  try {
    if (context.signal.aborted) {
      throw new PublicOperationError(
        "OPERATION_CANCELLED",
        "La importación de Excel fue cancelada.",
        true,
      );
    }
    const generationId = `import-${Date.now()}-${context.requestId.slice(0, 8)}`;
    const raw = (await runtime.persistence.request(
      {
        operation: "data-import",
        rootDirectory: runtime.persistenceRoot,
        excelPath,
        generationId,
        operationId: context.requestId,
        userEmail: session.email,
      },
      5 * 60_000,
    )) as Record<string, unknown>;
    context.markCommitted();

    if (session.canPublish) {
      const credStatus = await runtime.publication.credentialStatus().catch(() => null);
      if (credStatus?.credentialReady) {
        try {
          const installedGenerationId =
            typeof raw.generationId === "string" && raw.generationId.length > 0
              ? raw.generationId
              : generationId;
          const installedDataFile = path.join(
            runtime.persistenceRoot,
            "generations",
            installedGenerationId,
            "data.db",
          );
          await stageFileAndPublishSnapshot(
            "data",
            installedDataFile,
            context.requestId,
            context.signal,
            () => context.markCommitted(),
          );
        } catch (publishError) {
          const publishMessage =
            publishError instanceof Error ? publishError.message : String(publishError);
          appendPersistentLog("error", "DATA_IMPORT_PUBLISH_FAILED", publishMessage);
          const safeReason =
            publishError instanceof PublicOperationError ||
            publishError instanceof PublicationError ||
            publishError instanceof IdentityError
              ? publishError.message
              : "No fue posible subir el snapshot a SharePoint.";
          const errorCode =
            publishError instanceof IdentityError &&
            (publishError.code === "AUTH_REAUTH_REQUIRED" ||
              publishError.code === "AUTH_SESSION_EXPIRED")
              ? publishError.code
              : "PUBLICATION_FAILED";
          throw new PublicOperationError(
            errorCode,
            `El libro Excel se importó en tu base local, pero falló la publicación automática en SharePoint: ${safeReason}`,
            true,
          );
        }
      }
    }

    return dataImportResultSchema.parse({
      operationId: context.requestId,
      committed: true,
      ...raw,
    });
  } catch (error) {
    return asDataImportError(error);
  }
};

const selectSaveTarget: OperationHandler = async (context, payload) => {
  const input = selectSaveTargetInputSchema.parse(payload);
  if (input.purpose === "database-backup") {
    requireAdminSession("respaldar la base de datos local");
  } else {
    requireSession();
  }
  const configuration = saveTargetConfiguration[input.purpose];
  const options: SaveDialogOptions = {
    title: "Seleccionar destino",
    defaultPath: withRequiredExtension(input.defaultName, configuration.extension),
    filters: [
      {
        name: configuration.filterName,
        extensions: [configuration.extension.slice(1)],
      },
    ],
    properties: ["createDirectory", "showOverwriteConfirmation"],
  };
  const window = ownerWindow(context.ownerId);
  const selection = window
    ? await dialog.showSaveDialog(window, options)
    : await dialog.showSaveDialog(options);
  if (selection.canceled || selection.filePath === undefined) {
    return selectSaveTargetOutputSchema.parse({ cancelled: true });
  }
  const grantId = fileGrantRegistry.issue(context.ownerId, input.purpose, selection.filePath);
  context.markCommitted();
  return selectSaveTargetOutputSchema.parse({
    cancelled: false,
    fileName: path.basename(selection.filePath),
    grantId,
  });
};

const backupDatabase: OperationHandler = async (context, payload) => {
  const input = databaseBackupInputSchema.parse(payload);
  const { runtime } = requireAdminSession("respaldar la base de datos local");
  const targetPath = fileGrantRegistry.claim(context.ownerId, input.grantId, "database-backup");
  if (!targetPath) {
    throw new PublicOperationError(
      "FILE_GRANT_INVALID",
      "El permiso de destino del respaldo no es válido o expiró.",
      false,
    );
  }
  if (context.signal.aborted) {
    throw new PublicOperationError("OPERATION_CANCELLED", "Se canceló el respaldo.", true);
  }
  try {
    await runtime.persistence.request({
      operation: "backup",
      rootDirectory: runtime.persistenceRoot,
      database: input.database,
      destination: targetPath,
    });
    const artifactId = artifactGrantRegistry.issue(context.ownerId, targetPath);
    context.markCommitted();
    return generatedArtifactResultSchema.parse({
      operationId: context.requestId,
      committed: true,
      artifactId,
    });
  } catch (error) {
    if (error instanceof PublicOperationError) throw error;
    if (error instanceof Error && error.message.startsWith("BACKUP_EXISTS:")) {
      throw new PublicOperationError(
        "BACKUP_EXISTS",
        "El archivo seleccionado ya existe. Elige otro destino para evitar sobrescribirlo.",
        false,
      );
    }
    throw new PublicOperationError("BACKUP_FAILED", "No fue posible generar el respaldo.", true);
  }
};

const releaseFileGrant: OperationHandler = (context, payload) => {
  const input = fileGrantReferenceSchema.parse(payload);
  const released = fileGrantRegistry.release(context.ownerId, input.grantId);
  context.markCommitted();
  return releaseFileGrantOutputSchema.parse({ released });
};

const revealArtifact: OperationHandler = (context, payload) => {
  const input = artifactReferenceSchema.parse(payload);
  const nativePath = artifactGrantRegistry.claim(context.ownerId, input.artifactId);
  if (!nativePath) {
    throw new PublicOperationError("FILE_ARTIFACT_INVALID", "El artefacto no está disponible.");
  }
  try {
    if (!fs.statSync(nativePath).isFile()) {
      throw new PublicOperationError("FILE_ARTIFACT_INVALID", "El artefacto no está disponible.");
    }
  } catch (error: unknown) {
    if (error instanceof PublicOperationError) throw error;
    throw new PublicOperationError("FILE_ARTIFACT_INVALID", "El artefacto no está disponible.");
  }
  context.markCommitted();
  shell.showItemInFolder(nativePath);
  return operationReceiptSchema.parse({ operationId: context.requestId, committed: true });
};

const openExternalLink: OperationHandler = async (context, payload) => {
  const input = externalPlatformLinkInputSchema.parse(payload);
  const runtime = getServiceRuntime();
  const session = runtime.identity.session.getSession();
  if (!session) {
    throw new PublicOperationError("AUTH_SESSION_EXPIRED", "Debes volver a iniciar sesión.", true);
  }
  const targetUrl =
    input.kind === "solicitud"
      ? `https://www.leylobby.gob.cl/admin/solicitudes/${input.recordId}`
      : `https://www.leylobby.gob.cl/admin/audiencias/${input.recordId}/edit`;
  try {
    await shell.openExternal(targetUrl);
  } catch {
    throw new PublicOperationError(
      "EXTERNAL_LINK_FAILED",
      "No fue posible abrir el enlace en el navegador del sistema.",
      true,
    );
  }
  context.markCommitted();
  return operationReceiptSchema.parse({ operationId: context.requestId, committed: true });
};

const MAX_EXCEL_EXPORT_PAYLOAD_BYTES = 1024 * 1024;

function escapeHtmlText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function cleanupExpiredTempEml(directory: string): void {
  try {
    if (!fs.existsSync(directory)) return;
    const now = Date.now();
    const maxAgeMs = 24 * 60 * 60 * 1000;
    for (const file of fs.readdirSync(directory)) {
      if (file.startsWith("temp_ast_") && file.endsWith(".eml")) {
        const fullPath = path.join(directory, file);
        try {
          const stat = fs.statSync(fullPath);
          if (now - stat.mtimeMs > maxAgeMs) fs.unlinkSync(fullPath);
        } catch {
          // Ignorar archivos en uso o ya eliminados.
        }
      }
    }
  } catch {
    // Limpieza best-effort.
  }
}

const generateExcel: OperationHandler = async (context, payload) => {
  const input = excelGenerateInputSchema.parse(payload);
  const runtime = getServiceRuntime();
  const session = runtime.identity.session.getSession();
  if (!session) {
    throw new PublicOperationError("AUTH_SESSION_EXPIRED", "Debes volver a iniciar sesión.", true);
  }
  if (Buffer.byteLength(JSON.stringify(input.rows), "utf8") > MAX_EXCEL_EXPORT_PAYLOAD_BYTES) {
    throw new PublicOperationError(
      "FILE_PAYLOAD_INVALID",
      "Los datos de la planilla exceden el límite de 1 MiB.",
      false,
    );
  }
  const targetPath = fileGrantRegistry.claim(context.ownerId, input.grantId, "excel-report");
  if (!targetPath) {
    throw new PublicOperationError(
      "FILE_GRANT_INVALID",
      "El permiso de guardado de Excel no es válido o expiró.",
      false,
    );
  }
  try {
    if (context.signal.aborted) {
      throw new PublicOperationError(
        "OPERATION_CANCELLED",
        "La exportación de Excel fue cancelada.",
        true,
      );
    }
    await runtime.persistence.request({
      operation: "excel-generate",
      targetPath,
      sheetName: input.sheetName,
      rows: input.rows,
    });
    const artifactId = artifactGrantRegistry.issue(context.ownerId, targetPath);
    context.markCommitted();
    return generatedArtifactResultSchema.parse({
      operationId: context.requestId,
      committed: true,
      artifactId,
    });
  } catch (error) {
    if (error instanceof PublicOperationError) throw error;
    throw new PublicOperationError(
      "EXCEL_GENERATE_FAILED",
      "No fue posible generar la planilla Excel.",
      true,
    );
  }
};

const generatePdf: OperationHandler = async (context, payload) => {
  const input = pdfGenerateInputSchema.parse(payload);
  const runtime = getServiceRuntime();
  const session = runtime.identity.session.getSession();
  if (!session) {
    throw new PublicOperationError("AUTH_SESSION_EXPIRED", "Debes volver a iniciar sesión.", true);
  }
  const targetPath =
    input.targetMode === "bulk-directory"
      ? (() => {
          const dirPath = fileGrantRegistry.claim(context.ownerId, input.grantId, "bulk-pdf");
          if (!dirPath) return null;
          return path.join(dirPath, withRequiredExtension(input.fileName, ".pdf"));
        })()
      : fileGrantRegistry.claim(context.ownerId, input.grantId, "pdf-report");

  if (!targetPath) {
    throw new PublicOperationError(
      "FILE_GRANT_INVALID",
      "El permiso de guardado de PDF no es válido o expiró.",
      false,
    );
  }
  try {
    if (context.signal.aborted) {
      throw new PublicOperationError(
        "OPERATION_CANCELLED",
        "La generación de PDF fue cancelada.",
        true,
      );
    }
    await runtime.persistence.request({
      operation: "pdf-generate",
      targetPath,
      documentModel: input.documentModel,
    });
    const artifactId = artifactGrantRegistry.issue(context.ownerId, targetPath);
    context.markCommitted();
    return generatedArtifactResultSchema.parse({
      operationId: context.requestId,
      committed: true,
      artifactId,
    });
  } catch (error) {
    if (error instanceof PublicOperationError) throw error;
    throw new PublicOperationError(
      "PDF_GENERATE_FAILED",
      "No fue posible generar el reporte PDF.",
      true,
    );
  }
};

const openEmailDraft: OperationHandler = async (context, payload) => {
  const input = emailDraftOpenInputSchema.parse(payload);
  const { runtime } = requireAdminSession("preparar borradores de correo");
  const cleanTo = input.to.replace(/[\r\n\t]/g, " ").trim();
  const cleanSubject = input.subject.replace(/[\r\n\t]/g, " ").trim();
  const safeTicket = input.ticketCode.replace(/[^A-Za-z0-9-_]/g, "") || "AST";
  const fileName = `temp_ast_${safeTicket}_${Date.now()}.eml`;
  const tempDirectory = path.join(runtime.persistenceRoot, "temp-eml");
  cleanupExpiredTempEml(tempDirectory);
  fs.mkdirSync(tempDirectory, { recursive: true });
  const filePath = path.join(tempDirectory, fileName);

  const encodedSubject = `=?UTF-8?B?${Buffer.from(cleanSubject, "utf8").toString("base64")}?=`;
  const htmlBody = [
    "<!DOCTYPE html>",
    '<html lang="es"><body style="font-family:Segoe UI,Arial,sans-serif;color:#0f172a;line-height:1.5">',
    `<h2>Comprobante de Asistencia Técnica — ${escapeHtmlText(safeTicket)}</h2>`,
    `<p>Estimado/a <strong>${escapeHtmlText(input.requesterName)}</strong>,</p>`,
    `<p>Se informa el estado de su solicitud registrada en la Mesa de Ayuda de Ley del Lobby:</p>`,
    "<ul>",
    `<li><strong>Código:</strong> ${escapeHtmlText(safeTicket)}</li>`,
    `<li><strong>Categoría:</strong> ${escapeHtmlText(input.category)}</li>`,
    `<li><strong>Estado:</strong> ${escapeHtmlText(input.status)}</li>`,
    "</ul>",
    `<p><strong>Motivo de consulta:</strong><br/>${escapeHtmlText(input.reason).replaceAll("\n", "<br/>")}</p>`,
    input.solution
      ? `<p><strong>Resolución / Respuesta:</strong><br/>${escapeHtmlText(input.solution).replaceAll("\n", "<br/>")}</p>`
      : "",
    '<hr/><p style="font-size:12px;color:#475569">Ilustre Municipalidad de Maipú — Unidad de Transparencia y Lobby</p>',
    "</body></html>",
  ].join("\r\n");

  const emlContent = [
    `To: ${cleanTo}`,
    `Subject: ${encodedSubject}`,
    "X-Unsent: 1",
    "MIME-Version: 1.0",
    "Content-Type: text/html; charset=UTF-8",
    "",
    htmlBody,
  ].join("\r\n");

  try {
    fs.writeFileSync(filePath, emlContent, { encoding: "utf8", mode: 0o600 });
    const artifactId = artifactGrantRegistry.issue(context.ownerId, filePath);
    if (process.env.LOBBY_DISABLE_SHELL_OPEN !== "1") {
      try {
        await shell.openPath(filePath);
      } catch {
        // En entornos sin cliente de correo asociado se conserva el artefacto generado.
      }
    }
    context.markCommitted();
    return emailDraftOpenResultSchema.parse({
      operationId: context.requestId,
      committed: true,
      fileName,
      artifactId,
    });
  } catch {
    throw new PublicOperationError(
      "EMAIL_DRAFT_FAILED",
      "No fue posible preparar el borrador de correo electrónico.",
      true,
    );
  }
};

const telemetryLog: OperationHandler = (context, payload) => {
  const input = telemetryLogInputSchema.parse(payload);
  const now = Date.now();
  if (telemetryRateByOwner.size > 64) {
    for (const [owner, bucket] of telemetryRateByOwner.entries()) {
      if (now - bucket.windowStart >= TELEMETRY_WINDOW_MS) {
        telemetryRateByOwner.delete(owner);
      }
    }
  }
  let bucket = telemetryRateByOwner.get(context.ownerId);
  if (!bucket || now - bucket.windowStart >= TELEMETRY_WINDOW_MS) {
    bucket = { windowStart: now, count: 0, throttledReported: false };
    telemetryRateByOwner.set(context.ownerId, bucket);
  }
  bucket.count += 1;
  if (bucket.count <= TELEMETRY_MAX_EVENTS_PER_WINDOW) {
    appendPersistentLog(
      input.severity,
      input.code,
      input.message,
      input.details,
      `renderer:${context.ownerId}`,
    );
  } else if (!bucket.throttledReported) {
    bucket.throttledReported = true;
    appendPersistentLog(
      "warning",
      "TELEMETRY_THROTTLED",
      "Se limitó el registro por ráfaga excesiva de telemetría.",
      undefined,
      `renderer:${context.ownerId}`,
    );
  }
  context.markCommitted();
  return operationReceiptSchema.parse({ operationId: context.requestId, committed: true });
};

const alertsList: OperationHandler = async () => {
  const runtime = getServiceRuntime();
  const session = runtime.identity.session.getSession();
  if (!session) {
    throw new PublicOperationError("AUTH_SESSION_EXPIRED", "Debes volver a iniciar sesión.", true);
  }
  const userScope = `${session.email.trim().toLowerCase()}::${session.representation?.rut ?? "global"}`;
  try {
    return await runtime.persistence.request({
      operation: "alerts-list",
      rootDirectory: runtime.persistenceRoot,
      today: localDate(),
      targetRut: session.representation?.rut ?? null,
      userScope,
    });
  } catch {
    throw new PublicOperationError(
      "ALERTS_UNAVAILABLE",
      "No fue posible cargar el centro de alertas.",
      true,
    );
  }
};

const alertsManage: OperationHandler = async (context, payload) => {
  const input = alertsManageInputSchema.parse(payload);
  const runtime = getServiceRuntime();
  const session = runtime.identity.session.getSession();
  if (!session) {
    throw new PublicOperationError("AUTH_SESSION_EXPIRED", "Debes volver a iniciar sesión.", true);
  }
  const userScope = `${session.email.trim().toLowerCase()}::${session.representation?.rut ?? "global"}`;
  try {
    await runtime.persistence.request({
      operation: "alerts-manage",
      rootDirectory: runtime.persistenceRoot,
      items: input.items,
      targetRut: session.representation?.rut ?? null,
      userScope,
      today: localDate(),
    });
    context.markCommitted();
    return operationReceiptSchema.parse({ operationId: context.requestId, committed: true });
  } catch {
    throw new PublicOperationError(
      "ALERTS_MANAGE_FAILED",
      "No fue posible actualizar el estado local de las alertas.",
      true,
    );
  }
};

const reportSequenceGet: OperationHandler = async () => {
  const runtime = getServiceRuntime();
  const session = runtime.identity.session.getSession();
  if (!session) {
    throw new PublicOperationError("AUTH_SESSION_EXPIRED", "Debes volver a iniciar sesión.", true);
  }
  try {
    return reportSequenceSchema.parse(
      await runtime.persistence.request({
        operation: "reports-sequence-get",
        rootDirectory: runtime.persistenceRoot,
        today: localDate(),
      }),
    );
  } catch {
    throw new PublicOperationError(
      "REPORT_SEQUENCE_UNAVAILABLE",
      "No fue posible consultar el correlativo local de reportes RAP.",
      true,
    );
  }
};

const reportSequenceConsume: OperationHandler = async (context, payload) => {
  const input = reportSequenceConsumeInputSchema.parse(payload);
  const runtime = getServiceRuntime();
  const session = runtime.identity.session.getSession();
  if (!session) {
    throw new PublicOperationError("AUTH_SESSION_EXPIRED", "Debes volver a iniciar sesión.", true);
  }
  try {
    const raw = (await runtime.persistence.request({
      operation: "reports-sequence-consume",
      rootDirectory: runtime.persistenceRoot,
      today: localDate(),
      count: input.count,
    })) as Record<string, unknown>;
    context.markCommitted();
    return reportSequenceConsumeResultSchema.parse({
      operationId: context.requestId,
      committed: true,
      ...raw,
    });
  } catch {
    throw new PublicOperationError(
      "REPORT_SEQUENCE_CONSUME_FAILED",
      "No fue posible reservar correlativos de reportes RAP.",
      true,
    );
  }
};

const reportSequenceSet: OperationHandler = async (context, payload) => {
  const input = reportSequenceSetInputSchema.parse(payload);
  const { runtime } = requireAdminSession("configurar el correlativo de reportes RAP");
  try {
    const raw = (await runtime.persistence.request({
      operation: "reports-sequence-set",
      rootDirectory: runtime.persistenceRoot,
      today: localDate(),
      value: input.value,
    })) as Record<string, unknown>;
    context.markCommitted();
    return reportSequenceSetResultSchema.parse({
      operationId: context.requestId,
      committed: true,
      ...raw,
    });
  } catch {
    throw new PublicOperationError(
      "REPORT_SEQUENCE_SET_FAILED",
      "No fue posible actualizar el correlativo local de reportes RAP.",
      true,
    );
  }
};

/** Catálogo completo de manejadores IPC expuestos al despachador central, indexado por `OperationId`. */
export const platformHandlers: Readonly<Partial<Record<OperationId, OperationHandler>>> = {
  "admin.read": adminRead,
  "users.create": adminUserMutation("create"),
  "users.update": adminUserMutation("update"),
  "users.delete": adminUserMutation("delete"),
  "audit.create": auditCreate,
  "audit.update": auditUpdate,
  "audit.delete": auditDelete,
  "alerts.list": alertsList,
  "alerts.manage": alertsManage,
  "calendar.events.list": calendarEventsList,
  "auth.directory.status": authDirectoryStatus,
  "auth.login": authLogin,
  "auth.logout": authLogout,
  "auth.representation.switch": authRepresentationSwitch,
  "auth.session.extend": authSessionExtend,
  "auth.session.get": authSessionGet,
  "database.backup.deprecated": () => {
    throw new PublicOperationError(
      "FILE_GRANT_REQUIRED",
      "La copia de seguridad requiere un destino autorizado.",
    );
  },
  "data.import": dataImport,
  "data.remote.publish": publishSnapshot("data"),
  "data.remote.sync": synchronizeSnapshot("data"),
  "data.sync": synchronizeSnapshot("data"),
  "dashboard.summary.get": dashboardSummary,
  "dashboard.analytics.get": dashboardAnalytics,
  "dashboard.catalog.get": dashboardCatalog,
  "donativos.list": donativosList,
  "desktop.artifact.reveal": revealArtifact,
  "desktop.directory.select": selectDirectory,
  "desktop.database.backup": backupDatabase,
  "desktop.openFile.select": selectOpenFile,
  "desktop.emailDraft.open": openEmailDraft,
  "desktop.excel.generate": generateExcel,
  "desktop.externalLink.open": openExternalLink,
  "desktop.fileGrant.release": releaseFileGrant,
  "desktop.pdf.generate": generatePdf,
  "desktop.saveTarget.select": selectSaveTarget,
  "helpdesk.remote.backup": retiredPublicationOperation,
  "helpdesk.remote.sync": retiredPublicationOperation,
  "helpdesk.read": helpdeskRead,
  "helpdesk.entries.create": helpdeskEntryCreate,
  "helpdesk.entries.update": helpdeskEntryUpdate,
  "helpdesk.entries.delete": helpdeskEntryDelete,
  "helpdesk.contacts.create": helpdeskContactCreate,
  "helpdesk.contacts.update": helpdeskContactUpdate,
  "helpdesk.contacts.delete": helpdeskContactDelete,
  "helpdesk.contacts.merge": helpdeskContactMerge,
  "helpdesk.categories.create": helpdeskCategoryCreate,
  "helpdesk.categories.update": helpdeskCategoryUpdate,
  "helpdesk.categories.delete": helpdeskCategoryDelete,
  "helpdesk.categories.reorder": helpdeskCategoryReorder,
  "departments.create": departmentCreate,
  "departments.update": departmentUpdate,
  "departments.delete": departmentDelete,
  "departments.reorder": departmentReorder,
  "publication.push.all": retiredPublicationOperation,
  "profile.update.deprecated": () => {
    throw new PublicOperationError(
      "OPERATION_RETIRED",
      "La actualización de perfil heredada fue retirada.",
    );
  },
  "publicadas.list": publicadasList,
  "sujetosPasivos.list": sujetosPasivosList,
  "sujetosPasivos.incorporacionesList": sujetosPasivosIncorporacionesList,
  "sujetosPasivos.search": sujetosPasivosSearch,
  "reports.sequence.consume": reportSequenceConsume,
  "reports.sequence.get": reportSequenceGet,
  "reports.sequence.set": reportSequenceSet,
  "solicitudes.list": solicitudesList,
  "solicitudes.tabCounts": solicitudesTabCounts,
  "publisher.credential.import": publisherCredentialImport,
  "publisher.credential.status": publisherCredentialStatus,
  "sync.history.list": synchronizationHistory,
  "sync.status.get": synchronizationStatus,
  "users.represented.list": authRepresentationsList,
  "users.remote.publish": publishSnapshot("users"),
  "users.remote.sync": synchronizeSnapshot("users"),
  "telemetry.log": telemetryLog,
  "viajes.list": viajesList,
};
