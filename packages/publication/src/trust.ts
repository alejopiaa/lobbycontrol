import crypto, { type KeyObject } from "node:crypto";
import { canonicalManifestBytes } from "./canonical.js";
import { publicKeyFingerprint } from "./credential.js";
import type { PublisherTrustPort } from "./credential-vault.js";
import {
  PublicationError,
  type SnapshotKind,
  type SnapshotManifest,
  type SnapshotVerifier,
} from "./types.js";

/** Estado de vigencia de una llave pública dentro del registro de confianza. */
export type TrustedPublisherStatus = "active" | "revoked";

/** Entrada declarativa de confianza con clave pública PEM Ed25519, alcances y estado. */
export interface TrustedPublisherRecord {
  readonly keyId: string;
  readonly publicKeyPem: string;
  readonly scopes: readonly SnapshotKind[];
  readonly status: TrustedPublisherStatus;
}

/** Proyección pública de una clave de confianza compilada sin exponer objetos internos. */
export interface TrustedPublisherDescriptor {
  readonly keyId: string;
  readonly fingerprint: string;
  readonly scopes: readonly SnapshotKind[];
  readonly status: TrustedPublisherStatus;
}

interface CompiledPublisherEntry {
  readonly keyId: string;
  readonly publicKey: KeyObject;
  readonly fingerprint: string;
  readonly scopes: ReadonlySet<SnapshotKind>;
  readonly status: TrustedPublisherStatus;
}

const KEY_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Normaliza correos de publicadores recortando espacios y convirtiendo a minúsculas. */
export function normalizePublisherEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Valida formato y longitud máxima (254 caracteres) de un correo de publicador. */
export function isValidPublisherEmail(email: string): boolean {
  const normalized = normalizePublisherEmail(email);
  return normalized.length > 0 && normalized.length <= 254 && EMAIL_PATTERN.test(normalized);
}

/**
 * Registro de llaves Ed25519 confiables para verificar snapshots con soporte de rotación, alcances y revocación.
 */
export class TrustedPublisherRegistry implements PublisherTrustPort, SnapshotVerifier {
  private readonly entries = new Map<string, CompiledPublisherEntry>();

  public constructor(records: readonly TrustedPublisherRecord[]) {
    for (const record of records) {
      if (!KEY_ID_PATTERN.test(record.keyId)) {
        throw new PublicationError(
          "TRUST_CONFIG_INVALID",
          `Identificador de clave inválido: ${record.keyId}`,
        );
      }
      if (this.entries.has(record.keyId)) {
        throw new PublicationError(
          "TRUST_CONFIG_INVALID",
          `Identificador de clave duplicado: ${record.keyId}`,
        );
      }
      if (record.status !== "active" && record.status !== "revoked") {
        throw new PublicationError(
          "TRUST_CONFIG_INVALID",
          `Estado de clave inválido para ${record.keyId}.`,
        );
      }
      const scopes = new Set<SnapshotKind>(record.scopes);
      if (scopes.size === 0 || [...scopes].some((scope) => scope !== "data" && scope !== "users")) {
        throw new PublicationError(
          "TRUST_CONFIG_INVALID",
          `Alcances inválidos para ${record.keyId}.`,
        );
      }
      let publicKey: KeyObject;
      let fingerprint: string;
      try {
        publicKey = crypto.createPublicKey(record.publicKeyPem);
        fingerprint = publicKeyFingerprint(publicKey);
      } catch {
        throw new PublicationError(
          "TRUST_CONFIG_INVALID",
          `Clave pública Ed25519 inválida para ${record.keyId}.`,
        );
      }
      this.entries.set(
        record.keyId,
        Object.freeze({
          keyId: record.keyId,
          publicKey,
          fingerprint,
          scopes,
          status: record.status,
        }),
      );
    }
  }

  public get(keyId: string): TrustedPublisherDescriptor | null {
    const entry = this.entries.get(keyId);
    return entry ? this.descriptorOf(entry) : null;
  }

  public list(): readonly TrustedPublisherDescriptor[] {
    return Object.freeze([...this.entries.values()].map((entry) => this.descriptorOf(entry)));
  }

  /** Valida que el correo sea válido y que `keyId` esté activo, coincida en huella y cubra el `scope`. */
  public async authorize(
    publisherEmail: string,
    keyId: string,
    candidateFingerprint: string,
    scope?: SnapshotKind,
  ): Promise<boolean> {
    if (!isValidPublisherEmail(publisherEmail)) return false;
    const entry = this.entries.get(keyId);
    if (!entry || entry.status !== "active") return false;
    if (entry.fingerprint !== candidateFingerprint) return false;
    if (scope !== undefined && !entry.scopes.has(scope)) return false;
    return true;
  }

  /** Verifica la firma Ed25519 de un manifiesto contra una clave activa autorizada para su `kind`. */
  public async verify(manifest: SnapshotManifest): Promise<boolean> {
    const entry = this.entries.get(manifest.signingKeyId);
    if (!entry || entry.status !== "active") return false;
    if (!entry.scopes.has(manifest.kind)) return false;
    try {
      const signature = Buffer.from(manifest.signature, "base64");
      return crypto.verify(null, canonicalManifestBytes(manifest), entry.publicKey, signature);
    } catch {
      return false;
    }
  }

  private descriptorOf(entry: CompiledPublisherEntry): TrustedPublisherDescriptor {
    return Object.freeze({
      keyId: entry.keyId,
      fingerprint: entry.fingerprint,
      scopes: Object.freeze([...entry.scopes]),
      status: entry.status,
    });
  }
}
