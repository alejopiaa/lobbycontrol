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
    private readonly bootstrapDirectory?: (
      account: AuthenticatedAccount,
      signal: AbortSignal,
    ) => Promise<void>,
  ) {}

  public async authorize(
    account: AuthenticatedAccount,
    signal: AbortSignal = new AbortController().signal,
  ): Promise<InternalAuthorization | null> {
    let value: unknown;
    try {
      value = await this.persistence.request({
        operation: "identity-authorize",
        rootDirectory: this.persistenceRoot,
        email: account.email,
      });
    } catch (error) {
      // Si no hay generación activa aún, intenta descargar las bases iniciales y reintenta la autorización.
      const missingGeneration =
        error instanceof Error && error.message.startsWith("NO_ACTIVE_GENERATION");
      if (missingGeneration && this.bootstrapDirectory) {
        try {
          await this.bootstrapDirectory(account, signal);
          value = await this.persistence.request({
            operation: "identity-authorize",
            rootDirectory: this.persistenceRoot,
            email: account.email,
          });
        } catch (bootstrapError) {
          if (bootstrapError instanceof IdentityError) {
            throw bootstrapError;
          }
          if (bootstrapError instanceof Error) {
            const errorCode =
              "code" in bootstrapError && typeof bootstrapError.code === "string"
                ? bootstrapError.code
                : (/^(SIGNATURE_INVALID|GENERATION_ROLLBACK|PUBLICATION_CANCELLED):/.exec(
                    bootstrapError.message,
                  )?.[1] ?? null);
            if (errorCode === "PUBLICATION_CANCELLED") {
              throw new IdentityError("AUTH_CANCELLED", "Se canceló la autenticación.");
            }
            if (errorCode === "SIGNATURE_INVALID" || errorCode === "GENERATION_ROLLBACK") {
              throw new IdentityError(errorCode, bootstrapError.message, false);
            }
          }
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

/** Contrato mínimo de transporte HTTP hacia SharePoint expuesto por el runtime de identidad. */
export interface SharePointHttpClient {
  /**
   * Envía una solicitud HTTPS autenticada al origen SharePoint configurado.
   *
   * @param url - URL destino dentro del origen autorizado.
   * @param init - Opciones de solicitud con soporte opcional de `duplex` para streams.
   * @param signal - Señal opcional de cancelación.
   * @returns Respuesta HTTP de la solicitud.
   */
  request(
    url: string | URL,
    init?: RequestInit & { readonly duplex?: "half" },
    signal?: AbortSignal,
  ): Promise<Response>;
}

/** Superficie de identidad y cliente remoto inicializada para el proceso principal. */
export interface IdentityRuntime {
  /** Servicio canónico de autenticación, autorización y representaciones. */
  readonly session: CanonicalSessionService;
  /** Consulta si el directorio local de usuarios tiene una generación activa y cuántos registros contiene. */
  readonly directoryStatus: () => Promise<{
    readonly initialized: boolean;
    readonly state: "ready" | "missing" | "error";
    readonly userCount?: number;
  }>;
  /** Fábrica que entrega un cliente HTTP autenticado hacia SharePoint. */
  readonly sharePoint: () => SharePointHttpClient;
}

/** Opciones de extensión al inicializar el runtime de identidad. */
export interface IdentityRuntimeOptions {
  /** Autorizador adicional requerido para habilitar operaciones de publicación. */
  readonly publicationAuthorizer?: PublicationAuthorizer;
  /** Hook ejecutado automáticamente cuando no existe una generación local de bases al autenticar. */
  readonly bootstrapDirectory?: (
    fetchClient: SharePointHttpClient,
    signal: AbortSignal,
  ) => Promise<void>;
}

/**
 * Inicializa el runtime de identidad en modo MSAL (si existen credenciales Entra) o SSO aislado de Electron.
 *
 * @param persistence - Cliente IPC hacia el proceso aislado de persistencia.
 * @param persistenceRoot - Directorio raíz de perfiles y generaciones activas.
 * @param options - Opciones de autorización de publicación y bootstrap inicial.
 * @returns Runtime congelado con sesión, estado de directorio y fábrica de cliente SharePoint.
 */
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
      ? async (account: AuthenticatedAccount, signal: AbortSignal) => {
          const current = getConfiguration();
          const bootstrapClient: SharePointHttpClient = {
            request: async (url, init = {}, requestSignal) => {
              const target = new URL(url);
              if (
                target.origin !== current.sharePointOrigin ||
                target.protocol !== "https:" ||
                target.username ||
                target.password
              ) {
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
              const effectiveSignal = requestSignal ?? init.signal ?? signal;
              const token = await provider.accessToken(account.account, effectiveSignal);
              const headers = new Headers(init.headers);
              headers.set("Authorization", `Bearer ${token}`);
              return fetch(target.toString(), {
                method,
                headers,
                redirect: "error",
                cache: "no-store",
                signal: effectiveSignal,
              });
            },
          };
          await options.bootstrapDirectory!(bootstrapClient, signal);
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
    // Restringe el cliente de bootstrap a lecturas HTTPS para evitar escrituras previas a la autorización.
    const bootstrapForSso = options?.bootstrapDirectory
      ? async (_account: AuthenticatedAccount, signal: AbortSignal) => {
          const bootstrapClient: SharePointHttpClient = {
            request: async (url, init = {}, requestSignal) => {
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
              ssoProvider.assertActiveSession();
              const effectiveSignal = requestSignal ?? init.signal ?? signal;
              const headers = new Headers(init.headers);
              headers.set("X-FORMS_BASED_AUTH_ACCEPTED", "f");
              return ssoProvider.getSessionFetcher()(target.toString(), {
                method,
                headers: Object.fromEntries(headers.entries()),
                credentials: "include",
                redirect: "error",
                cache: "no-store",
                signal: effectiveSignal,
              });
            },
          };
          await options.bootstrapDirectory!(bootstrapClient, signal);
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
