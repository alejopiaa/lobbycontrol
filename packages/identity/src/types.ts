import type { AccountInfo } from "@azure/msal-node";

/** Catálogo cerrado de roles internos soportados por el control de acceso. */
export const INTERNAL_ROLES = [
  "Administrador",
  "Auditor",
  "Analista",
  "Sujeto Pasivo",
  "Asistente técnico",
] as const;

/** Rol interno válido dentro de la aplicación. */
export type InternalRole = (typeof INTERNAL_ROLES)[number];

/** Parámetros validados de conexión OAuth y SharePoint para el proveedor de identidad. */
export interface IdentityConfiguration {
  readonly clientId: string;
  readonly tenantId: string;
  readonly authority: string;
  readonly scopes: readonly string[];
  readonly sharePointOrigin: string;
  /** Puerto loopback opcional para el listener local de redirección OAuth. */
  readonly preferredPort?: number;
}

/** Cuenta autenticada devuelta por el proveedor externo tras validar tenant y expiración. */
export interface AuthenticatedAccount {
  readonly account: AccountInfo;
  readonly email: string;
  readonly displayName: string;
  readonly tenantId: string;
  readonly expiresAt: string;
}

/** Identidad representada asumida temporalmente por un usuario autorizado. */
export interface ActiveRepresentation {
  readonly rut: string;
  readonly name: string;
}

/** Resultado de autorización interna resuelto contra el directorio local de usuarios. */
export interface InternalAuthorization {
  readonly userId: string;
  readonly role: InternalRole;
  readonly representation: ActiveRepresentation | null;
}

/** Proyección pública e inmutable de la sesión activa expuesta al renderer. */
export interface SessionView {
  readonly email: string;
  readonly displayName: string;
  readonly role: InternalRole;
  readonly representation: ActiveRepresentation | null;
  readonly canPublish: boolean;
  readonly expiresAt: string;
}

/** Puerto de abstracción sobre el proveedor OAuth/SSO y su caché de tokens. */
export interface IdentityProvider {
  authenticate(signal: AbortSignal): Promise<AuthenticatedAccount>;
  refresh(account: AccountInfo, signal: AbortSignal): Promise<AuthenticatedAccount>;
  accessToken(account: AccountInfo, signal: AbortSignal): Promise<string>;
  signOut(account: AccountInfo): Promise<void>;
  clearCache(): Promise<void>;
}

/** Puerto para validar pertenencia al directorio local y resolver cambios de representación. */
export interface IdentityAuthorizer {
  authorize(
    account: AuthenticatedAccount,
    signal?: AbortSignal,
  ): Promise<InternalAuthorization | null>;
  listRepresentations(
    account: AuthenticatedAccount,
    authorization: InternalAuthorization,
  ): Promise<readonly ActiveRepresentation[]>;
  switchRepresentation(
    account: AuthenticatedAccount,
    authorization: InternalAuthorization,
    target: ActiveRepresentation | null,
  ): Promise<InternalAuthorization | null>;
}

/** Puerto que determina si la sesión autorizada posee permisos efectivos de publicación remota. */
export interface PublicationAuthorizer {
  canPublish(account: AuthenticatedAccount, authorization: InternalAuthorization): Promise<boolean>;
}

/** Puerto abstracto sobre almacenamiento cifrado del sistema operativo para persistir secretos locales. */
export interface SafeStoragePort {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  getSelectedStorageBackend?(): string;
  encryptStringAsync(plaintext: string): Promise<Buffer>;
  decryptStringAsync(
    encrypted: Buffer,
  ): Promise<{ readonly result: string; readonly shouldReEncrypt: boolean }>;
}

/** Error controlado de identidad con código diagnóstico y bandera opcional de reintento. */
export class IdentityError extends Error {
  public constructor(
    public readonly code: string,
    message: string,
    public readonly retryable = false,
  ) {
    super(message);
    this.name = "IdentityError";
  }
}
