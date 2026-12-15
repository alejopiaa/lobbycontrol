import { z } from "zod";
import { entityEtagSchema, requestIdSchema } from "./primitives.js";

const helpdeskDateSchema = z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]);

export const helpdeskReadInputSchema = z
  .object({
    page: z.number().int().min(1).max(1_000_000),
    limit: z.number().int().min(1).max(100),
    ticketSearch: z.string().max(200),
    channel: z.string().max(100),
    category: z.string().max(200),
    department: z.string().max(500).optional(),
    status: z.string().max(100),
    dateFrom: helpdeskDateSchema,
    dateTo: helpdeskDateSchema,
    contactSearch: z.string().max(200),
    forceSync: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) => !value.dateFrom || !value.dateTo || value.dateFrom <= value.dateTo,
    "El rango de fechas no es válido.",
  );

export const helpdeskTicketSchema = z
  .object({
    id: z.string().min(1).max(64),
    code: z.string().min(1).max(100),
    occurredAt: z.string().max(64).nullable(),
    channel: z.string().max(100),
    requesterName: z.string().max(500),
    department: z.string().max(500).nullable(),
    email: z.string().max(500).nullable(),
    phone: z.string().max(100).nullable(),
    category: z.string().max(500),
    lobbyFolio: z.string().max(200).nullable(),
    reason: z.string().max(10_000),
    solution: z.string().max(10_000).nullable(),
    status: z.string().max(100),
    represented: z.string().max(500).nullable(),
    createdBy: z.string().max(500).nullable(),
    etag: entityEtagSchema,
  })
  .strict();

export const helpdeskContactSchema = z
  .object({
    id: z.string().min(1).max(64),
    name: z.string().max(500),
    department: z.string().max(500).nullable(),
    email: z.string().max(500).nullable(),
    phone: z.string().max(100).nullable(),
    notes: z.string().max(10_000).nullable(),
    totalTickets: z.number().int().nonnegative(),
    lastAssistanceAt: z.string().max(64).nullable(),
    etag: entityEtagSchema,
  })
  .strict();

export const helpdeskCatalogSchema = z
  .object({
    id: z.string().min(1).max(64),
    name: z.string().max(500),
    description: z.string().max(2_000).nullable(),
    order: z.number().int(),
    etag: entityEtagSchema,
  })
  .strict();

export const helpdeskDepartmentSchema = helpdeskCatalogSchema
  .extend({ acronym: z.string().min(1).max(100) })
  .strict();

export const helpdeskReadResultSchema = z
  .object({
    tickets: z.array(helpdeskTicketSchema).max(100),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    limit: z.number().int().positive(),
    summary: z
      .object({
        totalTickets: z.number().int().nonnegative(),
        currentMonthTickets: z.number().int().nonnegative(),
        resolvedTickets: z.number().int().nonnegative(),
        pendingTickets: z.number().int().nonnegative(),
        totalContacts: z.number().int().nonnegative(),
        topDepartment: z.string().max(500).nullable(),
      })
      .strict(),
    contacts: z.array(helpdeskContactSchema).max(200),
    categories: z.array(helpdeskCatalogSchema).max(200),
    departments: z.array(helpdeskDepartmentSchema).max(200),
    categoriesOrderEtag: entityEtagSchema,
    departmentsOrderEtag: entityEtagSchema,
  })
  .strict();

const helpdeskEntryPayloadSchema = z
  .object({
    occurredAt: z.string().min(1).max(64),
    channel: z.string().min(1).max(100),
    requesterName: z.string().min(1).max(500),
    department: z.string().max(500).nullable(),
    email: z.string().max(500).nullable(),
    phone: z.string().max(100).nullable(),
    category: z.string().min(1).max(500),
    lobbyFolio: z.string().max(200).nullable(),
    reason: z.string().min(1).max(10_000),
    solution: z.string().max(10_000).nullable(),
    status: z.string().min(1).max(100),
    represented: z.string().max(500).nullable(),
    contactId: z.string().min(1).max(64).nullable(),
  })
  .strict();

export const helpdeskEntryCreateInputSchema = helpdeskEntryPayloadSchema;
export const helpdeskEntryUpdateInputSchema = helpdeskEntryPayloadSchema
  .extend({
    id: z.string().min(1).max(64),
    expectedEtag: entityEtagSchema,
  })
  .strict();
export const helpdeskEntityDeleteInputSchema = z
  .object({
    id: z.string().min(1).max(64),
    expectedEtag: entityEtagSchema,
  })
  .strict();
export const helpdeskEntryMutationResultSchema = z
  .object({
    operationId: requestIdSchema,
    committed: z.literal(true),
    etag: entityEtagSchema,
    ticket: helpdeskTicketSchema,
  })
  .strict();

const helpdeskContactPayloadSchema = z
  .object({
    name: z.string().min(1).max(500),
    department: z.string().max(500).nullable(),
    email: z.string().max(500).nullable(),
    phone: z.string().max(100).nullable(),
    notes: z.string().max(10_000).nullable(),
  })
  .strict();

export const helpdeskContactCreateInputSchema = helpdeskContactPayloadSchema;
export const helpdeskContactUpdateInputSchema = helpdeskContactPayloadSchema
  .extend({
    id: z.string().min(1).max(64),
    expectedEtag: entityEtagSchema,
  })
  .strict();
