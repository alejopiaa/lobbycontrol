import crypto, { type KeyObject } from "node:crypto";
import { canonicalManifestBytes } from "./canonical.js";
import type {
  SnapshotManifest,
  SnapshotManifestUnsigned,
  SnapshotSigner,
  SnapshotVerifier,
} from "./types.js";

/** Verificador de firmas Ed25519 sobre los bytes canónicos de manifiestos de snapshot. */
export class Ed25519SnapshotVerifier implements SnapshotVerifier {
  public constructor(private readonly publicKey: KeyObject) {}

  /** Verifica si la firma Base64 del manifiesto corresponde a la llave pública configurada. */
  public async verify(manifest: SnapshotManifest): Promise<boolean> {
    const signature = Buffer.from(manifest.signature, "base64");
    // Ed25519 aplica su propio hash interno (RFC 8032), por lo que el algoritmo externo se pasa como null.
    return crypto.verify(null, canonicalManifestBytes(manifest), this.publicKey, signature);
  }
}

/** Firmador y verificador Ed25519 de manifiestos de snapshot sin firma previa. */
export class Ed25519SnapshotSigner implements SnapshotSigner {
  public constructor(
    private readonly privateKey: KeyObject,
    private readonly publicKey: KeyObject,
  ) {}

  /** Firma los bytes canónicos de `manifest` devolviendo una copia congelada con `signature` en Base64. */
  public async sign(manifest: SnapshotManifestUnsigned): Promise<SnapshotManifest> {
    const signature = crypto.sign(null, canonicalManifestBytes(manifest), this.privateKey);
    return Object.freeze({ ...manifest, signature: signature.toString("base64") });
  }

  public async verify(manifest: SnapshotManifest): Promise<boolean> {
    return new Ed25519SnapshotVerifier(this.publicKey).verify(manifest);
  }
}
