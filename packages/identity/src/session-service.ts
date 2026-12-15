import type { AccountInfo } from "@azure/msal-node";
import {
  IdentityError,
  type AuthenticatedAccount,
  type ActiveRepresentation,
  type IdentityAuthorizer,
  type IdentityProvider,
  type InternalAuthorization,
  type PublicationAuthorizer,
  type SessionView,
} from "./types.js";

interface CanonicalSession {
  readonly account: AccountInfo;
  readonly identity: AuthenticatedAccount;
  readonly authorization: InternalAuthorization;
  readonly view: SessionView;
}

function viewOf(
  identity: AuthenticatedAccount,
  authorization: InternalAuthorization,
  canPublish: boolean,
): SessionView {
  return Object.freeze({
    email: identity.email,
    displayName: identity.displayName,
    role: authorization.role,
    representation: authorization.representation,
    canPublish,
    expiresAt: identity.expiresAt,
  });
}

/** Coordina el estado autoritativo de sesión en memoria, login concurrente, renovación y cierre seguro. */
export class CanonicalSessionService {
  private session: CanonicalSession | null = null;
  private activeLogin: {
    readonly controller: AbortController;
    readonly promise: Promise<SessionView>;
  } | null = null;
  private closing: Promise<void> | null = null;
  // Incrementa en cada login o logout para invalidar autenticaciones en vuelo tras un cierre.
  private epoch = 0;

  public constructor(
    private readonly provider: IdentityProvider,
    private readonly authorizer: IdentityAuthorizer,
    private readonly publication: PublicationAuthorizer,
  ) {}

  /** Devuelve la vista pública inmutable de la sesión actual o `null` si no hay usuario autenticado. */
  public getSession(): SessionView | null {
    return this.session?.view ?? null;
  }

