import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { AccountInfo } from "@azure/msal-node";
import { BrowserWindow, session, type Session } from "electron";
import {
  CanonicalSessionService,
  IdentityError,
  type AuthenticatedAccount,
  type IdentityProvider,
  type SafeStoragePort,
} from "@lobbycontrol/identity";
import { resolveWindowIcon } from "../security-policy.js";

const MICROSOFT_LOGIN_HOSTS = new Set([
  "login.microsoftonline.com",
  "login.microsoft.com",
  "login.live.com",
  "login.windows.net",
  "account.activedirectory.windowsazure.com",
]);

const SESSION_DURATION_MS = 8 * 60 * 60 * 1000;
const LOGIN_TIMEOUT_MS = 180_000;

export interface ElectronSsoConfiguration {
  readonly sharePointOrigin: string;
  readonly sharePointSiteUrl: string;
  readonly allowedHosts: ReadonlySet<string>;
}

interface ActiveSsoState {
  readonly cookieHeader: string;
  readonly email: string;
  readonly displayName: string;
}

interface PersistedSsoState {
  readonly schemaVersion: 1;
  readonly origin: string;
  readonly email: string;
  readonly displayName: string;
  readonly cookieHeader: string;
  readonly expiresAt: string;
}

function parseTrustedHttps(rawUrl: string, allowedHosts: ReadonlySet<string>): URL | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
    if (parsed.port && parsed.port !== "443") return null;
    return allowedHosts.has(parsed.hostname.toLowerCase()) ? parsed : null;
  } catch {
    return null;
  }
}

export function parseElectronSsoConfiguration(
  environment: NodeJS.ProcessEnv,
): ElectronSsoConfiguration {
  const folder = environment.LOBBY_SHAREPOINT_FOLDER_PATH?.trim();
  const originRaw = environment.LOBBY_SHAREPOINT_ORIGIN?.trim() || "https://immaipu.sharepoint.com";
  let originUrl: URL;
  try {
    originUrl = new URL(originRaw);
  } catch {
    throw new IdentityError("AUTH_CONFIGURATION_INVALID", "LOBBY_SHAREPOINT_ORIGIN no es válida.");
  }
  if (originUrl.protocol !== "https:" || originUrl.username || originUrl.password) {
    throw new IdentityError(
      "AUTH_CONFIGURATION_INVALID",
      "El origen SharePoint debe usar HTTPS sin credenciales.",
    );
  }
  const sharePointOrigin = originUrl.origin;

  const inferredSiteMatch = folder ? /^(\/(?:sites|teams)\/[^/]+)(?:\/|$)/.exec(folder) : null;
  const rawSiteUrl =
    environment.LOBBY_SHAREPOINT_SITE_URL?.trim() ||
    (inferredSiteMatch
      ? `${sharePointOrigin}${inferredSiteMatch[1]}`
      : `${sharePointOrigin}/sites/SECMU`);
  let siteUrl: URL;
  try {
    siteUrl = new URL(rawSiteUrl);
  } catch {
    throw new IdentityError(
      "AUTH_CONFIGURATION_INVALID",
      "LOBBY_SHAREPOINT_SITE_URL no es válida.",
    );
  }
  if (siteUrl.origin !== sharePointOrigin || siteUrl.protocol !== "https:") {
    throw new IdentityError(
      "AUTH_CONFIGURATION_INVALID",
      "LOBBY_SHAREPOINT_SITE_URL debe pertenecer al mismo origen HTTPS de SharePoint.",
    );
  }

  const allowedHosts = new Set<string>(MICROSOFT_LOGIN_HOSTS);
  allowedHosts.add(siteUrl.hostname.toLowerCase());
  const loginOverride = environment.LOBBY_SHAREPOINT_LOGIN_URL?.trim();
  if (loginOverride) {
    try {
      const parsedLogin = new URL(loginOverride);
      if (parsedLogin.protocol === "https:" && !parsedLogin.username && !parsedLogin.password) {
        allowedHosts.add(parsedLogin.hostname.toLowerCase());
      }
    } catch {
      // Ignorar URL adicional malformada
    }
  }

  return Object.freeze({
    sharePointOrigin,
    sharePointSiteUrl: siteUrl.toString().replace(/\/$/, ""),
    allowedHosts,
  });
}

