/** API pública del paquete de identidad Entra ID, caché cifrada y sesión local. */
export { parseIdentityConfiguration } from "./configuration.js";
export { EncryptedMsalCachePlugin } from "./encrypted-cache.js";
export {
  LazyIdentityProvider,
  MsalNodeIdentityProvider,
  type SystemBrowserPort,
} from "./msal-adapter.js";
export { CanonicalSessionService } from "./session-service.js";
export { SharePointTokenAdapter, type FetchPort } from "./sharepoint-token-adapter.js";
export {
  INTERNAL_ROLES,
  IdentityError,
  type ActiveRepresentation,
  type AuthenticatedAccount,
  type IdentityAuthorizer,
  type IdentityConfiguration,
  type IdentityProvider,
  type InternalAuthorization,
  type InternalRole,
  type PublicationAuthorizer,
  type SafeStoragePort,
  type SessionView,
} from "./types.js";
