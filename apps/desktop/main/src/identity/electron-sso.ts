import crypto from "node:crypto";
import fs from "node:fs";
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

const DEFAULT_REFRESH_INTERVAL_MS = 20 * 60 * 1000;
const MIN_REFRESH_INTERVAL_MS = 6 * 60 * 1000;
const SILENT_RENEWAL_TIMEOUT_MS = 15_000;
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
  readonly email: string;
  readonly displayName: string;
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
  ssoSession.on("will-download", (event) => event.preventDefault());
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

const MAX_HTTP_REQUEST_BODY_BYTES = 256 * 1024 * 1024;

function hasReadableStream(body: unknown): body is {
  getReader(): {
    read(): Promise<{ done: boolean; value?: Uint8Array }>;
    cancel?(reason?: unknown): Promise<void>;
  };
} {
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
  private pendingRenewal: Promise<ActiveSsoState> | null = null;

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
   * Verifica que exista una sesión activa en memoria y retorna sus metadatos básicos.
   *
   * @returns Identidad activa en la partición aislada.
   * @throws {IdentityError} Si no hay una sesión activa cargada.
   */
  public assertActiveSession(): ActiveSsoState {
    if (!this.state) {
      throw new IdentityError("AUTH_SESSION_EXPIRED", "No existe una sesión activa.");
    }
    return this.state;
  }

  /**
   * Invalida la sesión activa y el digest cacheado en memoria sin destruir las cookies de la partición.
   */
  public invalidateSession(): void {
    this.state = null;
    this.cachedDigest = null;
  }

  /**
   * Expone la función `fetch` enlazada a la partición aislada de la sesión SSO.
   *
   * @returns Implementación de `fetch` que opera dentro de la partición aislada.
   */
  public getSessionFetcher(): Session["fetch"] {
    return this.ssoSession.fetch.bind(this.ssoSession);
  }

  private async computeSessionExpiresAt(): Promise<string> {
    const cookies = await this.ssoSession.cookies.get({
      url: this.configuration.sharePointSiteUrl,
    });
    const sessionCookie =
      cookies.find((cookie) => cookie.name === "FedAuth" && Boolean(cookie.value)) ??
      cookies.find((cookie) => cookie.name === "rtFa" && Boolean(cookie.value));
    const now = Date.now();
    const defaultExpiresAt = now + DEFAULT_REFRESH_INTERVAL_MS;
    const minExpiresAt = now + MIN_REFRESH_INTERVAL_MS;
    if (
      sessionCookie &&
      typeof sessionCookie.expirationDate === "number" &&
      Number.isFinite(sessionCookie.expirationDate)
    ) {
      const cookieExpiresAt = Math.floor(sessionCookie.expirationDate * 1000);
      return new Date(
        Math.max(minExpiresAt, Math.min(cookieExpiresAt, defaultExpiresAt)),
      ).toISOString();
    }
    return new Date(defaultExpiresAt).toISOString();
  }

  private awaitWithAbort<T>(task: Promise<T>, signal: AbortSignal): Promise<T> {
    if (signal.aborted) {
      return Promise.reject(
        new IdentityError("AUTH_CANCELLED", "Se canceló la operación de autenticación."),
      );
    }
    return new Promise<T>((resolve, reject) => {
      const onAbort = () => {
        reject(new IdentityError("AUTH_CANCELLED", "Se canceló la operación de autenticación."));
      };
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

  private attachWindowNavigationGuards(
    authWindow: BrowserWindow,
    onFailure: (error: IdentityError) => void,
  ): void {
    authWindow.webContents.on("render-process-gone", (_event, details) => {
      if (details.reason !== "clean-exit") {
        onFailure(
          new IdentityError(
            "AUTH_PROVIDER_FAILED",
            `La ventana de autenticación se cerró inesperadamente (${details.reason}).`,
            true,
          ),
        );
      }
    });
    authWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    authWindow.webContents.on("will-navigate", (event) => {
      if (!parseTrustedHttps(event.url, this.configuration.allowedHosts)) {
        event.preventDefault();
        onFailure(
          new IdentityError("AUTH_REDIRECT_INVALID", "Se bloqueó una navegación no autorizada."),
        );
      }
    });
    authWindow.webContents.on("will-redirect", (event) => {
      if (!parseTrustedHttps(event.url, this.configuration.allowedHosts)) {
        event.preventDefault();
        onFailure(
          new IdentityError("AUTH_REDIRECT_INVALID", "Se bloqueó una redirección no autorizada."),
        );
      }
    });
    authWindow.webContents.on("will-frame-navigate", (details) => {
      if (
        !details.isMainFrame &&
        !parseTrustedHttps(details.url, this.configuration.allowedHosts)
      ) {
        details.preventDefault();
      }
    });
    authWindow.webContents.on("will-attach-webview", (event) => event.preventDefault());
  }

  /**
   * Renueva de forma silenciosa y deduplicada las cookies SSO de SharePoint usando la partición aislada.
   *
   * @param signal - Señal de cancelación del llamador.
   * @returns Estado de sesión actualizado tras completar la renovación silenciosa.
   */
  public async renewSessionSilently(signal: AbortSignal): Promise<ActiveSsoState> {
    const current = this.assertActiveSession();
    if (!this.pendingRenewal) {
      this.pendingRenewal = this.executeSilentRenewal(current.email).finally(() => {
        this.pendingRenewal = null;
      });
    }
    return this.awaitWithAbort(this.pendingRenewal, signal);
  }

  private executeSilentRenewal(expectedEmail: string): Promise<ActiveSsoState> {
    return new Promise<ActiveSsoState>((resolve, reject) => {
      const renewalWindow = new BrowserWindow({
        width: 680,
        height: 780,
        center: true,
        show: false,
        title: "LobbyControl — Renovando sesión",
        autoHideMenuBar: true,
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
      const renewalAbortController = new AbortController();

      const cleanup = () => {
        renewalAbortController.abort("silent-renewal-cleanup");
        if (pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
        if (globalTimer) {
          clearTimeout(globalTimer);
          globalTimer = null;
        }
        if (!renewalWindow.isDestroyed()) {
          renewalWindow.destroy();
        }
      };

      const finishError = (error: IdentityError) => {
        if (settled) return;
        settled = true;
        this.invalidateSession();
        cleanup();
        reject(error);
      };

      const tryVerify = async () => {
        if (settled || checking) return;
        const currentUrl = renewalWindow.isDestroyed() ? "" : renewalWindow.webContents.getURL();
        if (!currentUrl.startsWith(this.configuration.sharePointOrigin)) return;
        checking = true;
        const verifyController = new AbortController();
        const verifyTimer = setTimeout(() => verifyController.abort("verify-timeout"), 10_000);
        const forwardAbort = () => verifyController.abort(renewalAbortController.signal.reason);
        if (renewalAbortController.signal.aborted) {
          forwardAbort();
        } else {
          renewalAbortController.signal.addEventListener("abort", forwardAbort, { once: true });
        }
        try {
          const profile = await this.verifyCurrentUser(verifyController.signal);
          if (settled || renewalAbortController.signal.aborted) return;
          if (profile.email !== expectedEmail) {
            finishError(
              new IdentityError(
                "AUTH_REAUTH_REQUIRED",
                "La identidad remota cambió. Debes volver a iniciar sesión.",
                true,
              ),
            );
            return;
          }
          const nextState: ActiveSsoState = {
            email: profile.email,
            displayName: profile.displayName,
          };
          this.state = nextState;
          this.cachedDigest = null;
          settled = true;
          cleanup();
          resolve(nextState);
        } catch {
          // Espera a que termine la redirección silenciosa o venza el temporizador global.
        } finally {
          clearTimeout(verifyTimer);
          renewalAbortController.signal.removeEventListener("abort", forwardAbort);
          checking = false;
        }
      };

      globalTimer = setTimeout(() => {
        finishError(
          new IdentityError(
            "AUTH_REAUTH_REQUIRED",
            "Tu sesión de Microsoft/SharePoint expiró. Debes volver a iniciar sesión.",
            true,
          ),
        );
      }, SILENT_RENEWAL_TIMEOUT_MS);

      this.attachWindowNavigationGuards(renewalWindow, finishError);
      renewalWindow.on("closed", () => {
        finishError(
          new IdentityError(
            "AUTH_REAUTH_REQUIRED",
            "Tu sesión de Microsoft/SharePoint expiró. Debes volver a iniciar sesión.",
            true,
          ),
        );
      });
      renewalWindow.webContents.on("did-finish-load", () => {
        void tryVerify();
      });
      pollTimer = setInterval(() => {
        void tryVerify();
      }, 500);

      void renewalWindow.loadURL(this.configuration.sharePointSiteUrl).catch(() => {
        finishError(
          new IdentityError(
            "AUTH_NETWORK_UNAVAILABLE",
            "No fue posible renovar la sesión de Microsoft.",
            true,
          ),
        );
      });
    });
  }

  /**
   * Obtiene o reutiliza el `FormDigestValue` requerido por SharePoint para escrituras (`POST`/`MERGE`/`DELETE`).
   *
   * @param signal - Señal de cancelación asociada a la operación en curso.
   * @param forceRefresh - Fuerza solicitar un nuevo token de confirmación ignorando la caché local.
   * @returns Token `X-RequestDigest` vigente.
   * @throws {IdentityError} Si las cookies expiraron o la respuesta remota es inválida.
   */
  public async ensureRequestDigest(signal: AbortSignal, forceRefresh = false): Promise<string> {
    if (!forceRefresh && this.cachedDigest && Date.now() < this.cachedDigest.expiresAt) {
      return this.cachedDigest.value;
    }
    this.assertActiveSession();
    const fetchContextInfo = () =>
      this.ssoSession.fetch(`${this.configuration.sharePointSiteUrl}/_api/contextinfo`, {
        method: "POST",
        headers: {
          Accept: "application/json;odata=nometadata",
          "X-FORMS_BASED_AUTH_ACCEPTED": "f",
        },
        credentials: "include",
        body: "",
        redirect: "error",
        cache: "no-store",
        signal,
      });
    let response = await fetchContextInfo();
    if (response.status === 401) {
      void response.body?.cancel().catch(() => undefined);
      await this.renewSessionSilently(signal);
      response = await fetchContextInfo();
    }
    if (response.status === 401 || response.status === 403) {
      void response.body?.cancel().catch(() => undefined);
      this.invalidateSession();
      throw new IdentityError(
        "AUTH_REAUTH_REQUIRED",
        "Tu sesión de Microsoft/SharePoint expiró. Debes volver a iniciar sesión.",
        true,
      );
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
    signal: AbortSignal,
  ): Promise<{ readonly email: string; readonly displayName: string }> {
    const response = await this.ssoSession.fetch(
      `${this.configuration.sharePointSiteUrl}/_api/web/currentuser`,
      {
        method: "GET",
        headers: {
          Accept: "application/json;odata=nometadata",
          "X-FORMS_BASED_AUTH_ACCEPTED": "f",
        },
        credentials: "include",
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
      const loginAbortController = new AbortController();

      const cleanup = () => {
        loginAbortController.abort("login-cleanup");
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
      this.attachWindowNavigationGuards(loginWindow, finishError);
      loginWindow.on("closed", () => {
        finishError(new IdentityError("AUTH_CANCELLED", "Ventana de inicio de sesión cerrada."));
      });

      pollTimer = setInterval(() => {
        if (settled || checking) return;
        checking = true;
        void (async () => {
          try {
            const cookies = await this.ssoSession.cookies.get({
              url: this.configuration.sharePointSiteUrl,
            });
            const hasFedAuth = cookies.some((c) => c.name === "FedAuth" && Boolean(c.value));
            const hasRtFa = cookies.some((c) => c.name === "rtFa" && Boolean(c.value));
            if (!hasFedAuth || !hasRtFa) return;
            const verifyController = new AbortController();
            const verifyTimer = setTimeout(() => verifyController.abort("verify-timeout"), 15_000);
            const forwardAbort = () => verifyController.abort(loginAbortController.signal.reason);
            if (loginAbortController.signal.aborted) {
              forwardAbort();
            } else {
              loginAbortController.signal.addEventListener("abort", forwardAbort, { once: true });
            }
            try {
              const profile = await this.verifyCurrentUser(verifyController.signal);
              if (settled || loginAbortController.signal.aborted) return;
              finishSuccess({
                email: profile.email,
                displayName: profile.displayName,
              });
            } finally {
              clearTimeout(verifyTimer);
              loginAbortController.signal.removeEventListener("abort", forwardAbort);
            }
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
    try {
      const active = await this.openInteractiveLogin(signal);
      if (signal.aborted) {
        throw new IdentityError("AUTH_CANCELLED", "Se canceló la autenticación.");
      }
      this.state = active;
      this.cachedDigest = null;
      const expiresAt = await this.computeSessionExpiresAt();
      return Object.freeze({
        account: accountFromProfile(this.configuration, active.email, active.displayName),
        email: active.email,
        displayName: active.displayName,
        tenantId: this.configuration.sharePointOrigin,
        expiresAt,
      });
    } catch (error) {
      // Limpia cookies y estado parcial de la sesión aislada si el login se cancela o falla.
      await this.clearCache().catch(() => undefined);
      throw error;
    }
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
    this.assertActiveSession();
    let profile: { readonly email: string; readonly displayName: string };
    try {
      profile = await this.verifyCurrentUser(signal);
    } catch (error) {
      if (error instanceof IdentityError && error.code === "AUTH_REAUTH_REQUIRED") {
        profile = await this.renewSessionSilently(signal);
      } else {
        throw error;
      }
    }
    if (profile.email !== account.username.trim().toLowerCase()) {
      throw new IdentityError("AUTH_CANCELLED", "La identidad remota cambió.");
    }
    const expiresAt = await this.computeSessionExpiresAt();
    this.state = { email: profile.email, displayName: profile.displayName };
    return Object.freeze({
      account: accountFromProfile(this.configuration, profile.email, profile.displayName),
      email: profile.email,
      displayName: profile.displayName,
      tenantId: this.configuration.sharePointOrigin,
      expiresAt,
    });
  }

  /**
   * Verifica que exista una sesión en memoria para satisfacer el contrato de `IdentityProvider`.
   *
   * @param _account - Cuenta asociada a la sesión activa.
   * @param _signal - Señal de cancelación no utilizada en modo basado en cookies.
   * @returns Marcador fijo porque las cookies reales se gestionan en la partición aislada.
   */
  public async accessToken(_account: AccountInfo, _signal: AbortSignal): Promise<string> {
    this.assertActiveSession();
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
      this.ssoProvider.assertActiveSession();
      const method = (init.method || "GET").toUpperCase();
      // Materializa ReadableStream una sola vez para permitir reintentos seguros ante 401/403.
      let body = init.body;
      if (hasReadableStream(body)) {
        if (effectiveSignal.aborted) {
          throw new IdentityError("AUTH_CANCELLED", "Se canceló la transferencia del cuerpo.");
        }
        const chunks: Buffer[] = [];
        let totalBytes = 0;
        const reader = body.getReader();
        const cancelStream = () => {
          void reader.cancel?.(effectiveSignal.reason).catch(() => undefined);
        };
        effectiveSignal.addEventListener("abort", cancelStream, { once: true });
        try {
          while (true) {
            if (effectiveSignal.aborted) {
              cancelStream();
              throw new IdentityError("AUTH_CANCELLED", "Se canceló la transferencia del cuerpo.");
            }
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              totalBytes += value.byteLength;
              if (totalBytes > MAX_HTTP_REQUEST_BODY_BYTES) {
                await reader.cancel?.("body-too-large").catch(() => undefined);
                throw new IdentityError(
                  "REMOTE_BODY_TOO_LARGE",
                  "El cuerpo de la solicitud supera el límite permitido.",
                );
              }
              chunks.push(Buffer.from(value));
            }
          }
        } finally {
          effectiveSignal.removeEventListener("abort", cancelStream);
        }
        body = Buffer.concat(chunks);
      }

      const sendOnce = async (forceDigestRefresh: boolean): Promise<Response> => {
        const headers = new Headers(incomingHeaders);
        headers.delete("content-length");
        headers.set("X-FORMS_BASED_AUTH_ACCEPTED", "f");
        if (method !== "GET" && method !== "HEAD") {
          headers.set(
            "X-RequestDigest",
            await this.ssoProvider.ensureRequestDigest(effectiveSignal, forceDigestRefresh),
          );
        }
        const fetchInit: RequestInit = {
          method,
          headers: Object.fromEntries(headers.entries()),
          credentials: "include",
          redirect: "error",
          cache: "no-store",
          signal: effectiveSignal,
          ...(body !== undefined && body !== null && method !== "GET" && method !== "HEAD"
            ? { body }
            : {}),
        };
        return this.ssoProvider.getSessionFetcher()(target.toString(), fetchInit);
      };

      let response = await sendOnce(false);
      if (response.status === 403 && method !== "GET" && method !== "HEAD") {
        void response.body?.cancel().catch(() => undefined);
        response = await sendOnce(true);
      }
      if (response.status === 401) {
        void response.body?.cancel().catch(() => undefined);
        await this.ssoProvider.renewSessionSilently(effectiveSignal);
        response = await sendOnce(true);
        if (response.status === 401) {
          void response.body?.cancel().catch(() => undefined);
          this.ssoProvider.invalidateSession();
          throw new IdentityError(
            "AUTH_REAUTH_REQUIRED",
            "Tu sesión de Microsoft/SharePoint expiró. Debes volver a iniciar sesión.",
            true,
          );
        }
      }
      return response;
    });
  }
}
