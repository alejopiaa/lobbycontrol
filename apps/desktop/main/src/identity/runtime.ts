import path from "node:path";
import { app, safeStorage, shell } from "electron";
import {
  CanonicalSessionService,
  EncryptedMsalCachePlugin,
  INTERNAL_ROLES,
  IdentityError,
  LazyIdentityProvider,
  MsalNodeIdentityProvider,
  SharePointTokenAdapter,
  parseIdentityConfiguration,
  type AuthenticatedAccount,
  type ActiveRepresentation,
  type IdentityAuthorizer,
  type InternalAuthorization,
  type InternalRole,
  type PublicationAuthorizer,
} from "@lobbycontrol/identity";
import type { PersistenceUtilityClient } from "../persistence-client.js";
import {
  ElectronSharePointHttpAdapter,
  ElectronSharePointSsoProvider,
  parseElectronSsoConfiguration,
} from "./electron-sso.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

class PersistenceIdentityAuthorizer implements IdentityAuthorizer {
  public constructor(
    private readonly persistence: PersistenceUtilityClient,
    private readonly persistenceRoot: string,
    private readonly bootstrapDirectory?: (account: AuthenticatedAccount) => Promise<void>,
  ) {}

  public async authorize(account: AuthenticatedAccount): Promise<InternalAuthorization | null> {
    let value: unknown;
    try {
      value = await this.persistence.request({
        operation: "identity-authorize",
        rootDirectory: this.persistenceRoot,
        email: account.email,
      });
    } catch (error) {
      const missingGeneration =
        error instanceof Error && error.message.startsWith("NO_ACTIVE_GENERATION");
      if (missingGeneration && this.bootstrapDirectory) {
        try {
          await this.bootstrapDirectory(account);
          value = await this.persistence.request({
            operation: "identity-authorize",
            rootDirectory: this.persistenceRoot,
            email: account.email,
          });
        } catch {
          throw new IdentityError(
            "AUTH_DIRECTORY_UNAVAILABLE",
            "No fue posible descargar las bases iniciales verificadas desde SharePoint.",
            true,
          );
        }
      } else {
        throw new IdentityError(
          "AUTH_DIRECTORY_UNAVAILABLE",
          "El directorio local de usuarios no está disponible.",
          true,
        );
      }
    }
    return this.parse(value, account.email);
  }

  public async switchRepresentation(
    account: AuthenticatedAccount,
    authorization: InternalAuthorization,
    target: { readonly rut: string; readonly name: string } | null,
  ): Promise<InternalAuthorization | null> {
    let value: unknown;
    try {
      value = await this.persistence.request({
        operation: "identity-switch-representation",
        rootDirectory: this.persistenceRoot,
        email: account.email,
        targetRut: target?.rut ?? null,
        targetName: target?.name ?? null,
      });
    } catch {
      throw new IdentityError(
        "AUTH_DIRECTORY_UNAVAILABLE",
        "El directorio local de usuarios no está disponible.",
        true,
      );
    }
    const parsed = this.parse(value, account.email);
    return parsed?.userId === authorization.userId ? parsed : null;
  }

  public async listRepresentations(
    account: AuthenticatedAccount,
    _authorization: InternalAuthorization,
  ): Promise<readonly ActiveRepresentation[]> {
    let value: unknown;
    try {
      value = await this.persistence.request({
        operation: "identity-list-representations",
        rootDirectory: this.persistenceRoot,
        email: account.email,
      });
    } catch {
      throw new IdentityError(
        "AUTH_DIRECTORY_UNAVAILABLE",
        "El directorio local de usuarios no está disponible.",
        true,
      );
    }
    if (
      !Array.isArray(value) ||
      value.length > 10_000 ||
      value.some(
        (item) =>
          !isRecord(item) ||
          typeof item.rut !== "string" ||
          typeof item.name !== "string" ||
          item.rut.length === 0 ||
          item.name.length === 0,
      )
    ) {
      throw new IdentityError(
        "AUTH_DIRECTORY_INVALID",
        "El directorio local devolvió representaciones inválidas.",
      );
    }
    return value.map((item) => {
      const record = item as { readonly rut: string; readonly name: string };
      return Object.freeze({ rut: record.rut, name: record.name });
    });
  }

  private parse(value: unknown, email: string): InternalAuthorization | null {
    if (value === null) return null;
    if (
      !isRecord(value) ||
      typeof value.userId !== "string" ||
      typeof value.email !== "string" ||
      typeof value.role !== "string" ||
      !INTERNAL_ROLES.includes(value.role as InternalRole) ||
      value.email.trim().toLowerCase() !== email ||
      !(
        (value.representedRut === null && value.representedName === null) ||
        (typeof value.representedRut === "string" && typeof value.representedName === "string")
      )
    ) {
      return null;
    }
    return Object.freeze({
      userId: value.userId,
      role: value.role as InternalRole,
      representation:
        typeof value.representedRut === "string" && typeof value.representedName === "string"
          ? { rut: value.representedRut, name: value.representedName }
          : null,
    });
  }
}

class VaultPublicationAuthorizer implements PublicationAuthorizer {
  public constructor(private readonly authorizer?: PublicationAuthorizer) {}

  public async canPublish(
    account: AuthenticatedAccount,
    authorization: InternalAuthorization,
  ): Promise<boolean> {
    if (authorization.role !== "Administrador" || !this.authorizer) return false;
    return this.authorizer.canPublish(account, authorization);
  }
}

export interface SharePointHttpClient {
  request(
    url: string | URL,
    init?: RequestInit & { readonly duplex?: "half" },
    signal?: AbortSignal,
  ): Promise<Response>;
}

