import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { afterEach, describe, expect, test } from "vitest";
import {
  Ed25519SnapshotSigner,
  FilePublicationJournal,
  MutationPublicationService,
  PublicationError,
  SnapshotPublicationService,
  SnapshotSynchronizationService,
  gzipAndHashFile,
  type MutationReceipt,
  type MutationRequest,
  type MutationResult,
  type MutationTransport,
  type SnapshotHead,
  type SnapshotKind,
  type SnapshotManifest,
  type SnapshotTransport,
} from "@lobbycontrol/publication";

const temporaryDirectories: string[] = [];

function temporary(): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "lobby-publication-"));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

const operationOne = "11111111-1111-4111-8111-111111111111";
const operationTwo = "22222222-2222-4222-8222-222222222222";

class MemoryMutationTransport implements MutationTransport<{ readonly value: string }> {
  public etag = '"1"';
  public calls = 0;
  public retryFailures = 0;
  public throwAfterCommit = false;
  private readonly receipts = new Map<string, MutationReceipt>();

  public async findOperation(operationId: string): Promise<MutationReceipt | null> {
    return this.receipts.get(operationId) ?? null;
  }

  public async apply(
    request: MutationRequest<{ readonly value: string }>,
  ): Promise<MutationResult> {
    this.calls += 1;
    const known = this.receipts.get(request.operationId);
    if (known) return { status: "applied", receipt: known };
    if (this.retryFailures > 0) {
      this.retryFailures -= 1;
      throw new PublicationError("NETWORK_UNAVAILABLE", "Sin red.", true);
    }
    if (request.expectedEtag !== this.etag) {
      return { status: "conflict", currentEtag: this.etag };
    }
    this.etag = `"${Number(this.etag.replaceAll('"', "")) + 1}"`;
    const receipt = Object.freeze({
      operationId: request.operationId,
      collection: request.collection,
      entityId: request.entityId,
      etag: this.etag,
      committedAt: "2030-01-01T00:00:00.000Z",
    });
    this.receipts.set(request.operationId, receipt);
    if (this.throwAfterCommit)
      throw new PublicationError("NETWORK_UNAVAILABLE", "Respuesta perdida.", true);
    return { status: "applied", receipt };
  }
}

class MemorySnapshotTransport implements SnapshotTransport {
  public head: SnapshotHead = { etag: '"0"', manifest: null };
  public binaries = new Map<string, Buffer>();
  public forceConflict = false;
  public throwAfterSwap = false;

  public async readHead(): Promise<SnapshotHead> {
    return this.head;
  }

  public async uploadBinary(
    _kind: SnapshotKind,
    fileName: string,
    sourceFile: string,
  ): Promise<void> {
    this.binaries.set(fileName, await fs.promises.readFile(sourceFile));
  }

  public async downloadBinary(
    _kind: SnapshotKind,
    fileName: string,
    destinationFile: string,
  ): Promise<void> {
    const bytes = this.binaries.get(fileName);
    if (!bytes) throw new PublicationError("SNAPSHOT_MISSING", "Binario ausente.");
    await fs.promises.writeFile(destinationFile, bytes, { flag: "wx" });
  }

  public async compareAndSwapManifest(
    _kind: SnapshotKind,
    expectedEtag: string,
    manifest: SnapshotManifest,
  ): Promise<{ readonly etag: string } | null> {
    if (this.forceConflict || expectedEtag !== this.head.etag) return null;
    const next = `"${Number(this.head.etag.replaceAll('"', "")) + 1}"`;
    this.head = { etag: next, manifest };
    if (this.throwAfterSwap)
      throw new PublicationError("NETWORK_UNAVAILABLE", "Respuesta perdida.", true);
    return { etag: next };
  }

  public async deleteBinary(_kind: SnapshotKind, fileName: string): Promise<void> {
    this.binaries.delete(fileName);
  }

  public async listBinaries(): Promise<readonly string[]> {
    return [...this.binaries.keys()];
  }
}

function mutationRequest(
  operationId: string,
  expectedEtag = '"1"',
): MutationRequest<{ readonly value: string }> {
  return {
    operationId,
    collection: "helpdesk",
    entityId: "case-7",
    expectedEtag,
    payload: { value: "nuevo" },
  };
}

function snapshotFixture() {
  const directory = temporary();
  const source = path.join(directory, "data.db");
  fs.writeFileSync(source, crypto.randomBytes(2 * 1024 * 1024));
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  return {
    directory,
    source,
    signer: new Ed25519SnapshotSigner(privateKey, publicKey),
  };
}

