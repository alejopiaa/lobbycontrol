import {
  AuthError,
  InteractionRequiredAuthError,
  LogLevel,
  PublicClientApplication,
  type AccountInfo,
  type IPublicClientApplication,
} from "@azure/msal-node";
import { EncryptedMsalCachePlugin } from "./encrypted-cache.js";
import {
  IdentityError,
  type AuthenticatedAccount,
  type IdentityConfiguration,
  type IdentityProvider,
} from "./types.js";

/** Puerto mínimo para delegar la apertura de URLs de autenticación en el navegador del sistema. */
export interface SystemBrowserPort {
  openExternal(url: string): Promise<void>;
}

function publicMsalError(error: unknown): IdentityError {
  if (error instanceof IdentityError) return error;
  if (error instanceof InteractionRequiredAuthError) {
    return new IdentityError("AUTH_REAUTH_REQUIRED", "Debes volver a iniciar sesión.", true);
  }
  if (error instanceof AuthError) {
    const network = /network|temporarily_unavailable|timeout/i.test(error.errorCode);
    return new IdentityError(
      network ? "AUTH_NETWORK_UNAVAILABLE" : "AUTH_PROVIDER_FAILED",
      network
        ? "No fue posible contactar al servicio de autenticación."
        : "Microsoft no pudo completar la autenticación.",
      network,
    );
  }
  return new IdentityError("AUTH_PROVIDER_FAILED", "No fue posible completar la autenticación.");
}

function asAuthenticatedAccount(
  result: Awaited<ReturnType<IPublicClientApplication["acquireTokenInteractive"]>>,
  tenantId: string,
): AuthenticatedAccount {
  const account = result.account;
  const email = account?.username.trim().toLowerCase();
  if (!account || !email || result.tenantId !== tenantId || account.tenantId !== tenantId) {
    throw new IdentityError(
      "AUTH_TENANT_INVALID",
      "La identidad autenticada no pertenece al directorio permitido.",
    );
  }
  if (!result.expiresOn) {
    throw new IdentityError(
      "AUTH_RESPONSE_INVALID",
      "Microsoft no informó la expiración del acceso.",
    );
  }
  return Object.freeze({
    account,
    email,
    displayName: account.name?.trim() || email,
    tenantId,
    expiresAt: result.expiresOn.toISOString(),
  });
}

// Desacopla una promesa no cancelable nativamente y limpia sesión si resuelve después de abortar.
async function abortable<T>(
  operation: Promise<T>,
  signal: AbortSignal,
  onLateResult: (value: T) => Promise<void>,
): Promise<T> {
  if (signal.aborted) {
    void operation.then(
      (value) => onLateResult(value).catch(() => undefined),
      () => undefined,
    );
    throw new IdentityError("AUTH_CANCELLED", "Se canceló la autenticación.");
  }
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const abort = () => {
      if (settled) return;
      settled = true;
      reject(new IdentityError("AUTH_CANCELLED", "Se canceló la autenticación."));
    };
    signal.addEventListener("abort", abort, { once: true });
    operation.then(
      (value) => {
        signal.removeEventListener("abort", abort);
        if (settled) {
          void onLateResult(value).catch(() => undefined);
          return;
        }
        settled = true;
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", abort);
        if (settled) return;
        settled = true;
        reject(error);
      },
    );
  });
}

/** Implementación de {@link IdentityProvider} basada en MSAL Node y caché cifrada en disco. */
export class MsalNodeIdentityProvider implements IdentityProvider {
  private readonly client: IPublicClientApplication;

  public constructor(
    private readonly configuration: IdentityConfiguration,
    private readonly cache: EncryptedMsalCachePlugin,
    private readonly browser: SystemBrowserPort,
    client?: IPublicClientApplication,
  ) {
    this.client =
      client ??
      new PublicClientApplication({
        auth: {
          clientId: configuration.clientId,
          authority: configuration.authority,
        },
        cache: { cachePlugin: cache },
        system: {
          disableInternalRetries: false,
          loggerOptions: {
            logLevel: LogLevel.Error,
            // Evita exponer correos o tokens en logs de MSAL.
            piiLoggingEnabled: false,
            loggerCallback: () => undefined,
          },
        },
      });
  }

