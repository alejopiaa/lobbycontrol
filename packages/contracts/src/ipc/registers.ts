import { z } from "zod";

export const viajeListInputSchema = z
  .object({
    page: z.number().int().min(1).max(1_000_000),
    limit: z.number().int().min(1).max(100),
    sujetoPasivo: z.string().max(500),
    position: z.string().max(500),
    direction: z.string().max(500).optional(),
    funder: z.string().max(500),
    destination: z.string().max(500),
    search: z.string().max(500).optional(),
    validity: z.enum(["all", "current", "expired"]),
    dateFrom: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
    dateTo: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
  })
  .strict()
  .refine(
    (value) => !value.dateFrom || !value.dateTo || value.dateFrom <= value.dateTo,
    "El rango de fechas no es válido.",
  );

export const viajeListItemSchema = z
  .object({
    id: z.string().min(1).max(64),
    sujetoPasivo: z.string().max(500).nullable(),
    position: z.string().max(500).nullable(),
    startDate: z.string().max(64).nullable(),
    endDate: z.string().max(64).nullable(),
    destination: z.string().max(1_000).nullable(),
    purpose: z.string().max(10_000).nullable(),
    items: z.string().max(10_000).nullable(),
    totalCost: z.number().finite().nonnegative(),
    fundedBy: z.string().max(1_000).nullable(),
    type: z.string().max(200).nullable(),
    modifiedAt: z.string().max(64).nullable(),
    current: z.boolean(),
  })
  .strict();

export const viajeSummarySchema = z
  .object({
    totalTravels: z.number().int().nonnegative(),
    totalInvestment: z.number().finite().nonnegative(),
    internalFunding: z.number().finite().nonnegative(),
    externalFunding: z.number().finite().nonnegative(),
    totalSubjects: z.number().int().nonnegative(),
  })
  .strict();

export const viajeListPageSchema = z
  .object({
    items: z.array(viajeListItemSchema).max(100),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    limit: z.number().int().positive(),
    summary: viajeSummarySchema,
  })
  .strict();

export const donativoListInputSchema = z
  .object({
    page: z.number().int().min(1).max(1_000_000),
    limit: z.number().int().min(1).max(100),
    sujetoPasivo: z.string().max(500),
    position: z.string().max(500),
    direction: z.string().max(500).optional(),
    source: z.string().max(500),
    type: z.string().max(500),
    occasion: z.string().max(500),
    search: z.string().max(500).optional(),
    validity: z.enum(["all", "current", "expired"]),
    dateFrom: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
    dateTo: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
  })
  .strict()
  .refine(
    (value) => !value.dateFrom || !value.dateTo || value.dateFrom <= value.dateTo,
    "El rango de fechas no es válido.",
  );

export const donativoListItemSchema = z
  .object({
    id: z.string().min(1).max(64),
    sujetoPasivo: z.string().max(500).nullable(),
    position: z.string().max(500).nullable(),
    receivedAt: z.string().max(64).nullable(),
    source: z.string().max(1_000).nullable(),
    description: z.string().max(10_000).nullable(),
    occasion: z.string().max(2_000).nullable(),
    type: z.string().max(500).nullable(),
    modifiedAt: z.string().max(64).nullable(),
    current: z.boolean(),
  })
  .strict();

export const donativoListPageSchema = z
  .object({
    items: z.array(donativoListItemSchema).max(100),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    limit: z.number().int().positive(),
    summary: z
      .object({
        totalDonations: z.number().int().nonnegative(),
        totalSubjects: z.number().int().nonnegative(),
        totalSources: z.number().int().nonnegative(),
        currentYearDonations: z.number().int().nonnegative(),
      })
      .strict(),
  })
  .strict();

export const sujetoPasivoListInputSchema = z
  .object({
    page: z.number().int().min(1).max(1_000_000),
    limit: z.number().int().min(1).max(100),
    search: z.string().max(500),
    validity: z.enum(["all", "current", "expired"]),
    direction: z.string().max(500).optional(),
    dateType: z.enum(["incorporation", "end"]),
    dateFrom: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
    dateTo: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
  })
  .strict()
  .refine(
    (value) => !value.dateFrom || !value.dateTo || value.dateFrom <= value.dateTo,
    "El rango de fechas no es válido.",
  );

export const sujetoPasivoListItemSchema = z
  .object({
    id: z.string().min(1).max(64),
    lobbyId: z.string().max(64).nullable(),
    name: z.string().max(500),
    rut: z.string().max(64).nullable(),
    position: z.string().max(1_000).nullable(),
    type: z.string().max(500).nullable(),
    zone: z.string().max(500).nullable(),
    legalSupport: z.string().max(1_000).nullable(),
    technicalAssistant: z.string().max(500).nullable(),
    incorporatedAt: z.string().max(64).nullable(),
    endedAt: z.string().max(64).nullable(),
    current: z.boolean(),
    acceptedRequestsCount: z.number().int().nonnegative(),
    totalRequestsCount: z.number().int().nonnegative(),
    lastScheduledAt: z.string().max(64).nullable(),
    nextScheduledAt: z.string().max(64).nullable(),
    travelsCount: z.number().int().nonnegative(),
    lastTravelAt: z.string().max(64).nullable(),
    totalTravelCost: z.number().nonnegative(),
    donationsCount: z.number().int().nonnegative(),
    lastDonationAt: z.string().max(64).nullable(),
  })
  .strict();