describe("mutaciones frecuentes", () => {
  test("dos escritores usan If-Match y el segundo recibe conflicto explícito", async () => {
    const directory = temporary();
    const transport = new MemoryMutationTransport();
    const service = new MutationPublicationService(
      transport,
      new FilePublicationJournal(path.join(directory, "journal")),
    );
    await expect(
      service.execute(mutationRequest(operationOne), { signal: new AbortController().signal }),
    ).resolves.toMatchObject({ etag: '"2"' });
    await expect(
      service.execute(mutationRequest(operationTwo), { signal: new AbortController().signal }),
    ).rejects.toMatchObject({ code: "PUBLICATION_CONFLICT" });
    expect(transport.calls).toBe(2);
  });

  test("operationId hace idempotente un reintento y no duplica la mutación", async () => {
    const directory = temporary();
    const transport = new MemoryMutationTransport();
    const service = new MutationPublicationService(
      transport,
      new FilePublicationJournal(path.join(directory, "journal")),
    );
    const first = await service.execute(mutationRequest(operationOne), {
      signal: new AbortController().signal,
    });
    const repeated = await service.execute(mutationRequest(operationOne), {
      signal: new AbortController().signal,
    });
    expect(repeated).toEqual(first);
    expect(transport.calls).toBe(1);
  });

  test("reintenta fallos transitorios de forma acotada", async () => {
    const directory = temporary();
    const transport = new MemoryMutationTransport();
    transport.retryFailures = 2;
    const service = new MutationPublicationService(
      transport,
      new FilePublicationJournal(path.join(directory, "journal")),
      3,
    );
    await expect(
      service.execute(mutationRequest(operationOne), { signal: new AbortController().signal }),
    ).resolves.toMatchObject({ operationId: operationOne });
    expect(transport.calls).toBe(3);
  });

  test("confirma por operationId cuando se pierde la respuesta después del commit", async () => {
    const directory = temporary();
    const transport = new MemoryMutationTransport();
    transport.throwAfterCommit = true;
    let commits = 0;
    const service = new MutationPublicationService(
      transport,
      new FilePublicationJournal(path.join(directory, "journal")),
    );
    await expect(
      service.execute(mutationRequest(operationOne), {
        signal: new AbortController().signal,
        markCommitted: () => {
          commits += 1;
        },
      }),
    ).resolves.toMatchObject({ operationId: operationOne });
    expect(commits).toBe(1);
  });

  test("cancelar antes del commit no deja journal pendiente", async () => {
    const directory = temporary();
    const journal = new FilePublicationJournal(path.join(directory, "journal"));
    const controller = new AbortController();
    controller.abort();
    await expect(
      new MutationPublicationService(new MemoryMutationTransport(), journal).execute(
        mutationRequest(operationOne),
        { signal: controller.signal },
      ),
    ).rejects.toMatchObject({ code: "PUBLICATION_CANCELLED" });
    await expect(journal.list()).resolves.toEqual([]);
  });
});

