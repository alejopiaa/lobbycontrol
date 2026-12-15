import crypto from "node:crypto";
import fs from "node:fs";
import { Readable } from "node:stream";
import type { ReadableStream as NodeReadableStream } from "node:stream/web";
import {
  PublicationError,
  type MutationReceipt,
  type MutationRequest,
  type MutationResult,
  type MutationTransport,
  type RemoteMutationRecord,
  type SnapshotHead,
  type SnapshotKind,
  type SnapshotManifest,
  type SnapshotTransport,
} from "./types.js";

/** Puerto de red autenticado con soporte opcional de cuerpos en streaming (`duplex`). */
export interface AuthorizedFetchPort {
  request(input: string | URL, init: RequestInit & { readonly duplex?: "half" }): Promise<Response>;
}

/** Configuración base de origen, sitio y carpeta relativa en SharePoint para snapshots y mutaciones. */
export interface SharePointPublicationConfiguration {
  readonly siteOrigin: string;
  readonly siteUrl?: string;
  readonly folderServerRelativeUrl: string;
}

/** Configuración extendida para el transporte basado en lista SharePoint. */
export interface SharePointListMutationConfiguration extends SharePointPublicationConfiguration {
  readonly mutationListTitle: string;
}

/** Tamaño máximo permitido del JSON serializado en cada mutación remota (256 KB). */
export const MAX_MUTATION_PAYLOAD_BYTES = 256 * 1024;
const MAX_MANIFEST_BYTES = 64 * 1024;

function escapeOData(value: string): string {
  return value.replaceAll("'", "''");
}

// Valida HTTPS, mismo origen y ausencia de segmentos "." / ".." para prevenir path traversal o SSRF.
function assertConfiguration(
  configuration: SharePointPublicationConfiguration,
): Readonly<SharePointPublicationConfiguration> & {
  readonly siteUrl: string;
} {
  const origin = new URL(configuration.siteOrigin);
  if (origin.protocol !== "https:" || origin.pathname !== "/" || origin.search || origin.hash) {
    throw new PublicationError("PUBLICATION_CONFIG_INVALID", "El origen SharePoint no es válido.");
  }
  const rawSiteUrl = configuration.siteUrl?.trim() || origin.origin;
  let parsedSiteUrl: URL;
  try {
    parsedSiteUrl = new URL(rawSiteUrl);
  } catch {
    throw new PublicationError(
      "PUBLICATION_CONFIG_INVALID",
      "La URL de sitio SharePoint no es válida.",
    );
  }
  if (
    parsedSiteUrl.protocol !== "https:" ||
    parsedSiteUrl.origin !== origin.origin ||
    parsedSiteUrl.username ||
    parsedSiteUrl.password ||
    parsedSiteUrl.search ||
    parsedSiteUrl.hash ||
    parsedSiteUrl.pathname.split("/").some((segment) => segment === "." || segment === "..")
  ) {
    throw new PublicationError(
      "PUBLICATION_CONFIG_INVALID",
      "La URL de sitio SharePoint no es válida.",
    );
  }
  if (
    !configuration.folderServerRelativeUrl.startsWith("/") ||
    configuration.folderServerRelativeUrl.includes("..")
  ) {
    throw new PublicationError(
      "PUBLICATION_CONFIG_INVALID",
      "La configuración SharePoint no es válida.",
    );
  }
  const normalizedPath = parsedSiteUrl.pathname.replace(/\/+$/, "");
  return Object.freeze({
    siteOrigin: origin.origin,
    siteUrl: `${origin.origin}${normalizedPath}`,
    folderServerRelativeUrl: configuration.folderServerRelativeUrl.replace(/\/$/, ""),
  });
}

