import fs from "node:fs";
import path from "node:path";
import { gzipAndHashFile } from "./streaming.js";
import {
  PublicationError,
  type PublicationJournal,
  type SnapshotKind,
  type SnapshotManifest,
  type SnapshotReceipt,
  type SnapshotSigner,
  type SnapshotTransport,
} from "./types.js";

/** Parámetros requeridos para empaquetar, firmar y publicar un snapshot SQLite remoto. */
export interface SnapshotPublicationInput {
  readonly operationId: string;
  readonly kind: SnapshotKind;
  readonly sourceFile: string;
  readonly stagingDirectory: string;
  readonly publishedBy: string;
  readonly signingKeyId: string;
  readonly expectedEtag?: string;
}

/** Callbacks de instalación local y control de cancelación durante la publicación de snapshots. */
export interface SnapshotExecutionOptions {
  readonly signal: AbortSignal;
  readonly markCommitted?: () => void;
  readonly install: (manifest: SnapshotManifest) => Promise<void>;
}

function receipt(manifest: SnapshotManifest, etag: string): SnapshotReceipt {
  return Object.freeze({
    operationId: manifest.operationId,
    kind: manifest.kind,
    generation: manifest.generation,
    sha256: manifest.sha256,
    etag,
    confirmed: true,
  });
}

/** Cantidad máxima de generaciones binarias históricas conservadas por defecto en el almacenamiento remoto. */
export const DEFAULT_SNAPSHOT_RETENTION = 10;