  /** Ejecuta el flujo interactivo SSO validando origen de redirección, tenant y cancelación. */
  public async authenticate(signal: AbortSignal): Promise<AuthenticatedAccount> {
    if (signal.aborted) throw new IdentityError("AUTH_CANCELLED", "Se canceló la autenticación.");
    await this.cache.assertAvailable();
    if (signal.aborted) throw new IdentityError("AUTH_CANCELLED", "Se canceló la autenticación.");
    const operation = this.client.acquireTokenInteractive({
      scopes: [...this.configuration.scopes],
      prompt: "select_account",
      ...(this.configuration.preferredPort === undefined
        ? {}
        : { preferredPort: this.configuration.preferredPort }),
      openBrowser: async (rawUrl) => {
        const url = new URL(rawUrl);
        const authority = new URL(this.configuration.authority);
        // Bloquea redirecciones fuera del authority HTTPS configurado antes de invocar shell externo.
        if (url.protocol !== "https:" || url.origin !== authority.origin) {
          throw new IdentityError(
            "AUTH_REDIRECT_INVALID",
            "Se rechazó un destino de autenticación inesperado.",
          );
        }
        await this.browser.openExternal(url.toString());
      },
    });
    try {
      const result = await abortable(operation, signal, async (late) => {
        if (late.account) await this.client.signOut({ account: late.account });
      });
      return asAuthenticatedAccount(result, this.configuration.tenantId);
    } catch (error) {
      throw publicMsalError(error);
    }
  }

  /** Renueva silenciosamente las credenciales de la cuenta autenticada usando tokens en caché. */
  public async refresh(account: AccountInfo, signal: AbortSignal): Promise<AuthenticatedAccount> {
    if (signal.aborted) throw new IdentityError("AUTH_CANCELLED", "Se canceló la renovación.");
    try {
      const result = await abortable(
        this.client.acquireTokenSilent({
          account,
          scopes: [...this.configuration.scopes],
          forceRefresh: false,
        }),
        signal,
        async () => undefined,
      );
      if (signal.aborted) throw new IdentityError("AUTH_CANCELLED", "Se canceló la renovación.");
      return asAuthenticatedAccount(result, this.configuration.tenantId);
    } catch (error) {
      throw publicMsalError(error);
    }
  }

  /** Obtiene un access token silencioso vigente para consumir recursos autorizados. */
  public async accessToken(account: AccountInfo, signal: AbortSignal): Promise<string> {
    if (signal.aborted) throw new IdentityError("AUTH_CANCELLED", "Se canceló la solicitud.");
    try {
      const result = await abortable(
        this.client.acquireTokenSilent({
          account,
          scopes: [...this.configuration.scopes],
          forceRefresh: false,
        }),
        signal,
        async () => undefined,
      );
      if (signal.aborted) throw new IdentityError("AUTH_CANCELLED", "Se canceló la solicitud.");
      if (!result.accessToken) {
        throw new IdentityError("AUTH_RESPONSE_INVALID", "Microsoft no entregó acceso al recurso.");
      }
      return result.accessToken;
    } catch (error) {
      throw publicMsalError(error);
    }
  }

  /** Cierra la sesión en MSAL y garantiza limpiar la caché cifrada incluso si falla el sign-out remoto. */
  public async signOut(account: AccountInfo): Promise<void> {
    try {
      await this.client.signOut({ account });
    } finally {
      this.cache.clear();
    }
  }

  public async clearCache(): Promise<void> {
    this.cache.clear();
  }
}

/**
 * Decorador que difiere la construcción del proveedor MSAL hasta el primer uso real.
 * Evita leer configuración o inicializar llaveros del sistema durante el arranque sin red.
 */
export class LazyIdentityProvider implements IdentityProvider {
  private provider: IdentityProvider | null = null;

  public constructor(private readonly factory: () => IdentityProvider) {}

  public authenticate(signal: AbortSignal): Promise<AuthenticatedAccount> {
    return this.get().authenticate(signal);
  }

  public refresh(account: AccountInfo, signal: AbortSignal): Promise<AuthenticatedAccount> {
    return this.get().refresh(account, signal);
  }

  public accessToken(account: AccountInfo, signal: AbortSignal): Promise<string> {
    return this.get().accessToken(account, signal);
  }

  public signOut(account: AccountInfo): Promise<void> {
    return this.get().signOut(account);
  }

  public async clearCache(): Promise<void> {
    if (this.provider) await this.provider.clearCache();
  }

  private get(): IdentityProvider {
    this.provider ??= this.factory();
    return this.provider;
  }
}