async function publicHttpError(response: Response): Promise<PublicationError> {
  const retryable = response.status === 408 || response.status === 429 || response.status >= 500;
  if (response.status === 409 || response.status === 412) {
    return new PublicationError("PUBLICATION_CONFLICT", "SharePoint rechazó el ETag esperado.");
  }
  return new PublicationError(
    retryable ? "PUBLICATION_REMOTE_UNAVAILABLE" : "PUBLICATION_REMOTE_REJECTED",
    `SharePoint rechazó la operación (${response.status}).`,
    retryable,
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseManifest(value: unknown, kind: SnapshotKind): SnapshotManifest {
  if (
    !isRecord(value) ||
    value.schemaVersion !== 1 ||
    value.kind !== kind ||
    typeof value.operationId !== "string" ||
    !Number.isSafeInteger(value.generation) ||
    Number(value.generation) < 1 ||
    typeof value.fileName !== "string" ||
    !new RegExp(`^${kind}_[1-9][0-9]*_[a-f0-9]{16}\\.db\\.gz$`).test(value.fileName) ||
    typeof value.sha256 !== "string" ||
    !/^[a-f0-9]{64}$/.test(value.sha256) ||
    !Number.isSafeInteger(value.sourceBytes) ||
    !Number.isSafeInteger(value.compressedBytes) ||
    value.compression !== "gzip" ||
    typeof value.publishedAt !== "string" ||
    typeof value.publishedBy !== "string" ||
    typeof value.signingKeyId !== "string" ||
    value.signatureAlgorithm !== "ed25519" ||
    typeof value.signature !== "string"
  ) {
    throw new PublicationError("MANIFEST_INVALID", "El manifiesto remoto no es válido.");
  }
  return value as unknown as SnapshotManifest;
}

const MAX_ODATA_PAGES = 200;

function extractNextLink(body: Record<string, unknown>): unknown {
  return (
    body["odata.nextLink"] ??
    body["@odata.nextLink"] ??
    (isRecord(body.d) ? body.d.__next : undefined)
  );
}

abstract class SharePointTransportBase {
  protected readonly configuration: Readonly<SharePointPublicationConfiguration> & {
    readonly siteUrl: string;
  };

  protected constructor(
    protected readonly fetch: AuthorizedFetchPort,
    configuration: SharePointPublicationConfiguration,
  ) {
    this.configuration = assertConfiguration(configuration);
  }

  protected api(relative: string): string {
    return `${this.configuration.siteUrl}/_api/${relative}`;
  }

  protected folder(folderPath = this.configuration.folderServerRelativeUrl): string {
    return `web/GetFolderByServerRelativeUrl('${escapeOData(folderPath)}')`;
  }

  protected validateNextLink(rawNextLink: unknown): string | null {
    if (rawNextLink === undefined || rawNextLink === null || rawNextLink === "") return null;
    if (typeof rawNextLink !== "string") {
      throw new PublicationError(
        "PUBLICATION_REMOTE_INVALID",
        "SharePoint devolvió un enlace de paginación inválido.",
      );
    }
    let parsed: URL;
    try {
      parsed = new URL(rawNextLink);
    } catch {
      throw new PublicationError(
        "PUBLICATION_REMOTE_INVALID",
        "SharePoint devolvió un enlace de paginación inválido.",
      );
    }
    if (
      parsed.protocol !== "https:" ||
      parsed.origin !== this.configuration.siteOrigin ||
      parsed.username ||
      parsed.password ||
      !parsed.pathname.includes("/_api/") ||
      parsed.pathname.split("/").some((segment) => segment === "." || segment === "..")
    ) {
      throw new PublicationError(
        "PUBLICATION_REMOTE_INVALID",
        "El enlace de paginación remoto no es válido.",
      );
    }
    return parsed.toString();
  }

  protected async fetchJsonFile(
    relative: string,
    maxBytes: number,
    signal: AbortSignal,
    expectedEtag?: string,
  ): Promise<
    | { readonly exists: false }
    | { readonly exists: true; readonly etag: string | null; readonly value: unknown }
  > {
    const response = await this.fetch.request(
      this.api(`web/GetFileByServerRelativeUrl('${escapeOData(relative)}')/$value`),
      {
        method: "GET",
        headers: {
          Accept: "application/json",
          ...(expectedEtag ? { "If-Match": expectedEtag } : {}),
        },
        signal,
      },
    );
    if (response.status === 404) return { exists: false };
    if (!response.ok) throw await publicHttpError(response);
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > maxBytes) {
      throw new PublicationError("MANIFEST_INVALID", "El archivo remoto excede el límite.");
    }
    let value: unknown;
    try {
      value = JSON.parse(Buffer.from(bytes).toString("utf8"));
    } catch {
      throw new PublicationError("MANIFEST_INVALID", "El archivo remoto no contiene JSON válido.");
    }
    return {
      exists: true,
      etag: response.headers.get("ETag")?.trim() || null,
      value,
    };
  }

  protected async readMetadataEtag(relative: string, signal: AbortSignal): Promise<string> {
    const response = await this.fetch.request(
      this.api(`web/GetFileByServerRelativeUrl('${escapeOData(relative)}')?$select=ETag`),
      { method: "GET", headers: { Accept: "application/json;odata=nometadata" }, signal },
    );
    if (!response.ok) throw await publicHttpError(response);
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > MAX_MANIFEST_BYTES) {
      throw new PublicationError(
        "MANIFEST_INVALID",
        "Los metadatos de SharePoint exceden el límite.",
      );
    }
    let body: unknown;
    try {
      body = JSON.parse(Buffer.from(bytes).toString("utf8"));
    } catch {
      throw new PublicationError(
        "MANIFEST_INVALID",
        "SharePoint no devolvió metadatos ETag válidos.",
      );
    }
    const candidate = isRecord(body)
      ? isRecord(body.d)
        ? body.d.ETag
        : (body.ETag ?? body["odata.etag"] ?? body["@odata.etag"])
      : undefined;
    if (
      typeof candidate !== "string" ||
      candidate.trim().length === 0 ||
      candidate === "*" ||
      candidate.length > 1024 ||
      /[\r\n]/.test(candidate)
    ) {
      throw new PublicationError("MANIFEST_INVALID", "SharePoint no informó ETag.");
    }
    return candidate.trim();
  }

  protected async readJsonFileWithEtag(
    relative: string,
    maxBytes: number,
    signal: AbortSignal,
  ): Promise<
    | { readonly exists: false }
    | { readonly exists: true; readonly etag: string; readonly value: unknown }
  > {
    const initial = await this.fetchJsonFile(relative, maxBytes, signal);
    if (!initial.exists) return { exists: false };
    if (initial.etag) return { exists: true, etag: initial.etag, value: initial.value };
    // SharePoint Online puede omitir ETag en /$value; acotamos la lectura entre metadatos ?$select=ETag.
    const before = await this.readMetadataEtag(relative, signal);
    const bracketed = await this.fetchJsonFile(relative, maxBytes, signal, before);
    if (!bracketed.exists) {
      throw new PublicationError(
        "PUBLICATION_CONFLICT",
        "El archivo remoto cambió durante la lectura.",
      );
    }
    const after = await this.readMetadataEtag(relative, signal);
    if (before !== after || (bracketed.etag !== null && bracketed.etag !== before)) {
      throw new PublicationError(
        "PUBLICATION_CONFLICT",
        "El archivo remoto cambió durante la lectura.",
      );
    }
    return { exists: true, etag: before, value: bracketed.value };
  }
}

