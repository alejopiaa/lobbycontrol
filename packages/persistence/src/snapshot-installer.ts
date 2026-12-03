import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import zlib from "node:zlib";
import { preserveSisphTableIfMissing } from "./excel-importer.js";
import { GenerationInstaller } from "./generation-installer.js";
import { NodeSqliteAdapter } from "./sqlite-adapter.js";
import {
  DATABASE_NAMES,
  DEFAULT_PERSISTENCE_LIMITS,
  PersistenceError,
  type ActiveGeneration,
  type DatabaseName,
  type InstallBootstrapInput,
  type InstallBootstrapSnapshotInput,
  type InstallSnapshotInput,
  type PersistenceLimits,
} from "./types.js";

function createEmptyDatabaseFile(filePath: string): void {
  const handle = new DatabaseSync(filePath);
  handle.close();
}

/** Instala bootstraps iniciales y actualizaciones de snapshots comprimidos `.db.gz` sobre generaciones atómicas. */
export class SnapshotInstaller {
  public constructor(
    private readonly generations: GenerationInstaller,
    private readonly sqlite: NodeSqliteAdapter,
    private readonly limits: PersistenceLimits = DEFAULT_PERSISTENCE_LIMITS,
  ) {}

  // Descomprime en streaming midiendo bytes reales y SHA-256 al vuelo para abortar si supera el tope o difiere del manifiesto.
  private async restoreCompressedSnapshot(
    snapshot: InstallBootstrapSnapshotInput,
    destination: string,
  ): Promise<void> {
    if (!/^[a-f0-9]{64}$/.test(snapshot.expectedSha256)) {
      throw new PersistenceError("HASH_INVALID", "El hash esperado no es válido.");
    }
    const compressedBytes = (await fs.promises.stat(snapshot.compressedFile)).size;
    if (
      compressedBytes !== snapshot.expectedCompressedBytes ||
      compressedBytes > this.limits.maxDatabaseBytes
    ) {
      throw new PersistenceError("SNAPSHOT_SIZE_MISMATCH", "El tamaño comprimido no coincide.");
    }
    const digest = crypto.createHash("sha256");
    let sourceBytes = 0;
    const meter = new Transform({
      transform: (chunk: Buffer, _encoding, callback) => {
        sourceBytes += chunk.length;
        if (sourceBytes > this.limits.maxDatabaseBytes) {
          callback(
            new PersistenceError("DATABASE_TOO_LARGE", "El snapshot excede el límite permitido."),
          );
          return;
        }
        digest.update(chunk);
        callback(null, chunk);
      },
    });
    await pipeline(
      fs.createReadStream(snapshot.compressedFile),
      zlib.createGunzip(),
      meter,
      fs.createWriteStream(destination, { flags: "wx" }),
    );
    if (
      sourceBytes !== snapshot.expectedSourceBytes ||
      digest.digest("hex") !== snapshot.expectedSha256
    ) {
      throw new PersistenceError("HASH_MISMATCH", "El snapshot restaurado no coincide.");
    }
  }

  /**
   * Instala por única vez la generación inicial descargando `users.db` y `data.db` y creando `app.db`/`local.db`.
   *
   * @param input - Directorio raíz, identificador inicial y descriptores verificados de ambos snapshots.
   * @returns Generación activa instalada (o la existente si ya había sido inicializada).
   */
  public async installBootstrap(input: InstallBootstrapInput): Promise<ActiveGeneration> {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(input.generationId)) {
      throw new PersistenceError("GENERATION_INVALID", "La generación no es válida.");
    }
    const existing = this.generations.validateActive(input.rootDirectory);
    if (existing) return existing;