export const helpdeskContactMutationResultSchema = z
  .object({
    operationId: requestIdSchema,
    committed: z.literal(true),
    etag: entityEtagSchema,
    contact: helpdeskContactSchema,
  })
  .strict();

export const helpdeskContactMergeInputSchema = z
  .object({
    targetId: z.string().min(1).max(64),
    sourceIds: z.array(z.string().min(1).max(64)).min(1).max(50),
    expectedEtag: entityEtagSchema,
    targetContact: z
      .object({
        name: z.string().trim().min(1).max(200),
        department: z.string().trim().max(100).nullable(),
        email: z.string().trim().max(200).nullable(),
        phone: z.string().trim().max(100).nullable(),
        notes: z.string().trim().max(1_000).nullable(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine(
    (value) => !value.sourceIds.includes(value.targetId),
    "El contacto destino no puede estar dentro de los contactos origen.",
  );

export const helpdeskContactMergeResultSchema = z
  .object({
    operationId: requestIdSchema,
    committed: z.literal(true),
    etag: entityEtagSchema,
    targetId: z.string().min(1).max(64),
    mergedCount: z.number().int().nonnegative(),
  })
  .strict();

export const helpdeskCategoryCreateInputSchema = z
  .object({
    name: z.string().min(1).max(500),
    description: z.string().max(2_000).nullable(),
  })
  .strict();
export const helpdeskCategoryUpdateInputSchema = z
  .object({
    id: z.string().min(1).max(64),
    expectedEtag: entityEtagSchema,
    name: z.string().min(1).max(500),
    description: z.string().max(2_000).nullable(),
  })
  .strict();
export const helpdeskCategoryMutationResultSchema = z
  .object({
    operationId: requestIdSchema,
    committed: z.literal(true),
    etag: entityEtagSchema,
    category: helpdeskCatalogSchema,
  })
  .strict();

export const helpdeskReorderInputSchema = z
  .object({
    ids: z.array(z.string().min(1).max(64)).min(1).max(200),
    expectedEtag: entityEtagSchema,
  })
  .strict();

export const helpdeskDepartmentCreateInputSchema = z
  .object({
    acronym: z.string().min(1).max(100),
    name: z.string().min(1).max(500),
  })
  .strict();
export const helpdeskDepartmentUpdateInputSchema = z
  .object({
    id: z.string().min(1).max(64),
    expectedEtag: entityEtagSchema,
    acronym: z.string().min(1).max(100),
    name: z.string().max(500).min(1),
  })
  .strict();
export const helpdeskDepartmentMutationResultSchema = z
  .object({
    operationId: requestIdSchema,
    committed: z.literal(true),
    etag: entityEtagSchema,
    department: helpdeskDepartmentSchema,
  })
  .strict();

export type HelpdeskReadInput = z.infer<typeof helpdeskReadInputSchema>;
export type HelpdeskTicket = z.infer<typeof helpdeskTicketSchema>;
export type HelpdeskContact = z.infer<typeof helpdeskContactSchema>;
export type HelpdeskCatalogItem = z.infer<typeof helpdeskCatalogSchema>;
export type HelpdeskDepartment = z.infer<typeof helpdeskDepartmentSchema>;
export type HelpdeskReadResult = z.infer<typeof helpdeskReadResultSchema>;
export type HelpdeskEntryCreateInput = z.infer<typeof helpdeskEntryCreateInputSchema>;
export type HelpdeskEntryUpdateInput = z.infer<typeof helpdeskEntryUpdateInputSchema>;
export type HelpdeskEntityDeleteInput = z.infer<typeof helpdeskEntityDeleteInputSchema>;
export type HelpdeskEntryMutationResult = z.infer<typeof helpdeskEntryMutationResultSchema>;
export type HelpdeskContactCreateInput = z.infer<typeof helpdeskContactCreateInputSchema>;
export type HelpdeskContactUpdateInput = z.infer<typeof helpdeskContactUpdateInputSchema>;
export type HelpdeskContactMutationResult = z.infer<typeof helpdeskContactMutationResultSchema>;
export type HelpdeskContactMergeInput = z.infer<typeof helpdeskContactMergeInputSchema>;
export type HelpdeskContactMergeResult = z.infer<typeof helpdeskContactMergeResultSchema>;
export type HelpdeskCategoryCreateInput = z.infer<typeof helpdeskCategoryCreateInputSchema>;
export type HelpdeskCategoryUpdateInput = z.infer<typeof helpdeskCategoryUpdateInputSchema>;
export type HelpdeskCategoryMutationResult = z.infer<typeof helpdeskCategoryMutationResultSchema>;
export type HelpdeskReorderInput = z.infer<typeof helpdeskReorderInputSchema>;
export type HelpdeskDepartmentCreateInput = z.infer<typeof helpdeskDepartmentCreateInputSchema>;
export type HelpdeskDepartmentUpdateInput = z.infer<typeof helpdeskDepartmentUpdateInputSchema>;
export type HelpdeskDepartmentMutationResult = z.infer<
  typeof helpdeskDepartmentMutationResultSchema
>;
