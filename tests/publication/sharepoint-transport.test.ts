import { describe, expect, test } from "vitest";
import {
  MAX_MUTATION_PAYLOAD_BYTES,
  SharePointFolderMutationTransport,
  SharePointListMutationTransport,
  SharePointSnapshotTransport,
  type AuthorizedFetchPort,
  type SnapshotManifest,
} from "@lobbycontrol/publication";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const configuration = {
  siteOrigin: "https://immaipu.sharepoint.com",
  folderServerRelativeUrl: "/sites/SECMU/LobbyControl",
  mutationListTitle: "LobbyControlMutations",
} as const;

const manifest: SnapshotManifest = {
  schemaVersion: 1,
  kind: "data",
  operationId: "11111111-1111-4111-8111-111111111111",
  generation: 1,
  fileName: "data_1_aaaaaaaaaaaaaaaa.db.gz",
  sha256: "a".repeat(64),
  sourceBytes: 100,
  compressedBytes: 80,
  compression: "gzip",
  publishedAt: "2030-01-01T00:00:00.000Z",
  publishedBy: "publisher@maipu.cl",
  signingKeyId: "key-1",
  signatureAlgorithm: "ed25519",
  signature: "signature",
};

class ScriptedFetch implements AuthorizedFetchPort {
  public readonly calls: { readonly url: string; readonly init: RequestInit }[] = [];

  public constructor(private readonly responses: Response[]) {}

  public async request(input: string | URL, init: RequestInit): Promise<Response> {
    this.calls.push({ url: input.toString(), init });
    const response = this.responses.shift();
    if (!response) throw new Error("Respuesta de prueba no configurada.");
    return response;
  }
}

function json(value: unknown, status = 200, headers?: HeadersInit): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

