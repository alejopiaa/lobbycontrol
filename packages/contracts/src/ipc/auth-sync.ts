import { z } from "zod";
import { requestIdSchema } from "./primitives.js";

export const internalRoleSchema = z.enum([
  "Administrador",
  "Auditor",
  "Analista",
  "Sujeto Pasivo",
  "Asistente técnico",
]);

export const activeRepresentationSchema = z
  .object({
    rut: z.string().min(1).max(32),
    name: z.string().min(1).max(200),
  })
  .strict();

export const representedSubjectsSchema = z.array(activeRepresentationSchema).max(10_000);
export const snapshotKindSchema = z.enum(["data", "users"]);
export const snapshotReceiptSchema = z
  .object({
    operationId: requestIdSchema,
    kind: snapshotKindSchema,
    generation: z.number().int().positive(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    etag: z.string().min(1).max(512),
    confirmed: z.literal(true),
  })
  .strict();

export const synchronizationStateSchema = z
  .object({
    kind: snapshotKindSchema,
    generation: z.number().int().positive(),
    etag: z.string().min(1).max(512),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    operationId: requestIdSchema,
    updatedAt: z.string().datetime({ offset: true }),
  })
  .strict();

export const synchronizationStatusSchema = z
  .object({ states: z.array(synchronizationStateSchema).max(2) })
  .strict();

export const synchronizationHistoryInputSchema = z
  .object({ limit: z.number().int().min(1).max(200), offset: z.number().int().nonnegative() })
  .strict();

export const synchronizationHistoryItemSchema = z
  .object({
    id: z.string().min(1).max(128),
    kind: z.enum(["data", "users", "app"]),
    direction: z.enum(["pull", "push", "mutation"]),
    state: z.enum(["confirmed", "conflict", "failed", "recovered"]),
    generation: z.number().int().positive().nullable(),
    etag: z.string().min(1).max(512).nullable(),
    sha256: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .nullable(),
    operationId: requestIdSchema,
    createdAt: z.string().datetime({ offset: true }),
  })
  .strict();

export const synchronizationHistoryPageSchema = z
  .object({
    items: z.array(synchronizationHistoryItemSchema).max(200),
    hasMore: z.boolean(),
  })
  .strict();

export const publisherCredentialStatusSchema = z
  .object({
    publisherEmail: z.string().email().max(254).nullable(),
    encryptionAvailable: z.boolean(),
    credentialReady: z.boolean(),
    credentialBusy: z.boolean(),
    keyId: z.string().min(3).max(64).nullable().optional(),
    fingerprint: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .nullable()
      .optional(),
  })
  .strict();

export const publisherCredentialImportInputSchema = z
  .object({ password: z.string().min(1).max(1_024) })
  .strict();

export const publisherCredentialImportOutputSchema = z
  .object({
    cancelled: z.boolean(),
    keyId: z.string().min(3).max(64).optional(),
    fingerprint: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.cancelled
        ? value.keyId === undefined && value.fingerprint === undefined
        : value.keyId !== undefined && value.fingerprint !== undefined,
    "El resultado de importación no coincide con su estado.",
  );

export const sessionViewSchema = z
  .object({
    email: z.string().email().max(254),
    displayName: z.string().min(1).max(200),
    role: internalRoleSchema,
    representation: activeRepresentationSchema.nullable(),
    canPublish: z.boolean(),
    expiresAt: z.string().datetime({ offset: true }),
  })
  .strict();

export const sessionExtensionSchema = z
  .object({ expiresAt: z.string().datetime({ offset: true }) })
  .strict();

export const identityDirectoryStatusSchema = z
  .object({
    initialized: z.boolean(),
    state: z.enum(["ready", "missing", "error"]),
    userCount: z.number().int().nonnegative().optional(),
  })
  .strict();

export const representationSwitchSchema = z
  .object({
    targetRut: z.string().min(1).max(32).nullable(),
    targetName: z.string().min(1).max(200).nullable(),
  })
  .strict()
  .refine(
    (value) => (value.targetRut === null) === (value.targetName === null),
    "RUT y nombre deben estar presentes o ausentes juntos.",
  );

export type ActiveRepresentation = z.infer<typeof activeRepresentationSchema>;
export type InternalRole = z.infer<typeof internalRoleSchema>;
export type SessionExtension = z.infer<typeof sessionExtensionSchema>;
export type SessionView = z.infer<typeof sessionViewSchema>;
export type IdentityDirectoryStatus = z.infer<typeof identityDirectoryStatusSchema>;
export type RepresentationSwitch = z.infer<typeof representationSwitchSchema>;
export type RepresentedSubjects = z.infer<typeof representedSubjectsSchema>;
export type SnapshotKind = z.infer<typeof snapshotKindSchema>;
export type SnapshotReceipt = z.infer<typeof snapshotReceiptSchema>;
export type SynchronizationStatus = z.infer<typeof synchronizationStatusSchema>;
export type SynchronizationHistoryInput = z.infer<typeof synchronizationHistoryInputSchema>;
export type SynchronizationHistoryPage = z.infer<typeof synchronizationHistoryPageSchema>;
export type PublisherCredentialStatus = z.infer<typeof publisherCredentialStatusSchema>;
export type PublisherCredentialImportInput = z.infer<typeof publisherCredentialImportInputSchema>;
export type PublisherCredentialImportOutput = z.infer<typeof publisherCredentialImportOutputSchema>;
