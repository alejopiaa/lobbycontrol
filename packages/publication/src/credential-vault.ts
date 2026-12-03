import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  MAX_PUBLISHER_CREDENTIAL_BYTES,
  decryptPortableCredential,
  publicKeyFingerprint,
} from "./credential.js";
import { Ed25519SnapshotSigner } from "./ed25519.js";
import { PublicationError, type SnapshotKind, type SnapshotSigner } from "./types.js";

export interface CredentialStoragePort {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  getSelectedStorageBackend?(): string;
  encryptStringAsync(value: string): Promise<Buffer>;
  decryptStringAsync(encrypted: Buffer): Promise<{
    readonly result: string;
    readonly shouldReEncrypt: boolean;
    readonly isTemporarilyUnavailable?: boolean;
  }>;
}

export interface PublisherTrustPort {
  authorize(
    publisherEmail: string,
    keyId: string,
    fingerprint: string,
    scope?: SnapshotKind,
  ): Promise<boolean>;
}

export interface PublisherCredentialStatus {
  readonly encryptionAvailable: boolean;
  readonly credentialReady: boolean;
  readonly credentialBusy: boolean;
  readonly keyId: string | null;
  readonly fingerprint: string | null;
}

interface ProtectedCredentialV1 {
  readonly schemaVersion: 1;
  readonly keyId: string;
  readonly fingerprint: string;
  readonly privateKeyPkcs8: string;
}

interface ProtectedCredentialV2 {
  readonly schemaVersion: 2;
  readonly keyId: string;
  readonly fingerprint: string;
  readonly boundEmail: string;
  readonly privateKeyPkcs8: string;
}

type ProtectedCredential = ProtectedCredentialV1 | ProtectedCredentialV2;

function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

function parseProtected(value: string): ProtectedCredential {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new PublicationError("KEY_STORAGE_INVALID", "La credencial local no es válida.");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new PublicationError("KEY_STORAGE_INVALID", "La credencial local no es válida.");
  }
  const candidate = parsed as Record<string, unknown>;
  if (
    typeof candidate.keyId !== "string" ||
    typeof candidate.fingerprint !== "string" ||
    typeof candidate.privateKeyPkcs8 !== "string"
  ) {
    throw new PublicationError("KEY_STORAGE_INVALID", "La credencial local no es válida.");
  }
  if (candidate.schemaVersion === 1) {
    return {
      schemaVersion: 1,
      keyId: candidate.keyId,
      fingerprint: candidate.fingerprint,
      privateKeyPkcs8: candidate.privateKeyPkcs8,
    };
  }
  if (
    candidate.schemaVersion === 2 &&
    typeof candidate.boundEmail === "string" &&
    candidate.boundEmail.trim().length > 0
  ) {
    return {
      schemaVersion: 2,
      keyId: candidate.keyId,
      fingerprint: candidate.fingerprint,
      boundEmail: normalizeEmail(candidate.boundEmail),
      privateKeyPkcs8: candidate.privateKeyPkcs8,
    };
  }
  throw new PublicationError("KEY_STORAGE_INVALID", "La credencial local no es válida.");
}

export class PublisherCredentialVault {
  private busy = false;
  private readonly directory: string;
  private readonly file: string;

  public constructor(
    rootDirectory: string,
    private readonly storage: CredentialStoragePort,
    private readonly trust: PublisherTrustPort,
  ) {
    this.directory = path.join(rootDirectory, "security");
    this.file = path.join(this.directory, "publisher-credential.bin");
  }

  public async status(
    publisherEmail: string,
    scope: SnapshotKind,
  ): Promise<PublisherCredentialStatus> {
    const encryptionAvailable = await this.encryptionAvailable();
    if (!encryptionAvailable || this.busy) {
      return Object.freeze({
        encryptionAvailable,
        credentialReady: false,
        credentialBusy: this.busy,
        keyId: null,
        fingerprint: null,
      });
    }
    try {
      const metadata = await this.withSigner(
        publisherEmail,
        scope,
        async (_signer, keyId, fingerprint) => Object.freeze({ keyId, fingerprint }),
      );
      return Object.freeze({
        encryptionAvailable: true,
        credentialReady: true,
        credentialBusy: false,
        keyId: metadata.keyId,
        fingerprint: metadata.fingerprint,
      });
    } catch {
      return Object.freeze({
        encryptionAvailable: true,
        credentialReady: false,
        credentialBusy: false,
        keyId: null,
        fingerprint: null,
      });
    }
  }

