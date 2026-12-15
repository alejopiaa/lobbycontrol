import { z } from "zod";

// Evita generación dinámica de funciones (new Function) incompatible con la CSP estricta en preload.
z.config({ jitless: true });

export const contractVersionSchema = z.literal(1);
export type ContractVersion = z.infer<typeof contractVersionSchema>;

export const requestIdSchema = z.string().uuid();
export const correlationIdSchema = z.string().uuid();
export const fileGrantIdSchema = z.string().regex(/^fg_[A-Za-z0-9_-]{24,128}$/);
export const artifactIdSchema = z.string().regex(/^ar_[A-Za-z0-9_-]{24,128}$/);
export const entityEtagSchema = z.string().min(1).max(512);

const publicDetailValueSchema = z.union([z.string(), z.number().finite(), z.boolean()]);
// Bloquea claves sensibles para evitar filtrar secretos, rutas internas o trazas hacia el proceso renderer.
const forbiddenPublicDetailKey = /cookie|password|path|secret|stack|token/i;

export const publicErrorDetailsSchema = z
  .record(z.string().min(1).max(64), publicDetailValueSchema)
  .refine((details) => Object.keys(details).length <= 20, "Hay demasiados detalles públicos.")
  .refine(
    (details) => Object.keys(details).every((key) => !forbiddenPublicDetailKey.test(key)),
    "Los detalles contienen una clave sensible.",
  );

export const publicErrorSchema = z
  .object({
    code: z.string().regex(/^[A-Z][A-Z0-9_]{2,63}$/),
    message: z.string().min(1).max(500),
    retryable: z.boolean(),
    correlationId: correlationIdSchema,
    details: publicErrorDetailsSchema.optional(),
  })
  .strict();

/** Estructura normalizada de error público cruzado por IPC. */
export type PublicError = z.infer<typeof publicErrorSchema>;
/** Sobre estándar de petición tipada enviada desde el renderer al proceso main. */
export type RequestEnvelope<TPayload> = Readonly<{
  schemaVersion: ContractVersion;
  requestId: string;
  payload: TPayload;
}>;
/** Sobre estándar de respuesta IPC con resultado exitoso o error público acotado. */
export type ResultEnvelope<TData> =
  | Readonly<{ ok: true; data: TData; correlationId: string }>
  | Readonly<{ ok: false; error: PublicError }>;

/**
 * Construye el esquema Zod estricto para validar peticiones IPC con versión de contrato y UUID.
 *
 * @param payload - Esquema específico de la carga útil de la operación.
 * @returns Esquema compuesto del sobre de petición.
 */
export function requestEnvelopeSchema<TPayload extends z.ZodType>(payload: TPayload) {
  return z
    .object({
      schemaVersion: contractVersionSchema,
      requestId: requestIdSchema,
      payload,
    })
    .strict();
}

/**
 * Construye el esquema de unión discriminada para respuestas IPC exitosas o fallidas.
 *
 * @param data - Esquema de datos devueltos cuando `ok` es `true`.
 * @returns Esquema discriminado por el campo `ok`.
 */
export function resultEnvelopeSchema<TData extends z.ZodType>(data: TData) {
  return z.discriminatedUnion("ok", [
    z
      .object({
        ok: z.literal(true),
        data,
        correlationId: correlationIdSchema,
      })
      .strict(),
    z
      .object({
        ok: z.literal(false),
        error: publicErrorSchema,
      })
      .strict(),
  ]);
}

export const emptyPayloadSchema = z.object({}).strict();

export const mutationOperationReceiptSchema = z
  .object({
    operationId: requestIdSchema,
    committed: z.literal(true),
    etag: entityEtagSchema,
  })
  .strict();

export const operationReceiptSchema = z
  .object({
    operationId: z.string().uuid(),
    committed: z.boolean(),
    generation: z.string().min(1).max(128).optional(),
    etag: z.string().min(1).max(512).optional(),
  })
  .strict();

export const cancelOperationInputSchema = z.object({ requestId: requestIdSchema }).strict();
export const cancelOperationOutputSchema = z
  .object({
    cancelled: z.boolean(),
    committed: z.boolean(),
  })
  .strict();

export const telemetrySeveritySchema = z.enum(["debug", "info", "warning", "error"]);
export const telemetryLogInputSchema = z
  .object({
    code: z.string().regex(/^[A-Z][A-Z0-9_]{2,63}$/),
    message: z.string().min(1).max(2_000),
    severity: telemetrySeveritySchema,
    details: publicErrorDetailsSchema.optional(),
  })
  .strict();

export type MutationOperationReceipt = z.infer<typeof mutationOperationReceiptSchema>;
export type OperationReceipt = z.infer<typeof operationReceiptSchema>;
export type CancelOperationInput = z.infer<typeof cancelOperationInputSchema>;
export type CancelOperationOutput = z.infer<typeof cancelOperationOutputSchema>;
export type TelemetryLogInput = z.infer<typeof telemetryLogInputSchema>;
