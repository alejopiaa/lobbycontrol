import {
  cancelOperationInputSchema,
  invokeMessageSchema,
  operationContracts,
  requestEnvelopeSchema,
  type OperationId,
  type PublicError,
  type ResultEnvelope,
} from "@lobbycontrol/contracts";
import { randomUUID } from "node:crypto";
import type { ZodType } from "zod";
import { isTrustedApplicationUrl } from "../security-policy.js";
import { OperationRegistry } from "./operation-registry.js";

const maximumMessageBytes = 1024 * 1024;
const requestEnvelopeSchemas = new Map<
  OperationId,
  ZodType<{ readonly requestId: string; readonly payload: unknown }>
>(
  (Object.keys(operationContracts) as OperationId[]).map((opId) => [
    opId,
    requestEnvelopeSchema(operationContracts[opId].input),
  ]),
);

/** Metadatos del remitente extraídos desde el evento IPC para verificar su origen. */
export interface DispatchCaller {
  /** Identificador del `webContents` que invoca la operación. */
  readonly webContentsId: number;
  /** Indica si la llamada proviene del frame principal de la ventana y no de un iframe embebido. */
  readonly isMainFrame: boolean;
  /** Indica si la sesión asociada corresponde a la sesión autorizada del shell. */
  readonly trustedSession: boolean;
  /** URL actual cargada en el frame invocador. */
  readonly url: string;
}

/** Contexto de ejecución entregado a cada manejador de operación IPC. */
export interface OperationContext {
  /** Identificador único enviado por el cliente para trazabilidad y cancelación. */
  readonly requestId: string;
  /** Identificador de correlación generado por el dispatcher para auditoría de errores. */
  readonly correlationId: string;
  /** Identificador `webContents.id` propietario de la solicitud. */
  readonly ownerId: number;
  /** Señal abortada automáticamente por timeout o por invocación de `operation.cancel`. */
  readonly signal: AbortSignal;
  /** Marca la operación como confirmada para evitar abortos posteriores y detener su temporizador. */
  markCommitted(): void;
}

/** Firma estándar de los manejadores registrados en el dispatcher IPC. */
export type OperationHandler = (
  context: OperationContext,
  payload: unknown,
) => Promise<unknown> | unknown;

/** Dependencias requeridas para instanciar el dispatcher IPC central. */
export interface DispatcherDependencies {
  /** Mapa parcial de manejadores indexado por identificador de operación. */
  readonly handlers: Readonly<Partial<Record<OperationId, OperationHandler>>>;
  /** Registro opcional de operaciones en vuelo para cancelar o prevenir duplicados. */
  readonly registry?: OperationRegistry;
  /** Callback invocado ante fallos internos o incumplimiento del contrato de salida. */
  readonly onInternalError?: (correlationId: string, operationId: OperationId) => void;
}

/**
 * Error controlado cuyo código y mensaje pueden devolverse al renderer dentro de un `ResultEnvelope`.
 */
export class PublicOperationError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  /**
   * @param code - Código de error público estable para la UI.
   * @param message - Mensaje seguro para mostrar al usuario.
   * @param retryable - Indica si el cliente puede reintentar la operación.
   */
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
  return caller.isMainFrame && caller.trustedSession && isTrustedApplicationUrl(caller.url);
}

function serializedBytes(value: unknown): number {
  try {
    return Buffer.byteLength(JSON.stringify(value), "utf8");
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

/**
 * Construye el despachador IPC que valida origen, tamaño de mensaje, contratos Zod,
 * concurrencia de `requestId` y timeouts por operación.
 *
 * @param dependencies - Manejadores registrados, registro de operaciones y hook de error interno.
 * @returns Función asíncrona que procesa un mensaje IPC crudo y retorna un `ResultEnvelope`.
 */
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
    const requestValidator = requestEnvelopeSchemas.get(operationId)!;
    const requestResult = requestValidator.safeParse(request);
    if (!requestResult.success) {
      return failure(correlationId, "VALIDATION_REQUEST", "La solicitud no es válida.");
    }

    if (operationId === "operation.cancel") {
      const input = cancelOperationInputSchema.parse(requestResult.data.payload);
      const result = registry.cancel(input.requestId, caller.webContentsId);
      const parsedOutput = contract.output.parse(result);
      return {
        ok: true,
        data: parsedOutput,
        correlationId,
      };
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

    // Los manejadores deben respetar signal.aborted; si abortó en segundo plano se descarta su salida.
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
      return {
        ok: true,
        data: outputResult.data,
        correlationId,
      };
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
