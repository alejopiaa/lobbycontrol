import { z } from "zod";

const solicitudFilterTextSchema = z.string().max(500);
const solicitudFilterDateSchema = z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]);

export const solicitudListInputSchema = z
  .object({
    page: z.number().int().min(1).max(1_000_000),
    limit: z.number().int().min(1).max(100),
    folio: solicitudFilterTextSchema,
    sujetoPasivo: solicitudFilterTextSchema,
    sujetoActivo: solicitudFilterTextSchema,
    materia: solicitudFilterTextSchema,
    status: solicitudFilterTextSchema,
    statuses: z.array(solicitudFilterTextSchema).max(16).optional(),
    validity: z.enum(["all", "current", "expired"]),
    dateFrom: solicitudFilterDateSchema,
    dateTo: solicitudFilterDateSchema,
    position: solicitudFilterTextSchema.optional(),
    direction: solicitudFilterTextSchema.optional(),
    compliance: solicitudFilterTextSchema.optional(),
    search: solicitudFilterTextSchema.optional(),
    pendingPublication: z.boolean().optional(),
    pendingPublicationDateMode: z.enum(["entry", "scheduled", "by_status_deadline"]).optional(),
    boardStage: z.enum(["scheduled_future", "pending_publication_past"]).optional(),
    includeSummary: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) => !value.dateFrom || !value.dateTo || value.dateFrom <= value.dateTo,
    "El rango de fechas no es válido.",
  );

export const solicitudListItemSchema = z
  .object({
    id: z.string().min(1).max(64),
    lobbyId: z.string().max(64).nullable(),
    folio: z.string().max(200).nullable(),
    entryDate: z.string().max(64).nullable(),
    responseDate: z.string().max(64).nullable(),
    scheduledDate: z.string().max(64).nullable(),
    sujetoPasivo: z.string().max(500).nullable(),
    position: z.string().max(500).nullable(),
    sujetoActivo: z.string().max(500).nullable(),
    sujetoActivoRut: z.string().max(64).nullable(),
    represented: z.string().max(500).nullable(),
    gender: z.string().max(100).nullable(),
    materia: z.string().max(20_000).nullable(),
    detalleMateria: z.string().max(100_000).nullable(),
    status: z.string().max(100).nullable(),
    cleanPosition: z.string().max(500).nullable(),
    procurementCode: z.string().max(200).nullable(),
    responseDeadline: z.string().max(64).nullable(),
    businessDaysToRespond: z.number().int().nullable(),
    complianceStatus: z.string().max(100).nullable(),
    publicationDeadline: z.string().max(64).nullable(),
    delegatedBy: z.string().max(500).nullable(),
    current: z.boolean(),
    pendingPublication: z.boolean().optional(),
  })
  .strict();

export const solicitudListSummarySchema = z
  .object({
    total: z.number().int().nonnegative(),
    withoutResponse: z.number().int().nonnegative(),
    pendingPublication: z.number().int().nonnegative(),
    overdue: z.number().int().nonnegative(),
  })
  .strict();

export const solicitudListPageSchema = z
  .object({
    items: z.array(solicitudListItemSchema).max(100),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    limit: z.number().int().positive(),
    summary: solicitudListSummarySchema.optional(),
    excludedWithoutDateCount: z.number().int().nonnegative().optional(),
  })
  .strict();

export const solicitudTabCountsInputSchema = z
  .object({
    folio: solicitudFilterTextSchema,
    sujetoPasivo: solicitudFilterTextSchema,
    sujetoActivo: solicitudFilterTextSchema,
    materia: solicitudFilterTextSchema,
    status: solicitudFilterTextSchema,
    statuses: z.array(solicitudFilterTextSchema).max(16).optional(),
    validity: z.enum(["all", "current", "expired"]),
    dateFrom: solicitudFilterDateSchema,
    dateTo: solicitudFilterDateSchema,
    position: solicitudFilterTextSchema.optional(),
    direction: solicitudFilterTextSchema.optional(),
    compliance: solicitudFilterTextSchema.optional(),
    search: solicitudFilterTextSchema.optional(),
  })
  .strict()
  .refine(
    (value) => !value.dateFrom || !value.dateTo || value.dateFrom <= value.dateTo,
    "El rango de fechas no es válido.",
  );

export const solicitudTabCountsSchema = z
  .object({
    solicitudes: z.number().int().nonnegative(),
    pendingPublication: z.number().int().nonnegative(),
    board: z.number().int().nonnegative(),
  })
  .strict();

export const publicadaListInputSchema = solicitudListInputSchema;

export const publicadaListItemSchema = z
  .object({
    id: z.string().min(1).max(64),
    lobbyId: z.string().max(64).nullable(),
    folio: z.string().max(200).nullable(),
    status: z.string().max(100).nullable(),
    format: z.string().max(200).nullable(),
    materia: z.string().max(20_000).nullable(),
    detalleMateria: z.string().max(100_000).nullable(),
    place: z.string().max(1_000).nullable(),
    municipality: z.string().max(500).nullable(),
    sujetoPasivo: z.string().max(500).nullable(),
    position: z.string().max(500).nullable(),
    sujetoActivo: z.string().max(500).nullable(),
    sujetoActivoRut: z.string().max(64).nullable(),
    gender: z.string().max(100).nullable(),
    type: z.string().max(200).nullable(),
    represented: z.string().max(500).nullable(),
    startDate: z.string().max(64).nullable(),
    endDate: z.string().max(64).nullable(),
    duration: z.string().max(100).nullable(),
    publishedAt: z.string().max(64).nullable(),
    compliance: z.string().max(200).nullable(),
    solicitudLobbyId: z.string().max(64).nullable(),
    current: z.boolean(),
  })
  .strict();

export const publicadaListPageSchema = z
  .object({
    items: z.array(publicadaListItemSchema).max(100),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    limit: z.number().int().positive(),
  })
  .strict();

export type SolicitudListInput = z.infer<typeof solicitudListInputSchema>;
export type SolicitudListItem = z.infer<typeof solicitudListItemSchema>;
export type SolicitudListSummary = z.infer<typeof solicitudListSummarySchema>;
export type SolicitudListPage = z.infer<typeof solicitudListPageSchema>;
export type SolicitudTabCountsInput = z.infer<typeof solicitudTabCountsInputSchema>;
export type SolicitudTabCounts = z.infer<typeof solicitudTabCountsSchema>;
export type PublicadaListInput = z.infer<typeof publicadaListInputSchema>;
export type PublicadaListItem = z.infer<typeof publicadaListItemSchema>;
export type PublicadaListPage = z.infer<typeof publicadaListPageSchema>;