export interface IdentityRuntime {
  readonly session: CanonicalSessionService;
  readonly directoryStatus: () => Promise<{
    readonly initialized: boolean;
    readonly state: "ready" | "missing" | "error";
    readonly userCount?: number;
  }>;
  readonly sharePoint: () => SharePointHttpClient;
}

export interface IdentityRuntimeOptions {
  readonly publicationAuthorizer?: PublicationAuthorizer;
  readonly bootstrapDirectory?: (fetchClient: SharePointHttpClient) => Promise<void>;
}

export function createIdentityRuntime(
  persistence: PersistenceUtilityClient,
  persistenceRoot: string,
  options?: IdentityRuntimeOptions,
): IdentityRuntime {
  const publicationAuthorizer = new VaultPublicationAuthorizer(options?.publicationAuthorizer);
  const hasEntraConfig = Boolean(
    process.env.LOBBY_ENTRA_CLIENT_ID?.trim() && process.env.LOBBY_ENTRA_TENANT_ID?.trim(),
  );

  let session: CanonicalSessionService;
  let sharePointFactory: () => SharePointHttpClient;

  if (hasEntraConfig) {
    const cache = new EncryptedMsalCachePlugin(
      path.join(app.getPath("userData"), "identity", "msal-cache.bin"),
      safeStorage,
    );
    let configuration: ReturnType<typeof parseIdentityConfiguration> | null = null;
    const getConfiguration = () => {
      configuration ??= parseIdentityConfiguration(process.env);
      return configuration;
    };
    const provider = new LazyIdentityProvider(() => {
      const current = getConfiguration();
      return new MsalNodeIdentityProvider(current, cache, {
        openExternal: (url) => shell.openExternal(url),
      });
    });
    const bootstrapForAccount = options?.bootstrapDirectory
      ? async (account: AuthenticatedAccount) => {
          const current = getConfiguration();
          const bootstrapClient: SharePointHttpClient = {
            request: async (url, init = {}, signal) => {
              const target = new URL(url);
              if (target.origin !== current.sharePointOrigin || target.protocol !== "https:") {
                throw new IdentityError(
                  "REMOTE_TARGET_INVALID",
                  "El destino remoto no está permitido.",
                );
              }
              const effectiveSignal = signal ?? init.signal ?? new AbortController().signal;
              const token = await provider.accessToken(account.account, effectiveSignal);
              const headers = new Headers(init.headers);
              headers.set("Authorization", `Bearer ${token}`);
              return fetch(target.toString(), {
                ...init,
                headers,
                redirect: "error",
                cache: "no-store",
                signal: effectiveSignal,
              });
            },
          };
          await options.bootstrapDirectory!(bootstrapClient);
        }
      : undefined;
    session = new CanonicalSessionService(
      provider,
      new PersistenceIdentityAuthorizer(persistence, persistenceRoot, bootstrapForAccount),
      publicationAuthorizer,
    );
    sharePointFactory = () => {
      const current = getConfiguration();
      return new SharePointTokenAdapter(current.sharePointOrigin, session);
    };
  } else {
    const ssoConfig = parseElectronSsoConfiguration(process.env);
    const ssoProvider = new ElectronSharePointSsoProvider(
      ssoConfig,
      path.join(app.getPath("userData"), "identity", "sso-session.bin"),
      safeStorage,
    );
    const bootstrapForSso = options?.bootstrapDirectory
      ? async () => {
          const bootstrapClient: SharePointHttpClient = {
            request: async (url, init = {}, signal) => {
              const target = new URL(url);
              if (target.origin !== ssoConfig.sharePointOrigin || target.protocol !== "https:") {
                throw new IdentityError(
                  "REMOTE_TARGET_INVALID",
                  "El destino remoto no está permitido.",
                );
              }
              const method = (init.method || "GET").toUpperCase();
              if (method !== "GET" && method !== "HEAD") {
                throw new IdentityError(
                  "REMOTE_METHOD_FORBIDDEN",
                  "El bootstrap inicial solo permite lecturas.",
                );
              }
              const effectiveSignal = signal ?? init.signal ?? new AbortController().signal;
              const headers = new Headers(init.headers);
              headers.set("Cookie", ssoProvider.getActiveCookieHeader());
              headers.set("X-FORMS_BASED_AUTH_ACCEPTED", "f");
              return ssoProvider.getSessionFetcher()(target.toString(), {
                method,
                headers: Object.fromEntries(headers.entries()),
                redirect: "error",
                cache: "no-store",
                signal: effectiveSignal,
              });
            },
          };
          await options.bootstrapDirectory!(bootstrapClient);
        }
      : undefined;
    session = new CanonicalSessionService(
      ssoProvider,
      new PersistenceIdentityAuthorizer(persistence, persistenceRoot, bootstrapForSso),
      publicationAuthorizer,
    );
    sharePointFactory = () =>
      new ElectronSharePointHttpAdapter(ssoConfig.sharePointOrigin, session, ssoProvider);
  }

  return Object.freeze({
    session,
    directoryStatus: async () => {
      try {
        const value = await persistence.request({
          operation: "identity-directory-status",
          rootDirectory: persistenceRoot,
        });
        if (!isRecord(value) || typeof value.userCount !== "number") {
          return { initialized: false, state: "error" } as const;
        }
        return { initialized: true, state: "ready", userCount: value.userCount } as const;
      } catch (error) {
        return {
          initialized: false,
          state:
            error instanceof Error && error.message.startsWith("NO_ACTIVE_GENERATION")
              ? "missing"
              : "error",
        } as const;
      }
    },
    sharePoint: sharePointFactory,
  });
}