/** Transporte SharePoint REST para lectura, subida/descarga en streaming y CAS de manifiestos de snapshot. */
export class SharePointSnapshotTransport
  extends SharePointTransportBase
  implements SnapshotTransport
{
  public constructor(
    fetch: AuthorizedFetchPort,
    configuration: SharePointPublicationConfiguration,
  ) {
    super(fetch, configuration);
  }

  public async readHead(kind: SnapshotKind, signal: AbortSignal): Promise<SnapshotHead> {
    const relative = `${this.configuration.folderServerRelativeUrl}/version_${kind}.json`;
    const file = await this.readJsonFileWithEtag(relative, MAX_MANIFEST_BYTES, signal);
    if (!file.exists) return Object.freeze({ etag: "*", manifest: null });
    return Object.freeze({ etag: file.etag, manifest: parseManifest(file.value, kind) });
  }

  public async uploadBinary(
    _kind: SnapshotKind,
    fileName: string,
    sourceFile: string,
    operationId: string,
    signal: AbortSignal,
  ): Promise<void> {
    const body = Readable.toWeb(fs.createReadStream(sourceFile)) as unknown as NonNullable<
      RequestInit["body"]
    >;
    const response = await this.fetch.request(
      this.api(`${this.folder()}/Files/add(url='${escapeOData(fileName)}',overwrite=false)`),
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/octet-stream",
          "X-LobbyControl-Operation-Id": operationId,
        },
        body,
        duplex: "half",
        signal,
      },
    );
    if (!response.ok) throw await publicHttpError(response);
  }

  public async downloadBinary(
    _kind: SnapshotKind,
    fileName: string,
    destinationFile: string,
    signal: AbortSignal,
  ): Promise<void> {
    const relative = `${this.configuration.folderServerRelativeUrl}/${fileName}`;
    const response = await this.fetch.request(
      this.api(`web/GetFileByServerRelativeUrl('${escapeOData(relative)}')/$value`),
      { method: "GET", signal },
    );
    if (!response.ok || !response.body) throw await publicHttpError(response);
    try {
      const source = Readable.fromWeb(response.body as unknown as NodeReadableStream);
      await fs.promises.writeFile(destinationFile, source, {
        flag: "wx",
        signal,
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException | undefined)?.code !== "EEXIST") {
        await fs.promises.rm(destinationFile, { force: true }).catch(() => undefined);
      }
      throw error;
    }
  }

  /** Publica atómicamente `manifest` usando `overwrite=false` en creación inicial o `If-Match` en actualización. */
  public async compareAndSwapManifest(
    kind: SnapshotKind,
    expectedEtag: string,
    manifest: SnapshotManifest,
    signal: AbortSignal,
  ): Promise<{ readonly etag: string } | null> {
    const bytes = Buffer.from(`${JSON.stringify(manifest)}\n`, "utf8");
    const relative = `${this.configuration.folderServerRelativeUrl}/version_${kind}.json`;
    const target =
      expectedEtag === "*"
        ? this.api(`${this.folder()}/Files/add(url='version_${kind}.json',overwrite=false)`)
        : this.api(`web/GetFileByServerRelativeUrl('${escapeOData(relative)}')/$value`);
    const response = await this.fetch.request(target, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(expectedEtag === "*" ? {} : { "If-Match": expectedEtag, "X-HTTP-Method": "PUT" }),
        "X-LobbyControl-Operation-Id": manifest.operationId,
      },
      body: bytes,
      signal,
    });
    if (
      response.status === 409 ||
      response.status === 412 ||
      (expectedEtag === "*" && response.status === 400)
    ) {
      return null;
    }
    if (!response.ok) throw await publicHttpError(response);
    const confirmed = await this.readHead(kind, signal);
    return Object.freeze({ etag: confirmed.etag });
  }

  public async deleteBinary(
    _kind: SnapshotKind,
    fileName: string,
    operationId: string,
    signal: AbortSignal,
  ): Promise<void> {
    const relative = `${this.configuration.folderServerRelativeUrl}/${fileName}`;
    const response = await this.fetch.request(
      this.api(`web/GetFileByServerRelativeUrl('${escapeOData(relative)}')`),
      {
        method: "POST",
        headers: {
          "If-Match": "*",
          "X-HTTP-Method": "DELETE",
          "X-LobbyControl-Operation-Id": operationId,
        },
        signal,
      },
    );
    if (response.status !== 404 && !response.ok) throw await publicHttpError(response);
  }

  public async listBinaries(kind: SnapshotKind, signal: AbortSignal): Promise<readonly string[]> {
    const filter = encodeURIComponent(`startswith(Name,'${kind}_')`);
    let nextUrl: string | null = this.api(`${this.folder()}/Files?$select=Name&$filter=${filter}`);
    const seenUrls = new Set<string>();
    const names: string[] = [];
    while (nextUrl) {
      if (seenUrls.has(nextUrl) || seenUrls.size >= MAX_ODATA_PAGES) {
        throw new PublicationError("PUBLICATION_REMOTE_INVALID", "Paginación SharePoint cíclica.");
      }
      seenUrls.add(nextUrl);
      const response = await this.fetch.request(nextUrl, {
        method: "GET",
        headers: { Accept: "application/json;odata=nometadata" },
        signal,
      });
      if (!response.ok) throw await publicHttpError(response);
      const value: unknown = await response.json();
      const rawFiles = isRecord(value)
        ? Array.isArray(value.value)
          ? value.value
          : isRecord(value.d) && Array.isArray(value.d.results)
            ? value.d.results
            : null
        : null;
      if (!rawFiles || !isRecord(value)) {
        throw new PublicationError(
          "PUBLICATION_REMOTE_INVALID",
          "SharePoint devolvió una lista inválida.",
        );
      }
      for (const item of rawFiles) {
        if (isRecord(item) && typeof item.Name === "string") {
          names.push(item.Name);
        }
      }
      nextUrl = this.validateNextLink(extractNextLink(value));
    }
    return names;
  }
}