function parseSnapshotGeneration(kind: SnapshotKind, fileName: string): number | null {
  const match = new RegExp(`^${kind}_([1-9][0-9]*)_[a-f0-9]{16}\\.db\\.gz$`).exec(fileName);
  if (!match?.[1]) return null;
  const parsed = Number(match[1]);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

/** Orquesta compresión gzip, firma Ed25519, subida, CAS de manifiesto, recuperación y poda de snapshots. */
export class SnapshotPublicationService {
  private readonly retentionCount: number;

  public constructor(
    private readonly transport: SnapshotTransport,
    private readonly journal: PublicationJournal,
    private readonly signer: SnapshotSigner,
    retentionCount = DEFAULT_SNAPSHOT_RETENTION,
  ) {
    if (!Number.isSafeInteger(retentionCount) || retentionCount < 1) {
      throw new PublicationError(
        "PUBLICATION_CONFIG_INVALID",
        "La retención de snapshots debe ser al menos 1.",
      );
    }
    this.retentionCount = retentionCount;
  }

  /**
   * Comprime, firma y publica un snapshot verificando ETag esperado, rollback de binarios huérfanos y retención.
   *
   * @param input - Origen SQLite, directorio staging, tipo de snapshot y metadatos del publicador.
   * @param options - Señal de cancelación e instalador local tras confirmar el manifiesto remoto.
   * @returns Recibo confirmado con generación, SHA-256 y nuevo ETag remoto.
   */
  public async publish(
    input: SnapshotPublicationInput,
    options: SnapshotExecutionOptions,
  ): Promise<SnapshotReceipt> {
    if (options.signal.aborted) {
      throw new PublicationError("PUBLICATION_CANCELLED", "Se canceló la publicación.");
    }
    const initial = await this.transport.readHead(input.kind, options.signal);
    if (input.expectedEtag !== undefined && input.expectedEtag !== initial.etag) {
      throw new PublicationError(
        "PUBLICATION_CONFLICT",
        "El snapshot remoto cambió desde la última sincronización.",
        true,
      );
    }
    if (initial.manifest?.operationId === input.operationId) {
      await options.install(initial.manifest);
      return receipt(initial.manifest, initial.etag);
    }
    const generation = (initial.manifest?.generation ?? 0) + 1;
    await fs.promises.mkdir(input.stagingDirectory, { recursive: true });
    const compressedFile = path.join(input.stagingDirectory, `${input.operationId}.db.gz`);
    const manifest = await (async () => {
      const streamed = await gzipAndHashFile(input.sourceFile, compressedFile, options.signal);
      const fileName = `${input.kind}_${generation}_${streamed.sha256.slice(0, 16)}.db.gz`;
      const signed = await this.signer.sign({
        schemaVersion: 1,
        kind: input.kind,
        operationId: input.operationId,
        generation,
        fileName,
        sha256: streamed.sha256,
        sourceBytes: streamed.sourceBytes,
        compressedBytes: streamed.compressedBytes,
        compression: "gzip",
        publishedAt: new Date().toISOString(),
        publishedBy: input.publishedBy.trim().toLowerCase(),
        signingKeyId: input.signingKeyId,
        signatureAlgorithm: "ed25519",
      });
      // Verifica la firma antes de subir archivos a SharePoint para detectar fallos de clave sin tráfico remoto.
      if (!(await this.signer.verify(signed))) {
        throw new PublicationError("SIGNATURE_INVALID", "La firma del snapshot no es válida.");
      }
      await this.journal.put({
        type: "snapshot",
        operationId: input.operationId,
        state: "prepared",
        kind: input.kind,
        expectedEtag: initial.etag,
        manifest: signed,
        compressedFile,
        updatedAt: new Date().toISOString(),
      });
      return signed;
    })().catch(async (prepError: unknown) => {
      // Limpia el comprimido temporal si falla la firma o el registro inicial en journal.
      await fs.promises.rm(compressedFile, { force: true }).catch(() => undefined);
      throw prepError;
    });
    let committedEtag: string | null = null;
    try {
      await this.transport.uploadBinary(
        input.kind,
        manifest.fileName,
        compressedFile,
        input.operationId,
        options.signal,
      );
      await this.journal.put({
        type: "snapshot",
        operationId: input.operationId,
        state: "uploaded",
        kind: input.kind,
        expectedEtag: initial.etag,
        manifest,
        compressedFile,
        updatedAt: new Date().toISOString(),
      });
      if (options.signal.aborted) {
        throw new PublicationError("PUBLICATION_CANCELLED", "Se canceló la publicación.");
      }
      const swapped = await this.transport.compareAndSwapManifest(
        input.kind,
        initial.etag,
        manifest,
        options.signal,
      );
      if (!swapped) {
        throw new PublicationError("PUBLICATION_CONFLICT", "El manifiesto remoto cambió.");
      }
      committedEtag = swapped.etag;
      options.markCommitted?.();
      const confirmed = await this.transport.readHead(input.kind, AbortSignal.timeout(30_000));
      if (
        confirmed.manifest?.operationId !== input.operationId ||
        confirmed.manifest.signature !== manifest.signature
      ) {
        throw new PublicationError(
          "PUBLICATION_UNCONFIRMED",
          "El manifiesto publicado no pudo confirmarse.",
          true,
        );
      }
      await options.install(manifest);
      await this.journal.remove(input.operationId);
      await fs.promises.rm(compressedFile, { force: true });
      await this.pruneOldGenerations(input.kind, input.operationId, manifest.fileName);
      return receipt(manifest, confirmed.etag);
    } catch (error) {
      const confirmation = await this.transport
        .readHead(input.kind, AbortSignal.timeout(30_000))
        .catch(() => null);
      if (confirmation?.manifest?.operationId === input.operationId) {
        options.markCommitted?.();
        try {
          await options.install(confirmation.manifest);
          await this.journal.remove(input.operationId);
          await fs.promises.rm(compressedFile, { force: true });
          await this.pruneOldGenerations(
            input.kind,
            input.operationId,
            confirmation.manifest.fileName,
          );
          return receipt(confirmation.manifest, confirmation.etag);
        } catch {
          await this.journal.put({
            type: "snapshot",
            operationId: input.operationId,
            state: "uncertain",
            kind: input.kind,
            expectedEtag: initial.etag,
            manifest,
            compressedFile,
            updatedAt: new Date().toISOString(),
          });
          throw new PublicationError(
            "PUBLICATION_LOCAL_FAILED",
            "La publicación fue confirmada pero no pudo instalarse localmente.",
            true,
          );
        }
      }
      if (confirmation === null) {
        // Sin lectura remota confirmada, conserva el journal en estado incierto para reconciliar en recover().
        await this.journal
          .put({
            type: "snapshot",
            operationId: input.operationId,
            state: "uncertain",
            kind: input.kind,
            expectedEtag: initial.etag,
            manifest,
            compressedFile,
            updatedAt: new Date().toISOString(),
          })
          .catch(() => undefined);
        throw new PublicationError(
          "PUBLICATION_UNCONFIRMED",
          "No fue posible confirmar el estado remoto de la publicación.",
          true,
        );
      }
      // Si readHead confirmó que el manifiesto remoto no corresponde a esta operación, es seguro limpiar el binario subido.
      await this.transport
        .deleteBinary(input.kind, manifest.fileName, input.operationId, AbortSignal.timeout(30_000))
        .catch(() => undefined);
      await this.journal.remove(input.operationId);
      await fs.promises.rm(compressedFile, { force: true });
      if (error instanceof PublicationError) throw error;
      throw new PublicationError(
        committedEtag ? "PUBLICATION_UNCONFIRMED" : "PUBLICATION_FAILED",
        committedEtag
          ? "La publicación quedó en estado incierto."
          : "La publicación no pudo completarse.",
        Boolean(committedEtag),
      );
    }
  }

  /** Reconcilia publicaciones interrumpidas del journal instalando confirmadas o borrando binarios huérfanos. */
  public async recover(
    install: (manifest: SnapshotManifest) => Promise<void>,
    signal: AbortSignal,
  ): Promise<readonly SnapshotReceipt[]> {
    const recovered: SnapshotReceipt[] = [];
    for (const entry of await this.journal.list()) {
      if (entry.type !== "snapshot") continue;
      if (signal.aborted) {
        throw new PublicationError("PUBLICATION_CANCELLED", "Se canceló la recuperación.");
      }
      const head = await this.transport.readHead(entry.kind, signal);
      if (head.manifest?.operationId === entry.operationId) {
        await install(head.manifest);
        recovered.push(receipt(head.manifest, head.etag));
      } else {
        await this.transport.deleteBinary(
          entry.kind,
          entry.manifest.fileName,
          entry.operationId,
          signal,
        );
      }
      await fs.promises.rm(entry.compressedFile, { force: true });
      await this.journal.remove(entry.operationId);
    }
    return recovered;
  }

  /** Elimina binarios remotos no referenciados ni por la cabecera actual ni por el journal local. */
  public async cleanupOrphans(kind: SnapshotKind, signal: AbortSignal): Promise<number> {
    const head = await this.transport.readHead(kind, signal);
    const protectedNames = new Set<string>();
    if (head.manifest) protectedNames.add(head.manifest.fileName);
    for (const entry of await this.journal.list()) {
      if (entry.type === "snapshot" && entry.kind === kind) {
        protectedNames.add(entry.manifest.fileName);
      }
    }
    let removed = 0;
    for (const name of await this.transport.listBinaries(kind, signal)) {
      if (protectedNames.has(name)) continue;
      await this.transport.deleteBinary(kind, name, "orphan-cleanup", signal);
      removed += 1;
    }
    return removed;
  }

  private async pruneOldGenerations(
    kind: SnapshotKind,
    operationId: string,
    activeFileName: string,
  ): Promise<void> {
    const signal = AbortSignal.timeout(30_000);
    try {
      const protectedNames = new Set<string>([activeFileName]);
      for (const entry of await this.journal.list()) {
        if (entry.type === "snapshot" && entry.kind === kind) {
          protectedNames.add(entry.manifest.fileName);
        }
      }
      const candidates = (await this.transport.listBinaries(kind, signal))
        .map((fileName) => ({
          fileName,
          generation: parseSnapshotGeneration(kind, fileName),
        }))
        .filter(
          (item): item is { readonly fileName: string; readonly generation: number } =>
            item.generation !== null,
        )
        .sort((left, right) => right.generation - left.generation);

      for (const obsolete of candidates.slice(this.retentionCount)) {
        if (protectedNames.has(obsolete.fileName)) continue;
        await this.transport
          .deleteBinary(kind, obsolete.fileName, operationId, signal)
          .catch(() => undefined);
      }
    } catch {
      // Limpieza de retención best-effort: no invalida una publicación ya confirmada.
    }
  }
}
