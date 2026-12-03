export type SnapshotKind = "data" | "users";

export interface SnapshotManifestUnsigned {
  readonly schemaVersion: 1;
  readonly kind: SnapshotKind;
  readonly operationId: string;
  readonly generation: number;
  readonly fileName: string;
  readonly sha256: string;
  readonly sourceBytes: number;
  readonly compressedBytes: number;
  readonly compression: "gzip";
  readonly publishedAt: string;
  readonly publishedBy: string;
  readonly signingKeyId: string;
  readonly signatureAlgorithm: "ed25519";
}

export interface SnapshotManifest extends SnapshotManifestUnsigned {
  readonly signature: string;
}

export interface PreparedSnapshot {
  readonly compressedFile: string;
  readonly manifest: SnapshotManifest;
}

export interface SnapshotHead {
  readonly etag: string;
  readonly manifest: SnapshotManifest | null;
}

export interface SnapshotReceipt {
  readonly operationId: string;
  readonly kind: SnapshotKind;
  readonly generation: number;
  readonly sha256: string;
  readonly etag: string;
  readonly confirmed: true;
}

export interface MutationRequest<TPayload> {
  readonly operationId: string;
  readonly collection: string;
  readonly entityId: string;
  readonly expectedEtag: string;
  readonly payload: TPayload;
}

export interface MutationReceipt {
  readonly operationId: string;
  readonly collection: string;
  readonly entityId: string;
  readonly etag: string;
  readonly committedAt: string;
}

export interface MutationConflict {
  readonly status: "conflict";
  readonly currentEtag: string;
}

export interface MutationApplied {
  readonly status: "applied";
  readonly receipt: MutationReceipt;
}

export type MutationResult = MutationConflict | MutationApplied;

export interface SnapshotSigner {
  sign(manifest: SnapshotManifestUnsigned): Promise<SnapshotManifest>;
  verify(manifest: SnapshotManifest): Promise<boolean>;
}

export interface SnapshotVerifier {
  verify(manifest: SnapshotManifest): Promise<boolean>;
}

export interface SnapshotTransport {
  readHead(kind: SnapshotKind, signal: AbortSignal): Promise<SnapshotHead>;
  uploadBinary(
    kind: SnapshotKind,
    fileName: string,
    sourceFile: string,
    operationId: string,
    signal: AbortSignal,
  ): Promise<void>;
  downloadBinary(
    kind: SnapshotKind,
    fileName: string,
    destinationFile: string,
    signal: AbortSignal,
  ): Promise<void>;
  compareAndSwapManifest(
    kind: SnapshotKind,
    expectedEtag: string,
    manifest: SnapshotManifest,
    signal: AbortSignal,
  ): Promise<{ readonly etag: string } | null>;
  deleteBinary(
    kind: SnapshotKind,
    fileName: string,
    operationId: string,
    signal: AbortSignal,
  ): Promise<void>;
  listBinaries(kind: SnapshotKind, signal: AbortSignal): Promise<readonly string[]>;
}

export interface RemoteMutationRecord {
  readonly operationId: string;
  readonly collection: string;
  readonly entityKey: string;
  readonly entityId: string;
  readonly payloadJson: string;
  readonly etag: string;
  readonly committedAt: string;
}

export interface MutationTransport<TPayload> {
  findOperation(operationId: string, signal: AbortSignal): Promise<MutationReceipt | null>;
  apply(request: MutationRequest<TPayload>, signal: AbortSignal): Promise<MutationResult>;
  listAll?(signal: AbortSignal): Promise<readonly RemoteMutationRecord[]>;
}

export type PublicationJournalEntry =
  | {
      readonly type: "mutation";
      readonly operationId: string;
      readonly state: "prepared" | "uncertain";
      readonly request: MutationRequest<unknown>;
      readonly updatedAt: string;
    }
  | {
      readonly type: "snapshot";
      readonly operationId: string;
      readonly state: "prepared" | "uploaded" | "uncertain";
      readonly kind: SnapshotKind;
      readonly expectedEtag: string;
      readonly manifest: SnapshotManifest;
      readonly compressedFile: string;
      readonly updatedAt: string;
    };

export interface PublicationJournal {
  get(operationId: string): Promise<PublicationJournalEntry | null>;
  put(entry: PublicationJournalEntry): Promise<void>;
  remove(operationId: string): Promise<void>;
  list(): Promise<readonly PublicationJournalEntry[]>;
}

export class PublicationError extends Error {
  public constructor(
    public readonly code: string,
    message: string,
    public readonly retryable = false,
  ) {
    super(message);
    this.name = "PublicationError";
  }
}
