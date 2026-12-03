import { z } from "zod";

// Evita generación dinámica de funciones (new Function) incompatible con la CSP estricta en preload.
z.config({ jitless: true });

export const contractVersionSchema = z.literal(1);
export type ContractVersion = z.infer<typeof contractVersionSchema>;

export const requestIdSchema = z.string().uuid();
export const correlationIdSchema = z.string().uuid();
export const fileGrantIdSchema = z.string().regex(/^fg_[A-Za-z0-9_-]{24,128}$/);
export const artifactIdSchema = z.string().regex(/^ar_[A-Za-z0-9_-]{24,128}$/);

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
export const dashboardMonthlyCompliancePointSchema = z
  .object({
    month: z.string().min(7).max(16),
    inTime: z.number().int().nonnegative(),
    overdue: z.number().int().nonnegative(),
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
    monthlyCompliance: z.array(dashboardMonthlyCompliancePointSchema).max(36),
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
    current: z.boolean(),
    published: z.boolean().optional(),
    publishedAt: z.string().max(64).nullable().optional(),
    publicationDeadline: z.string().max(64).nullable().optional(),
  })
  .strict();
export const calendarEventsSchema = z
  .object({ items: z.array(calendarEventSchema).max(10_000) })
  .strict();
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
export const entityEtagSchema = z.string().min(1).max(512);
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
export const mutationOperationReceiptSchema = z
  .object({
    operationId: requestIdSchema,
    committed: z.literal(true),
    etag: entityEtagSchema,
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
export const inspectorDatabaseSchema = z.enum(["data", "users", "app", "local"]);
// Lista blanca explícita de tablas consultables por el inspector para evitar inyección SQL en nombres de tabla.
export const inspectorTableAllowlist = {
  data: [
    "solicitudes_sh",
    "publicadas_ph",
    "sujetos_pasivos_sph",
    "sujetos_pasivos_vigentes",
    "viajes_vh",
    "donativos_dh",
    "solicitudes_incorporacion_sisph",
  ],
  users: ["usuarios"],
  app: [
    "auditoria_semanal",
    "bitacora_asistencias",
    "contactos_asistencia",
    "asistencia_categorias",
    "direcciones_municipales",
    "configuracion",
    "historial_sincronizaciones",
  ],
  local: [
    "alertas_gestionadas",
    "configuracion_local",
    "local_database_sync",
  ],
} as const;
export const inspectorTableSchema = z.enum([
  "solicitudes_sh",
  "publicadas_ph",
  "sujetos_pasivos_sph",
  "sujetos_pasivos_vigentes",
  "viajes_vh",
  "donativos_dh",
  "solicitudes_incorporacion_sisph",
  "usuarios",
  "auditoria_semanal",
  "bitacora_asistencias",
  "contactos_asistencia",
  "asistencia_categorias",
  "direcciones_municipales",
  "configuracion",
  "historial_sincronizaciones",
  "alertas_gestionadas",
  "configuracion_local",
  "local_database_sync",
]);
export const logSeverityFilterSchema = z.enum(["all", "error", "warn", "auth", "info"]);
export const adminReadInputSchema = z
  .object({
    userSearch: z.string().max(200),
    role: z.union([z.literal(""), internalRoleSchema]),
    auditPage: z.number().int().min(1).max(1_000_000),
    auditLimit: z.number().int().min(1).max(100),
    inspectorDatabase: inspectorDatabaseSchema,
    inspectorTable: inspectorTableSchema,
    inspectorSearch: z.string().max(200),
    inspectorPage: z.number().int().min(1).max(1_000_000),
    inspectorLimit: z.number().int().min(1).max(100),
    logSeverity: logSeverityFilterSchema,
    logSearch: z.string().max(200),
    logPage: z.number().int().min(1).max(1_000_000),
    logLimit: z.number().int().min(1).max(100),
    forceSync: z.boolean().optional(),
    skipRemoteSync: z.boolean().optional(),
  })
  .strict()
  .refine(
    (value) =>
      (inspectorTableAllowlist[value.inspectorDatabase] as readonly string[]).includes(
        value.inspectorTable,
      ),
    "La tabla solicitada no pertenece a la base seleccionada.",
  );
export const adminUserSchema = z
  .object({
    id: z.string().min(1).max(64),
    email: z.string().max(500),
    firstNames: z.string().max(500).nullable(),
    lastNames: z.string().max(500).nullable(),
    name: z.string().max(1_000),
    role: internalRoleSchema,
    rut: z.string().max(64).nullable(),
    assistedRuts: z.string().max(2_000).nullable(),
  })
  .strict();
export const adminAuditSchema = z
  .object({
    id: z.string().min(1).max(64),
    occurredAt: z.string().max(64),
    total: z.number().int().nonnegative(),
    entered: z.number().int().nonnegative(),
    accepted: z.number().int().nonnegative(),
    rejected: z.number().int().nonnegative(),
    suspended: z.number().int().nonnegative(),
    cancelled: z.number().int().nonnegative(),
    delegated: z.number().int().nonnegative(),
    published: z.number().int().nonnegative(),
    user: z.string().max(500).nullable(),
    status: z.string().max(100),
    etag: entityEtagSchema,
  })
  .strict();
const adminAuditPayloadSchema = z
  .object({
    occurredAt: z.string().min(1).max(64),
    entered: z.number().int().nonnegative().max(1_000_000),
    accepted: z.number().int().nonnegative().max(1_000_000),
    rejected: z.number().int().nonnegative().max(1_000_000),
    suspended: z.number().int().nonnegative().max(1_000_000),
    cancelled: z.number().int().nonnegative().max(1_000_000),
    delegated: z.number().int().nonnegative().max(1_000_000),
    published: z.number().int().nonnegative().max(1_000_000),
    status: z.string().min(1).max(100),
  })
  .strict();
export const adminAuditCreateInputSchema = adminAuditPayloadSchema;
export const adminAuditUpdateInputSchema = adminAuditPayloadSchema
  .extend({
    id: z.string().min(1).max(64),
    expectedEtag: entityEtagSchema,
  })
  .strict();
export const adminAuditDeleteInputSchema = helpdeskEntityDeleteInputSchema;
export const adminAuditMutationResultSchema = z
  .object({
    operationId: requestIdSchema,
    committed: z.literal(true),
    etag: entityEtagSchema,
    audit: adminAuditSchema,
  })
  .strict();
const adminUserPayloadSchema = z
  .object({
    email: z.string().trim().email().max(254),
    firstNames: z.string().trim().min(1).max(254),
    lastNames: z.string().trim().max(254).nullable(),
    role: internalRoleSchema,
    rut: z.string().trim().max(32).nullable(),
    assistedRuts: z.string().trim().max(4096).nullable(),
  })
  .strict();
export const adminUserCreateInputSchema = adminUserPayloadSchema;
export const adminUserUpdateInputSchema = adminUserPayloadSchema
  .extend({
    id: z.string().trim().min(1).max(64),
  })
  .strict();
export const adminUserDeleteInputSchema = z
  .object({
    id: z.string().trim().min(1).max(64),
  })
  .strict();
export const adminUserMutationResultSchema = z
  .object({
    operationId: requestIdSchema,
    committed: z.literal(true),
    requiresLogin: z.boolean(),
    user: adminUserSchema,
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
export const databaseBackupInputSchema = z
  .object({
    grantId: fileGrantIdSchema,
    database: inspectorDatabaseSchema,
  })
  .strict();
const adminAuditSnapshotSchema = z
  .object({
    entered: z.number().int().nonnegative(),
    accepted: z.number().int().nonnegative(),
    rejected: z.number().int().nonnegative(),
    suspended: z.number().int().nonnegative(),
    cancelled: z.number().int().nonnegative(),
    delegated: z.number().int().nonnegative(),
    published: z.number().int().nonnegative(),
  })
  .strict();
export const adminDatabaseHealthSchema = z
  .object({
    database: inspectorDatabaseSchema,
    fileName: z.enum(["data.db", "users.db", "app.db", "local.db"]),
    userVersion: z.number().int().nonnegative(),
    bytes: z.number().int().nonnegative(),
    integrity: z.literal("ok"),
    foreignKeys: z.literal("ok"),
    tableCount: z.number().int().nonnegative(),
    tables: z.array(inspectorTableSchema).max(20),
  })
  .strict();
const inspectorScalarValueSchema = z.union([
  z.string().max(500),
  z.number().finite(),
  z.boolean(),
  z.null(),
]);
export const adminInspectorSchema = z
  .object({
    database: inspectorDatabaseSchema,
    table: inspectorTableSchema,
    availableTables: z
      .object({
        data: z.array(inspectorTableSchema).max(20),
        users: z.array(inspectorTableSchema).max(20),
        app: z.array(inspectorTableSchema).max(20),
        local: z.array(inspectorTableSchema).max(20),
      })
      .strict(),
    columns: z.array(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/)).max(64),
    rows: z.array(z.record(z.string(), inspectorScalarValueSchema)).max(100),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    limit: z.number().int().positive(),
  })
  .strict();
export const adminLogEntrySchema = z
  .object({
    id: z.string().min(1).max(64),
    occurredAt: z.string().max(64).nullable(),
    code: z.string().min(1).max(64),
    severity: z.enum(["error", "warn", "auth", "info"]),
    message: z.string().min(1).max(1_000),
    details: z.string().max(2_000).nullable(),
  })
  .strict();
export const adminLogsPageSchema = z
  .object({
    items: z.array(adminLogEntrySchema).max(100),
    total: z.number().int().nonnegative(),
    page: z.number().int().positive(),
    limit: z.number().int().positive(),
    summary: z
      .object({
        total: z.number().int().nonnegative(),
        error: z.number().int().nonnegative(),
        warn: z.number().int().nonnegative(),
        auth: z.number().int().nonnegative(),
        info: z.number().int().nonnegative(),
      })
      .strict()
      .optional(),
  })
  .strict();
export const adminLastImportSchema = z
  .object({
    occurredAt: z.string().max(64),
    user: z.string().max(500).nullable(),
    status: z.string().max(100),
    fileName: z.string().max(255).nullable(),
    insertedCount: z.number().int().nonnegative().nullable(),
    updatedCount: z.number().int().nonnegative().nullable(),
  })
  .strict();
export const adminReadResultSchema = z
  .object({
    users: z.array(adminUserSchema).max(200),
    userSummary: z
      .object({
        total: z.number().int().nonnegative(),
        administrators: z.number().int().nonnegative(),
        analysts: z.number().int().nonnegative().optional(),
        auditors: z.number().int().nonnegative().optional(),
        technicalAssistants: z.number().int().nonnegative(),
        sujetosPasivos: z.number().int().nonnegative(),
      })
      .strict(),
    audits: z.array(adminAuditSchema).max(100),
    auditMonthly: z.array(adminAuditSchema).max(240).optional(),
    auditTotal: z.number().int().nonnegative(),
    auditPage: z.number().int().positive(),
    auditLimit: z.number().int().positive(),
    auditSnapshot: adminAuditSnapshotSchema,
    databaseHealth: z.array(adminDatabaseHealthSchema).length(4),
    inspector: adminInspectorSchema,
    logs: adminLogsPageSchema,
    lastImport: adminLastImportSchema.nullable().optional(),
  })
  .strict();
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

export const cancelOperationInputSchema = z.object({ requestId: requestIdSchema }).strict();
export const cancelOperationOutputSchema = z
  .object({
    cancelled: z.boolean(),
    committed: z.boolean(),
  })
  .strict();

export const directoryPurposeSchema = z.enum(["bulk-pdf"]);
export const selectDirectoryInputSchema = z.object({ purpose: directoryPurposeSchema }).strict();
export const selectDirectoryOutputSchema = z
  .object({
    cancelled: z.boolean(),
    grantId: fileGrantIdSchema.optional(),
  })
  .strict()
  .refine((result) => result.cancelled !== (result.grantId !== undefined), {
    message: "El resultado debe estar cancelado o contener un grantId.",
  });

export const openFilePurposeSchema = z.enum(["excel-import"]);
export const selectOpenFileInputSchema = z.object({ purpose: openFilePurposeSchema }).strict();
export const selectOpenFileOutputSchema = z
  .object({
    cancelled: z.boolean(),
    fileName: z.string().min(1).max(255).optional(),
    grantId: fileGrantIdSchema.optional(),
  })
  .strict()
  .refine(
    (result) =>
      result.cancelled
        ? result.fileName === undefined && result.grantId === undefined
        : result.fileName !== undefined && result.grantId !== undefined,
    { message: "El resultado de selección de archivo no coincide con su estado de cancelación." },
  );

export const sheetImportStatsSchema = z
  .object({
    inserts: z.number().int().nonnegative(),
    updates: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
    deletes: z.number().int().nonnegative(),
  })
  .strict();

export const dataImportStatsSchema = z
  .object({
    sh: sheetImportStatsSchema,
    ph: sheetImportStatsSchema,
    sph: sheetImportStatsSchema,
    vh: sheetImportStatsSchema,
    dh: sheetImportStatsSchema,
    sisph: sheetImportStatsSchema,
  })
  .strict();

export const dataImportInputSchema = z
  .object({
    grantId: fileGrantIdSchema,
  })
  .strict();

export const dataImportResultSchema = z
  .object({
    operationId: requestIdSchema,
    committed: z.literal(true),
    generationId: z.string().min(1).max(128),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    stats: dataImportStatsSchema,
  })
  .strict();

export const saveTargetPurposeSchema = z.enum([
  "database-backup",
  "email-draft",
  "excel-report",
  "pdf-report",
]);
const safeBaseNameSchema = z
  .string()
  .min(1)
  .max(128)
  .refine(
    (name) =>
      !/[<>:"/\\|?*]/.test(name) && [...name].every((character) => character.charCodeAt(0) >= 32),
    "El nombre contiene caracteres inválidos.",
  )
  .refine((name) => name !== "." && name !== "..", "El nombre no es válido.");

export const selectSaveTargetInputSchema = z
  .object({
    purpose: saveTargetPurposeSchema,
    defaultName: safeBaseNameSchema,
  })
  .strict();
export const selectSaveTargetOutputSchema = z
  .object({
    cancelled: z.boolean(),
    fileName: safeBaseNameSchema.optional(),
    grantId: fileGrantIdSchema.optional(),
  })
  .strict()
  .refine(
    (result) =>
      result.cancelled
        ? result.fileName === undefined && result.grantId === undefined
        : result.fileName !== undefined && result.grantId !== undefined,
    { message: "El resultado no coincide con su estado de cancelación." },
  );

export const artifactReferenceSchema = z.object({ artifactId: artifactIdSchema }).strict();
export const fileGrantReferenceSchema = z.object({ grantId: fileGrantIdSchema }).strict();
export const releaseFileGrantOutputSchema = z.object({ released: z.boolean() }).strict();

export const excelRowCellSchema = z.union([
  z.string().max(4_000),
  z.number().finite(),
  z.boolean(),
  z.null(),
]);
export const excelGenerateInputSchema = z
  .object({
    grantId: fileGrantIdSchema,
    sheetName: z.string().trim().min(1).max(31),
    rows: z.array(z.record(z.string().min(1).max(128), excelRowCellSchema)).max(100_000),
  })
  .strict();

export const generatedArtifactResultSchema = z
  .object({
    operationId: requestIdSchema,
    committed: z.literal(true),
    artifactId: artifactIdSchema,
  })
  .strict();

export const pdfSummaryItemSchema = z
  .object({
    label: z.string().trim().min(1).max(120),
    value: z.string().trim().max(2_000),
  })
  .strict();

export const pdfSectionSchema = z
  .object({
    heading: z.string().trim().min(1).max(200),
    columns: z.array(z.string().trim().min(1).max(120)).min(1).max(12),
    rows: z.array(z.array(z.string().max(2_000)).min(1).max(12)).max(2_000),
  })
  .strict();

export const pdfDocumentModelSchema = z
  .object({
    title: z.string().trim().min(1).max(240),
    subtitle: z.string().trim().max(2_000).nullable(),
    reportCode: z.string().trim().max(64).nullable(),
    generatedAt: z.string().trim().max(64).nullable(),
    summary: z.array(pdfSummaryItemSchema).max(20),
    sections: z.array(pdfSectionSchema).min(1).max(20),
    footerNote: z.string().trim().max(500).nullable(),
  })
  .strict();

export const pdfGenerateSingleFileInputSchema = z
  .object({
    targetMode: z.literal("single-file"),
    grantId: fileGrantIdSchema,
    documentModel: pdfDocumentModelSchema,
  })
  .strict();

export const pdfGenerateBulkDirectoryInputSchema = z
  .object({
    targetMode: z.literal("bulk-directory"),
    grantId: fileGrantIdSchema,
    fileName: safeBaseNameSchema,
    documentModel: pdfDocumentModelSchema,
  })
  .strict();

export const pdfGenerateInputSchema = z.discriminatedUnion("targetMode", [
  pdfGenerateSingleFileInputSchema,
  pdfGenerateBulkDirectoryInputSchema,
]);

export const emailDraftOpenInputSchema = z
  .object({
    to: z
      .string()
      .trim()
      .email()
      .max(254)
      .refine((value) => !/[\r\n]/.test(value), "El destinatario contiene caracteres inválidos."),
    subject: z
      .string()
      .trim()
      .min(1)
      .max(240)
      .refine((value) => !/[\r\n]/.test(value), "El asunto contiene caracteres inválidos."),
    ticketCode: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9-_]{1,64}$/),
    requesterName: z.string().trim().min(1).max(200),
    category: z.string().trim().min(1).max(120),
    status: z.string().trim().min(1).max(64),
    reason: z.string().trim().min(1).max(4_000),
    solution: z.string().trim().max(4_000).nullable(),
  })
  .strict();

export const emailDraftOpenResultSchema = z
  .object({
    operationId: requestIdSchema,
    committed: z.literal(true),
    fileName: safeBaseNameSchema,
    artifactId: artifactIdSchema,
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

export const operationReceiptSchema = z
  .object({
    operationId: z.string().uuid(),
    committed: z.boolean(),
    generation: z.string().min(1).max(128).optional(),
    etag: z.string().min(1).max(512).optional(),
  })
  .strict();

export const alertTypeSchema = z.enum(["solicitud", "publicacion", "agenda"]);
export const alertManagedStateSchema = z.enum(["leida", "no_leida", "borrada"]);
export const alertSeveritySchema = z.enum(["danger", "warning", "info"]);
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
    managedState: z.enum(["leida", "no_leida"]).nullable(),
  })
  .strict();
export const alertsListResultSchema = z
  .object({
    items: z.array(alertItemSchema).max(500),
    summary: z
      .object({
        total: z.number().int().nonnegative(),
        pending: z.number().int().nonnegative(),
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
  })
  .strict();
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

interface OperationContract {
  readonly kind: "command" | "query" | "cancelable-task";
  readonly timeoutMs: number | null;
  readonly input: z.ZodType;
  readonly output: z.ZodType;
}

/** Catálogo canónico de operaciones IPC con su clasificación, timeout y esquemas de validación. */
export const operationContracts = {
  "alerts.list": {
    kind: "query",
    timeoutMs: 15_000,
    input: emptyPayloadSchema,
    output: alertsListResultSchema,
  },
  "alerts.manage": {
    kind: "command",
    timeoutMs: 15_000,
    input: alertsManageInputSchema,
    output: operationReceiptSchema,
  },
  "auth.login": {
    kind: "cancelable-task",
    timeoutMs: 5 * 60_000,
    input: emptyPayloadSchema,
    output: sessionViewSchema,
  },
  "auth.directory.status": {
    kind: "query",
    timeoutMs: 15_000,
    input: emptyPayloadSchema,
    output: identityDirectoryStatusSchema,
  },
  "admin.read": {
    kind: "query",
    timeoutMs: 15_000,
    input: adminReadInputSchema,
    output: adminReadResultSchema,
  },
  "audit.create": {
    kind: "command",
    timeoutMs: 30_000,
    input: adminAuditCreateInputSchema,
    output: adminAuditMutationResultSchema,
  },
  "audit.update": {
    kind: "command",
    timeoutMs: 30_000,
    input: adminAuditUpdateInputSchema,
    output: adminAuditMutationResultSchema,
  },
  "audit.delete": {
    kind: "command",
    timeoutMs: 30_000,
    input: adminAuditDeleteInputSchema,
    output: mutationOperationReceiptSchema,
  },
  "auth.logout": {
    kind: "command",
    timeoutMs: 30_000,
    input: emptyPayloadSchema,
    output: operationReceiptSchema,
  },
  "auth.session.extend": {
    kind: "command",
    timeoutMs: 30_000,
    input: emptyPayloadSchema,
    output: sessionExtensionSchema,
  },
  "auth.session.get": {
    kind: "query",
    timeoutMs: 15_000,
    input: emptyPayloadSchema,
    output: sessionViewSchema.nullable(),
  },
  "auth.representation.switch": {
    kind: "command",
    timeoutMs: 15_000,
    input: representationSwitchSchema,
    output: sessionViewSchema,
  },
  "database.backup.deprecated": {
    kind: "command",
    timeoutMs: 15_000,
    input: emptyPayloadSchema,
    output: z.never(),
  },
  "data.import": {
    kind: "cancelable-task",
    timeoutMs: 5 * 60_000,
    input: dataImportInputSchema,
    output: dataImportResultSchema,
  },
  "data.remote.publish": {
    kind: "cancelable-task",
    timeoutMs: 5 * 60_000,
    input: emptyPayloadSchema,
    output: snapshotReceiptSchema,
  },
  "data.remote.sync": {
    kind: "cancelable-task",
    timeoutMs: 5 * 60_000,
    input: emptyPayloadSchema,
    output: snapshotReceiptSchema,
  },
  "data.sync": {
    kind: "cancelable-task",
    timeoutMs: 5 * 60_000,
    input: emptyPayloadSchema,
    output: snapshotReceiptSchema,
  },
  "dashboard.summary.get": {
    kind: "query",
    timeoutMs: 15_000,
    input: emptyPayloadSchema,
    output: dashboardSummarySchema,
  },
  "dashboard.analytics.get": {
    kind: "query",
    timeoutMs: 30_000,
    input: dashboardAnalyticsInputSchema,
    output: dashboardAnalyticsSchema,
  },
  "dashboard.catalog.get": {
    kind: "query",
    timeoutMs: 30_000,
    input: emptyPayloadSchema,
    output: dashboardFilterCatalogSchema,
  },
  "donativos.list": {
    kind: "query",
    timeoutMs: 15_000,
    input: donativoListInputSchema,
    output: donativoListPageSchema,
  },
  "calendar.events.list": {
    kind: "query",
    timeoutMs: 15_000,
    input: calendarEventsInputSchema,
    output: calendarEventsSchema,
  },
  "desktop.artifact.reveal": {
    kind: "command",
    timeoutMs: 15_000,
    input: artifactReferenceSchema,
    output: operationReceiptSchema,
  },
  "desktop.database.backup": {
    kind: "cancelable-task",
    timeoutMs: 60_000,
    input: databaseBackupInputSchema,
    output: generatedArtifactResultSchema,
  },
  "desktop.directory.select": {
    kind: "command",
    // timeoutMs nulo porque la duración depende de interacción humana en el diálogo nativo del sistema operativo.
    timeoutMs: null,
    input: selectDirectoryInputSchema,
    output: selectDirectoryOutputSchema,
  },
  "desktop.openFile.select": {
    kind: "command",
    timeoutMs: null,
    input: selectOpenFileInputSchema,
    output: selectOpenFileOutputSchema,
  },
  "desktop.fileGrant.release": {
    kind: "command",
    timeoutMs: 15_000,
    input: fileGrantReferenceSchema,
    output: releaseFileGrantOutputSchema,
  },
  "desktop.saveTarget.select": {
    kind: "command",
    timeoutMs: null,
    input: selectSaveTargetInputSchema,
    output: selectSaveTargetOutputSchema,
  },
  "desktop.excel.generate": {
    kind: "cancelable-task",
    timeoutMs: 60_000,
    input: excelGenerateInputSchema,
    output: generatedArtifactResultSchema,
  },
  "desktop.pdf.generate": {
    kind: "cancelable-task",
    timeoutMs: 60_000,
    input: pdfGenerateInputSchema,
    output: generatedArtifactResultSchema,
  },
  "desktop.emailDraft.open": {
    kind: "command",
    timeoutMs: 30_000,
    input: emailDraftOpenInputSchema,
    output: emailDraftOpenResultSchema,
  },
  "operation.cancel": {
    kind: "command",
    timeoutMs: 15_000,
    input: cancelOperationInputSchema,
    output: cancelOperationOutputSchema,
  },
  "helpdesk.remote.backup": {
    kind: "cancelable-task",
    timeoutMs: 15_000,
    input: emptyPayloadSchema,
    output: z.never(),
  },
  "helpdesk.read": {
    kind: "query",
    timeoutMs: 15_000,
    input: helpdeskReadInputSchema,
    output: helpdeskReadResultSchema,
  },
  "helpdesk.entries.create": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskEntryCreateInputSchema,
    output: helpdeskEntryMutationResultSchema,
  },
  "helpdesk.entries.update": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskEntryUpdateInputSchema,
    output: helpdeskEntryMutationResultSchema,
  },
  "helpdesk.entries.delete": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskEntityDeleteInputSchema,
    output: mutationOperationReceiptSchema,
  },
  "helpdesk.contacts.create": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskContactCreateInputSchema,
    output: helpdeskContactMutationResultSchema,
  },
  "helpdesk.contacts.update": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskContactUpdateInputSchema,
    output: helpdeskContactMutationResultSchema,
  },
  "helpdesk.contacts.delete": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskEntityDeleteInputSchema,
    output: mutationOperationReceiptSchema,
  },
  "helpdesk.contacts.merge": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskContactMergeInputSchema,
    output: helpdeskContactMergeResultSchema,
  },
  "helpdesk.categories.create": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskCategoryCreateInputSchema,
    output: helpdeskCategoryMutationResultSchema,
  },
  "helpdesk.categories.update": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskCategoryUpdateInputSchema,
    output: helpdeskCategoryMutationResultSchema,
  },
  "helpdesk.categories.delete": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskEntityDeleteInputSchema,
    output: mutationOperationReceiptSchema,
  },
  "helpdesk.categories.reorder": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskReorderInputSchema,
    output: mutationOperationReceiptSchema,
  },
  "departments.create": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskDepartmentCreateInputSchema,
    output: helpdeskDepartmentMutationResultSchema,
  },
  "departments.update": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskDepartmentUpdateInputSchema,
    output: helpdeskDepartmentMutationResultSchema,
  },
  "departments.delete": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskEntityDeleteInputSchema,
    output: mutationOperationReceiptSchema,
  },
  "departments.reorder": {
    kind: "command",
    timeoutMs: 30_000,
    input: helpdeskReorderInputSchema,
    output: mutationOperationReceiptSchema,
  },
  "helpdesk.remote.sync": {
    kind: "cancelable-task",
    timeoutMs: 15_000,
    input: emptyPayloadSchema,
    output: z.never(),
  },
  "publication.push.all": {
    kind: "cancelable-task",
    timeoutMs: 15_000,
    input: emptyPayloadSchema,
    output: z.never(),
  },
  "profile.update.deprecated": {
    kind: "command",
    timeoutMs: 15_000,
    input: z.unknown(),
    output: z.never(),
  },
  "publicadas.list": {
    kind: "query",
    timeoutMs: 15_000,
    input: publicadaListInputSchema,
    output: publicadaListPageSchema,
  },
  "sujetosPasivos.list": {
    kind: "query",
    timeoutMs: 15_000,
    input: sujetoPasivoListInputSchema,
    output: sujetoPasivoListPageSchema,
  },
  "sujetosPasivos.incorporacionesList": {
    kind: "query",
    timeoutMs: 15_000,
    input: sujetoPasivoIncorporacionListInputSchema,
    output: sujetoPasivoIncorporacionPageSchema,
  },
  "sujetosPasivos.search": {
    kind: "query",
    timeoutMs: 15_000,
    input: sujetoPasivoSearchInputSchema,
    output: sujetoPasivoSearchResultSchema,
  },
  "viajes.list": {
    kind: "query",
    timeoutMs: 15_000,
    input: viajeListInputSchema,
    output: viajeListPageSchema,
  },
  "solicitudes.list": {
    kind: "query",
    timeoutMs: 15_000,
    input: solicitudListInputSchema,
    output: solicitudListPageSchema,
  },
  "solicitudes.tabCounts": {
    kind: "query",
    timeoutMs: 15_000,
    input: solicitudTabCountsInputSchema,
    output: solicitudTabCountsSchema,
  },
  "reports.sequence.get": {
    kind: "query",
    timeoutMs: 15_000,
    input: emptyPayloadSchema,
    output: reportSequenceSchema,
  },
  "reports.sequence.consume": {
    kind: "command",
    timeoutMs: 15_000,
    input: reportSequenceConsumeInputSchema,
    output: reportSequenceConsumeResultSchema,
  },
  "reports.sequence.set": {
    kind: "command",
    timeoutMs: 15_000,
    input: reportSequenceSetInputSchema,
    output: reportSequenceSetResultSchema,
  },
  "publisher.credential.import": {
    kind: "command",
    timeoutMs: 2 * 60_000,
    input: publisherCredentialImportInputSchema,
    output: publisherCredentialImportOutputSchema,
  },
  "publisher.credential.status": {
    kind: "query",
    timeoutMs: 15_000,
    input: emptyPayloadSchema,
    output: publisherCredentialStatusSchema,
  },
  "sync.history.list": {
    kind: "query",
    timeoutMs: 15_000,
    input: synchronizationHistoryInputSchema,
    output: synchronizationHistoryPageSchema,
  },
  "sync.status.get": {
    kind: "query",
    timeoutMs: 15_000,
    input: emptyPayloadSchema,
    output: synchronizationStatusSchema,
  },
  "users.represented.list": {
    kind: "query",
    timeoutMs: 15_000,
    input: emptyPayloadSchema,
    output: representedSubjectsSchema,
  },
  "users.create": {
    kind: "command",
    timeoutMs: 30_000,
    input: adminUserCreateInputSchema,
    output: adminUserMutationResultSchema,
  },
  "users.update": {
    kind: "command",
    timeoutMs: 30_000,
    input: adminUserUpdateInputSchema,
    output: adminUserMutationResultSchema,
  },
  "users.delete": {
    kind: "command",
    timeoutMs: 30_000,
    input: adminUserDeleteInputSchema,
    output: operationReceiptSchema,
  },
  "users.remote.publish": {
    kind: "cancelable-task",
    timeoutMs: 5 * 60_000,
    input: emptyPayloadSchema,
    output: snapshotReceiptSchema,
  },
  "users.remote.sync": {
    kind: "cancelable-task",
    timeoutMs: 5 * 60_000,
    input: emptyPayloadSchema,
    output: snapshotReceiptSchema,
  },
  "telemetry.log": {
    kind: "command",
    timeoutMs: 30_000,
    input: telemetryLogInputSchema,
    output: operationReceiptSchema,
  },
} as const satisfies Readonly<Record<string, OperationContract>>;