  public async import(
    input: Buffer,
    password: string,
    publisherEmail: string,
  ): Promise<{ readonly keyId: string; readonly fingerprint: string }> {
    const normalizedEmail = normalizeEmail(publisherEmail);
    if (!normalizedEmail) {
      throw new PublicationError(
        "PUBLISHER_FORBIDDEN",
        "La identidad del publicador no es válida.",
      );
    }
    return this.exclusive(async () => {
      await this.requireEncryption();
      const unlocked = await decryptPortableCredential(input, password);
      if (!(await this.trust.authorize(normalizedEmail, unlocked.keyId, unlocked.fingerprint))) {
        throw new PublicationError("PUBLISHER_NOT_TRUSTED", "La clave no está autorizada.");
      }
      const bytes = unlocked.privateKey.export({ type: "pkcs8", format: "der" });
      if (!Buffer.isBuffer(bytes))
        throw new PublicationError("KEY_STORAGE_INVALID", "Clave inválida.");
      try {
        const protectedValue: ProtectedCredentialV2 = {
          schemaVersion: 2,
          keyId: unlocked.keyId,
          fingerprint: unlocked.fingerprint,
          boundEmail: normalizedEmail,
          privateKeyPkcs8: bytes.toString("base64"),
        };
        const encrypted = await this.storage.encryptStringAsync(JSON.stringify(protectedValue));
        await this.writeEncrypted(encrypted);
      } finally {
        bytes.fill(0);
      }
      return Object.freeze({ keyId: unlocked.keyId, fingerprint: unlocked.fingerprint });
    });
  }

  public async withSigner<T>(
    publisherEmail: string,
    scope: SnapshotKind,
    operation: (signer: SnapshotSigner, keyId: string, fingerprint: string) => Promise<T>,
  ): Promise<T> {
    const normalizedEmail = normalizeEmail(publisherEmail);
    if (!normalizedEmail) {
      throw new PublicationError(
        "PUBLISHER_FORBIDDEN",
        "La identidad del publicador no es válida.",
      );
    }
    return this.exclusive(async () => {
      await this.requireEncryption();
      const stat = await fs.promises.lstat(this.file);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_PUBLISHER_CREDENTIAL_BYTES) {
        throw new PublicationError("KEY_STORAGE_INVALID", "La credencial local no es válida.");
      }
      const decrypted = await this.storage.decryptStringAsync(
        await fs.promises.readFile(this.file),
      );
      if (
        decrypted.isTemporarilyUnavailable ||
        Buffer.byteLength(decrypted.result) > MAX_PUBLISHER_CREDENTIAL_BYTES
      ) {
        throw new PublicationError(
          "KEY_STORAGE_UNAVAILABLE",
          "La credencial no está disponible.",
          true,
        );
      }
      const value = parseProtected(decrypted.result);
      if (value.schemaVersion === 2 && value.boundEmail !== normalizedEmail) {
        throw new PublicationError(
          "PUBLISHER_KEY_INVALID",
          "La credencial local pertenece a otra cuenta.",
        );
      }
      const bytes = Buffer.from(value.privateKeyPkcs8, "base64");
      try {
        const privateKey = crypto.createPrivateKey({ key: bytes, type: "pkcs8", format: "der" });
        if (
          privateKey.asymmetricKeyType !== "ed25519" ||
          publicKeyFingerprint(privateKey) !== value.fingerprint ||
          !(await this.trust.authorize(normalizedEmail, value.keyId, value.fingerprint, scope))
        ) {
          throw new PublicationError("PUBLISHER_KEY_INVALID", "La clave local no está autorizada.");
        }
        if (decrypted.shouldReEncrypt || value.schemaVersion === 1) {
          const upgraded: ProtectedCredentialV2 = {
            schemaVersion: 2,
            keyId: value.keyId,
            fingerprint: value.fingerprint,
            boundEmail: normalizedEmail,
            privateKeyPkcs8: value.privateKeyPkcs8,
          };
          await this.writeEncrypted(
            await this.storage.encryptStringAsync(JSON.stringify(upgraded)),
          );
        }
        return await operation(
          new Ed25519SnapshotSigner(privateKey, crypto.createPublicKey(privateKey)),
          value.keyId,
          value.fingerprint,
        );
      } finally {
        bytes.fill(0);
      }
    });
  }

  private async encryptionAvailable(): Promise<boolean> {
    try {
      return (
        (await this.storage.isAsyncEncryptionAvailable()) &&
        this.storage.getSelectedStorageBackend?.() !== "basic_text"
      );
    } catch {
      return false;
    }
  }

  private async requireEncryption(): Promise<void> {
    if (!(await this.encryptionAvailable())) {
      throw new PublicationError(
        "KEY_STORAGE_UNAVAILABLE",
        "El cifrado seguro del perfil no está disponible.",
      );
    }
  }

  private async exclusive<T>(operation: () => Promise<T>): Promise<T> {
    if (this.busy)
      throw new PublicationError("KEY_STORAGE_BUSY", "La credencial está en uso.", true);
    this.busy = true;
    try {
      return await operation();
    } finally {
      this.busy = false;
    }
  }

  private async writeEncrypted(encrypted: Buffer): Promise<void> {
    await fs.promises.mkdir(this.directory, { recursive: true, mode: 0o700 });
    if ((await fs.promises.lstat(this.directory)).isSymbolicLink()) {
      throw new PublicationError("KEY_STORAGE_INVALID", "La ubicación no es válida.");
    }
    const temporary = path.join(this.directory, `credential-${crypto.randomUUID()}.tmp`);
    try {
      await fs.promises.writeFile(temporary, encrypted, { flag: "wx", mode: 0o600 });
      await fs.promises.rename(temporary, this.file);
    } finally {
      await fs.promises.rm(temporary, { force: true });
    }
  }
}
