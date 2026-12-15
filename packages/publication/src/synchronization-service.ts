import crypto from "node:crypto";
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

/** Parámetros de entrada para sincronizar un snapshot remoto verificando monotonicidad de generación. */
export interface SnapshotSynchronizationInput {
  readonly kind: SnapshotKind;
  readonly acceptedGeneration: number;
  readonly stagingDirectory: string;
}

/** Coordina la descarga verificada de snapshots remotos y su instalación local mediante callback. */
export class SnapshotSynchronizationService {
  public constructor(
    private readonly transport: SnapshotTransport,
    private readonly verifier: SnapshotVerifier,
  ) {}

  /**
   * Lee la cabecera remota, valida generación monotónica y firma Ed25519 antes de descargar e instalar.
   *
   * @param input - Tipo de snapshot, generación mínima aceptada y carpeta staging.
   * @param signal - Señal de cancelación para red y descarga.
   * @param install - Instalador local invocado con el manifiesto verificado y la ruta `.db.gz`.
   * @returns Recibo confirmado con generación, digest y ETag sincronizado.
   */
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
    // Bloquea ataques de rollback impidiendo retroceder a una generación inferior a la aceptada.
    if (manifest.generation < input.acceptedGeneration) {
      throw new PublicationError("GENERATION_ROLLBACK", "Se rechazó una generación anterior.");
    }
    // Verifica la firma del manifiesto antes de iniciar la descarga del archivo binario comprimido.
    if (!(await this.verifier.verify(manifest))) {
      throw new PublicationError("SIGNATURE_INVALID", "La firma del snapshot no es válida.");
    }
    await fs.promises.mkdir(input.stagingDirectory, { recursive: true });
    const compressedFile = path.join(
      input.stagingDirectory,
      `${manifest.operationId}.${crypto.randomUUID()}.download.db.gz`,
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
      await fs.promises.rm(compressedFile, { force: true }).catch(() => undefined);
    }
  }
}
