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

/** Configuración validada para el flujo SSO de Electron sobre SharePoint. */
export interface ElectronSsoConfiguration {
  /** Origen HTTPS base del servicio remoto (sin ruta ni barra final). */
  readonly sharePointOrigin: string;
  /** URL base del sitio de SharePoint usada como destino de inicio de sesión y API REST. */
  readonly sharePointSiteUrl: string;
  /** Lista blanca de hostnames HTTPS permitidos durante redirecciones de autenticación. */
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

/**
 * Construye y valida la configuración SSO de Electron a partir de variables de entorno.
 *
 * @param environment - Variables de entorno del proceso principal.
 * @returns Configuración inmutable con origen, URL del sitio y hosts permitidos.
 * @throws {IdentityError} Si el origen o la URL del sitio no usan HTTPS válido o difieren en origen.
 */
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

/**
 * Proveedor de identidad basado en una partición aislada de Electron para flujos SSO por cookies.
 */
export class ElectronSharePointSsoProvider implements IdentityProvider {
  // Partición efímera por instancia para evitar compartir cookies o caché con defaultSession.
  private readonly partitionName = `lobbycontrol-sso-${crypto.randomUUID()}`;
  private readonly ssoSession: Session;
  private state: ActiveSsoState | null = null;
  private cachedDigest: { value: string; expiresAt: number } | null = null;

  /**
   * Inicializa la partición aislada y bloquea permisos de dispositivo/navegador en esa sesión.
   *
   * @param configuration - Configuración de origen y hosts permitidos para el inicio de sesión.
   * @param cacheFilePath - Ruta del archivo donde se resguarda la sesión cifrada.
   * @param storage - Adaptador de cifrado dependiente del sistema operativo (`safeStorage`).
   */
  public constructor(
    private readonly configuration: ElectronSsoConfiguration,
    private readonly cacheFilePath: string,
    private readonly storage: SafeStoragePort,
  ) {
    this.ssoSession = session.fromPartition(this.partitionName);
    lockDownSsoSession(this.ssoSession);
  }

  /**
   * Obtiene el encabezado `Cookie` de la sesión activa en memoria.
   *
   * @returns Cadena serializada de cookies lista para solicitudes HTTPS.
   * @throws {IdentityError} Si no hay una sesión activa cargada.
   */
  public getActiveCookieHeader(): string {
    if (!this.state) {
      throw new IdentityError("AUTH_SESSION_EXPIRED", "No existe una sesión activa.");
    }
    return this.state.cookieHeader;
  }

  /**
   * Expone la función `fetch` enlazada a la partición aislada de la sesión SSO.
   *
   * @returns Implementación de `fetch` que opera dentro de la partición aislada.
   */
  public getSessionFetcher(): Session["fetch"] {
    return this.ssoSession.fetch.bind(this.ssoSession);
  }

  /**
   * Obtiene o reutiliza el `FormDigestValue` requerido por SharePoint para escrituras (`POST`/`MERGE`/`DELETE`).
   *
   * @param signal - Señal de cancelación asociada a la operación en curso.
   * @returns Token `X-RequestDigest` vigente.
   * @throws {IdentityError} Si las cookies expiraron o la respuesta remota es inválida.
   */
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
    // Descuenta 60s de margen de seguridad para evitar enviar digests al borde de expirar.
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
    // Escritura en archivo temporal con flag exclusivo y rename atómico para evitar archivos truncados.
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
          webviewTag: false,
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
      loginWindow.webContents.on("will-frame-navigate", (details) => {
        if (
          !details.isMainFrame &&
          !parseTrustedHttps(details.url, this.configuration.allowedHosts)
        ) {
          details.preventDefault();
        }
      });
      loginWindow.webContents.on("will-attach-webview", (event) => event.preventDefault());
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

  /**
   * Abre el flujo interactivo de inicio de sesión y persiste la sesión cifrada al completarse.
   *
   * @param signal - Señal para cancelar la autenticación antes o durante el flujo interactivo.
   * @returns Cuenta autenticada con fecha de expiración local.
   */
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

  /**
   * Revalida las cookies activas contra el endpoint de usuario remoto y renueva la expiración local.
   *
   * @param account - Cuenta autenticada previamente cuyo correo debe coincidir con el remoto.
   * @param signal - Señal de cancelación para la consulta remota.
   * @returns Cuenta actualizada con nueva fecha de expiración.
   * @throws {IdentityError} Si la sesión expiró, fue cancelada o cambió la identidad remota.
   */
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

  /**
   * Verifica que exista una sesión por cookies en memoria para satisfacer el contrato de `IdentityProvider`.
   *
   * @param _account - Cuenta asociada a la sesión activa.
   * @param _signal - Señal de cancelación no utilizada en modo basado en cookies.
   * @returns Marcador fijo porque las cookies reales se inyectan exclusivamente en el proceso principal.
   */
  public async accessToken(_account: AccountInfo, _signal: AbortSignal): Promise<string> {
    this.getActiveCookieHeader();
    return "session-managed-in-main";
  }

  /**
   * Cierra la sesión actual limpiando memoria, almacenamiento de partición y caché en disco.
   *
   * @param _account - Cuenta que cierra sesión.
   */
  public async signOut(_account: AccountInfo): Promise<void> {
    await this.clearCache();
  }

  /**
   * Limpia el estado de sesión en memoria, el digest cacheado, la partición aislada y el archivo en disco.
   */
  public async clearCache(): Promise<void> {
    this.state = null;
    this.cachedDigest = null;
    await this.ssoSession.clearStorageData();
    await fs.promises.rm(this.cacheFilePath, { force: true });
  }
}

/**
 * Cliente HTTP hacia SharePoint que inyecta cookies SSO, `X-RequestDigest` y bloquea redirecciones.
 */
export class ElectronSharePointHttpAdapter {
  /**
   * @param origin - Origen HTTPS permitido para todas las solicitudes salientes.
   * @param sessionService - Servicio de sesión que coordina renovación y concurrencia de acceso.
   * @param ssoProvider - Proveedor que mantiene las cookies activas y genera `X-RequestDigest`.
   */
  public constructor(
    private readonly origin: string,
    private readonly sessionService: CanonicalSessionService,
    private readonly ssoProvider: ElectronSharePointSsoProvider,
  ) {}

  /**
   * Ejecuta una solicitud HTTPS validada contra el origen SharePoint configurado.
   *
   * @param url - URL destino perteneciente al origen configurado.
   * @param init - Opciones HTTP estándar sin encabezados `Authorization` ni `Cookie` externos.
   * @param signal - Señal opcional de cancelación externa.
   * @returns Respuesta HTTP cruda de la sesión aislada de Electron.
   * @throws {IdentityError} Si la URL sale del origen permitido o incluye credenciales externas.
   */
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
      // Elimina content-length previo y materializa ReadableStream porque Electron session.fetch exige cuerpo en buffer.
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
