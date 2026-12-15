import {
  PersistenceService,
  executePersistenceRequest,
  parsePersistenceRequest,
  publicPersistenceError,
  type PersistenceResponse,
} from "@lobbycontrol/persistence";

interface UtilityParentPort {
  on(event: "message", listener: (event: { readonly data: unknown }) => void): void;
  postMessage(message: PersistenceResponse): void;
}

const parentPort = (process as NodeJS.Process & { readonly parentPort?: UtilityParentPort })
  .parentPort;

if (!parentPort) throw new Error("El proceso de persistencia requiere un parentPort de Electron.");

const service = new PersistenceService(undefined, { enableReadOnlyPool: true });
const closePersistence = () => service.close();
process.once("SIGTERM", closePersistence);
process.once("SIGINT", closePersistence);
process.once("disconnect", closePersistence);
process.once("exit", closePersistence);

const READ_ONLY_OPERATIONS = new Set<string>([
  "ping",
  "active",
  "admin-read",
  "sync-status",
  "sync-history",
  "identity-authorize",
  "identity-directory-status",
  "identity-list-representations",
  "dashboard-summary",
  "dashboard-analytics",
  "dashboard-catalog",
  "calendar-events",
  "solicitudes-list",
  "solicitudes-tab-counts",
  "publicadas-list",
  "viajes-list",
  "donativos-list",
  "sujetos-pasivos-list",
  "sujetos-pasivos-incorporaciones-list",
  "sujeto-pasivo-search",
  "helpdesk-read",
  "alerts-list",
  "reports-sequence-get",
  "inspect",
]);

// Barrera de concurrencia: lecturas corren en paralelo tras la última escritura; cada escritura drena lecturas previas.
let writeBarrier = Promise.resolve();
const activeReads = new Set<Promise<void>>();

parentPort.on("message", (event) => {
  let requestId = "invalid";
  if (
    typeof event.data === "object" &&
    event.data !== null &&
    "id" in event.data &&
    typeof event.data.id === "string"
  ) {
    requestId = event.data.id;
  }

  let request: ReturnType<typeof parsePersistenceRequest>;
  try {
    request = parsePersistenceRequest(event.data);
  } catch (error) {
    parentPort.postMessage({ id: requestId, ok: false, error: publicPersistenceError(error) });
    return;
  }

  const execute = async () => {
    try {
      const value = await executePersistenceRequest(service, request);
      parentPort.postMessage({ id: request.id, ok: true, value });
    } catch (error) {
      try {
        parentPort.postMessage({
          id: request.id,
          ok: false,
          error: publicPersistenceError(error),
        });
      } catch {
        // Evita envenenar la barrera de promesas si el canal IPC ya fue cerrado.
      }
    }
  };

  if (READ_ONLY_OPERATIONS.has(request.operation)) {
    // Encadena sobre writeBarrier para leer siempre un estado consistente sin bloquear otras lecturas concurrentes.
    const priorWrite = writeBarrier;
    const readTask = priorWrite
      .catch(() => undefined)
      .then(execute)
      .catch(() => undefined);
    activeReads.add(readTask);
    void readTask.finally(() => activeReads.delete(readTask));
    return;
  }

  // Captura las lecturas en vuelo antes de mutar writeBarrier para garantizar exclusividad de escritura en SQLite.
  const priorWrite = writeBarrier;
  const pendingReads = [...activeReads];
  writeBarrier = priorWrite
    .catch(() => undefined)
    .then(() => Promise.allSettled(pendingReads))
    .then(execute)
    .catch(() => undefined);
});
