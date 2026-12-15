import { app } from "electron";
import path from "node:path";
import { createIdentityRuntime, type IdentityRuntime } from "./identity/runtime.js";
import { PersistenceUtilityClient } from "./persistence-client.js";
import { createDefaultPublisherSecurity } from "./publication/publisher-trust.js";
import {
  bootstrapInitialSnapshots,
  createPublicationRuntime,
  type PublicationRuntime,
} from "./publication/runtime.js";

/** Contenedor singleton de los servicios principales inicializados durante el arranque. */
export interface ServiceRuntime {
  /** Marcador literal que garantiza que el runtime completó su fase de arranque. */
  readonly initialized: true;
  /** Cliente IPC hacia el `utilityProcess` aislado de persistencia. */
  readonly persistence: PersistenceUtilityClient;
  /** Directorio raíz bajo `userData` donde se almacenan perfiles y generaciones SQLite. */
  readonly persistenceRoot: string;
  /** Runtime de autenticación, sesión y cliente SharePoint autorizado. */
  readonly identity: IdentityRuntime;
  /** Runtime de sincronización y publicación de snapshots y mutaciones. */
  readonly publication: PublicationRuntime;
}

let runtime: ServiceRuntime | null = null;
let initPromise: Promise<ServiceRuntime> | null = null;
let shutdownPromise: Promise<void> | null = null;

/**
 * Inicializa de forma idempotente persistencia, recuperación de generaciones, identidad y publicación.
 *
 * @returns Instancia singleton congelada de `ServiceRuntime`.
 */
export async function initializeServices(): Promise<ServiceRuntime> {
  if (runtime) return runtime;
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const persistence = new PersistenceUtilityClient();
    await persistence.start();
    try {
      const persistenceRoot = path.join(app.getPath("userData"), "persistence");
      // Ejecuta recuperación de posibles transacciones incompletas antes de habilitar identidad y consultas.
      await persistence.request({ operation: "recover", rootDirectory: persistenceRoot });
      const security = createDefaultPublisherSecurity();
      const identity = createIdentityRuntime(persistence, persistenceRoot, {
        publicationAuthorizer: {
          canPublish: async (account, authorization) => {
            if (authorization.role !== "Administrador") return false;
            const status = await security.vault.status(account.email, "users");
            return status.credentialReady;
          },
        },
        bootstrapDirectory: (fetchClient, signal) =>
          bootstrapInitialSnapshots(
            fetchClient,
            security.trust,
            persistence,
            persistenceRoot,
            signal,
          ),
      });
      const publication = createPublicationRuntime(
        identity,
        persistence,
        persistenceRoot,
        security,
      );
      const initialized = Object.freeze({
        initialized: true as const,
        persistence,
        persistenceRoot,
        identity,
        publication,
      });
      runtime = initialized;
      return initialized;
    } catch (error) {
      persistence.stop();
      throw error;
    }
  })().finally(() => {
    initPromise = null;
  });
  return initPromise;
}

/**
 * Obtiene la instancia ya inicializada de los servicios principales.
 *
 * @returns Runtime activo de servicios.
 * @throws Si se invoca antes de completar `initializeServices`.
 */
export function getServiceRuntime(): ServiceRuntime {
  if (!runtime) throw new Error("Los servicios todavía no están inicializados.");
  return runtime;
}

/**
 * Cierra la sesión activa, detiene el `utilityProcess` de persistencia y limpia el singleton de servicios.
 */
export async function shutdownServices(): Promise<void> {
  if (shutdownPromise) return shutdownPromise;
  shutdownPromise = (async () => {
    const current = runtime;
    runtime = null;
    initPromise = null;
    if (!current) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const logoutTask = current.identity.session.logout().catch(() => undefined);
      const timeoutTask = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, 3_000);
      });
      await Promise.race([logoutTask, timeoutTask]);
    } finally {
      if (timer !== null) clearTimeout(timer);
      current.persistence.stop();
    }
  })().finally(() => {
    shutdownPromise = null;
  });
  return shutdownPromise;
}
