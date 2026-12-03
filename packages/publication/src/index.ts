/** Punto de entrada público de publicación firmada, transporte SharePoint, credenciales y sincronización. */
export {
  isValidPublisherEmail,
  normalizePublisherEmail,
  TrustedPublisherRegistry,
  type TrustedPublisherDescriptor,
  type TrustedPublisherRecord,
  type TrustedPublisherStatus,
} from "./trust.js";
export { canonicalManifestBytes } from "./canonical.js";
export { Ed25519SnapshotSigner, Ed25519SnapshotVerifier } from "./ed25519.js";
export {
  createPortableCredential,
  decryptPortableCredential,
  MAX_PUBLISHER_CREDENTIAL_BYTES,
  parsePortableCredential,
  publicKeyFingerprint,
} from "./credential.js";
export {
  PublisherCredentialVault,
  type CredentialStoragePort,
  type PublisherCredentialStatus,
  type PublisherTrustPort,
} from "./credential-vault.js";
export { FilePublicationJournal } from "./journal.js";
export {
  MutationPublicationService,
  type MutationExecutionOptions,
  type MutationJournalEntry,
} from "./mutation-service.js";
export {
  SnapshotPublicationService,
  type SnapshotExecutionOptions,
  type SnapshotPublicationInput,
} from "./snapshot-service.js";
export {
  SnapshotSynchronizationService,
  type SnapshotSynchronizationInput,
} from "./synchronization-service.js";
export {
  MAX_MUTATION_PAYLOAD_BYTES,
  SharePointFolderMutationTransport,
  SharePointListMutationTransport,
  SharePointSnapshotTransport,
  type AuthorizedFetchPort,
  type FolderMutationEntityRecord,
  type SharePointListMutationConfiguration,
  type SharePointPublicationConfiguration,
} from "./sharepoint-transport.js";
export { gzipAndHashFile, type StreamedArtifact } from "./streaming.js";
export {
  PublicationError,
  type MutationApplied,
  type MutationConflict,
  type MutationReceipt,
  type MutationRequest,
  type MutationResult,
  type MutationTransport,
  type PreparedSnapshot,
  type PublicationJournal,
  type PublicationJournalEntry,
  type RemoteMutationRecord,
  type SnapshotHead,
  type SnapshotKind,
  type SnapshotManifest,
  type SnapshotManifestUnsigned,
  type SnapshotReceipt,
  type SnapshotSigner,
  type SnapshotTransport,
  type SnapshotVerifier,
} from "./types.js";
