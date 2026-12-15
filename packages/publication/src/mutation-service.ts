import {
  PublicationError,
  type MutationReceipt,
  type MutationRequest,
  type MutationTransport,
  type PublicationJournal,
  type PublicationJournalEntry,
} from "./types.js";

/** Opciones de cancelación y marcado anticipado de commit para ejecutar una mutación remota. */
export interface MutationExecutionOptions {
  readonly signal: AbortSignal;
  readonly markCommitted?: () => void;
}

function cancelled(): PublicationError {
  return new PublicationError("PUBLICATION_CANCELLED", "Se canceló la publicación.");
}

function waitWithAbort(delayMs: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(cancelled());
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, delayMs);
    const onAbort = () => {
      clearTimeout(timer);
      reject(cancelled());
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** Coordina el envío idempotente de mutaciones remotas con reintentos, detección de conflictos y journal local. */
export class MutationPublicationService<TPayload> {
  public constructor(
    private readonly transport: MutationTransport<TPayload>,
    private readonly journal: PublicationJournal,
    private readonly maxAttempts = 3,
  ) {
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 5) {
      throw new PublicationError(
        "PUBLICATION_CONFIG_INVALID",
        "La cantidad de reintentos no es válida.",
      );
    }
  }

  /**
   * Publica una mutación verificando idempotencia previa, reintentando fallos transitorios y conservando journal ante incertidumbre.
   *
   * @param request - Operación, colección, entidad, ETag esperado y carga útil.
   * @param options - Señal de cancelación y callback al confirmar persistencia remota.
   * @returns Recibo remoto de la mutación confirmada.
   */
  public async execute(
    request: MutationRequest<TPayload>,
    options: MutationExecutionOptions,
  ): Promise<MutationReceipt> {
    if (options.signal.aborted) throw cancelled();
    // Si la operación ya existe en destino (ej. reintento tras corte), devuelve el recibo sin reaplicar.
    const known = await this.transport.findOperation(request.operationId, options.signal);
    if (known) {
      await this.journal.remove(request.operationId);
      return known;
    }
    await this.journal.put({
      type: "mutation",
      operationId: request.operationId,
      state: "prepared",
      request: request as MutationRequest<unknown>,
      updatedAt: new Date().toISOString(),
    });

    for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
      if (options.signal.aborted) {
        await this.journal.remove(request.operationId);
        throw cancelled();
      }
      try {
        const result = await this.transport.apply(request, options.signal);
        if (result.status === "conflict") {
          await this.journal.remove(request.operationId);
          throw new PublicationError(
            "PUBLICATION_CONFLICT",
            `La entidad cambió; ETag actual: ${result.currentEtag}.`,
          );
        }
        options.markCommitted?.();
        await this.journal.remove(request.operationId);
        return result.receipt;
      } catch (error) {
        if (error instanceof PublicationError && error.code === "PUBLICATION_CONFLICT") throw error;
        const retryable = error instanceof PublicationError && error.retryable;
        if (retryable && attempt < this.maxAttempts && !options.signal.aborted) {
          const delayMs = 120 * 2 ** (attempt - 1) + Math.floor(Math.random() * 80);
          await waitWithAbort(delayMs, options.signal);
          continue;
        }
        const confirmationSignal = AbortSignal.timeout(30_000);
        let confirmationSucceeded = false;
        const confirmed = await this.transport
          .findOperation(request.operationId, confirmationSignal)
          .then((result) => {
            confirmationSucceeded = true;
            return result;
          })
          .catch(() => null);
        if (confirmed) {
          options.markCommitted?.();
          await this.journal.remove(request.operationId);
          return confirmed;
        }
        if (options.signal.aborted && !retryable && confirmationSucceeded) {
          await this.journal.remove(request.operationId);
          throw cancelled();
        }
        // Persiste estado uncertain antes de lanzar para permitir reconciliación en el siguiente arranque.
        await this.journal.put({
          type: "mutation",
          operationId: request.operationId,
          state: "uncertain",
          request: request as MutationRequest<unknown>,
          updatedAt: new Date().toISOString(),
        });
        throw new PublicationError(
          "PUBLICATION_UNCONFIRMED",
          "No fue posible confirmar si la mutación quedó aplicada.",
          true,
        );
      }
    }
    throw new PublicationError("PUBLICATION_FAILED", "La publicación no pudo completarse.");
  }

  /** Verifica en el transporte remoto el estado real de mutaciones inconclusas del journal y lo depura. */
  public async recover(signal: AbortSignal): Promise<readonly MutationReceipt[]> {
    const recovered: MutationReceipt[] = [];
    for (const entry of await this.journal.list()) {
      if (entry.type !== "mutation") continue;
      if (signal.aborted) throw cancelled();
      const receipt = await this.transport.findOperation(entry.operationId, signal);
      if (receipt) recovered.push(receipt);
      await this.journal.remove(entry.operationId);
    }
    return recovered;
  }
}

/** Variante de entrada de journal correspondiente a operaciones de mutación remota. */
export type MutationJournalEntry = Extract<PublicationJournalEntry, { readonly type: "mutation" }>;
