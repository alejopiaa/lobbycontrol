import crypto, { type KeyObject } from "node:crypto";
import { canonicalManifestBytes } from "./canonical.js";
import type {
  SnapshotManifest,
  SnapshotManifestUnsigned,
  SnapshotSigner,
  SnapshotVerifier,
} from "./types.js";

export class Ed25519SnapshotVerifier implements SnapshotVerifier {
  public constructor(private readonly publicKey: KeyObject) {}

  public async verify(manifest: SnapshotManifest): Promise<boolean> {
    const signature = Buffer.from(manifest.signature, "base64");
    return crypto.verify(null, canonicalManifestBytes(manifest), this.publicKey, signature);
  }
}

export class Ed25519SnapshotSigner implements SnapshotSigner {
  public constructor(
    private readonly privateKey: KeyObject,
    private readonly publicKey: KeyObject,
  ) {}

  public async sign(manifest: SnapshotManifestUnsigned): Promise<SnapshotManifest> {
    const signature = crypto.sign(null, canonicalManifestBytes(manifest), this.privateKey);
    return Object.freeze({ ...manifest, signature: signature.toString("base64") });
  }

  public async verify(manifest: SnapshotManifest): Promise<boolean> {
    return new Ed25519SnapshotVerifier(this.publicKey).verify(manifest);
  }
}