    const stagingDirectory = path.join(
      input.rootDirectory,
      ".bootstrap-staging",
      input.generationId,
    );
    await fs.promises.mkdir(stagingDirectory, { recursive: true });
    try {
      const usersCandidate = path.join(stagingDirectory, "users.db");
      const dataCandidate = path.join(stagingDirectory, "data.db");
      const appCandidate = path.join(stagingDirectory, "app.db");
      const localCandidate = path.join(stagingDirectory, "local.db");

      await this.restoreCompressedSnapshot(input.users, usersCandidate);
      await this.restoreCompressedSnapshot(input.data, dataCandidate);

      createEmptyDatabaseFile(appCandidate);
      createEmptyDatabaseFile(localCandidate);
      this.sqlite.migrate("app", appCandidate);
      this.sqlite.migrate("local", localCandidate);

      const now = new Date().toISOString();
      this.sqlite.recordSynchronization(
        localCandidate,
        {
          kind: "users",
          generation: input.users.remoteGeneration,
          etag: input.users.etag,
          sha256: input.users.expectedSha256,
          operationId: input.users.operationId,
          updatedAt: now,
        },
        `${input.users.operationId}:pull`,
        "pull",
      );
      this.sqlite.recordSynchronization(
        localCandidate,
        {
          kind: "data",
          generation: input.data.remoteGeneration,
          etag: input.data.etag,
          sha256: input.data.expectedSha256,
          operationId: input.data.operationId,
          updatedAt: now,
        },
        `${input.data.operationId}:pull`,
        "pull",
      );

      return await this.generations.install({
        rootDirectory: input.rootDirectory,
        generationId: input.generationId,
        sources: {
          data: dataCandidate,
          users: usersCandidate,
          app: appCandidate,
          local: localCandidate,
        },
      });
    } finally {
      await fs.promises.rm(stagingDirectory, { recursive: true, force: true });
    }
  }

  /**
   * Instala una nueva generación reemplazando `data` o `users`, registrando historial en `local.db` y preservando tablas locales.
   *
   * @param input - Snapshot comprimido destino, hashes esperados, generación remota y dirección de sync.
   * @returns Nueva generación activa validada.
   */
  public async install(input: InstallSnapshotInput): Promise<ActiveGeneration> {
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(input.generationId)) {
      throw new PersistenceError("GENERATION_INVALID", "La generación no es válida.");
    }
    if (!/^[a-f0-9]{64}$/.test(input.expectedSha256)) {
      throw new PersistenceError("HASH_INVALID", "El hash esperado no es válido.");
    }
    const compressedBytes = (await fs.promises.stat(input.compressedFile)).size;
    if (
      compressedBytes !== input.expectedCompressedBytes ||
      compressedBytes > this.limits.maxDatabaseBytes
    ) {
      throw new PersistenceError("SNAPSHOT_SIZE_MISMATCH", "El tamaño comprimido no coincide.");
    }
    const active = this.generations.validateActive(input.rootDirectory);
    if (!active)
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    if (active.generationId === input.generationId) return active;

    const stagingDirectory = path.join(
      input.rootDirectory,
      ".snapshot-staging",
      input.generationId,
    );
    const candidate = path.join(stagingDirectory, `${input.database}.db`);
    await fs.promises.mkdir(stagingDirectory, { recursive: true });
    const digest = crypto.createHash("sha256");
    let sourceBytes = 0;
    const meter = new Transform({
      transform: (chunk: Buffer, _encoding, callback) => {
        sourceBytes += chunk.length;
        if (sourceBytes > this.limits.maxDatabaseBytes) {
          callback(
            new PersistenceError("DATABASE_TOO_LARGE", "El snapshot excede el límite permitido."),
          );
          return;
        }
        digest.update(chunk);
        callback(null, chunk);
      },
    });
    try {
      await pipeline(
        fs.createReadStream(input.compressedFile),
        zlib.createGunzip(),
        meter,
        fs.createWriteStream(candidate, { flags: "wx" }),
      );
      if (
        sourceBytes !== input.expectedSourceBytes ||
        digest.digest("hex") !== input.expectedSha256
      ) {
        throw new PersistenceError("HASH_MISMATCH", "El snapshot restaurado no coincide.");
      }
      const activeDirectory = path.join(input.rootDirectory, "generations", active.generationId);
      if (input.database === "data") {
        preserveSisphTableIfMissing(path.join(activeDirectory, "data.db"), candidate);
      }
      const localCandidate = path.join(stagingDirectory, "local.db");
      await fs.promises.copyFile(path.join(activeDirectory, "local.db"), localCandidate);
      this.sqlite.recordSynchronization(
        localCandidate,
        {
          kind: input.database,
          generation: input.remoteGeneration,
          etag: input.etag,
          sha256: input.expectedSha256,
          operationId: input.operationId,
          updatedAt: new Date().toISOString(),
        },
        `${input.operationId}:${input.direction}`,
        input.direction,
      );
      const sources = {} as Record<DatabaseName, string>;
      for (const name of DATABASE_NAMES) {
        sources[name] =
          name === input.database
            ? candidate
            : name === "local"
              ? localCandidate
              : path.join(activeDirectory, `${name}.db`);
      }
      return await this.generations.install({
        rootDirectory: input.rootDirectory,
        generationId: input.generationId,
        sources,
      });
    } finally {
      await fs.promises.rm(stagingDirectory, { recursive: true, force: true });
    }
  }
}