interface SharePointMutationRow {
  readonly Id: number;
  readonly OperationId: string;
  readonly Collection: string;
  readonly EntityKey: string;
  readonly EntityId: string;
  readonly ETag: string;
  readonly CommittedAt: string;
}

function mutationRow(value: unknown, fallbackEtag?: string): SharePointMutationRow {
  if (!isRecord(value)) {
    throw new PublicationError(
      "PUBLICATION_REMOTE_INVALID",
      "SharePoint devolvió datos inválidos.",
    );
  }
  const metadataEtag = isRecord(value.__metadata) ? value.__metadata.etag : undefined;
  const etag =
    value["@odata.etag"] ?? value["odata.etag"] ?? value.ETag ?? metadataEtag ?? fallbackEtag;
  if (
    !Number.isSafeInteger(value.Id) ||
    typeof value.OperationId !== "string" ||
    typeof value.Collection !== "string" ||
    typeof value.EntityKey !== "string" ||
    typeof value.EntityId !== "string" ||
    typeof etag !== "string" ||
    typeof value.CommittedAt !== "string"
  ) {
    throw new PublicationError(
      "PUBLICATION_REMOTE_INVALID",
      "SharePoint devolvió datos inválidos.",
    );
  }
  return Object.freeze({
    Id: Number(value.Id),
    OperationId: value.OperationId,
    Collection: value.Collection,
    EntityKey: value.EntityKey,
    EntityId: value.EntityId,
    ETag: etag,
    CommittedAt: value.CommittedAt,
  });
}

function mutationEntityKey(collection: string, entityId: string): string {
  const value = `${collection}:${entityId}`;
  if (value.length > 255) {
    throw new PublicationError(
      "PUBLICATION_REQUEST_INVALID",
      "La clave de la entidad excede el límite de SharePoint.",
    );
  }
  return value;
}

function serializeMutationRequest<TPayload>(request: MutationRequest<TPayload>): string {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      request.operationId,
    ) ||
    !/^[a-z0-9._-]{1,64}$/i.test(request.collection) ||
    request.entityId.length < 1 ||
    request.entityId.length > 190 ||
    request.entityId.includes("\0") ||
    /[\r\n]/.test(request.entityId) ||
    (request.expectedEtag !== "*" &&
      (request.expectedEtag.length < 1 ||
        request.expectedEtag.length > 512 ||
        /[\r\n]/.test(request.expectedEtag)))
  ) {
    throw new PublicationError("PUBLICATION_REQUEST_INVALID", "La mutación no es válida.");
  }
  let payload: string | undefined;
  try {
    payload = JSON.stringify(request.payload);
  } catch {
    throw new PublicationError("PUBLICATION_REQUEST_INVALID", "El payload no es JSON válido.");
  }
  if (payload === undefined || Buffer.byteLength(payload, "utf8") > MAX_MUTATION_PAYLOAD_BYTES) {
    throw new PublicationError(
      "PUBLICATION_REQUEST_INVALID",
      "El payload excede el límite permitido.",
    );
  }
  return payload;
}

function mutationReceipt(row: SharePointMutationRow): MutationReceipt {
  return Object.freeze({
    operationId: row.OperationId,
    collection: row.Collection,
    entityId: row.EntityId,
    etag: row.ETag,
    committedAt: row.CommittedAt,
  });
}

