import {
  cancelOperationInputSchema,
  invokeMessageSchema,
  operationContracts,
  requestEnvelopeSchema,
  resultEnvelopeSchema,
  type OperationId,
  type PublicError,
  type ResultEnvelope,
} from "@lobbycontrol/contracts";
import { randomUUID } from "node:crypto";
import { OperationRegistry } from "./operation-registry.js";

const maximumMessageBytes = 1024 * 1024;

export interface DispatchCaller {
  readonly webContentsId: number;
  readonly isMainFrame: boolean;
  readonly trustedSession: boolean;
  readonly url: string;
}

export interface OperationContext {
  readonly requestId: string;
  readonly correlationId: string;
  readonly ownerId: number;
  readonly signal: AbortSignal;
  markCommitted(): void;
}

export type OperationHandler = (
  context: OperationContext,
  payload: unknown,
) => Promise<unknown> | unknown;

export interface DispatcherDependencies {
  readonly handlers: Readonly<Partial<Record<OperationId, OperationHandler>>>;
  readonly registry?: OperationRegistry;
  readonly onInternalError?: (correlationId: string, operationId: OperationId) => void;
}

export class PublicOperationError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(code: string, message: string, retryable = false) {
    super(message);
    this.name = "PublicOperationError";
    this.code = code;
    this.retryable = retryable;
  }
}

function failure(
  correlationId: string,
  code: string,
  message: string,
  retryable = false,
): ResultEnvelope<never> {
  const error: PublicError = { code, message, retryable, correlationId };
  return { ok: false, error };
}

function isTrustedCaller(caller: DispatchCaller): boolean {
  if (!caller.isMainFrame || !caller.trustedSession) return false;
  try {
    const url = new URL(caller.url);
    return url.protocol === "app:" && url.hostname === "lobbycontrol";
  } catch {
    return false;
  }
}

function serializedBytes(value: unknown): number {
  try {
    return Buffer.byteLength(JSON.stringify(value), "utf8");
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

export function createDispatcher(dependencies: DispatcherDependencies) {
  const registry = dependencies.registry ?? new OperationRegistry();

  return async (caller: DispatchCaller, rawMessage: unknown): Promise<unknown> => {
    const correlationId = randomUUID();
    if (!isTrustedCaller(caller)) {
      return failure(
        correlationId,
        "AUTH_UNTRUSTED_CALLER",
        "La operación no está autorizada para este contexto.",
      );
    }
    if (serializedBytes(rawMessage) > maximumMessageBytes) {
      return failure(
        correlationId,
        "VALIDATION_PAYLOAD_LIMIT",
        "El mensaje supera el límite permitido.",
      );
    }

    const messageResult = invokeMessageSchema.safeParse(rawMessage);
    if (!messageResult.success) {
      return failure(correlationId, "VALIDATION_MESSAGE", "El mensaje IPC no es válido.");
    }

    const { operationId, request } = messageResult.data;
    const contract = operationContracts[operationId];
    const requestResult = requestEnvelopeSchema(contract.input).safeParse(request);
    if (!requestResult.success) {
      return failure(correlationId, "VALIDATION_REQUEST", "La solicitud no es válida.");
    }

    if (operationId === "operation.cancel") {
      const input = cancelOperationInputSchema.parse(requestResult.data.payload);
      const result = registry.cancel(input.requestId, caller.webContentsId);
      return resultEnvelopeSchema(contract.output).parse({
        ok: true,
        data: result,
        correlationId,
      });
    }

    const handler = dependencies.handlers[operationId];
    if (!handler) {
      return failure(
        correlationId,
        "OPERATION_NOT_IMPLEMENTED",
        "La operación todavía no está disponible.",
      );
    }

    const controller = new AbortController();
    if (!registry.begin(requestResult.data.requestId, caller.webContentsId, controller)) {
      return failure(
        correlationId,
        "CONFLICT_OPERATION_BUSY",
        "Ya existe una operación con el mismo identificador.",
        true,
      );
    }

    const timeout =
      contract.timeoutMs !== null
        ? setTimeout(() => controller.abort("timeout"), contract.timeoutMs)
        : null;
    const context: OperationContext = {
      requestId: requestResult.data.requestId,
      correlationId,
      ownerId: caller.webContentsId,
      signal: controller.signal,
      markCommitted: () => {
        if (registry.markCommitted(requestResult.data.requestId, caller.webContentsId)) {
          if (timeout !== null) clearTimeout(timeout);
        }
      },
    };

    try {
      const data = await handler(context, requestResult.data.payload);
      if (controller.signal.aborted) {
        const timedOut = controller.signal.reason === "timeout";
        return failure(
          correlationId,
          timedOut ? "RUNTIME_TIMEOUT" : "OPERATION_CANCELLED",
          timedOut ? "La operación superó su tiempo máximo." : "La operación fue cancelada.",
          true,
        );
      }
      const outputResult = contract.output.safeParse(data);
      if (!outputResult.success) {
        dependencies.onInternalError?.(correlationId, operationId);
        return failure(correlationId, "INTERNAL_ERROR", "No fue posible completar la operación.");
      }
      return resultEnvelopeSchema(contract.output).parse({
        ok: true,
        data: outputResult.data,
        correlationId,
      });
    } catch (error: unknown) {
      if (controller.signal.aborted) {
        const timedOut = controller.signal.reason === "timeout";
        return failure(
          correlationId,
          timedOut ? "RUNTIME_TIMEOUT" : "OPERATION_CANCELLED",
          timedOut ? "La operación superó su tiempo máximo." : "La operación fue cancelada.",
          true,
        );
      }
      if (error instanceof PublicOperationError) {
        return failure(correlationId, error.code, error.message, error.retryable);
      }
      dependencies.onInternalError?.(correlationId, operationId);
      return failure(correlationId, "INTERNAL_ERROR", "No fue posible completar la operación.");
    } finally {
      if (timeout !== null) clearTimeout(timeout);
      registry.finish(requestResult.data.requestId, caller.webContentsId, controller);
    }
  };
}
