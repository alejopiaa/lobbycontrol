import fs from "node:fs";
import path from "node:path";
import {
  PublicationError,
  type SnapshotKind,
  type SnapshotManifest,
  type SnapshotReceipt,
  type SnapshotTransport,
  type SnapshotVerifier,
} from "./types.js";

export interface SnapshotSynchronizationInput {
  readonly kind: SnapshotKind;
  readonly acceptedGeneration: number;
  readonly stagingDirectory: string;
}

export class SnapshotSynchronizationService {
  public constructor(
    private readonly transport: SnapshotTransport,
    private readonly verifier: SnapshotVerifier,
  ) {}

  public async synchronize(
    input: SnapshotSynchronizationInput,
    signal: AbortSignal,
    install: (manifest: SnapshotManifest, compressedFile: string, etag: string) => Promise<void>,
  ): Promise<SnapshotReceipt> {
    if (signal.aborted) {
      throw new PublicationError("PUBLICATION_CANCELLED", "Se canceló la sincronización.");
    }
    const head = await this.transport.readHead(input.kind, signal);
    const manifest = head.manifest;
    if (!manifest) {
      throw new PublicationError("SNAPSHOT_MISSING", "No existe un snapshot remoto.", true);
    }
    if (manifest.generation < input.acceptedGeneration) {
      throw new PublicationError("GENERATION_ROLLBACK", "Se rechazó una generación anterior.");
    }
    if (!(await this.verifier.verify(manifest))) {
      throw new PublicationError("SIGNATURE_INVALID", "La firma del snapshot no es válida.");
    }
    await fs.promises.mkdir(input.stagingDirectory, { recursive: true });
    const compressedFile = path.join(
      input.stagingDirectory,
      `${manifest.operationId}.download.db.gz`,
    );
    try {
      await this.transport.downloadBinary(input.kind, manifest.fileName, compressedFile, signal);
      if (signal.aborted) {
        throw new PublicationError("PUBLICATION_CANCELLED", "Se canceló la sincronización.");
      }
      await install(manifest, compressedFile, head.etag);
      return Object.freeze({
        operationId: manifest.operationId,
        kind: manifest.kind,
        generation: manifest.generation,
        sha256: manifest.sha256,
        etag: head.etag,
        confirmed: true,
      });
    } finally {
      await fs.promises.rm(compressedFile, { force: true });
    }
  }
}
