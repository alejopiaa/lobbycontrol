import crypto from "node:crypto";
import path from "node:path";
import { utilityProcess, type UtilityProcess } from "electron";
import type { PersistenceRequest, PersistenceResponse } from "@lobbycontrol/persistence";

type PersistenceRequestWithoutId = PersistenceRequest extends infer Request
  ? Request extends { readonly id: string }
    ? Omit<Request, "id">
    : never
  : never;

interface PendingRequest {
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
  readonly timeout: NodeJS.Timeout;
}

function isPersistenceResponse(value: unknown): value is PersistenceResponse {
  return (
    typeof value === "object" &&
    value !== null &&
    "id" in value &&
    typeof value.id === "string" &&
    "ok" in value &&
    typeof value.ok === "boolean"
  );
}

export class PersistenceUtilityClient {
  private child: UtilityProcess | null = null;
  private startPromise: Promise<void> | null = null;
  private stopped = false;
  private readonly pending = new Map<string, PendingRequest>();

  public async start(): Promise<void> {
    if (this.child) return;
    if (this.startPromise) return this.startPromise;
    this.stopped = false;
    this.startPromise = (async () => {
      const entry = path.join(__dirname, "../persistence/index.js");
      const child = utilityProcess.fork(entry, [], {
        serviceName: "LobbyControl Persistence",
        execArgv: ["--max-old-space-size=512"],
      });
      this.child = child;
      child.on("message", (message: unknown) => this.accept(message));
      child.once("exit", () => {
        if (this.child === child) this.child = null;
        this.rejectAll(new Error("El proceso aislado de persistencia terminó."));
      });
      await this.request({ operation: "ping" }, 10_000);
    })();
    try {
      await this.startPromise;
    } finally {
      this.startPromise = null;
    }
  }

  public async request(
    request: PersistenceRequestWithoutId,
    timeoutMs = 120_000,
  ): Promise<unknown> {
    if (!this.child) {
      if (this.stopped || request.operation === "ping") {
        throw new Error("Persistencia no está iniciada.");
      }
      await this.start();
    }
    const activeChild = this.child;
    if (!activeChild) throw new Error("Persistencia no está iniciada.");
    const id = crypto.randomUUID();
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        activeChild.kill();
        reject(new Error("La operación de persistencia excedió el tiempo permitido."));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timeout });
      activeChild.postMessage({ ...request, id });
    });
  }

  public stop(): void {
    this.stopped = true;
    this.child?.kill();
    this.child = null;
    this.rejectAll(new Error("Persistencia fue detenida."));
  }

  private accept(message: unknown): void {
    if (!isPersistenceResponse(message)) return;
    const pending = this.pending.get(message.id);
    if (!pending) return;
    clearTimeout(pending.timeout);
    this.pending.delete(message.id);
    if (message.ok) pending.resolve(message.value);
    else pending.reject(new Error(`${message.error.code}: ${message.error.message}`));
  }

  private rejectAll(error: Error): void {
    for (const request of this.pending.values()) {
      clearTimeout(request.timeout);
      request.reject(error);
    }
    this.pending.clear();
  }
}
