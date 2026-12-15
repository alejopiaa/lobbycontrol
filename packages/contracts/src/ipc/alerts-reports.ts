import { z } from "zod";
import { requestIdSchema } from "./primitives.js";

export const alertTypeSchema = z.enum(["solicitud", "publicacion", "agenda"]);
export const alertManagedStateSchema = z.enum(["leida", "pospuesta", "activa"]);
export const alertSeveritySchema = z.enum(["danger", "warning", "info"]);
const alertDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const alertItemSchema = z
  .object({
    id: z.string().min(1).max(64),
    type: alertTypeSchema,
    folio: z.string().max(200).nullable(),
    sujetoPasivo: z.string().max(500).nullable(),
    sujetoActivo: z.string().max(500).nullable(),
    materia: z.string().max(2_000).nullable(),
    detalleMateria: z.string().max(1_000).nullable().optional(),
    deadline: z.string().max(64).nullable(),
    daysRemaining: z.number().int(),
    severity: alertSeveritySchema,
    message: z.string().min(1).max(1_000),
    managedState: z.enum(["leida", "pospuesta"]).nullable(),
    snoozedUntil: alertDateSchema.nullable().optional(),
    escalated: z.boolean().optional(),
  })
  .strict();

export const alertsListResultSchema = z
  .object({
    items: z.array(alertItemSchema).max(5_000),
    summary: z
      .object({
        total: z.number().int().nonnegative(),
        pending: z.number().int().nonnegative(),
        snoozed: z.number().int().nonnegative(),
        read: z.number().int().nonnegative(),
        solicitud: z.number().int().nonnegative(),
        publicacion: z.number().int().nonnegative(),
        agenda: z.number().int().nonnegative(),
      })
      .strict(),
  })
  .strict();

export const alertMutationItemSchema = z
  .object({
    type: alertTypeSchema,
    requestId: z.string().min(1).max(64),
    state: alertManagedStateSchema.nullable(),
    snoozedUntil: alertDateSchema.nullable().optional(),
  })
  .strict()
  .refine(
    (value) => value.state !== "pospuesta" || Boolean(value.snoozedUntil),
    "Debes indicar la fecha hasta la cual posponer la alerta.",
  );

export const alertsManageInputSchema = z
  .object({
    items: z.array(alertMutationItemSchema).min(1).max(200),
  })
  .strict();

export const reportSequenceSchema = z
  .object({
    current: z.number().int().positive(),
    formattedNext: z.string().regex(/^RAP\d{6}-\d{3,}$/),
  })
  .strict();

export const reportSequenceConsumeInputSchema = z
  .object({
    count: z.number().int().min(1).max(1_000),
  })
  .strict();

export const reportSequenceConsumeResultSchema = z
  .object({
    operationId: requestIdSchema,
    committed: z.literal(true),
    start: z.number().int().positive(),
    count: z.number().int().min(1).max(1_000),
    next: z.number().int().positive(),
    firstCode: z.string().regex(/^RAP\d{6}-\d{3,}$/),
    codes: z
      .array(z.string().regex(/^RAP\d{6}-\d{3,}$/))
      .min(1)
      .max(1_000),
  })
  .strict();

export const reportSequenceSetInputSchema = z
  .object({
    value: z.number().int().min(1).max(1_000_000_000),
  })
  .strict();

export const reportSequenceSetResultSchema = z
  .object({
    operationId: requestIdSchema,
    committed: z.literal(true),
    current: z.number().int().positive(),
    formattedNext: z.string().regex(/^RAP\d{6}-\d{3,}$/),
  })
  .strict();

export type AlertType = z.infer<typeof alertTypeSchema>;
export type AlertManagedState = z.infer<typeof alertManagedStateSchema>;
export type AlertSeverity = z.infer<typeof alertSeveritySchema>;
export type AlertItem = z.infer<typeof alertItemSchema>;
export type AlertsListResult = z.infer<typeof alertsListResultSchema>;
export type AlertMutationItem = z.infer<typeof alertMutationItemSchema>;
export type AlertsManageInput = z.infer<typeof alertsManageInputSchema>;
export type ReportSequence = z.infer<typeof reportSequenceSchema>;
export type ReportSequenceConsumeInput = z.infer<typeof reportSequenceConsumeInputSchema>;
export type ReportSequenceConsumeResult = z.infer<typeof reportSequenceConsumeResultSchema>;
export type ReportSequenceSetInput = z.infer<typeof reportSequenceSetInputSchema>;
export type ReportSequenceSetResult = z.infer<typeof reportSequenceSetResultSchema>;
