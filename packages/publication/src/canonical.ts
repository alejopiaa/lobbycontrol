import type { SnapshotManifest, SnapshotManifestUnsigned } from "./types.js";

// Mantiene un orden determinista de claves excluyendo `signature` para firma y verificación Ed25519 reproducibles.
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

/**
 * Serializa en UTF-8 los campos firmables del manifiesto de snapshot siguiendo el orden canónico fijo.
 *
 * @param manifest - Manifiesto firmado o sin firma a canonicalizar.
 * @returns Buffer JSON sin `signature` listo para firmar o verificar.
 */
export function canonicalManifestBytes(
  manifest: SnapshotManifestUnsigned | SnapshotManifest,
): Buffer {
  const ordered = Object.fromEntries(manifestKeys.map((key) => [key, manifest[key]]));
  return Buffer.from(JSON.stringify(ordered), "utf8");
}