describe("adaptador SharePoint", () => {
  test("lee manifiesto con ETag sin recibir ni exponer bearer", async () => {
    const fetch = new ScriptedFetch([json(manifest, 200, { ETag: '"7"' })]);
    const transport = new SharePointSnapshotTransport(fetch, configuration);
    await expect(transport.readHead("data", new AbortController().signal)).resolves.toEqual({
      etag: '"7"',
      manifest,
    });
    expect(fetch.calls[0]?.url).toContain("version_data.json");
    expect(new Headers(fetch.calls[0]?.init.headers).has("Authorization")).toBe(false);
  });

  test("actualiza el manifiesto únicamente con If-Match", async () => {
    const fetch = new ScriptedFetch([
      new Response(null, { status: 204 }),
      json(manifest, 200, { ETag: '"8"' }),
    ]);
    const transport = new SharePointSnapshotTransport(fetch, configuration);
    await expect(
      transport.compareAndSwapManifest("data", '"7"', manifest, new AbortController().signal),
    ).resolves.toEqual({ etag: '"8"' });
    const headers = new Headers(fetch.calls[0]?.init.headers);
    expect(headers.get("If-Match")).toBe('"7"');
    expect(headers.get("X-HTTP-Method")).toBe("PUT");
    expect(headers.get("X-LobbyControl-Operation-Id")).toBe(manifest.operationId);
  });

  test("descarga el binario por streaming a un archivo nuevo", async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const fetch = new ScriptedFetch([new Response(bytes)]);
    const transport = new SharePointSnapshotTransport(fetch, configuration);
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "lobby-publication-download-"));
    const destination = path.join(directory, "candidate.db.gz");
    try {
      await transport.downloadBinary(
        "data",
        manifest.fileName,
        destination,
        new AbortController().signal,
      );
      expect(fs.readFileSync(destination)).toEqual(Buffer.from(bytes));
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  test("muta un elemento con ETag y confirma el mismo operationId", async () => {
    const original = {
      Id: 7,
      OperationId: "00000000-0000-4000-8000-000000000000",
      Collection: "helpdesk",
      EntityKey: "helpdesk:case-7",
      EntityId: "case-7",
      ETag: '"4"',
      CommittedAt: "2029-01-01T00:00:00.000Z",
    };
    const confirmed = {
      ...original,
      OperationId: manifest.operationId,
      ETag: '"5"',
      CommittedAt: "2030-01-01T00:00:00.000Z",
    };
    const fetch = new ScriptedFetch([
      json({ d: { results: [] } }),
      json({ d: { results: [original] } }),
      new Response(null, { status: 204 }),
      json({ d: { results: [confirmed] } }),
    ]);
    const transport = new SharePointListMutationTransport<{ readonly state: string }>(
      fetch,
      configuration,
    );
    await expect(
      transport.apply(
        {
          operationId: manifest.operationId,
          collection: "helpdesk",
          entityId: "case-7",
          expectedEtag: '"4"',
          payload: { state: "closed" },
        },
        new AbortController().signal,
      ),
    ).resolves.toMatchObject({
      status: "applied",
      receipt: { operationId: manifest.operationId, etag: '"5"' },
    });
    const mutation = fetch.calls[2];
    expect(mutation?.url).toContain("items(7)");
    const headers = new Headers(mutation?.init.headers);
    expect(headers.get("If-Match")).toBe('"4"');
    expect(headers.get("X-HTTP-Method")).toBe("MERGE");
    expect(JSON.stringify(mutation?.init.body)).not.toContain("Bearer");
  });

  test("crea una entidad con clave única y confirma el mismo operationId", async () => {
    const confirmed = {
      Id: 8,
      OperationId: manifest.operationId,
      Collection: "helpdesk",
      EntityKey: "helpdesk:case-8",
      EntityId: "case-8",
      ETag: '"1"',
      CommittedAt: "2030-01-01T00:00:00.000Z",
    };
    const fetch = new ScriptedFetch([
      json({ d: { results: [] } }),
      json({ d: { results: [] } }),
      json({ d: confirmed }, 201),
      json({ d: { results: [confirmed] } }),
    ]);
    const transport = new SharePointListMutationTransport(fetch, configuration);
    await expect(
      transport.apply(
        {
          operationId: manifest.operationId,
          collection: "helpdesk",
          entityId: "case-8",
          expectedEtag: "*",
          payload: { state: "open" },
        },
        new AbortController().signal,
      ),
    ).resolves.toMatchObject({
      status: "applied",
      receipt: { operationId: manifest.operationId, entityId: "case-8", etag: '"1"' },
    });
    const creation = fetch.calls[2];
    expect(creation?.url).toMatch(/\/items$/);
    const headers = new Headers(creation?.init.headers);
    expect(headers.has("If-Match")).toBe(false);
    expect(headers.has("X-HTTP-Method")).toBe(false);
    expect(JSON.parse(String(creation?.init.body))).toMatchObject({
      EntityKey: "helpdesk:case-8",
      OperationId: manifest.operationId,
    });
  });

  test("usa el ETag OData real del elemento", async () => {
    const row = {
      Id: 9,
      OperationId: manifest.operationId,
      Collection: "helpdesk",
      EntityKey: "helpdesk:case-9",
      EntityId: "case-9",
      "@odata.etag": '"3"',
      CommittedAt: "2030-01-01T00:00:00.000Z",
    };
    const fetch = new ScriptedFetch([json({ value: [row] })]);
    const transport = new SharePointListMutationTransport(fetch, configuration);
    await expect(
      transport.findOperation(manifest.operationId, new AbortController().signal),
    ).resolves.toMatchObject({ operationId: manifest.operationId, etag: '"3"' });
    expect(fetch.calls[0]?.url).not.toContain("ETag");
    expect(new Headers(fetch.calls[0]?.init.headers).get("Accept")).toContain("nometadata");
  });

  test("rechaza una mutación sobredimensionada antes de hacer red", async () => {
    const fetch = new ScriptedFetch([]);
    const transport = new SharePointListMutationTransport(fetch, configuration);
    await expect(
      transport.apply(
        {
          operationId: manifest.operationId,
          collection: "helpdesk",
          entityId: "case-large",
          expectedEtag: "*",
          payload: { value: "x".repeat(MAX_MUTATION_PAYLOAD_BYTES) },
        },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: "PUBLICATION_REQUEST_INVALID" });
    expect(fetch.calls).toHaveLength(0);
  });

  test("traduce 412 en conflicto y no informa éxito parcial", async () => {
    const current = {
      Id: 7,
      OperationId: "00000000-0000-4000-8000-000000000000",
      Collection: "helpdesk",
      EntityKey: "helpdesk:case-7",
      EntityId: "case-7",
      ETag: '"6"',
      CommittedAt: "2029-01-01T00:00:00.000Z",
    };
    const fetch = new ScriptedFetch([
      json({ d: { results: [] } }),
      json({ d: { results: [current] } }),
    ]);
    const transport = new SharePointListMutationTransport(fetch, configuration);
    await expect(
      transport.apply(
        {
          operationId: manifest.operationId,
          collection: "helpdesk",
          entityId: "case-7",
          expectedEtag: '"5"',
          payload: {},
        },
        new AbortController().signal,
      ),
    ).resolves.toEqual({ status: "conflict", currentEtag: '"6"' });
    expect(fetch.calls).toHaveLength(2);
  });

  test("resuelve subsite siteUrl y ETag OData cuando /$value omite header ETag", async () => {
    const fetch = new ScriptedFetch([
      json(manifest, 200),
      json({ d: { ETag: '"{11111111-1111-1111-1111-111111111111},4"' } }, 200),
      json(manifest, 200),
      json({ d: { ETag: '"{11111111-1111-1111-1111-111111111111},4"' } }, 200),
    ]);
    const transport = new SharePointSnapshotTransport(fetch, {
      siteOrigin: "https://immaipu.sharepoint.com",
      siteUrl: "https://immaipu.sharepoint.com/sites/SECMU",
      folderServerRelativeUrl: "/sites/SECMU/Lobby/LobbyControlV4",
    });
    await expect(transport.readHead("data", new AbortController().signal)).resolves.toEqual({
      etag: '"{11111111-1111-1111-1111-111111111111},4"',
      manifest,
    });
    expect(fetch.calls[0]?.url).toContain("https://immaipu.sharepoint.com/sites/SECMU/_api/web/");
    expect(fetch.calls[1]?.url).toContain("?$select=ETag");
  });

  test("SharePointFolderMutationTransport crea carpeta mutations, aplica If-Match y lista entidades", async () => {
    const entityRecord = {
      schemaVersion: 1,
      operationId: manifest.operationId,
      collection: "helpdesk_entries",
      entityKey: "helpdesk_entries:99",
      entityId: "99",
      payloadJson: JSON.stringify({ id: 99, estado: "abierto" }),
      committedAt: "2030-01-01T00:00:00.000Z",
    };
    const fetch = new ScriptedFetch([
      // findOperation -> op_<id>.json 404
      json({ error: "not found" }, 404),
      // ensureMutationsFolder -> GET folder 200
      json({ d: { Exists: true } }, 200),
      // readEntityRecord (existing) -> ent_<collection>_<hash>.json 404
      json({ error: "not found" }, 404),
      // writeEntity POST Files/add -> 200
      json({ d: { Name: "ent.json", ETag: '"1"' } }, 200),
      // readEntityRecord (confirmed) -> /$value con ETag
      json(entityRecord, 200, { ETag: '"1"' }),
      // writeOperationReceipt POST Files/add -> 200
      json({ d: { Name: "op.json" } }, 200),
      // listEntities -> GET Files 200
      json(
        {
          value: [
            { Name: "ent_helpdesk_abc.json", ETag: '"1"' },
            { Name: "op_1.json", ETag: '"1"' },
          ],
        },
        200,
      ),
      // listEntities -> read entity file /$value
      json(entityRecord, 200, { ETag: '"2"' }),
    ]);
    const transport = new SharePointFolderMutationTransport(fetch, {
      siteOrigin: "https://immaipu.sharepoint.com",
      siteUrl: "https://immaipu.sharepoint.com/sites/SECMU",
      folderServerRelativeUrl: "/sites/SECMU/Lobby/LobbyControlV4",
    });

    const applied = await transport.apply(
      {
        operationId: manifest.operationId,
        collection: "helpdesk_entries",
        entityId: "99",
        expectedEtag: "*",
        payload: { id: 99, estado: "abierto" },
      },
      new AbortController().signal,
    );
    expect(applied).toMatchObject({
      status: "applied",
      receipt: { operationId: manifest.operationId, entityId: "99", etag: '"1"' },
    });
    expect(fetch.calls[3]?.url).toContain("/sites/SECMU/Lobby/LobbyControlV4/mutations");
    expect(new Headers(fetch.calls[3]?.init.headers).get("If-Match")).toBeNull();

    const entities = await transport.listEntities(new AbortController().signal);
    expect(entities).toHaveLength(1);
    expect(entities[0]).toMatchObject({
      record: {
        collection: "helpdesk_entries",
        entityId: "99",
      },
      etag: '"2"',
    });
  });

  test("SharePointFolderMutationTransport crea carpeta mutations cuando SharePoint devuelve Exists=false", async () => {
    const fetch = new ScriptedFetch([
      json({ error: "not found" }, 404),
      json({ Exists: false }, 200),
      json({ Exists: true }, 200),
      json({ Exists: false }, 200),
      json({ ServerRelativeUrl: "/sites/SECMU/Lobby/LobbyControlV4/mutations" }, 201),
      json({ error: "not found" }, 404),
      json({ d: { Name: "ent.json", ETag: '"1"' } }, 200),
      json(
        {
          schemaVersion: 1,
          operationId: manifest.operationId,
          collection: "departments",
          entityKey: "departments:1",
          entityId: "1",
          payloadJson: JSON.stringify({ id: 1 }),
          committedAt: "2030-01-01T00:00:00.000Z",
        },
        200,
        { ETag: '"1"' },
      ),
      json({ d: { Name: "op.json" } }, 200),
    ]);
    const transport = new SharePointFolderMutationTransport(fetch, {
      siteOrigin: "https://immaipu.sharepoint.com",
      siteUrl: "https://immaipu.sharepoint.com/sites/SECMU",
      folderServerRelativeUrl: "/sites/SECMU/Lobby/LobbyControlV4",
    });
    const result = await transport.apply(
      {
        operationId: manifest.operationId,
        collection: "departments",
        entityId: "1",
        expectedEtag: "*",
        payload: { id: 1 },
      },
      new AbortController().signal,
    );
    expect(result.status).toBe("applied");
    expect(fetch.calls[4]?.url).toContain("/Folders/add(url='mutations')");
  });

  test("SharePointListMutationTransport resuelve ETag en items(Id) cuando nometadata lo omite", async () => {
    const rowWithoutEtag = {
      Id: 12,
      OperationId: manifest.operationId,
      Collection: "helpdesk",
      EntityKey: "helpdesk:case-12",
      EntityId: "case-12",
      CommittedAt: "2030-01-01T00:00:00.000Z",
    };
    const fetch = new ScriptedFetch([
      json({ value: [rowWithoutEtag] }),
      json({ Id: 12, "odata.etag": '"4"' }),
    ]);
    const transport = new SharePointListMutationTransport(fetch, configuration);
    await expect(
      transport.findOperation(manifest.operationId, new AbortController().signal),
    ).resolves.toMatchObject({ operationId: manifest.operationId, etag: '"4"' });
    expect(fetch.calls[1]?.url).toContain("/items(12)?$select=Id");
  });

  test("SharePointListMutationTransport prioriza odata.etag sobre header ETag GUID en items(Id)", async () => {
    const rowWithoutEtag = {
      Id: 31,
      OperationId: manifest.operationId,
      Collection: "audit_weekly",
      EntityKey: "audit_weekly:31",
      EntityId: "31",
      CommittedAt: "2026-11-30T19:28:00.000Z",
    };
    const fetch = new ScriptedFetch([
      json({ value: [rowWithoutEtag] }),
      new Response(JSON.stringify({ Id: 31, "odata.etag": '"1"' }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          ETag: '"ed33886f-b271-460d-9a6c-0ac80c03cff3,1"',
        },
      }),
    ]);
    const transport = new SharePointListMutationTransport(fetch, configuration);
    await expect(
      transport.findOperation(manifest.operationId, new AbortController().signal),
    ).resolves.toMatchObject({ operationId: manifest.operationId, etag: '"1"' });
  });

  test("listBinaries acepta tanto OData nometadata como verbose", async () => {
    const fetch = new ScriptedFetch([
      json({ value: [{ Name: "data_1_aaaaaaaaaaaaaaaa.db.gz" }] }),
      json({ d: { results: [{ Name: "data_2_bbbbbbbbbbbbbbbb.db.gz" }] } }),
    ]);
    const transport = new SharePointSnapshotTransport(fetch, configuration);
    await expect(transport.listBinaries("data", new AbortController().signal)).resolves.toEqual([
      "data_1_aaaaaaaaaaaaaaaa.db.gz",
    ]);
    await expect(transport.listBinaries("data", new AbortController().signal)).resolves.toEqual([
      "data_2_bbbbbbbbbbbbbbbb.db.gz",
    ]);
  });

  test("SharePointListMutationTransport exige mutationListTitle no vacío", () => {
    const fetch = new ScriptedFetch([]);
    expect(
      () =>
        new SharePointListMutationTransport(fetch, {
          siteOrigin: "https://immaipu.sharepoint.com",
          folderServerRelativeUrl: "/sites/SECMU/LobbyControl",
          mutationListTitle: "   ",
        }),
    ).toThrow(/PUBLICATION_CONFIG_INVALID|La configuración SharePoint no es válida/);
  });

  test("SharePointListMutationTransport.listAll pagina con @odata.nextLink y tolera 404", async () => {
    const pagedFetch = new ScriptedFetch([
      json({
        value: [
          {
            Id: 1,
            OperationId: manifest.operationId,
            Collection: "helpdesk_entries",
            EntityKey: "helpdesk_entries:1",
            EntityId: "1",
            PayloadJson: '{"id":1}',
            "odata.etag": '"1"',
            CommittedAt: "2026-11-16T16:09:58Z",
          },
        ],
        "odata.nextLink":
          "https://immaipu.sharepoint.com/sites/SECMU/_api/web/lists/GetByTitle('LobbyControlMutations')/items?$skiptoken=p2",
      }),
      json({
        value: [
          {
            Id: 2,
            OperationId: "22222222-2222-4222-8222-222222222222",
            Collection: "departments",
            EntityKey: "departments:1",
            EntityId: "1",
            PayloadJson: '{"id":1,"acronimo":"DITEC","nombre":"Tecnologías"}',
            "odata.etag": '"3"',
            CommittedAt: "2026-11-16T16:10:00Z",
          },
        ],
      }),
    ]);
    const transport = new SharePointListMutationTransport(pagedFetch, configuration);
    const items = await transport.listAll(new AbortController().signal);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ collection: "helpdesk_entries", entityId: "1", etag: '"1"' });
    expect(items[1]).toMatchObject({ collection: "departments", entityId: "1", etag: '"3"' });

    const missingFetch = new ScriptedFetch([new Response("Not Found", { status: 404 })]);
    const missingTransport = new SharePointListMutationTransport(missingFetch, configuration);
    await expect(missingTransport.listAll(new AbortController().signal)).resolves.toEqual([]);
  });
});
