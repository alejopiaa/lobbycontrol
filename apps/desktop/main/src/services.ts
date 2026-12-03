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

export interface ServiceRuntime {
  readonly initialized: true;
  readonly persistence: PersistenceUtilityClient;
  readonly persistenceRoot: string;
  readonly identity: IdentityRuntime;
  readonly publication: PublicationRuntime;
}

let runtime: ServiceRuntime | null = null;

export async function initializeServices(): Promise<ServiceRuntime> {
  if (runtime) return runtime;
  const persistence = new PersistenceUtilityClient();
  await persistence.start();
  const persistenceRoot = path.join(app.getPath("userData"), "persistence");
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

export function getServiceRuntime(): ServiceRuntime {
  if (!runtime) throw new Error("Los servicios todavía no están inicializados.");
  return runtime;
}

export function shutdownServices(): void {
  void runtime?.identity.session.logout();
  runtime?.persistence.stop();
  runtime = null;
}