/** Unión literal de identificadores válidos registrados en {@link operationContracts}. */
export type OperationId = keyof typeof operationContracts;

export const operationIdSchema = z.enum(
  Object.keys(operationContracts) as [OperationId, ...OperationId[]],
);

/** Canal único de Electron IPC usado por el dispatcher centralizado. */
export const ipcInvokeChannel = "lobbycontrol:invoke";
export const invokeMessageSchema = z
  .object({
    operationId: operationIdSchema,
    request: z.unknown(),
  })
  .strict();

export type CancelOperationInput = z.infer<typeof cancelOperationInputSchema>;
export type CancelOperationOutput = z.infer<typeof cancelOperationOutputSchema>;
export type ArtifactReference = z.infer<typeof artifactReferenceSchema>;
export type DirectoryPurpose = z.infer<typeof directoryPurposeSchema>;
export type OpenFilePurpose = z.infer<typeof openFilePurposeSchema>;
export type SelectOpenFileInput = z.infer<typeof selectOpenFileInputSchema>;
export type SelectOpenFileOutput = z.infer<typeof selectOpenFileOutputSchema>;
export type SheetImportStats = z.infer<typeof sheetImportStatsSchema>;
export type DataImportStats = z.infer<typeof dataImportStatsSchema>;
export type DataImportInput = z.infer<typeof dataImportInputSchema>;
export type DataImportResult = z.infer<typeof dataImportResultSchema>;
export type FileGrantReference = z.infer<typeof fileGrantReferenceSchema>;
export type OperationReceipt = z.infer<typeof operationReceiptSchema>;
export type ReleaseFileGrantOutput = z.infer<typeof releaseFileGrantOutputSchema>;
export type SaveTargetPurpose = z.infer<typeof saveTargetPurposeSchema>;
export type SelectDirectoryInput = z.infer<typeof selectDirectoryInputSchema>;
export type SelectDirectoryOutput = z.infer<typeof selectDirectoryOutputSchema>;
export type SelectSaveTargetInput = z.infer<typeof selectSaveTargetInputSchema>;
export type SelectSaveTargetOutput = z.infer<typeof selectSaveTargetOutputSchema>;
export type ExcelRowCell = z.infer<typeof excelRowCellSchema>;
export type ExcelGenerateInput = z.infer<typeof excelGenerateInputSchema>;
export type GeneratedArtifactResult = z.infer<typeof generatedArtifactResultSchema>;
export type PdfSummaryItem = z.infer<typeof pdfSummaryItemSchema>;
export type PdfSection = z.infer<typeof pdfSectionSchema>;
export type PdfDocumentModel = z.infer<typeof pdfDocumentModelSchema>;
export type PdfGenerateInput = z.infer<typeof pdfGenerateInputSchema>;
export type EmailDraftOpenInput = z.infer<typeof emailDraftOpenInputSchema>;
export type EmailDraftOpenResult = z.infer<typeof emailDraftOpenResultSchema>;
export type TelemetryLogInput = z.infer<typeof telemetryLogInputSchema>;
export type ActiveRepresentation = z.infer<typeof activeRepresentationSchema>;
export type InternalRole = z.infer<typeof internalRoleSchema>;
export type SessionExtension = z.infer<typeof sessionExtensionSchema>;
export type SessionView = z.infer<typeof sessionViewSchema>;
export type IdentityDirectoryStatus = z.infer<typeof identityDirectoryStatusSchema>;
export type DashboardSummary = z.infer<typeof dashboardSummarySchema>;
export type DashboardAnalyticsInput = z.infer<typeof dashboardAnalyticsInputSchema>;
export type DashboardInboxItem = z.infer<typeof dashboardInboxItemSchema>;
export type DashboardTodayHearing = z.infer<typeof dashboardTodayHearingSchema>;
export type DashboardStatusBreakdownItem = z.infer<typeof dashboardStatusBreakdownItemSchema>;
export type DashboardYearlyPoint = z.infer<typeof dashboardYearlyPointSchema>;
export type DashboardMonthlyCompliancePoint = z.infer<typeof dashboardMonthlyCompliancePointSchema>;
export type DashboardTopSubjectItem = z.infer<typeof dashboardTopSubjectItemSchema>;
export type SujetoPasivoCatalogItem = z.infer<typeof sujetoPasivoCatalogItemSchema>;
export type DashboardFilterCatalog = z.infer<typeof dashboardFilterCatalogSchema>;
export type DashboardAnalytics = z.infer<typeof dashboardAnalyticsSchema>;
export type CalendarEventsInput = z.infer<typeof calendarEventsInputSchema>;
export type CalendarEvent = z.infer<typeof calendarEventSchema>;
export type CalendarEvents = z.infer<typeof calendarEventsSchema>;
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
export type HelpdeskReadInput = z.infer<typeof helpdeskReadInputSchema>;
export type HelpdeskTicket = z.infer<typeof helpdeskTicketSchema>;
export type HelpdeskContact = z.infer<typeof helpdeskContactSchema>;
export type HelpdeskCatalogItem = z.infer<typeof helpdeskCatalogSchema>;
export type HelpdeskDepartment = z.infer<typeof helpdeskDepartmentSchema>;
export type HelpdeskReadResult = z.infer<typeof helpdeskReadResultSchema>;
export type MutationOperationReceipt = z.infer<typeof mutationOperationReceiptSchema>;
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
export type AdminReadInput = z.infer<typeof adminReadInputSchema>;
export type InspectorDatabase = z.infer<typeof inspectorDatabaseSchema>;
export type InspectorTable = z.infer<typeof inspectorTableSchema>;
export type AdminLogSeverityFilter = z.infer<typeof logSeverityFilterSchema>;
export type AdminDatabaseHealth = z.infer<typeof adminDatabaseHealthSchema>;
export type AdminInspectorResult = z.infer<typeof adminInspectorSchema>;
export type AdminLogEntry = z.infer<typeof adminLogEntrySchema>;
export type AdminLogsPage = z.infer<typeof adminLogsPageSchema>;
export type AdminUser = z.infer<typeof adminUserSchema>;
export type AdminUserCreateInput = z.infer<typeof adminUserCreateInputSchema>;
export type AdminUserUpdateInput = z.infer<typeof adminUserUpdateInputSchema>;
export type AdminUserDeleteInput = z.infer<typeof adminUserDeleteInputSchema>;
export type AdminUserMutationResult = z.infer<typeof adminUserMutationResultSchema>;
export type SujetoPasivoSearchInput = z.infer<typeof sujetoPasivoSearchInputSchema>;
export type SujetoPasivoSearchOption = z.infer<typeof sujetoPasivoSearchOptionSchema>;
export type SujetoPasivoSearchResult = z.infer<typeof sujetoPasivoSearchResultSchema>;
export type DatabaseBackupInput = z.infer<typeof databaseBackupInputSchema>;
export type AdminAudit = z.infer<typeof adminAuditSchema>;
export type AdminAuditCreateInput = z.infer<typeof adminAuditCreateInputSchema>;
export type AdminAuditUpdateInput = z.infer<typeof adminAuditUpdateInputSchema>;
export type AdminAuditDeleteInput = z.infer<typeof adminAuditDeleteInputSchema>;
export type AdminAuditMutationResult = z.infer<typeof adminAuditMutationResultSchema>;
export type AdminReadResult = z.infer<typeof adminReadResultSchema>;
export type SolicitudListInput = z.infer<typeof solicitudListInputSchema>;
export type SolicitudListItem = z.infer<typeof solicitudListItemSchema>;
export type SolicitudListSummary = z.infer<typeof solicitudListSummarySchema>;
export type SolicitudListPage = z.infer<typeof solicitudListPageSchema>;
export type SolicitudTabCountsInput = z.infer<typeof solicitudTabCountsInputSchema>;
export type SolicitudTabCounts = z.infer<typeof solicitudTabCountsSchema>;
export type PublicadaListInput = z.infer<typeof publicadaListInputSchema>;
export type PublicadaListItem = z.infer<typeof publicadaListItemSchema>;
export type PublicadaListPage = z.infer<typeof publicadaListPageSchema>;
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
