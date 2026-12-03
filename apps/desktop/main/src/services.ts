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

/**
 * Inicializa de forma idempotente persistencia, recuperación de generaciones, identidad y publicación.
 *
 * @returns Instancia singleton congelada de `ServiceRuntime`.
 */
export async function initializeServices(): Promise<ServiceRuntime> {
  if (runtime) return runtime;
  const persistence = new PersistenceUtilityClient();
  await persistence.start();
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
    bootstrapDirectory: (fetchClient) =>
      bootstrapInitialSnapshots(
        fetchClient,
        security.trust,
        persistence,
        persistenceRoot,
        new AbortController().signal,
      ),
  });
  const publication = createPublicationRuntime(identity, persistence, persistenceRoot, security);
  runtime = Object.freeze({
    initialized: true,
    persistence,
    persistenceRoot,
    identity,
    publication,
  });
  return runtime;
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
export function shutdownServices(): void {
  void runtime?.identity.session.logout();
  runtime?.persistence.stop();
  runtime = null;
}
