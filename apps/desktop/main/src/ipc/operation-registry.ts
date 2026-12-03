interface ActiveOperation {
  readonly ownerId: number;
  readonly controller: AbortController;
  committed: boolean;
}

/** Resultado devuelto al intentar cancelar una operación en vuelo. */
export interface CancellationResult {
  /** Indica si la señal de aborto fue disparada antes de que la operación confirmara su efecto. */
  readonly cancelled: boolean;
  /** Indica si la operación ya había alcanzado el punto de no retorno (`markCommitted`). */
  readonly committed: boolean;
}

/**
 * Registro de operaciones IPC en vuelo indexado por `requestId` para deduplicar solicitudes
 * y coordinar cancelaciones cooperativas por propietario (`webContents.id`).
 */
export class OperationRegistry {
  readonly #active = new Map<string, ActiveOperation>();

  /**
   * Registra una nueva operación en vuelo si no existe otro `requestId` activo con la misma clave.
   *
   * @param requestId - Identificador único de la solicitud enviada por el cliente.
   * @param ownerId - Identificador `webContents.id` de la ventana que inició la operación.
   * @param controller - Controlador `AbortController` asociado al ciclo de vida de la llamada.
   * @returns `true` si quedó registrada o `false` si ya existía una operación activa con ese `requestId`.
   */
  begin(requestId: string, ownerId: number, controller: AbortController): boolean {
    if (this.#active.has(requestId)) return false;
    this.#active.set(requestId, { ownerId, controller, committed: false });
    return true;
  }

  /**
   * Marca la operación como confirmada para impedir cancelaciones tardías sobre efectos ya aplicados.
   *
   * @param requestId - Identificador de la solicitud en curso.
   * @param ownerId - Identificador `webContents.id` propietario esperado.
   * @returns `true` si la operación pertenecía al propietario y quedó marcada como confirmada.
   */
  markCommitted(requestId: string, ownerId: number): boolean {
    const operation = this.#active.get(requestId);
    if (!operation || operation.ownerId !== ownerId) return false;
    operation.committed = true;
    return true;
  }

  /**
   * Solicita cancelar una operación activa siempre que pertenezca al mismo propietario y no esté confirmada.
   *
   * @param requestId - Identificador de la solicitud a cancelar.
   * @param ownerId - Identificador `webContents.id` del solicitante de la cancelación.
   * @returns Estado resultante indicando si se abortó o si ya estaba confirmada.
   */
  cancel(requestId: string, ownerId: number): CancellationResult {
    const operation = this.#active.get(requestId);
    if (!operation || operation.ownerId !== ownerId) {
      return { cancelled: false, committed: false };
    }
    if (operation.committed) return { cancelled: false, committed: true };
    operation.controller.abort("cancelled");
    return { cancelled: true, committed: false };
  }

  /**
   * Limpia la entrada activa al finalizar la ejecución de la operación.
   *
   * @param requestId - Identificador de la solicitud finalizada.
   * @param ownerId - Identificador `webContents.id` propietario de la entrada.
   * @param controller - Instancia exacta de `AbortController` para evitar borrar un reintento concurrente.
   */
  finish(requestId: string, ownerId: number, controller: AbortController): void {
    const operation = this.#active.get(requestId);
    if (operation?.ownerId === ownerId && operation.controller === controller) {
      this.#active.delete(requestId);
    }
  }
}
