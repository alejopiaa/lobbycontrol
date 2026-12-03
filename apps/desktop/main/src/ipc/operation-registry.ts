interface ActiveOperation {
  readonly ownerId: number;
  readonly controller: AbortController;
  committed: boolean;
}

export interface CancellationResult {
  readonly cancelled: boolean;
  readonly committed: boolean;
}

export class OperationRegistry {
  readonly #active = new Map<string, ActiveOperation>();

  begin(requestId: string, ownerId: number, controller: AbortController): boolean {
    if (this.#active.has(requestId)) return false;
    this.#active.set(requestId, { ownerId, controller, committed: false });
    return true;
  }

  markCommitted(requestId: string, ownerId: number): boolean {
    const operation = this.#active.get(requestId);
    if (!operation || operation.ownerId !== ownerId) return false;
    operation.committed = true;
    return true;
  }

  cancel(requestId: string, ownerId: number): CancellationResult {
    const operation = this.#active.get(requestId);
    if (!operation || operation.ownerId !== ownerId) {
      return { cancelled: false, committed: false };
    }
    if (operation.committed) return { cancelled: false, committed: true };
    operation.controller.abort("cancelled");
    return { cancelled: true, committed: false };
  }

  finish(requestId: string, ownerId: number, controller: AbortController): void {
    const operation = this.#active.get(requestId);
    if (operation?.ownerId === ownerId && operation.controller === controller) {
      this.#active.delete(requestId);
    }
  }
}