  /**
   * Inicia un flujo de autenticación único garantizando exclusión mutua ante intentos concurrentes.
   *
   * @param signal - Señal opcional para abortar el acceso interactivo en progreso.
   * @returns Vista de sesión autorizada con rol y permisos vigentes.
   */
  public login(signal?: AbortSignal): Promise<SessionView> {
    if (this.activeLogin || this.closing || this.session) {
      return Promise.reject(
        new IdentityError("AUTH_IN_PROGRESS", "Ya existe una sesión o autenticación en curso."),
      );
    }
    const attempt = ++this.epoch;
    const controller = new AbortController();
    const abort = () => controller.abort(signal?.reason);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) controller.abort(signal.reason);
    const promise = this.completeLogin(attempt, controller.signal).finally(() => {
      signal?.removeEventListener("abort", abort);
      this.activeLogin = null;
    });
    this.activeLogin = { controller, promise };
    return promise;
  }

  /**
   * Renueva silenciosamente la expiración y reevalúa la capacidad de publicación de la sesión activa.
   *
   * @param signal - Señal de cancelación opcional.
   * @returns Nueva marca ISO de expiración del token.
   */
  public async refresh(signal?: AbortSignal): Promise<{ readonly expiresAt: string }> {
    const current = this.session;
    if (!current) throw new IdentityError("AUTH_SESSION_EXPIRED", "No existe una sesión activa.");
    const controller = new AbortController();
    const abort = () => controller.abort(signal?.reason);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) controller.abort(signal.reason);
    try {
      const renewed = await this.provider.refresh(current.account, controller.signal);
      if (
        this.session !== current ||
        renewed.account.homeAccountId !== current.account.homeAccountId
      ) {
        throw new IdentityError("AUTH_CANCELLED", "La sesión cambió durante la renovación.");
      }
      const canPublish = await this.publication.canPublish(renewed, current.authorization);
      if (this.session !== current) {
        throw new IdentityError("AUTH_CANCELLED", "La sesión cambió durante la renovación.");
      }
      this.session = Object.freeze({
        account: renewed.account,
        identity: renewed,
        authorization: current.authorization,
        view: viewOf(renewed, current.authorization, canPublish),
      });
      return Object.freeze({ expiresAt: renewed.expiresAt });
    } catch (error) {
      // Invalida la sesión local solo si requiere reautenticación explícita y sigue siendo la misma sesión activa.
      if (
        error instanceof IdentityError &&
        error.code === "AUTH_REAUTH_REQUIRED" &&
        this.session === current
      ) {
        this.session = null;
      }
      throw error;
    } finally {
      signal?.removeEventListener("abort", abort);
    }
  }

  /**
   * Obtiene un access token vigente e invoca `operation` verificando que la sesión no haya cambiado.
   *
   * @param signal - Señal de cancelación para adquisición de token y petición remota.
   * @param operation - Callback que recibe el token Bearer mientras la sesión siga siendo la misma.
   * @returns Resultado resuelto por `operation`.
   */
  public async withAccessToken<T>(
    signal: AbortSignal,
    operation: (accessToken: string) => Promise<T>,
  ): Promise<T> {
    const current = this.session;
    if (!current) throw new IdentityError("AUTH_SESSION_EXPIRED", "No existe una sesión activa.");
    try {
      const token = await this.provider.accessToken(current.account, signal);
      if (this.session !== current) throw new IdentityError("AUTH_CANCELLED", "La sesión cambió.");
      return await operation(token);
    } catch (error) {
      // Invalida la sesión local solo si requiere reautenticación explícita y sigue siendo la misma sesión activa.
      if (
        error instanceof IdentityError &&
        error.code === "AUTH_REAUTH_REQUIRED" &&
        this.session === current
      ) {
        this.session = null;
      }
      throw error;
    }
  }

  /**
   * Cambia o limpia la representación activa dentro de los alcances permitidos para el usuario.
   *
   * @param target - Representación destino (`rut` y `name`) o `null` para volver a la identidad propia.
   * @returns Nueva vista de sesión con autorización y permisos de publicación recalculados.
   */
  public async switchRepresentation(
    target: { readonly rut: string; readonly name: string } | null,
  ): Promise<SessionView> {
    const current = this.session;
    if (!current) throw new IdentityError("AUTH_SESSION_EXPIRED", "No existe una sesión activa.");
    const authorization = await this.authorizer.switchRepresentation(
      current.identity,
      current.authorization,
      target,
    );
    if (this.session !== current) {
      throw new IdentityError(
        "AUTH_CANCELLED",
        "La sesión cambió durante el cambio de representación.",
      );
    }
    if (!authorization) {
      throw new IdentityError(
        "AUTH_REPRESENTATION_FORBIDDEN",
        "La representación solicitada no está autorizada.",
      );
    }
    const canPublish = await this.publication.canPublish(current.identity, authorization);
    if (this.session !== current) {
      throw new IdentityError(
        "AUTH_CANCELLED",
        "La sesión cambió durante el cambio de representación.",
      );
    }
    const view = viewOf(current.identity, authorization, canPublish);
    this.session = Object.freeze({ ...current, authorization, view });
    return view;
  }

  /** Recalcula el permiso de publicación de la sesión activa tras cambios en credenciales locales. */
  public async reevaluatePublication(): Promise<SessionView> {
    const current = this.session;
    if (!current) throw new IdentityError("AUTH_SESSION_EXPIRED", "No existe una sesión activa.");
    const canPublish = await this.publication.canPublish(current.identity, current.authorization);
    if (this.session !== current) {
      throw new IdentityError("AUTH_CANCELLED", "La sesión cambió durante la actualización.");
    }
    const view = viewOf(current.identity, current.authorization, canPublish);
    this.session = Object.freeze({ ...current, view });
    return view;
  }

  /** Lista las representaciones disponibles autorizadas para la cuenta autenticada. */
  public async listRepresentations(): Promise<readonly ActiveRepresentation[]> {
    const current = this.session;
    if (!current) throw new IdentityError("AUTH_SESSION_EXPIRED", "No existe una sesión activa.");
    const representations = await this.authorizer.listRepresentations(
      current.identity,
      current.authorization,
    );
    if (this.session !== current) {
      throw new IdentityError("AUTH_CANCELLED", "La sesión cambió durante la consulta.");
    }
    return Object.freeze(
      representations.map((representation) => Object.freeze({ ...representation })),
    );
  }

  /** Cierra la sesión actual, aborta un login en curso si existe y limpia la caché local de tokens. */
  public logout(): Promise<void> {
    if (this.closing) return this.closing;
    this.epoch += 1;
    const previous = this.session;
    this.session = null;
    const active = this.activeLogin;
    active?.controller.abort("logout");
    this.closing = (async () => {
      await active?.promise.catch(() => undefined);
      if (previous) await this.provider.signOut(previous.account);
      else await this.provider.clearCache();
    })().finally(() => {
      this.closing = null;
    });
    return this.closing;
  }

  private async completeLogin(attempt: number, signal: AbortSignal): Promise<SessionView> {
    const identity = await this.provider.authenticate(signal);
    try {
      if (signal.aborted || attempt !== this.epoch) {
        throw new IdentityError("AUTH_CANCELLED", "Se canceló la autenticación.");
      }
      const authorization = await this.authorizer.authorize(identity, signal);
      if (!authorization) {
        throw new IdentityError(
          "AUTH_IDENTITY_NOT_AUTHORIZED",
          "La identidad no está autorizada para usar la aplicación.",
        );
      }
      const canPublish = await this.publication.canPublish(identity, authorization);
      if (signal.aborted || attempt !== this.epoch) {
        throw new IdentityError("AUTH_CANCELLED", "Se canceló la autenticación.");
      }
      const view = viewOf(identity, authorization, canPublish);
      this.session = Object.freeze({
        account: identity.account,
        identity,
        authorization,
        view,
      });
      return view;
    } catch (error) {
      await this.provider.signOut(identity.account).catch(() => undefined);
      throw error;
    }
  }
}
