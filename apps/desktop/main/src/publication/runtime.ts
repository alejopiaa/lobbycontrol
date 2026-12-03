import fs from "node:fs";
import path from "node:path";
import { app } from "electron";
import {
  FilePublicationJournal,
  MutationPublicationService,
  PublicationError,
  SharePointFolderMutationTransport,
  SharePointListMutationTransport,
  SharePointSnapshotTransport,
  SnapshotPublicationService,
  SnapshotSynchronizationService,
  type MutationReceipt,
  type MutationRequest,
  type MutationResult,
  type MutationTransport,
  type PublisherCredentialStatus,
  type RemoteMutationRecord,
  type SnapshotKind,
  type SnapshotManifest,
  type SnapshotReceipt,
} from "@lobbycontrol/publication";
import type { IdentityRuntime } from "../identity/runtime.js";
import type { PersistenceUtilityClient } from "../persistence-client.js";
import {
  createDefaultPublisherSecurity,
  type PublisherSecurityRuntime,
} from "./publisher-trust.js";

interface SynchronizationState {
  readonly kind: SnapshotKind;
  readonly generation: number;
  readonly etag: string;
  readonly sha256: string;
  readonly operationId: string;
  readonly updatedAt: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseStates(value: unknown): readonly SynchronizationState[] {
  if (!Array.isArray(value)) throw new Error("Persistencia devolvió un estado inválido.");
  return value.map((item) => {
    if (
      !isRecord(item) ||
      (item.kind !== "data" && item.kind !== "users") ||
      !Number.isSafeInteger(item.generation) ||
      typeof item.etag !== "string" ||
      typeof item.sha256 !== "string" ||
      typeof item.operationId !== "string" ||
      typeof item.updatedAt !== "string"
    ) {
      throw new Error("Persistencia devolvió un estado inválido.");
    }
    return Object.freeze({
      kind: item.kind,
      generation: Number(item.generation),
      etag: item.etag,
      sha256: item.sha256,
      operationId: item.operationId,
      updatedAt: item.updatedAt,
    });
  });
}

interface LocalMutationLedger {
  readonly operations: Record<string, MutationReceipt>;
  readonly entities: Record<string, string>;
}

// Transporte de respaldo local en JSON cuando no existe ruta remota de SharePoint configurada.
class LocalFileMutationTransport implements MutationTransport<unknown> {
  public constructor(private readonly filePath: string) {}

  public async findOperation(
    operationId: string,
    signal: AbortSignal,
  ): Promise<MutationReceipt | null> {
    if (signal.aborted) {
      throw new PublicationError(
        "OPERATION_CANCELLED",
        "La operación fue cancelada antes de consultar su estado.",
      );
    }
    const ledger = this.readLedger();
    return ledger.operations[operationId] ?? null;
  }

  public async apply(
    request: MutationRequest<unknown>,
    signal: AbortSignal,
  ): Promise<MutationResult> {
    if (signal.aborted) {
      throw new PublicationError(
        "OPERATION_CANCELLED",
        "La operación fue cancelada antes de publicar.",
      );
    }
    const ledger = this.readLedger();
    const existing = ledger.operations[request.operationId];
    if (existing) return Object.freeze({ status: "applied", receipt: existing });
    const key = `${request.collection}:${request.entityId}`;
    const observedEtag = ledger.entities[key];
    let nextEtag: string;
    if (request.expectedEtag === "*") {
      if (observedEtag !== undefined) {
        return Object.freeze({ status: "conflict", currentEtag: observedEtag });
      }
      nextEtag = "1";
    } else {
      const currentEtag = observedEtag ?? request.expectedEtag;
      if (currentEtag !== request.expectedEtag) {
        return Object.freeze({ status: "conflict", currentEtag });
      }
      nextEtag = this.advanceEtag(currentEtag);
    }
    const receipt: MutationReceipt = Object.freeze({
      operationId: request.operationId,
      collection: request.collection,
      entityId: request.entityId,
      etag: nextEtag,
      committedAt: new Date().toISOString(),
    });
    const nextLedger: LocalMutationLedger = {
      operations: { ...ledger.operations, [request.operationId]: receipt },
      entities: { ...ledger.entities, [key]: nextEtag },
    };
    this.writeLedger(nextLedger);
    return Object.freeze({ status: "applied", receipt });
  }

  private advanceEtag(currentEtag: string): string {
    const clean = currentEtag.replaceAll('"', "").trim();
    const numeric = Number.parseInt(clean, 10);
    if (Number.isSafeInteger(numeric) && numeric >= 1 && String(numeric) === clean) {
      return String(numeric + 1);
    }
    return `${clean}-v2`;
  }

