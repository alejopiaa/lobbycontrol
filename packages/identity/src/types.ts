import type { AccountInfo } from "@azure/msal-node";

export const INTERNAL_ROLES = [
  "Administrador",
  "Auditor",
  "Analista",
  "Sujeto Pasivo",
  "Asistente técnico",
] as const;

export type InternalRole = (typeof INTERNAL_ROLES)[number];

export interface IdentityConfiguration {
  readonly clientId: string;
  readonly tenantId: string;
  readonly authority: string;
  readonly scopes: readonly string[];
  readonly sharePointOrigin: string;
  readonly preferredPort?: number;
}

export interface AuthenticatedAccount {
  readonly account: AccountInfo;
  readonly email: string;
  readonly displayName: string;
  readonly tenantId: string;
  readonly expiresAt: string;
}

export interface ActiveRepresentation {
  readonly rut: string;
  readonly name: string;
}

export interface InternalAuthorization {
  readonly userId: string;
  readonly role: InternalRole;
  readonly representation: ActiveRepresentation | null;
}

export interface SessionView {
  readonly email: string;
  readonly displayName: string;
  readonly role: InternalRole;
  readonly representation: ActiveRepresentation | null;
  readonly canPublish: boolean;
  readonly expiresAt: string;
}

export interface IdentityProvider {
  authenticate(signal: AbortSignal): Promise<AuthenticatedAccount>;
  refresh(account: AccountInfo, signal: AbortSignal): Promise<AuthenticatedAccount>;
  accessToken(account: AccountInfo, signal: AbortSignal): Promise<string>;
  signOut(account: AccountInfo): Promise<void>;
  clearCache(): Promise<void>;
}

export interface IdentityAuthorizer {
  authorize(account: AuthenticatedAccount): Promise<InternalAuthorization | null>;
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

export interface PublicationAuthorizer {
  canPublish(account: AuthenticatedAccount, authorization: InternalAuthorization): Promise<boolean>;
}

export interface SafeStoragePort {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  getSelectedStorageBackend?(): string;
  encryptStringAsync(plaintext: string): Promise<Buffer>;
  decryptStringAsync(
    encrypted: Buffer,
  ): Promise<{ readonly result: string; readonly shouldReEncrypt: boolean }>;
}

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