function lockDownSsoSession(ssoSession: Session): void {
  ssoSession.setPermissionCheckHandler(() => false);
  ssoSession.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  ssoSession.setDevicePermissionHandler(() => false);
  ssoSession.setUSBProtectedClassesHandler(() => []);
}

async function assertSafeStorageAvailable(storage: SafeStoragePort): Promise<void> {
  const available = await storage.isAsyncEncryptionAvailable();
  const backend = storage.getSelectedStorageBackend?.();
  if (!available || backend === "basic_text") {
    throw new IdentityError(
      "AUTH_SECURE_STORAGE_UNAVAILABLE",
      "El almacenamiento seguro del sistema operativo no está disponible.",
    );
  }
}

function accountFromProfile(
  configuration: ElectronSsoConfiguration,
  email: string,
  displayName: string,
): AccountInfo {
  return Object.freeze({
    homeAccountId: email,
    environment: new URL(configuration.sharePointOrigin).hostname,
    tenantId: configuration.sharePointOrigin,
    username: email,
    localAccountId: email,
    name: displayName,
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasReadableStream(
  body: unknown,
): body is { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }> } } {
  return typeof body === "object" && body !== null && "getReader" in body;
}

export class ElectronSharePointSsoProvider implements IdentityProvider {
  private readonly partitionName = `lobbycontrol-sso-${crypto.randomUUID()}`;
  private readonly ssoSession: Session;
  private state: ActiveSsoState | null = null;
  private cachedDigest: { value: string; expiresAt: number } | null = null;

  public constructor(
    private readonly configuration: ElectronSsoConfiguration,
    private readonly cacheFilePath: string,
    private readonly storage: SafeStoragePort,
  ) {
    this.ssoSession = session.fromPartition(this.partitionName);
    lockDownSsoSession(this.ssoSession);
  }

  public getActiveCookieHeader(): string {
    if (!this.state) {
      throw new IdentityError("AUTH_SESSION_EXPIRED", "No existe una sesión activa.");
    }
    return this.state.cookieHeader;
  }

  public getSessionFetcher(): Session["fetch"] {
    return this.ssoSession.fetch.bind(this.ssoSession);
  }

  public async ensureRequestDigest(signal: AbortSignal): Promise<string> {
    if (this.cachedDigest && Date.now() < this.cachedDigest.expiresAt) {
      return this.cachedDigest.value;
    }
    const response = await this.ssoSession.fetch(
      `${this.configuration.sharePointSiteUrl}/_api/contextinfo`,
      {
        method: "POST",
        headers: {
          Cookie: this.getActiveCookieHeader(),
          Accept: "application/json;odata=nometadata",
          "X-FORMS_BASED_AUTH_ACCEPTED": "f",
        },
        body: "",
        redirect: "error",
        cache: "no-store",
        signal,
      },
    );
    if (response.status === 401 || response.status === 403) {
      this.state = null;
      this.cachedDigest = null;
      throw new IdentityError("AUTH_REAUTH_REQUIRED", "Debes volver a iniciar sesión.", true);
    }
    if (!response.ok) {
      throw new IdentityError(
        "AUTH_PROVIDER_FAILED",
        `SharePoint rechazó la solicitud de contexto (${response.status}).`,
        response.status >= 500,
      );
    }
    const raw: unknown = await response.json().catch(() => null);
    const contextInfo = isRecord(raw) && isRecord(raw.d) ? raw.d.GetContextWebInformation : raw;
    const digest = isRecord(contextInfo) ? contextInfo.FormDigestValue : undefined;
    const timeoutSeconds = isRecord(contextInfo)
      ? Number(contextInfo.FormDigestTimeoutSeconds ?? 600)
      : 600;
    if (typeof digest !== "string" || !digest) {
      throw new IdentityError(
        "AUTH_RESPONSE_INVALID",
        "SharePoint no entregó el token de confirmación.",
      );
    }
    const ttlMs =
      Math.max(60, (Number.isFinite(timeoutSeconds) ? timeoutSeconds : 600) - 60) * 1000;
    this.cachedDigest = { value: digest, expiresAt: Date.now() + ttlMs };
    return digest;
  }

  private async verifyCurrentUser(
    cookieHeader: string,
    signal: AbortSignal,
  ): Promise<{ readonly email: string; readonly displayName: string }> {
    const response = await this.ssoSession.fetch(
      `${this.configuration.sharePointSiteUrl}/_api/web/currentuser`,
      {
        method: "GET",
        headers: {
          Cookie: cookieHeader,
          Accept: "application/json;odata=nometadata",
          "X-FORMS_BASED_AUTH_ACCEPTED": "f",
        },
        redirect: "error",
        cache: "no-store",
        signal,
      },
    );
    if (response.status === 401 || response.status === 403) {
      throw new IdentityError("AUTH_REAUTH_REQUIRED", "Debes volver a iniciar sesión.", true);
    }
    if (!response.ok) {
      throw new IdentityError(
        "AUTH_PROVIDER_FAILED",
        "SharePoint no pudo verificar la identidad actual.",
        true,
      );
    }
    const raw: unknown = await response.json().catch(() => null);
    if (!isRecord(raw)) {
      throw new IdentityError(
        "AUTH_RESPONSE_INVALID",
        "SharePoint devolvió un perfil de usuario inválido.",
      );
    }
    const emailCandidate =
      (typeof raw.Email === "string" && raw.Email.trim()) ||
      (typeof raw.UserPrincipalName === "string" && raw.UserPrincipalName.trim()) ||
      (typeof raw.LoginName === "string" && raw.LoginName.includes("|")
        ? raw.LoginName.split("|").pop()?.trim() || ""
        : "");
    const email = emailCandidate.toLowerCase();
    if (!email || !email.includes("@")) {
      throw new IdentityError(
        "AUTH_RESPONSE_INVALID",
        "La sesión Microsoft no informó un correo válido.",
      );
    }
    const displayName =
      typeof raw.Title === "string" && raw.Title.trim().length > 0 ? raw.Title.trim() : email;
    return { email, displayName };
  }

  private async saveEncryptedSession(state: ActiveSsoState, expiresAt: string): Promise<void> {
    await assertSafeStorageAvailable(this.storage);
    const payload: PersistedSsoState = {
      schemaVersion: 1,
      origin: this.configuration.sharePointOrigin,
      email: state.email,
      displayName: state.displayName,
      cookieHeader: state.cookieHeader,
      expiresAt,
    };
    const encrypted = await this.storage.encryptStringAsync(JSON.stringify(payload));
    const directory = path.dirname(this.cacheFilePath);
    await fs.promises.mkdir(directory, { recursive: true });
    const tempPath = `${this.cacheFilePath}.${crypto.randomUUID()}.tmp`;
    await fs.promises.writeFile(tempPath, encrypted, { flag: "wx" });
    await fs.promises.rename(tempPath, this.cacheFilePath);
  }

  private openInteractiveLogin(signal: AbortSignal): Promise<ActiveSsoState> {
    return new Promise<ActiveSsoState>((resolve, reject) => {
      if (signal.aborted) {
        reject(new IdentityError("AUTH_CANCELLED", "Se canceló la autenticación."));
        return;
      }

      const windowIcon = resolveWindowIcon();
      const loginWindow = new BrowserWindow({
        width: 680,
        height: 780,
        center: true,
        show: false,
        title: "LobbyControl — Iniciar sesión con Microsoft",
        autoHideMenuBar: true,
        ...(windowIcon ? { icon: windowIcon } : {}),
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false,
          // Compatibilidad con Kaspersky Endpoint Security sobre ejecutables sin firma Authenticode.
          sandbox: false,
          webSecurity: true,
          allowRunningInsecureContent: false,
          partition: this.partitionName,
        },
      });

      let settled = false;
      let checking = false;
      let pollTimer: NodeJS.Timeout | null = null;
      let globalTimer: NodeJS.Timeout | null = null;

      const cleanup = () => {
        signal.removeEventListener("abort", onAbort);
        if (pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
        if (globalTimer) {
          clearTimeout(globalTimer);
          globalTimer = null;
        }
        if (!loginWindow.isDestroyed()) {
          loginWindow.destroy();
        }
      };

      const finishError = (error: IdentityError) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      };

      const finishSuccess = (result: ActiveSsoState) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(result);
      };

      const onAbort = () => {
        finishError(new IdentityError("AUTH_CANCELLED", "Se canceló la autenticación."));
      };
      signal.addEventListener("abort", onAbort, { once: true });

      globalTimer = setTimeout(() => {
        finishError(
          new IdentityError(
            "AUTH_TIMEOUT",
            "Tiempo de espera agotado al autenticar con Microsoft.",
            true,
          ),
        );
      }, LOGIN_TIMEOUT_MS);

      loginWindow.once("ready-to-show", () => {
        if (!settled && !loginWindow.isDestroyed()) loginWindow.show();
      });
      loginWindow.webContents.on("render-process-gone", (_event, details) => {
        if (details.reason !== "clean-exit") {
          finishError(
            new IdentityError(
              "AUTH_PROVIDER_FAILED",
              `La ventana de autenticación se cerró inesperadamente (${details.reason}).`,
              true,
            ),
          );
        }
      });
      loginWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
      loginWindow.webContents.on("will-navigate", (event) => {
        if (!parseTrustedHttps(event.url, this.configuration.allowedHosts)) {
          event.preventDefault();
          finishError(
            new IdentityError("AUTH_REDIRECT_INVALID", "Se bloqueó una navegación no autorizada."),
          );
        }
      });
      loginWindow.webContents.on("will-redirect", (event) => {
        if (!parseTrustedHttps(event.url, this.configuration.allowedHosts)) {
          event.preventDefault();
          finishError(
            new IdentityError("AUTH_REDIRECT_INVALID", "Se bloqueó una redirección no autorizada."),
          );
        }
      });
      loginWindow.on("closed", () => {
        finishError(new IdentityError("AUTH_CANCELLED", "Ventana de inicio de sesión cerrada."));
      });

      pollTimer = setInterval(() => {
        if (settled || checking) return;
        checking = true;
        void (async () => {
          try {
            const cookies = await this.ssoSession.cookies.get({
              url: this.configuration.sharePointOrigin,
            });
            const hasFedAuth = cookies.some((c) => c.name === "FedAuth" && Boolean(c.value));
            const hasRtFa = cookies.some((c) => c.name === "rtFa" && Boolean(c.value));
            if (!hasFedAuth || !hasRtFa) return;
            const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join("; ");
            const profile = await this.verifyCurrentUser(cookieHeader, AbortSignal.timeout(15_000));
            finishSuccess({
              cookieHeader,
              email: profile.email,
              displayName: profile.displayName,
            });
          } catch {
            // Reintentar en el siguiente ciclo mientras termina la redirección SSO
          } finally {
            checking = false;
          }
        })();
      }, 500);

      void loginWindow.loadURL(this.configuration.sharePointSiteUrl).catch(() => {
        finishError(
          new IdentityError(
            "AUTH_NETWORK_UNAVAILABLE",
            "No fue posible abrir la página de autenticación de Microsoft.",
            true,
          ),
        );
      });
    });
  }

  public async authenticate(signal: AbortSignal): Promise<AuthenticatedAccount> {
    await assertSafeStorageAvailable(this.storage);
    const active = await this.openInteractiveLogin(signal);
    if (signal.aborted) {
      await this.clearCache();
      throw new IdentityError("AUTH_CANCELLED", "Se canceló la autenticación.");
    }
    const expiresAt = new Date(Date.now() + SESSION_DURATION_MS).toISOString();
    this.state = active;
    this.cachedDigest = null;
    await this.saveEncryptedSession(active, expiresAt);
    return Object.freeze({
      account: accountFromProfile(this.configuration, active.email, active.displayName),
      email: active.email,
      displayName: active.displayName,
      tenantId: this.configuration.sharePointOrigin,
      expiresAt,
    });
  }

  public async refresh(account: AccountInfo, signal: AbortSignal): Promise<AuthenticatedAccount> {
    if (signal.aborted) {
      throw new IdentityError("AUTH_CANCELLED", "Se canceló la renovación.");
    }
    const cookieHeader = this.getActiveCookieHeader();
    const profile = await this.verifyCurrentUser(cookieHeader, signal);
    if (profile.email !== account.username.trim().toLowerCase()) {
      throw new IdentityError("AUTH_CANCELLED", "La identidad remota cambió.");
    }
    const expiresAt = new Date(Date.now() + SESSION_DURATION_MS).toISOString();
    this.state = { cookieHeader, email: profile.email, displayName: profile.displayName };
    await this.saveEncryptedSession(this.state, expiresAt);
    return Object.freeze({
      account: accountFromProfile(this.configuration, profile.email, profile.displayName),
      email: profile.email,
      displayName: profile.displayName,
      tenantId: this.configuration.sharePointOrigin,
      expiresAt,
    });
  }

  public async accessToken(_account: AccountInfo, _signal: AbortSignal): Promise<string> {
    this.getActiveCookieHeader();
    return "session-managed-in-main";
  }

  public async signOut(_account: AccountInfo): Promise<void> {
    await this.clearCache();
  }

  public async clearCache(): Promise<void> {
    this.state = null;
    this.cachedDigest = null;
    await this.ssoSession.clearStorageData();
    await fs.promises.rm(this.cacheFilePath, { force: true });
  }
}