/** Transporte de mutaciones remotas respaldado por ítems de una lista SharePoint con control ETag. */
export class SharePointListMutationTransport<TPayload>
  extends SharePointTransportBase
  implements MutationTransport<TPayload>
{
  private readonly mutationListTitle: string;

  public constructor(
    fetch: AuthorizedFetchPort,
    configuration: SharePointListMutationConfiguration,
  ) {
    super(fetch, configuration);
    if (
      typeof configuration.mutationListTitle !== "string" ||
      configuration.mutationListTitle.trim().length === 0
    ) {
      throw new PublicationError(
        "PUBLICATION_CONFIG_INVALID",
        "La configuración SharePoint no es válida.",
      );
    }
    this.mutationListTitle = configuration.mutationListTitle.trim();
  }

  private list(): string {
    return `web/lists/GetByTitle('${escapeOData(this.mutationListTitle)}')`;
  }

  private async readItemEtag(itemId: number, signal: AbortSignal): Promise<string | undefined> {
    const response = await this.fetch.request(
      this.api(`${this.list()}/items(${itemId})?$select=Id`),
      { method: "GET", headers: { Accept: "application/json;odata=minimalmetadata" }, signal },
    );
    if (!response.ok) throw await publicHttpError(response);
    const headerEtag = response.headers.get("ETag")?.trim();
    const body: unknown = await response.json().catch(() => null);
    if (isRecord(body)) {
      const metadataEtag = isRecord(body.__metadata) ? body.__metadata.etag : undefined;
      const candidate = body["@odata.etag"] ?? body["odata.etag"] ?? body.ETag ?? metadataEtag;
      if (typeof candidate === "string" && candidate.trim().length > 0) {
        return candidate.trim();
      }
    }
    return headerEtag && headerEtag.length > 0 ? headerEtag : undefined;
  }

  private async query(
    filter: string,
    signal: AbortSignal,
  ): Promise<readonly SharePointMutationRow[]> {
    const response = await this.fetch.request(
      this.api(
        `${this.list()}/items?$select=Id,OperationId,Collection,EntityKey,EntityId,CommittedAt&$filter=${encodeURIComponent(filter)}&$top=2`,
      ),
      { method: "GET", headers: { Accept: "application/json;odata=nometadata" }, signal },
    );
    if (!response.ok) throw await publicHttpError(response);
    const value: unknown = await response.json();
    if (!isRecord(value)) {
      throw new PublicationError(
        "PUBLICATION_REMOTE_INVALID",
        "SharePoint devolvió datos inválidos.",
      );
    }
    const rows = Array.isArray(value.value)
      ? value.value
      : isRecord(value.d) && Array.isArray(value.d.results)
        ? value.d.results
        : null;
    if (!rows) {
      throw new PublicationError(
        "PUBLICATION_REMOTE_INVALID",
        "SharePoint devolvió datos inválidos.",
      );
    }
    const mapped: SharePointMutationRow[] = [];
    for (const row of rows) {
      let fallbackEtag: string | undefined;
      if (isRecord(row) && Number.isSafeInteger(row.Id)) {
        const metadataEtag = isRecord(row.__metadata) ? row.__metadata.etag : undefined;
        const directEtag = row["@odata.etag"] ?? row["odata.etag"] ?? row.ETag ?? metadataEtag;
        if (typeof directEtag !== "string") {
          // SharePoint Online puede omitir @odata.etag bajo odata=nometadata; leer ETag en items(Id).
          fallbackEtag = await this.readItemEtag(Number(row.Id), signal);
        }
      }
      mapped.push(mutationRow(row, fallbackEtag));
    }
    return mapped;
  }

  public async findOperation(
    operationId: string,
    signal: AbortSignal,
  ): Promise<MutationReceipt | null> {
    const rows = await this.query(`OperationId eq '${escapeOData(operationId)}'`, signal);
    if (rows.length > 1) {
      throw new PublicationError(
        "PUBLICATION_REMOTE_INVALID",
        "El operationId remoto está duplicado.",
      );
    }
    return rows[0] ? mutationReceipt(rows[0]) : null;
  }

  public async apply(
    request: MutationRequest<TPayload>,
    signal: AbortSignal,
  ): Promise<MutationResult> {
    const payloadJson = serializeMutationRequest(request);
    const known = await this.findOperation(request.operationId, signal);
    if (known) return { status: "applied", receipt: known };
    const entityKey = mutationEntityKey(request.collection, request.entityId);
    const filter = `EntityKey eq '${escapeOData(entityKey)}'`;
    const rows = await this.query(filter, signal);
    if (rows.length > 1) {
      throw new PublicationError("PUBLICATION_REMOTE_INVALID", "La entidad remota está duplicada.");
    }
    const current = rows[0];
    if (!current && request.expectedEtag !== "*") {
      return { status: "conflict", currentEtag: "missing" };
    }
    if (current && current.ETag !== request.expectedEtag) {
      return { status: "conflict", currentEtag: current.ETag };
    }
    const committedAt = new Date().toISOString();
    const response = await this.fetch.request(
      this.api(current ? `${this.list()}/items(${current.Id})` : `${this.list()}/items`),
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json;odata=nometadata",
          ...(current ? { "If-Match": request.expectedEtag, "X-HTTP-Method": "MERGE" } : {}),
          "X-LobbyControl-Operation-Id": request.operationId,
        },
        body: JSON.stringify({
          OperationId: request.operationId,
          Collection: request.collection,
          EntityKey: entityKey,
          EntityId: request.entityId,
          PayloadJson: payloadJson,
          CommittedAt: committedAt,
        }),
        signal,
      },
    );
    if (response.status === 409 || response.status === 412) {
      const repeated = await this.findOperation(request.operationId, signal);
      if (repeated) return { status: "applied", receipt: repeated };
      const latest = await this.query(filter, signal);
      return { status: "conflict", currentEtag: latest[0]?.ETag ?? "missing" };
    }
    if (!response.ok) throw await publicHttpError(response);
    const confirmed = await this.findOperation(request.operationId, signal);
    if (!confirmed) {
      throw new PublicationError(
        "PUBLICATION_UNCONFIRMED",
        "SharePoint no confirmó la mutación.",
        true,
      );
    }
    return { status: "applied", receipt: confirmed };
  }

  public async listAll(signal: AbortSignal): Promise<readonly RemoteMutationRecord[]> {
    let nextUrl: string | null = this.api(
      `${this.list()}/items?$select=Id,OperationId,Collection,EntityKey,EntityId,PayloadJson,CommittedAt&$top=500`,
    );
    const items: RemoteMutationRecord[] = [];
    const seenUrls = new Set<string>();
    while (nextUrl) {
      if (seenUrls.has(nextUrl) || seenUrls.size >= MAX_ODATA_PAGES) {
        throw new PublicationError("PUBLICATION_REMOTE_INVALID", "Paginación SharePoint cíclica.");
      }
      seenUrls.add(nextUrl);
      const response = await this.fetch.request(nextUrl, {
        method: "GET",
        headers: { Accept: "application/json;odata=minimalmetadata" },
        signal,
      });
      if (response.status === 404) {
        if (seenUrls.size === 1) return [];
        throw new PublicationError(
          "PUBLICATION_REMOTE_INVALID",
          "Una página de mutaciones remotas dejó de estar disponible.",
          true,
        );
      }
      if (!response.ok) throw await publicHttpError(response);
      const body: unknown = await response.json();
      if (!isRecord(body)) {
        throw new PublicationError(
          "PUBLICATION_REMOTE_INVALID",
          "SharePoint devolvió datos inválidos.",
        );
      }
      const rows = Array.isArray(body.value)
        ? body.value
        : isRecord(body.d) && Array.isArray(body.d.results)
          ? body.d.results
          : null;
      if (!rows) {
        throw new PublicationError(
          "PUBLICATION_REMOTE_INVALID",
          "SharePoint devolvió datos inválidos.",
        );
      }
      const validRows = rows.filter(
        (
          row,
        ): row is Record<string, unknown> & {
          OperationId: string;
          Collection: string;
          EntityId: string;
          PayloadJson: string;
          CommittedAt: string;
        } =>
          isRecord(row) &&
          typeof row.OperationId === "string" &&
          typeof row.Collection === "string" &&
          typeof row.EntityId === "string" &&
          typeof row.PayloadJson === "string" &&
          typeof row.CommittedAt === "string",
      );
      const resolvedEtags = validRows.map((row) => {
        const metadataEtag = isRecord(row.__metadata) ? row.__metadata.etag : undefined;
        const directEtag = row["@odata.etag"] ?? row["odata.etag"] ?? row.ETag ?? metadataEtag;
        return typeof directEtag === "string" && directEtag.trim().length > 0
          ? directEtag.trim()
          : undefined;
      });
      const missingIndices = validRows
        .map((row, index) => ({ row, index }))
        .filter(({ row, index }) => !resolvedEtags[index] && Number.isSafeInteger(row.Id));
      const ETAG_BATCH_SIZE = 6;
      for (let cursor = 0; cursor < missingIndices.length; cursor += ETAG_BATCH_SIZE) {
        const batch = missingIndices.slice(cursor, cursor + ETAG_BATCH_SIZE);
        const batchEtags = await Promise.all(
          batch.map(({ row }) => this.readItemEtag(Number(row.Id), signal)),
        );
        batch.forEach(({ index }, batchIndex) => {
          resolvedEtags[index] = batchEtags[batchIndex];
        });
      }
      for (const [index, row] of validRows.entries()) {
        const resolvedEtag = resolvedEtags[index];
        if (!resolvedEtag) {
          throw new PublicationError(
            "PUBLICATION_REMOTE_INVALID",
            "SharePoint devolvió un registro sin ETag.",
          );
        }
        items.push(
          Object.freeze({
            operationId: row.OperationId,
            collection: row.Collection,
            entityKey:
              typeof row.EntityKey === "string"
                ? row.EntityKey
                : `${row.Collection}:${row.EntityId}`,
            entityId: row.EntityId,
            payloadJson: row.PayloadJson,
            etag: resolvedEtag,
            committedAt: row.CommittedAt,
          }),
        );
      }
      nextUrl = this.validateNextLink(extractNextLink(body));
    }
    return Object.freeze(items);
  }
}

