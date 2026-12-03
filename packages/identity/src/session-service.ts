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

export class CanonicalSessionService {
  private session: CanonicalSession | null = null;
  private activeLogin: {
    readonly controller: AbortController;
    readonly promise: Promise<SessionView>;
  } | null = null;
  private closing: Promise<void> | null = null;
  private epoch = 0;

  public constructor(
    private readonly provider: IdentityProvider,
    private readonly authorizer: IdentityAuthorizer,
    private readonly publication: PublicationAuthorizer,
  ) {}

  public getSession(): SessionView | null {
    return this.session?.view ?? null;
  }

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
      this.session = Object.freeze({
        account: renewed.account,
        identity: renewed,
        authorization: current.authorization,
        view: viewOf(renewed, current.authorization, canPublish),
      });
      return Object.freeze({ expiresAt: renewed.expiresAt });
    } catch (error) {
      if (error instanceof IdentityError && error.code === "AUTH_REAUTH_REQUIRED")
        this.session = null;
      throw error;
    } finally {
      signal?.removeEventListener("abort", abort);
    }
  }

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
      if (error instanceof IdentityError && error.code === "AUTH_REAUTH_REQUIRED")
        this.session = null;
      throw error;
    }
  }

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
    if (!authorization || this.session !== current) {
      throw new IdentityError(
        "AUTH_REPRESENTATION_FORBIDDEN",
        "La representación solicitada no está autorizada.",
      );
    }
    const canPublish = await this.publication.canPublish(current.identity, authorization);
    const view = viewOf(current.identity, authorization, canPublish);
    this.session = Object.freeze({ ...current, authorization, view });
    return view;
  }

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
    if (signal.aborted || attempt !== this.epoch) {
      await this.provider.signOut(identity.account);
      throw new IdentityError("AUTH_CANCELLED", "Se canceló la autenticación.");
    }
    const authorization = await this.authorizer.authorize(identity);
    if (!authorization) {
      await this.provider.signOut(identity.account);
      throw new IdentityError(
        "AUTH_IDENTITY_NOT_AUTHORIZED",
        "La identidad no está autorizada para usar la aplicación.",
      );
    }
    const canPublish = await this.publication.canPublish(identity, authorization);
    if (signal.aborted || attempt !== this.epoch) {
      await this.provider.signOut(identity.account);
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
  }
}
