import { IdentityError, type IdentityConfiguration } from "./types.js";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function requiredUuid(environment: NodeJS.ProcessEnv, key: string): string {
  const value = environment[key]?.trim();
  if (!value || !uuid.test(value)) {
    throw new IdentityError(
      "AUTH_CONFIGURATION_INVALID",
      `Falta una configuración válida para ${key}.`,
    );
  }
  return value;
}

function sharePointOrigin(environment: NodeJS.ProcessEnv): string {
  const raw = environment.LOBBY_SHAREPOINT_ORIGIN?.trim() || "https://immaipu.sharepoint.com";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new IdentityError("AUTH_CONFIGURATION_INVALID", "LOBBY_SHAREPOINT_ORIGIN no es válida.");
  }
  // Rechaza credenciales embebidas, rutas o esquemas no cifrados para fijar un origen estricto.
  if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/") {
    throw new IdentityError(
      "AUTH_CONFIGURATION_INVALID",
      "El origen SharePoint debe ser HTTPS y no incluir ruta.",
    );
  }
  return url.origin;
}

function scopes(environment: NodeJS.ProcessEnv, origin: string): readonly string[] {
  const configured = environment.LOBBY_ENTRA_SCOPES?.split(/[\s,]+/).filter(Boolean);
  const values = configured?.length ? configured : [`${origin}/.default`];
  if (values.some((scope) => scope.length > 512 || /[\r\n]/.test(scope))) {
    throw new IdentityError(
      "AUTH_CONFIGURATION_INVALID",
      "LOBBY_ENTRA_SCOPES contiene un valor inválido.",
    );
  }
  return Object.freeze([...new Set(values)]);
}

/**
 * Valida y congela la configuración de Microsoft Entra ID y SharePoint desde variables de entorno.
 *
 * @param environment - Mapa de variables de entorno del proceso principal.
 * @returns Configuración inmutable validada con scopes normalizados y puerto loopback opcional.
 */
export function parseIdentityConfiguration(environment: NodeJS.ProcessEnv): IdentityConfiguration {
  const clientId = requiredUuid(environment, "LOBBY_ENTRA_CLIENT_ID");
  const tenantId = requiredUuid(environment, "LOBBY_ENTRA_TENANT_ID");
  const origin = sharePointOrigin(environment);
  const portValue = environment.LOBBY_ENTRA_REDIRECT_PORT?.trim();
  const preferredPort = portValue === undefined || portValue === "" ? undefined : Number(portValue);
  if (
    preferredPort !== undefined &&
    // Restringe a puertos no privilegiados para el listener loopback de redirección OAuth.
    (!Number.isInteger(preferredPort) || preferredPort < 1024 || preferredPort > 65_535)
  ) {
    throw new IdentityError(
      "AUTH_CONFIGURATION_INVALID",
      "LOBBY_ENTRA_REDIRECT_PORT no es válido.",
    );
  }
  return Object.freeze({
    clientId,
    tenantId,
    authority: `https://login.microsoftonline.com/${tenantId}`,
    scopes: scopes(environment, origin),
    sharePointOrigin: origin,
    ...(preferredPort === undefined ? {} : { preferredPort }),
  });
}
