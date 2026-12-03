import type { SnapshotManifest, SnapshotManifestUnsigned } from "./types.js";

const manifestKeys: readonly (keyof SnapshotManifestUnsigned)[] = [
  "schemaVersion",
  "kind",
  "operationId",
  "generation",
  "fileName",
  "sha256",
  "sourceBytes",
  "compressedBytes",
  "compression",
  "publishedAt",
  "publishedBy",
  "signingKeyId",
  "signatureAlgorithm",
];

export function canonicalManifestBytes(
  manifest: SnapshotManifestUnsigned | SnapshotManifest,
): Buffer {
  const ordered = Object.fromEntries(manifestKeys.map((key) => [key, manifest[key]]));
  return Buffer.from(JSON.stringify(ordered), "utf8");
}
