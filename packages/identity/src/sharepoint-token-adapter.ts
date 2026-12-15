import { CanonicalSessionService } from "./session-service.js";
import { IdentityError } from "./types.js";

/** Firma mínima compatible con `fetch` inyectable para pruebas o transporte personalizado. */
export type FetchPort = (
  input: string | URL,
  init?: RequestInit & { readonly duplex?: "half" },
) => Promise<Response>;

/** Envía solicitudes HTTP hacia un origen SharePoint único adjuntando el token Bearer de sesión. */
export class SharePointTokenAdapter {
  public constructor(
    private readonly origin: string,
    private readonly session: CanonicalSessionService,
    private readonly fetcher: FetchPort = globalThis.fetch,
  ) {}

  /**
   * Ejecuta una petición autenticada validando el origen destino y bloqueando cabeceras de credenciales externas.
   *
   * @param url - URL destino perteneciente al origen configurado.
   * @param init - Opciones HTTP de la solicitud sin `Authorization` ni `Cookie`.
   * @param signal - Señal opcional de cancelación.
   * @returns Respuesta devuelta por `fetcher`.
   */
  public request(
    url: string | URL,
    init: RequestInit & { readonly duplex?: "half" } = {},
    signal?: AbortSignal,
  ): Promise<Response> {
    const target = new URL(url);
    // Impide enviar el token Bearer a otros dominios, esquemas no cifrados o URLs con credenciales embebidas.
    if (
      target.origin !== this.origin ||
      target.protocol !== "https:" ||
      target.username ||
      target.password
    ) {
      throw new IdentityError("REMOTE_TARGET_INVALID", "El destino remoto no está permitido.");
    }
    const headers = new Headers(init.headers);
    // Rechaza cabeceras sensibles manuales para preservar la frontera de autorización centralizada.
    if (headers.has("authorization") || headers.has("cookie")) {
      throw new IdentityError(
        "REMOTE_HEADERS_INVALID",
        "La solicitud contiene credenciales no permitidas.",
      );
    }
    const effectiveSignal = signal ?? init.signal ?? new AbortController().signal;
    return this.session.withAccessToken(effectiveSignal, (accessToken) => {
      const authorized = new Headers(headers);
      authorized.set("Authorization", `Bearer ${accessToken}`);
      return this.fetcher(target, {
        ...init,
        headers: authorized,
        redirect: "error",
        cache: "no-store",
        signal: effectiveSignal,
      });
    });
  }
}
