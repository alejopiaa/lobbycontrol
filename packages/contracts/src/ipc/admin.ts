import { z } from "zod";
import { internalRoleSchema } from "./auth-sync.js";
import { helpdeskEntityDeleteInputSchema } from "./helpdesk.js";
import { entityEtagSchema, fileGrantIdSchema, requestIdSchema } from "./primitives.js";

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
  local: ["alertas_gestionadas", "configuracion_local", "local_database_sync"],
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
    assistedRuts: z.string().max(4_096).nullable(),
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
export type DatabaseBackupInput = z.infer<typeof databaseBackupInputSchema>;
export type AdminAudit = z.infer<typeof adminAuditSchema>;
export type AdminAuditCreateInput = z.infer<typeof adminAuditCreateInputSchema>;
export type AdminAuditUpdateInput = z.infer<typeof adminAuditUpdateInputSchema>;
export type AdminAuditDeleteInput = z.infer<typeof adminAuditDeleteInputSchema>;
export type AdminAuditMutationResult = z.infer<typeof adminAuditMutationResultSchema>;
export type AdminReadResult = z.infer<typeof adminReadResultSchema>;