/** Estructura persistida por entidad dentro de archivos JSON en la carpeta remota de mutaciones. */
export interface FolderMutationEntityRecord {
  readonly schemaVersion: 1;
  readonly operationId: string;
  readonly collection: string;
  readonly entityKey: string;
  readonly entityId: string;
  readonly payloadJson: string;
  readonly committedAt: string;
}

const MAX_MUTATION_FILE_BYTES = MAX_MUTATION_PAYLOAD_BYTES + 16 * 1024;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function entityFileNameFor(collection: string, entityId: string): string {
  const safeCollection = collection.replace(/[^a-z0-9._-]/gi, "_").slice(0, 32);
  const digest = crypto
    .createHash("sha256")
    .update(`${collection}\0${entityId}`)
    .digest("hex")
    .slice(0, 24);
  return `ent_${safeCollection}_${digest}.json`;
}

function operationFileNameFor(operationId: string): string {
  if (!UUID_PATTERN.test(operationId)) {
    throw new PublicationError("PUBLICATION_REQUEST_INVALID", "El operationId no es válido.");
  }
  return `op_${operationId.toLowerCase()}.json`;
}

function parseFolderEntityRecord(value: unknown): FolderMutationEntityRecord {
  if (
    !isRecord(value) ||
    value.schemaVersion !== 1 ||
    typeof value.operationId !== "string" ||
    typeof value.collection !== "string" ||
    typeof value.entityKey !== "string" ||
    typeof value.entityId !== "string" ||
    typeof value.payloadJson !== "string" ||
    typeof value.committedAt !== "string"
  ) {
    throw new PublicationError(
      "PUBLICATION_REMOTE_INVALID",
      "SharePoint devolvió datos inválidos.",
    );
  }
  return Object.freeze({
    schemaVersion: 1,
    operationId: value.operationId,
    collection: value.collection,
    entityKey: value.entityKey,
    entityId: value.entityId,
    payloadJson: value.payloadJson,
    committedAt: value.committedAt,
  });
}

function parseOperationReceipt(value: unknown): MutationReceipt {
  if (
    !isRecord(value) ||
    typeof value.operationId !== "string" ||
    typeof value.collection !== "string" ||
    typeof value.entityId !== "string" ||
    typeof value.etag !== "string" ||
    typeof value.committedAt !== "string"
  ) {
    throw new PublicationError(
      "PUBLICATION_REMOTE_INVALID",
      "SharePoint devolvió datos inválidos.",
    );
  }
  return Object.freeze({
    operationId: value.operationId,
    collection: value.collection,
    entityId: value.entityId,
    etag: value.etag,
    committedAt: value.committedAt,
  });
}

