import { z } from "zod";

export const dashboardSummarySchema = z
  .object({
    users: z.number().int().nonnegative(),
    solicitudes: z.number().int().nonnegative(),
    receivedRequests: z.number().int().nonnegative(),
    todayHearings: z.number().int().nonnegative(),
    publishedHearings: z.number().int().nonnegative(),
    sujetosPasivos: z.number().int().nonnegative(),
  })
  .strict();

export const dashboardAnalyticsInputSchema = z
  .object({
    validity: z.enum(["all", "current", "expired"]),
    sujetoPasivo: z.string().max(500),
    position: z.string().max(500),
    direction: z.string().max(500).optional(),
    dateFrom: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
    dateTo: z.union([z.literal(""), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]),
  })
  .strict()
  .refine(
    (value) => !value.dateFrom || !value.dateTo || value.dateFrom <= value.dateTo,
    "El rango de fechas no es válido.",
  );

export const dashboardInboxItemSchema = z
  .object({
    id: z.string().min(1).max(64),
    folio: z.string().max(200).nullable(),
    entryDate: z.string().max(64).nullable(),
    responseDeadline: z.string().max(64).nullable(),
    daysRemaining: z.number().int(),
    sujetoPasivo: z.string().max(500).nullable(),
    position: z.string().max(500).nullable(),
    sujetoActivo: z.string().max(500).nullable(),
    sujetoActivoRut: z.string().max(64).nullable(),
    represented: z.string().max(500).nullable(),
    materia: z.string().max(20_000).nullable().optional(),
    detalleMateria: z.string().max(20_000).nullable().optional(),
    status: z.string().max(100).nullable(),
    complianceStatus: z.string().max(100).nullable(),
    actionKind: z.enum(["pending_response", "suspended", "pending_publication"]).optional(),
    scheduledDate: z.string().max(64).nullable().optional(),
    publicationDeadline: z.string().max(64).nullable().optional(),
  })
  .strict();

export const dashboardTodayHearingSchema = z
  .object({
    id: z.string().min(1).max(64),
    folio: z.string().max(200).nullable(),
    scheduledAt: z.string().min(1).max(64),
    sujetoPasivo: z.string().max(500).nullable(),
    position: z.string().max(500).nullable(),
    sujetoActivo: z.string().max(500).nullable(),
    sujetoActivoRut: z.string().max(64).nullable(),
    represented: z.string().max(500).nullable(),
    materia: z.string().max(20_000).nullable().optional(),
    detalleMateria: z.string().max(20_000).nullable().optional(),
    status: z.string().max(100).nullable(),
  })
  .strict();

export const dashboardStatusBreakdownItemSchema = z
  .object({
    status: z.string().min(1).max(64),
    count: z.number().int().nonnegative(),
  })
  .strict();

export const dashboardYearlyPointSchema = z
  .object({
    year: z.string().min(4).max(10),
    solicitudes: z.number().int().nonnegative(),
    published: z.number().int().nonnegative(),
  })
  .strict();

export const dashboardMonthlyVolumePointSchema = z
  .object({
    month: z.string().min(7).max(16),
    solicitudes: z.number().int().nonnegative(),
    published: z.number().int().nonnegative(),
  })
  .strict();

export const dashboardMonthlyCompliancePointSchema = z
  .object({
    month: z.string().min(7).max(16),
    inTime: z.number().int().nonnegative(),
    overdue: z.number().int().nonnegative(),
    respondedOverdue: z.number().int().nonnegative().optional(),
    pendingOverdue: z.number().int().nonnegative().optional(),
  })
  .strict();

export const dashboardTopSubjectItemSchema = z
  .object({
    name: z.string().min(1).max(500),
    count: z.number().int().nonnegative(),
  })
  .strict();

export const sujetoPasivoCatalogItemSchema = z
  .object({
    name: z.string().min(1).max(500),
    position: z.string().max(500),
    current: z.boolean(),
  })
  .strict();

export const dashboardFilterCatalogSchema = z
  .object({
    items: z.array(sujetoPasivoCatalogItemSchema).max(5_000),
  })
  .strict();

