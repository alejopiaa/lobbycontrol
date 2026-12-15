import { z } from "zod";
import { artifactIdSchema, fileGrantIdSchema, requestIdSchema } from "./primitives.js";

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

export const externalPlatformRecordKindSchema = z.enum(["solicitud", "publicada"]);

export const externalPlatformLinkInputSchema = z
  .object({
    kind: externalPlatformRecordKindSchema,
    recordId: z
      .string()
      .trim()
      .regex(/^\d{1,20}$/, "El identificador de la plataforma debe ser numérico."),
  })
  .strict();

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
export type ExternalPlatformRecordKind = z.infer<typeof externalPlatformRecordKindSchema>;
export type ExternalPlatformLinkInput = z.infer<typeof externalPlatformLinkInputSchema>;