/**
 * Transporte de mutaciones basado exclusivamente en archivos JSON dentro de
 * `<folderServerRelativeUrl>/mutations`, aislado del sitio y sin listas externas.
 */
export class SharePointFolderMutationTransport<TPayload>
  extends SharePointTransportBase
  implements MutationTransport<TPayload>
{
  private folderEnsured = false;

  public constructor(
    fetch: AuthorizedFetchPort,
    configuration: SharePointPublicationConfiguration,
  ) {
    super(fetch, configuration);
  }

  private mutationsFolderPath(): string {
    return `${this.configuration.folderServerRelativeUrl}/mutations`;
  }

  private async folderExists(relativePath: string, signal: AbortSignal): Promise<boolean> {
    const probe = await this.fetch.request(
      this.api(`${this.folder(relativePath)}?$select=Exists`),
      { method: "GET", headers: { Accept: "application/json;odata=nometadata" }, signal },
    );
    if (probe.status === 404) return false;
    if (!probe.ok) throw await publicHttpError(probe);
    const body: unknown = await probe.json().catch(() => null);
    if (!isRecord(body)) return true;
    const rawExists = isRecord(body.d) ? body.d.Exists : body.Exists;
    return rawExists === false ? false : true;
  }

  private async ensureSingleFolder(
    parentPath: string,
    folderName: string,
    signal: AbortSignal,
  ): Promise<void> {
    const targetPath = `${parentPath.replace(/\/$/, "")}/${folderName}`;
    if (await this.folderExists(targetPath, signal)) return;
    const created = await this.fetch.request(
      this.api(`${this.folder(parentPath)}/Folders/add(url='${escapeOData(folderName)}')`),
      {
        method: "POST",
        headers: {
          Accept: "application/json;odata=nometadata",
        },
        body: "",
        signal,
      },
    );
    if (created.ok || created.status === 409) return;
    throw await publicHttpError(created);
  }

  private async ensureMutationsFolder(signal: AbortSignal): Promise<void> {
    if (this.folderEnsured) return;
    if (await this.folderExists(this.mutationsFolderPath(), signal)) {
      this.folderEnsured = true;
      return;
    }
    const baseFolder = this.configuration.folderServerRelativeUrl;
    const lastSlash = baseFolder.lastIndexOf("/");
    if (lastSlash > 0) {
      const grandParent = baseFolder.slice(0, lastSlash);
      const baseName = baseFolder.slice(lastSlash + 1);
      if (baseName) {
        await this.ensureSingleFolder(grandParent, baseName, signal);
      }
    }
    await this.ensureSingleFolder(baseFolder, "mutations", signal);
    this.folderEnsured = true;
  }

  private async readEntityRecord(
    relative: string,
    signal: AbortSignal,
  ): Promise<
    | { readonly exists: false }
    | { readonly exists: true; readonly etag: string; readonly record: FolderMutationEntityRecord }
  > {
    const file = await this.readJsonFileWithEtag(relative, MAX_MUTATION_FILE_BYTES, signal);
    if (!file.exists) return { exists: false };
    return {
      exists: true,
      etag: file.etag,
      record: parseFolderEntityRecord(file.value),
    };
  }

  private async writeOperationReceipt(
    receipt: MutationReceipt,
    signal: AbortSignal,
  ): Promise<void> {
    const fileName = operationFileNameFor(receipt.operationId);
    const response = await this.fetch.request(
      this.api(
        `${this.folder(this.mutationsFolderPath())}/Files/add(url='${escapeOData(fileName)}',overwrite=true)`,
      ),
      {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "X-LobbyControl-Operation-Id": receipt.operationId,
        },
        body: Buffer.from(`${JSON.stringify(receipt)}\n`, "utf8"),
        signal,
      },
    );
    if (!response.ok) throw await publicHttpError(response);
  }

  private async findOperationReceipt(
    operationId: string,
    signal: AbortSignal,
  ): Promise<MutationReceipt | null> {
    const relative = `${this.mutationsFolderPath()}/${operationFileNameFor(operationId)}`;
    const file = await this.fetchJsonFile(relative, MAX_MANIFEST_BYTES, signal);
    return file.exists ? parseOperationReceipt(file.value) : null;
  }

  public async findOperation(
    operationId: string,
    signal: AbortSignal,
  ): Promise<MutationReceipt | null> {
    const direct = await this.findOperationReceipt(operationId, signal);
    if (direct) return direct;
    // Si el archivo de recibo faltó tras guardar `ent_*.json`, busca el operationId directamente en las entidades.
    for (const entity of await this.listEntities(signal)) {
      if (entity.record.operationId !== operationId) continue;
      const recovered = Object.freeze({
        operationId: entity.record.operationId,
        collection: entity.record.collection,
        entityId: entity.record.entityId,
        etag: entity.etag,
        committedAt: entity.record.committedAt,
      });
      await this.writeOperationReceipt(recovered, signal).catch(() => undefined);
      return recovered;
    }
    return null;
  }

  public async listEntities(
    signal: AbortSignal,
  ): Promise<readonly { readonly etag: string; readonly record: FolderMutationEntityRecord }[]> {
    const filter = encodeURIComponent("startswith(Name,'ent_')");
    let nextUrl: string | null = this.api(
      `${this.folder(this.mutationsFolderPath())}/Files?$select=Name&$filter=${filter}`,
    );
    const seenUrls = new Set<string>();
    const items: { readonly etag: string; readonly record: FolderMutationEntityRecord }[] = [];
    while (nextUrl) {
      if (seenUrls.has(nextUrl) || seenUrls.size >= MAX_ODATA_PAGES) {
        throw new PublicationError("PUBLICATION_REMOTE_INVALID", "Paginación SharePoint cíclica.");
      }
      seenUrls.add(nextUrl);
      const response = await this.fetch.request(nextUrl, {
        method: "GET",
        headers: { Accept: "application/json;odata=nometadata" },
        signal,
      });
      if (response.status === 404) {
        if (seenUrls.size === 1) return [];
        throw new PublicationError(
          "PUBLICATION_REMOTE_INVALID",
          "Una página de entidades remotas dejó de estar disponible.",
          true,
        );
      }
      if (!response.ok) throw await publicHttpError(response);
      const body: unknown = await response.json();
      const rawFiles = isRecord(body)
        ? Array.isArray(body.value)
          ? body.value
          : isRecord(body.d) && Array.isArray(body.d.results)
            ? body.d.results
            : null
        : null;
      if (!rawFiles || !isRecord(body)) {
        throw new PublicationError(
          "PUBLICATION_REMOTE_INVALID",
          "SharePoint devolvió una lista inválida.",
        );
      }
      for (const entry of rawFiles) {
        if (!isRecord(entry) || typeof entry.Name !== "string" || !entry.Name.startsWith("ent_"))
          continue;
        const relative = `${this.mutationsFolderPath()}/${entry.Name}`;
        const entity = await this.readEntityRecord(relative, signal);
        if (entity.exists) items.push(Object.freeze({ etag: entity.etag, record: entity.record }));
      }
      nextUrl = this.validateNextLink(extractNextLink(body));
    }
    return Object.freeze(items);
  }

  public async apply(
    request: MutationRequest<TPayload>,
    signal: AbortSignal,
  ): Promise<MutationResult> {
    const payloadJson = serializeMutationRequest(request);
    const known = await this.findOperationReceipt(request.operationId, signal);
    if (known) return { status: "applied", receipt: known };

    await this.ensureMutationsFolder(signal);
    const entityKey = mutationEntityKey(request.collection, request.entityId);
    const entityFileName = entityFileNameFor(request.collection, request.entityId);
    const entityRelative = `${this.mutationsFolderPath()}/${entityFileName}`;
    const existing = await this.readEntityRecord(entityRelative, signal);

    if (existing.exists) {
      if (existing.record.operationId === request.operationId) {
        const receipt = Object.freeze({
          operationId: existing.record.operationId,
          collection: existing.record.collection,
          entityId: existing.record.entityId,
          etag: existing.etag,
          committedAt: existing.record.committedAt,
        });
        await this.writeOperationReceipt(receipt, signal);
        return { status: "applied", receipt };
      }
      if (request.expectedEtag === "*" || existing.etag !== request.expectedEtag) {
        return { status: "conflict", currentEtag: existing.etag };
      }
    } else if (request.expectedEtag !== "*") {
      return { status: "conflict", currentEtag: "missing" };
    }

    const committedAt = new Date().toISOString();
    const record: FolderMutationEntityRecord = {
      schemaVersion: 1,
      operationId: request.operationId,
      collection: request.collection,
      entityKey,
      entityId: request.entityId,
      payloadJson,
      committedAt,
    };
    const target = existing.exists
      ? this.api(`web/GetFileByServerRelativeUrl('${escapeOData(entityRelative)}')/$value`)
      : this.api(
          `${this.folder(this.mutationsFolderPath())}/Files/add(url='${escapeOData(entityFileName)}',overwrite=false)`,
        );
    const response = await this.fetch.request(target, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        ...(existing.exists ? { "If-Match": request.expectedEtag, "X-HTTP-Method": "PUT" } : {}),
        "X-LobbyControl-Operation-Id": request.operationId,
      },
      body: Buffer.from(`${JSON.stringify(record)}\n`, "utf8"),
      signal,
    });

    if (
      response.status === 409 ||
      response.status === 412 ||
      (!existing.exists && response.status === 400)
    ) {
      const latest = await this.readEntityRecord(entityRelative, signal);
      if (latest.exists && latest.record.operationId === request.operationId) {
        const receipt = Object.freeze({
          operationId: latest.record.operationId,
          collection: latest.record.collection,
          entityId: latest.record.entityId,
          etag: latest.etag,
          committedAt: latest.record.committedAt,
        });
        await this.writeOperationReceipt(receipt, signal);
        return { status: "applied", receipt };
      }
      return { status: "conflict", currentEtag: latest.exists ? latest.etag : "missing" };
    }
    if (!response.ok) throw await publicHttpError(response);

    const confirmed = await this.readEntityRecord(entityRelative, signal);
    if (!confirmed.exists || confirmed.record.operationId !== request.operationId) {
      throw new PublicationError(
        "PUBLICATION_UNCONFIRMED",
        "SharePoint no confirmó la mutación.",
        true,
      );
    }
    const receipt: MutationReceipt = Object.freeze({
      operationId: confirmed.record.operationId,
      collection: confirmed.record.collection,
      entityId: confirmed.record.entityId,
      etag: confirmed.etag,
      committedAt: confirmed.record.committedAt,
    });
    await this.writeOperationReceipt(receipt, signal);
    return { status: "applied", receipt };
  }
}