export const sujetoPasivoListPageSchema = z
  .object({
    items: z.array(sujetoPasivoListItemSchema).max(100),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    limit: z.number().int().positive(),
    summary: z
      .object({
        totalSubjects: z.number().int().nonnegative(),
        currentSubjects: z.number().int().nonnegative(),
        expiredSubjects: z.number().int().nonnegative(),
        uniquePositions: z.number().int().nonnegative(),
      })
      .strict(),
  })
  .strict();

export const sujetoPasivoIncorporacionListInputSchema = z
  .object({
    page: z.number().int().min(1).max(1_000_000),
    limit: z.number().int().min(1).max(100),
    search: z.string().max(500),
    status: z.enum(["", "Ingresada", "Aceptada", "Rechazada", "Finalizada"]),
    dateFrom: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
    dateTo: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
  })
  .strict()
  .refine(
    (value) => !value.dateFrom || !value.dateTo || value.dateFrom <= value.dateTo,
    "El rango de fechas no es válido.",
  );

export const sujetoPasivoIncorporacionItemSchema = z
  .object({
    id: z.string().min(1).max(64),
    folio: z.string().min(1).max(120),
    entryDate: z.string().max(64).nullable(),
    deadline: z.string().max(64).nullable(),
    daysRemaining: z.number().int().nullable(),
    complianceStatus: z.string().max(64),
    sujetoPasivo: z.string().max(1_000).nullable(),
    funcion: z.string().max(2_000).nullable(),
    requesterName: z.string().max(1_000).nullable(),
    requesterRut: z.string().max(64).nullable(),
    observations: z.string().max(50_000).nullable(),
    status: z.string().max(100),
  })
  .strict();

export const sujetoPasivoIncorporacionPageSchema = z
  .object({
    items: z.array(sujetoPasivoIncorporacionItemSchema).max(100),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    limit: z.number().int().positive(),
    summary: z
      .object({
        total: z.number().int().nonnegative(),
        entered: z.number().int().nonnegative(),
        accepted: z.number().int().nonnegative(),
        rejected: z.number().int().nonnegative(),
        finalized: z.number().int().nonnegative(),
        overdueEntered: z.number().int().nonnegative(),
      })
      .strict(),
  })
  .strict();

export const sujetoPasivoSearchInputSchema = z
  .object({
    q: z.string().max(200),
    limit: z.number().int().min(1).max(100),
  })
  .strict();

export const sujetoPasivoSearchOptionSchema = z
  .object({
    rut: z.string().min(1).max(32),
    name: z.string().min(1).max(254),
    currentCount: z.number().int().nonnegative(),
    expiredCount: z.number().int().nonnegative(),
  })
  .strict();

export const sujetoPasivoSearchResultSchema = z
  .object({
    items: z.array(sujetoPasivoSearchOptionSchema).max(100),
  })
  .strict();

export type ViajeListInput = z.infer<typeof viajeListInputSchema>;
export type ViajeListItem = z.infer<typeof viajeListItemSchema>;
export type ViajeSummary = z.infer<typeof viajeSummarySchema>;
export type ViajeListPage = z.infer<typeof viajeListPageSchema>;
export type DonativoListInput = z.infer<typeof donativoListInputSchema>;
export type DonativoListItem = z.infer<typeof donativoListItemSchema>;
export type DonativoListPage = z.infer<typeof donativoListPageSchema>;
export type SujetoPasivoListInput = z.infer<typeof sujetoPasivoListInputSchema>;
export type SujetoPasivoListItem = z.infer<typeof sujetoPasivoListItemSchema>;
export type SujetoPasivoListPage = z.infer<typeof sujetoPasivoListPageSchema>;
export type SujetoPasivoIncorporacionListInput = z.infer<
  typeof sujetoPasivoIncorporacionListInputSchema
>;
export type SujetoPasivoIncorporacionItem = z.infer<typeof sujetoPasivoIncorporacionItemSchema>;
export type SujetoPasivoIncorporacionPage = z.infer<typeof sujetoPasivoIncorporacionPageSchema>;
export type SujetoPasivoSearchInput = z.infer<typeof sujetoPasivoSearchInputSchema>;
export type SujetoPasivoSearchOption = z.infer<typeof sujetoPasivoSearchOptionSchema>;
export type SujetoPasivoSearchResult = z.infer<typeof sujetoPasivoSearchResultSchema>;
