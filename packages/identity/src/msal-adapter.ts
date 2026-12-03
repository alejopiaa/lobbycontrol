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

async function abortable<T>(
  operation: Promise<T>,
  signal: AbortSignal,
  onLateResult: (value: T) => Promise<void>,
): Promise<T> {
  if (signal.aborted) {
    void operation.then(onLateResult, () => undefined);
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
          void onLateResult(value);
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
            piiLoggingEnabled: false,
            loggerCallback: () => undefined,
          },
        },
      });
  }

  public async authenticate(signal: AbortSignal): Promise<AuthenticatedAccount> {
    await this.cache.assertAvailable();
    const operation = this.client.acquireTokenInteractive({
      scopes: [...this.configuration.scopes],
      prompt: "select_account",
      ...(this.configuration.preferredPort === undefined
        ? {}
        : { preferredPort: this.configuration.preferredPort }),
      openBrowser: async (rawUrl) => {
        const url = new URL(rawUrl);
        const authority = new URL(this.configuration.authority);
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

  public async refresh(account: AccountInfo, signal: AbortSignal): Promise<AuthenticatedAccount> {
    if (signal.aborted) throw new IdentityError("AUTH_CANCELLED", "Se canceló la renovación.");
    try {
      const result = await this.client.acquireTokenSilent({
        account,
        scopes: [...this.configuration.scopes],
        forceRefresh: false,
      });
      if (signal.aborted) throw new IdentityError("AUTH_CANCELLED", "Se canceló la renovación.");
      return asAuthenticatedAccount(result, this.configuration.tenantId);
    } catch (error) {
      throw publicMsalError(error);
    }
  }

  public async accessToken(account: AccountInfo, signal: AbortSignal): Promise<string> {
    if (signal.aborted) throw new IdentityError("AUTH_CANCELLED", "Se canceló la solicitud.");
    try {
      const result = await this.client.acquireTokenSilent({
        account,
        scopes: [...this.configuration.scopes],
        forceRefresh: false,
      });
      if (signal.aborted) throw new IdentityError("AUTH_CANCELLED", "Se canceló la solicitud.");
      if (!result.accessToken) {
        throw new IdentityError("AUTH_RESPONSE_INVALID", "Microsoft no entregó acceso al recurso.");
      }
      return result.accessToken;
    } catch (error) {
      throw publicMsalError(error);
    }
  }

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