describe("snapshots firmados", () => {
  test("hash y gzip se calculan por streaming y restauran los bytes exactos", async () => {
    const fixture = snapshotFixture();
    const compressed = path.join(fixture.directory, "stream.db.gz");
    const result = await gzipAndHashFile(fixture.source, compressed, new AbortController().signal);
    const original = fs.readFileSync(fixture.source);
    expect(result.sha256).toBe(crypto.createHash("sha256").update(original).digest("hex"));
    expect(zlib.gunzipSync(fs.readFileSync(compressed))).toEqual(original);
  });

  test("publica manifiesto firmado con ETag y confirma antes de instalar", async () => {
    const fixture = snapshotFixture();
    const transport = new MemorySnapshotTransport();
    const journal = new FilePublicationJournal(path.join(fixture.directory, "journal"));
    const service = new SnapshotPublicationService(transport, journal, fixture.signer);
    let installed: SnapshotManifest | undefined;
    await expect(
      service.publish(
        {
          operationId: operationOne,
          kind: "data",
          sourceFile: fixture.source,
          stagingDirectory: path.join(fixture.directory, "staging"),
          publishedBy: "PUBLISHER@MAIPU.CL",
          signingKeyId: "key-1",
        },
        {
          signal: new AbortController().signal,
          install: async (manifest) => {
            installed = manifest;
          },
        },
      ),
    ).resolves.toMatchObject({ confirmed: true, generation: 1, etag: '"1"' });
    expect(installed?.publishedBy).toBe("publisher@maipu.cl");
    expect(await fixture.signer.verify(installed!)).toBe(true);
    await expect(journal.list()).resolves.toEqual([]);
  });

  test("un conflicto ETag elimina el binario candidato", async () => {
    const fixture = snapshotFixture();
    const transport = new MemorySnapshotTransport();
    transport.forceConflict = true;
    const service = new SnapshotPublicationService(
      transport,
      new FilePublicationJournal(path.join(fixture.directory, "journal")),
      fixture.signer,
    );
    await expect(
      service.publish(
        {
          operationId: operationOne,
          kind: "users",
          sourceFile: fixture.source,
          stagingDirectory: path.join(fixture.directory, "staging"),
          publishedBy: "publisher@maipu.cl",
          signingKeyId: "key-1",
        },
        { signal: new AbortController().signal, install: async () => undefined },
      ),
    ).rejects.toMatchObject({ code: "PUBLICATION_CONFLICT" });
    expect(transport.binaries.size).toBe(0);
  });

  test("rechaza publicar un snapshot preparado desde un ETag anterior", async () => {
    const fixture = snapshotFixture();
    const transport = new MemorySnapshotTransport();
    transport.head = { etag: '"5"', manifest: null };
    const service = new SnapshotPublicationService(
      transport,
      new FilePublicationJournal(path.join(fixture.directory, "journal")),
      fixture.signer,
    );
    await expect(
      service.publish(
        {
          operationId: operationTwo,
          kind: "users",
          sourceFile: fixture.source,
          stagingDirectory: path.join(fixture.directory, "staging"),
          publishedBy: "publisher@maipu.cl",
          signingKeyId: "key-1",
          expectedEtag: '"4"',
        },
        { signal: new AbortController().signal, install: async () => undefined },
      ),
    ).rejects.toMatchObject({ code: "PUBLICATION_CONFLICT" });
    expect(transport.binaries.size).toBe(0);
  });

  test("una respuesta perdida después del CAS se confirma sin duplicar", async () => {
    const fixture = snapshotFixture();
    const transport = new MemorySnapshotTransport();
    transport.throwAfterSwap = true;
    const service = new SnapshotPublicationService(
      transport,
      new FilePublicationJournal(path.join(fixture.directory, "journal")),
      fixture.signer,
    );
    await expect(
      service.publish(
        {
          operationId: operationOne,
          kind: "data",
          sourceFile: fixture.source,
          stagingDirectory: path.join(fixture.directory, "staging"),
          publishedBy: "publisher@maipu.cl",
          signingKeyId: "key-1",
        },
        { signal: new AbortController().signal, install: async () => undefined },
      ),
    ).resolves.toMatchObject({ operationId: operationOne, generation: 1 });
  });

  test("recupera instalación interrumpida después de confirmar remotamente", async () => {
    const fixture = snapshotFixture();
    const transport = new MemorySnapshotTransport();
    const journal = new FilePublicationJournal(path.join(fixture.directory, "journal"));
    const service = new SnapshotPublicationService(transport, journal, fixture.signer);
    await expect(
      service.publish(
        {
          operationId: operationOne,
          kind: "data",
          sourceFile: fixture.source,
          stagingDirectory: path.join(fixture.directory, "staging"),
          publishedBy: "publisher@maipu.cl",
          signingKeyId: "key-1",
        },
        {
          signal: new AbortController().signal,
          install: async () => {
            throw new Error("caída simulada");
          },
        },
      ),
    ).rejects.toMatchObject({ code: "PUBLICATION_LOCAL_FAILED" });
    expect(await journal.list()).toHaveLength(1);
    let installs = 0;
    await expect(
      service.recover(async () => {
        installs += 1;
      }, new AbortController().signal),
    ).resolves.toHaveLength(1);
    expect(installs).toBe(1);
    await expect(journal.list()).resolves.toEqual([]);
  });

  test("limpia binarios huérfanos sin tocar el activo ni operaciones pendientes", async () => {
    const fixture = snapshotFixture();
    const transport = new MemorySnapshotTransport();
    const journal = new FilePublicationJournal(path.join(fixture.directory, "journal"));
    const service = new SnapshotPublicationService(transport, journal, fixture.signer);
    const active = {
      schemaVersion: 1,
      kind: "data",
      operationId: operationOne,
      generation: 1,
      fileName: "active.db.gz",
      sha256: "a".repeat(64),
      sourceBytes: 1,
      compressedBytes: 1,
      compression: "gzip",
      publishedAt: "2030-01-01T00:00:00.000Z",
      publishedBy: "publisher@maipu.cl",
      signingKeyId: "key-1",
      signatureAlgorithm: "ed25519",
      signature: "signature",
    } as const;
    transport.head = { etag: '"1"', manifest: active };
    transport.binaries.set(active.fileName, Buffer.from("active"));
    transport.binaries.set("orphan.db.gz", Buffer.from("orphan"));
    await expect(service.cleanupOrphans("data", new AbortController().signal)).resolves.toBe(1);
    expect([...transport.binaries.keys()]).toEqual([active.fileName]);
  });

  test("sincroniza un snapshot verificado y rechaza antirollback", async () => {
    const fixture = snapshotFixture();
    const transport = new MemorySnapshotTransport();
    const compressed = zlib.gzipSync(fs.readFileSync(fixture.source));
    const signed = await fixture.signer.sign({
      schemaVersion: 1,
      kind: "data",
      operationId: operationOne,
      generation: 7,
      fileName: "data_7_aaaaaaaaaaaaaaaa.db.gz",
      sha256: crypto.createHash("sha256").update(fs.readFileSync(fixture.source)).digest("hex"),
      sourceBytes: fs.statSync(fixture.source).size,
      compressedBytes: compressed.length,
      compression: "gzip",
      publishedAt: "2030-01-01T00:00:00.000Z",
      publishedBy: "publisher@maipu.cl",
      signingKeyId: "key-1",
      signatureAlgorithm: "ed25519",
    });
    transport.head = { etag: '"7"', manifest: signed };
    transport.binaries.set(signed.fileName, compressed);
    const service = new SnapshotSynchronizationService(transport, fixture.signer);
    let installed = false;
    await expect(
      service.synchronize(
        {
          kind: "data",
          acceptedGeneration: 6,
          stagingDirectory: path.join(fixture.directory, "downloads"),
        },
        new AbortController().signal,
        async (current, file) => {
          expect(current).toEqual(signed);
          expect(zlib.gunzipSync(fs.readFileSync(file))).toEqual(fs.readFileSync(fixture.source));
          installed = true;
        },
      ),
    ).resolves.toMatchObject({ generation: 7, confirmed: true });
    expect(installed).toBe(true);
    await expect(
      service.synchronize(
        {
          kind: "data",
          acceptedGeneration: 8,
          stagingDirectory: path.join(fixture.directory, "downloads"),
        },
        new AbortController().signal,
        async () => undefined,
      ),
    ).rejects.toMatchObject({ code: "GENERATION_ROLLBACK" });
  });

  test("conserva los últimos 10 respaldos en SharePoint y elimina los más antiguos", async () => {
    const fixture = snapshotFixture();
    const transport = new MemorySnapshotTransport();
    const journal = new FilePublicationJournal(path.join(fixture.directory, "journal"));
    for (let gen = 1; gen <= 11; gen += 1) {
      transport.binaries.set(`data_${gen}_aaaaaaaaaaaaaaaa.db.gz`, Buffer.from(`gen-${gen}`));
    }
    transport.binaries.set("archivo-ajeno.db.gz", Buffer.from("keep"));
    transport.head = {
      etag: '"11"',
      manifest: {
        schemaVersion: 1,
        kind: "data",
        operationId: operationOne,
        generation: 11,
        fileName: "data_11_aaaaaaaaaaaaaaaa.db.gz",
        sha256: "a".repeat(64),
        sourceBytes: 100,
        compressedBytes: 50,
        compression: "gzip",
        publishedAt: "2030-01-01T00:00:00.000Z",
        publishedBy: "publisher@maipu.cl",
        signingKeyId: "key-1",
        signatureAlgorithm: "ed25519",
        signature: "sig",
      },
    };
    const service = new SnapshotPublicationService(transport, journal, fixture.signer);
    const receipt = await service.publish(
      {
        operationId: operationTwo,
        kind: "data",
        sourceFile: fixture.source,
        stagingDirectory: path.join(fixture.directory, "staging"),
        publishedBy: "publisher@maipu.cl",
        signingKeyId: "key-1",
      },
      { signal: new AbortController().signal, install: async () => undefined },
    );
    expect(receipt.generation).toBe(12);
    expect(transport.binaries.has("data_1_aaaaaaaaaaaaaaaa.db.gz")).toBe(false);
    expect(transport.binaries.has("data_2_aaaaaaaaaaaaaaaa.db.gz")).toBe(false);
    for (let gen = 3; gen <= 11; gen += 1) {
      expect(transport.binaries.has(`data_${gen}_aaaaaaaaaaaaaaaa.db.gz`)).toBe(true);
    }
    expect(transport.binaries.has("archivo-ajeno.db.gz")).toBe(true);
    expect(transport.binaries.size).toBe(11);
  });
});