export const dashboardAnalyticsSchema = z
  .object({
    total: z.number().int().nonnegative(),
    globalTotal: z.number().int().nonnegative().optional(),
    pending: z.number().int().nonnegative(),
    overduePending: z.number().int().nonnegative(),
    inTimePending: z.number().int().nonnegative(),
    suspended: z.number().int().nonnegative(),
    accepted: z.number().int().nonnegative(),
    rejected: z.number().int().nonnegative(),
    cancelled: z.number().int().nonnegative(),
    delegated: z.number().int().nonnegative(),
    responded: z.number().int().nonnegative(),
    respondedInTime: z.number().int().nonnegative(),
    respondedOverdue: z.number().int().nonnegative(),
    published: z.number().int().nonnegative(),
    pendingPublication: z.number().int().nonnegative(),
    overduePendingPublication: z.number().int().nonnegative(),
    inTimePendingPublication: z.number().int().nonnegative(),
    overdueCritical: z.number().int().nonnegative(),
    nextFutureHearingDate: z.string().max(64).nullable(),
    inbox: z.array(dashboardInboxItemSchema).max(20),
    suspendedInbox: z.array(dashboardInboxItemSchema).max(20).optional(),
    pendingPublicationInbox: z.array(dashboardInboxItemSchema).max(20).optional(),
    todayHearings: z.array(dashboardTodayHearingSchema).max(50),
    statusBreakdown: z.array(dashboardStatusBreakdownItemSchema).max(16),
    yearlyEvolution: z.array(dashboardYearlyPointSchema).max(30),
    monthlyEvolution: z.array(dashboardMonthlyVolumePointSchema).max(240).optional(),
    monthlyCompliance: z.array(dashboardMonthlyCompliancePointSchema).max(240),
    topSujetosPasivos: z.array(dashboardTopSubjectItemSchema).max(10),
    filterCatalog: z.array(sujetoPasivoCatalogItemSchema).max(5_000).optional(),
  })
  .strict();

export const calendarEventsInputSchema = z
  .object({
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    search: z.string().max(200),
    validity: z.enum(["all", "current", "expired"]),
  })
  .strict()
  .refine((value) => value.startDate <= value.endDate, "El rango de fechas no es válido.");

export const calendarEventSchema = z
  .object({
    id: z.string().min(1).max(64),
    lobbyId: z.string().max(64).nullable(),
    folio: z.string().max(200).nullable(),
    scheduledAt: z.string().min(1).max(64),
    sujetoPasivo: z.string().max(500).nullable(),
    position: z.string().max(500).nullable(),
    cleanPosition: z.string().max(500).nullable(),
    sujetoActivo: z.string().max(500).nullable(),
    sujetoActivoRut: z.string().max(64).nullable(),
    represented: z.string().max(500).nullable(),
    materia: z.string().max(20_000).nullable(),
    detalleMateria: z.string().max(100_000).nullable(),
    status: z.string().max(100).nullable(),
    responseDate: z.string().max(64).nullable().optional(),
    current: z.boolean(),
    published: z.boolean().optional(),
    publishedAt: z.string().max(64).nullable().optional(),
    publicationDeadline: z.string().max(64).nullable().optional(),
  })
  .strict();

export const calendarEventsSchema = z
  .object({ items: z.array(calendarEventSchema).max(10_000) })
  .strict();

export type DashboardSummary = z.infer<typeof dashboardSummarySchema>;
export type DashboardAnalyticsInput = z.infer<typeof dashboardAnalyticsInputSchema>;
export type DashboardInboxItem = z.infer<typeof dashboardInboxItemSchema>;
export type DashboardTodayHearing = z.infer<typeof dashboardTodayHearingSchema>;
export type DashboardStatusBreakdownItem = z.infer<typeof dashboardStatusBreakdownItemSchema>;
export type DashboardYearlyPoint = z.infer<typeof dashboardYearlyPointSchema>;
export type DashboardMonthlyVolumePoint = z.infer<typeof dashboardMonthlyVolumePointSchema>;
export type DashboardMonthlyCompliancePoint = z.infer<typeof dashboardMonthlyCompliancePointSchema>;
export type DashboardTopSubjectItem = z.infer<typeof dashboardTopSubjectItemSchema>;
export type SujetoPasivoCatalogItem = z.infer<typeof sujetoPasivoCatalogItemSchema>;
export type DashboardFilterCatalog = z.infer<typeof dashboardFilterCatalogSchema>;
export type DashboardAnalytics = z.infer<typeof dashboardAnalyticsSchema>;
export type CalendarEventsInput = z.infer<typeof calendarEventsInputSchema>;
export type CalendarEvent = z.infer<typeof calendarEventSchema>;
export type CalendarEvents = z.infer<typeof calendarEventsSchema>;