export class ElectronSharePointHttpAdapter {
  public constructor(
    private readonly origin: string,
    private readonly sessionService: CanonicalSessionService,
    private readonly ssoProvider: ElectronSharePointSsoProvider,
  ) {}

  public request(
    url: string | URL,
    init: RequestInit & { readonly duplex?: "half" } = {},
    signal?: AbortSignal,
  ): Promise<Response> {
    const target = new URL(url);
    if (
      target.origin !== this.origin ||
      target.protocol !== "https:" ||
      target.username ||
      target.password
    ) {
      throw new IdentityError("REMOTE_TARGET_INVALID", "El destino remoto no está permitido.");
    }
    const incomingHeaders = new Headers(init.headers);
    if (incomingHeaders.has("authorization") || incomingHeaders.has("cookie")) {
      throw new IdentityError(
        "REMOTE_HEADERS_INVALID",
        "La solicitud contiene credenciales no permitidas.",
      );
    }

    const effectiveSignal = signal ?? init.signal ?? new AbortController().signal;
    return this.sessionService.withAccessToken(effectiveSignal, async () => {
      const headers = new Headers(incomingHeaders);
      headers.delete("content-length");
      headers.set("Cookie", this.ssoProvider.getActiveCookieHeader());
      headers.set("X-FORMS_BASED_AUTH_ACCEPTED", "f");

      const method = (init.method || "GET").toUpperCase();
      if (method !== "GET" && method !== "HEAD") {
        headers.set("X-RequestDigest", await this.ssoProvider.ensureRequestDigest(effectiveSignal));
      }

      let body = init.body;
      if (hasReadableStream(body)) {
        const chunks: Buffer[] = [];
        const reader = body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) chunks.push(Buffer.from(value));
        }
        body = Buffer.concat(chunks);
      }

      const fetchInit: RequestInit = {
        method,
        headers: Object.fromEntries(headers.entries()),
        redirect: "error",
        cache: "no-store",
        signal: effectiveSignal,
        ...(body !== undefined && body !== null && method !== "GET" && method !== "HEAD"
          ? { body }
          : {}),
      };
      return this.ssoProvider.getSessionFetcher()(target.toString(), fetchInit);
    });
  }
}
