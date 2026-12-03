import { CanonicalSessionService } from "./session-service.js";
import { IdentityError } from "./types.js";

export type FetchPort = (input: string | URL, init?: RequestInit) => Promise<Response>;

export class SharePointTokenAdapter {
  public constructor(
    private readonly origin: string,
    private readonly session: CanonicalSessionService,
    private readonly fetcher: FetchPort = globalThis.fetch,
  ) {}

  public request(
    url: string | URL,
    init: RequestInit = {},
    signal?: AbortSignal,
  ): Promise<Response> {
    const target = new URL(url);
    if (target.origin !== this.origin || target.username || target.password) {
      throw new IdentityError("REMOTE_TARGET_INVALID", "El destino remoto no está permitido.");
    }
    const headers = new Headers(init.headers);
    if (headers.has("authorization") || headers.has("cookie")) {
      throw new IdentityError(
        "REMOTE_HEADERS_INVALID",
        "La solicitud contiene credenciales no permitidas.",
      );
    }
    const effectiveSignal = signal ?? new AbortController().signal;
    return this.session.withAccessToken(effectiveSignal, (accessToken) => {
      const authorized = new Headers(headers);
      authorized.set("Authorization", `Bearer ${accessToken}`);
      return this.fetcher(target, { ...init, headers: authorized, signal: effectiveSignal });
    });
  }
}