  private readLedger(): LocalMutationLedger {
    try {
      if (!fs.existsSync(this.filePath)) return { operations: {}, entities: {} };
      const parsed = JSON.parse(fs.readFileSync(this.filePath, "utf8")) as unknown;
      if (!isRecord(parsed)) return { operations: {}, entities: {} };
      const operations = isRecord(parsed.operations)
        ? (parsed.operations as Record<string, MutationReceipt>)
        : {};
      const entities = isRecord(parsed.entities) ? (parsed.entities as Record<string, string>) : {};
      return { operations, entities };
    } catch {
      return { operations: {}, entities: {} };
    }
  }

  private writeLedger(ledger: LocalMutationLedger): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tempFile = `${this.filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tempFile, JSON.stringify(ledger, null, 2), "utf8");
    fs.renameSync(tempFile, this.filePath);
  }
}

/** Superficie de sincronización y publicación expuesta por el proceso principal. */
export interface PublicationRuntime {
  /** Obtiene el estado sincronizado actual de las generaciones `data` y `users`. */
  status(): Promise<readonly SynchronizationState[]>;
  /** Consulta el historial paginado de sincronizaciones y publicaciones registradas. */
  history(limit: number, offset: number): Promise<unknown>;
  /** Descarga, verifica e instala localmente la última generación remota disponible de `kind`. */
  synchronize(kind: SnapshotKind, signal: AbortSignal): Promise<SnapshotReceipt>;
  /** Empaqueta, firma y publica un snapshot completo hacia el almacenamiento remoto. */
  publishSnapshot(
    kind: SnapshotKind,
    sourceFile: string,
    operationId: string,
    signal: AbortSignal,
    markCommitted?: () => void,
    expectedEtag?: string,
  ): Promise<SnapshotReceipt>;
  /** Publica una mutación incremental idempotente con control de concurrencia por `ETag`. */
  mutate(
    request: MutationRequest<unknown>,
    signal: AbortSignal,
    markCommitted?: () => void,
  ): Promise<MutationReceipt>;
  /** Lista las mutaciones remotas registradas para reconciliar el estado local. */
  listMutations(signal: AbortSignal): Promise<readonly RemoteMutationRecord[]>;
  /** Consulta si la cuenta actual posee una credencial de firma lista en la bóveda local. */
  credentialStatus(): Promise<
    PublisherCredentialStatus & { readonly publisherEmail: string | null }
  >;
  /** Importa y protege en bóveda local una credencial portable cifrada del publicador. */
  importCredential(
    bytes: Buffer,
    password: string,
  ): Promise<{ readonly keyId: string; readonly fingerprint: string }>;
}

function resolveSharePointConfiguration() {
  const folder =
    process.env.LOBBY_SHAREPOINT_FOLDER_PATH?.trim() || "/sites/SECMU/Lobby/LobbyControlV4";
  const siteOrigin =
    process.env.LOBBY_SHAREPOINT_ORIGIN?.trim() || "https://immaipu.sharepoint.com";
  const inferredSiteMatch = /^(\/(?:sites|teams)\/[^/]+)(?:\/|$)/.exec(folder);
  const siteUrl =
    process.env.LOBBY_SHAREPOINT_SITE_URL?.trim() ||
    (inferredSiteMatch ? `${siteOrigin.replace(/\/$/, "")}${inferredSiteMatch[1]}` : siteOrigin);
  return {
    siteOrigin,
    siteUrl,
    folderServerRelativeUrl: folder,
    mutationListTitle:
      process.env.LOBBY_SHAREPOINT_MUTATION_LIST?.trim() || "LobbyControlMutations",
  };
}

/**
 * Descarga y verifica criptográficamente los snapshots iniciales `users` y `data` para instalarlos
 * en un perfil vacío mediante una única operación atómica `install-bootstrap`.
 *
 * @param authorizedFetch - Cliente HTTP autenticado contra el origen remoto configurado.
 * @param trust - Registro de claves públicas usado para validar la firma Ed25519 de cada manifiesto.
 * @param persistence - Cliente IPC del `utilityProcess` de persistencia.
 * @param persistenceRoot - Directorio raíz de generaciones locales.
 * @param signal - Señal de cancelación para las descargas iniciales.
 */
export async function bootstrapInitialSnapshots(
  authorizedFetch: {
    request(
      input: string | URL,
      init: RequestInit & { readonly duplex?: "half" },
    ): Promise<Response>;
  },
  trust: PublisherSecurityRuntime["trust"],
  persistence: PersistenceUtilityClient,
  persistenceRoot: string,
  signal: AbortSignal,
): Promise<void> {
  const transport = new SharePointSnapshotTransport(
    authorizedFetch,
    resolveSharePointConfiguration(),
  );
  const downloadsDir = path.join(app.getPath("userData"), "publication", "downloads");
  await fs.promises.mkdir(downloadsDir, { recursive: true });

  const downloadVerified = async (kind: SnapshotKind) => {
    const head = await transport.readHead(kind, signal);
    const manifest = head.manifest;
    if (!manifest) {
      throw new PublicationError(
        "SNAPSHOT_MISSING",
        `No existe un snapshot remoto de ${kind}.`,
        true,
      );
    }
    if (!(await trust.verify(manifest))) {
      throw new PublicationError(
        "SIGNATURE_INVALID",
        `La firma del snapshot remoto de ${kind} no es válida.`,
      );
    }
    const compressedFile = path.join(
      downloadsDir,
      `bootstrap-${kind}-${manifest.operationId}.db.gz`,
    );
    await transport.downloadBinary(kind, manifest.fileName, compressedFile, signal);
    return { manifest, etag: head.etag, compressedFile };
  };

  let usersFile: string | null = null;
  let dataFile: string | null = null;
  try {
    const users = await downloadVerified("users");
    usersFile = users.compressedFile;
    const data = await downloadVerified("data");
    dataFile = data.compressedFile;

    await persistence.request({
      operation: "install-bootstrap",
      rootDirectory: persistenceRoot,
      generationId: `bootstrap-u${users.manifest.generation}-d${data.manifest.generation}-${Date.now().toString(36)}`,
      users: {
        compressedFile: users.compressedFile,
        expectedSha256: users.manifest.sha256,
        expectedSourceBytes: users.manifest.sourceBytes,
        expectedCompressedBytes: users.manifest.compressedBytes,
        remoteGeneration: users.manifest.generation,
        etag: users.etag,
        operationId: users.manifest.operationId,
      },
      data: {
        compressedFile: data.compressedFile,
        expectedSha256: data.manifest.sha256,
        expectedSourceBytes: data.manifest.sourceBytes,
        expectedCompressedBytes: data.manifest.compressedBytes,
        remoteGeneration: data.manifest.generation,
        etag: data.etag,
        operationId: data.manifest.operationId,
      },
    });
  } finally {
    // Limpia descargas comprimidas temporales incluso si falla la verificación o instalación atómica.
    if (usersFile) await fs.promises.rm(usersFile, { force: true }).catch(() => undefined);
    if (dataFile) await fs.promises.rm(dataFile, { force: true }).catch(() => undefined);
  }
}

/**
 * Crea el runtime de publicación y sincronización remota con soporte de diario durable e instalación generacional.
 *
 * @param identity - Runtime de identidad para obtener la sesión activa y el cliente HTTP autorizado.
 * @param persistence - Cliente IPC hacia el `utilityProcess` de persistencia.
 * @param persistenceRoot - Directorio raíz donde residen las generaciones activas de SQLite.
 * @param security - Registro de confianza y bóveda de firma del publicador.
 * @returns Implementación congelada de `PublicationRuntime`.
 */
export function createPublicationRuntime(
  identity: IdentityRuntime,
  persistence: PersistenceUtilityClient,
  persistenceRoot: string,
  security: PublisherSecurityRuntime = createDefaultPublisherSecurity(),
): PublicationRuntime {
  const { trust, vault } = security;
  const journal = new FilePublicationJournal(
    path.join(app.getPath("userData"), "publication", "journal"),
  );
  let snapshotTransport: SharePointSnapshotTransport | null = null;
  let mutationTransport: MutationTransport<unknown> | null = null;
  const configuration = resolveSharePointConfiguration;
  const authorizedFetch = {
    request: (input: string | URL, init: RequestInit & { readonly duplex?: "half" }) =>
      identity.sharePoint().request(input, init),
  };
  const snapshots = () => {
    if (!snapshotTransport) {
      snapshotTransport = new SharePointSnapshotTransport(authorizedFetch, configuration());
    }
    return snapshotTransport;
  };
  const mutations = (): MutationTransport<unknown> => {
    if (!mutationTransport) {
      // Selecciona entre lista o carpeta SharePoint por variable de entorno, o respaldo JSON local sin carpeta remota.
      const { folderServerRelativeUrl: folder } = configuration();
      const useFolder = process.env.LOBBY_SHAREPOINT_MUTATION_STORAGE?.trim() === "folder";
      mutationTransport = folder
        ? useFolder
          ? new SharePointFolderMutationTransport(authorizedFetch, configuration())
          : new SharePointListMutationTransport(authorizedFetch, configuration())
        : new LocalFileMutationTransport(
            path.join(app.getPath("userData"), "publication", "local-mutations.json"),
          );
    }
    return mutationTransport;
  };
  const requireSession = () => {
    const session = identity.session.getSession();
    if (!session)
      throw new PublicationError("AUTH_SESSION_EXPIRED", "No existe una sesión activa.");
    return session;
  };
  const install = async (
    manifest: SnapshotManifest,
    compressedFile: string,
    etag: string,
    direction: "pull" | "push",
  ) => {
    await persistence.request({
      operation: "install-snapshot",
      rootDirectory: persistenceRoot,
      database: manifest.kind,
      generationId: `${manifest.kind}-${manifest.generation}-${manifest.sha256.slice(0, 16)}`,
      compressedFile,
      expectedSha256: manifest.sha256,
      expectedSourceBytes: manifest.sourceBytes,
      expectedCompressedBytes: manifest.compressedBytes,
      remoteGeneration: manifest.generation,
      etag,
      operationId: manifest.operationId,
      direction,
    });
  };
  const readStates = async (): Promise<readonly SynchronizationState[]> => {
    try {
      return parseStates(
        await persistence.request({ operation: "sync-status", rootDirectory: persistenceRoot }),
      );
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("NO_ACTIVE_GENERATION")) return [];
      throw error;
    }
  };

  const runtime: PublicationRuntime = {
    status: readStates,
    history: async (limit, offset) => {
      try {
        return await persistence.request({
          operation: "sync-history",
          rootDirectory: persistenceRoot,
          limit,
          offset,
        });
      } catch (error) {
        if (error instanceof Error && error.message.startsWith("NO_ACTIVE_GENERATION")) return [];
        throw error;
      }
    },
    synchronize: async (kind, signal) => {
      const session = requireSession();
      if (session.role !== "Administrador") {
        throw new PublicationError("PUBLISHER_FORBIDDEN", "La operación requiere administración.");
      }
      const states = await readStates();
      const service = new SnapshotSynchronizationService(snapshots(), trust);
      return service.synchronize(
        {
          kind,
          acceptedGeneration: states.find((state) => state.kind === kind)?.generation ?? 0,
          stagingDirectory: path.join(app.getPath("userData"), "publication", "downloads"),
        },
        signal,
        async (manifest, compressedFile, etag) => install(manifest, compressedFile, etag, "pull"),
      );
    },
    publishSnapshot: async (kind, sourceFile, operationId, signal, markCommitted, expectedEtag) => {
      const session = requireSession();
      if (!session.canPublish) {
        throw new PublicationError("PUBLISHER_FORBIDDEN", "La identidad no puede publicar.");
      }
      return vault.withSigner(session.email, kind, async (signer, keyId) => {
        const service = new SnapshotPublicationService(snapshots(), journal, signer);
        return service.publish(
          {
            operationId,
            kind,
            sourceFile,
            stagingDirectory: path.join(app.getPath("userData"), "publication", "staging"),
            publishedBy: session.email,
            signingKeyId: keyId,
            ...(expectedEtag === undefined ? {} : { expectedEtag }),
          },
          {
            signal,
            ...(markCommitted ? { markCommitted } : {}),
    // Usa un AbortController independiente para leer el ETag publicado incluso si la señal externa está por expirar.
    install: async (manifest) => {
      const head = await snapshots().readHead(kind, new AbortController().signal);
              await install(
                manifest,
                path.join(
                  app.getPath("userData"),
                  "publication",
                  "staging",
                  `${operationId}.db.gz`,
                ),
                head.etag,
                "push",
              );
            },
          },
        );
      });
    },
    mutate: async (request, signal, markCommitted) => {
      requireSession();
      const service = new MutationPublicationService(mutations(), journal);
      return service.execute(request, {
        signal,
        ...(markCommitted ? { markCommitted } : {}),
      });
    },
    listMutations: async (signal) => {
      requireSession();
      const transport = mutations();
      if (!transport.listAll) return [];
      return transport.listAll(signal);
    },
    credentialStatus: async () => {
      const session = requireSession();
      if (session.role !== "Administrador") {
        throw new PublicationError("PUBLISHER_FORBIDDEN", "La identidad no puede publicar.");
      }
      return Object.freeze({
        publisherEmail: session.email,
        ...(await vault.status(session.email, "users")),
      });
    },
    importCredential: async (bytes, password) => {
      const session = requireSession();
      if (session.role !== "Administrador") {
        throw new PublicationError("PUBLISHER_FORBIDDEN", "La identidad no puede publicar.");
      }
      return vault.import(bytes, password, session.email);
    },
  };
  return Object.freeze(runtime);
}
