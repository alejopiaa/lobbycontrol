import { describe, expect, it } from "vitest";
import {
  cancelOperationInputSchema,
  externalPlatformLinkInputSchema,
  operationContracts,
  operationIdSchema,
  pdfGenerateInputSchema,
  publicErrorSchema,
  requestEnvelopeSchema,
  selectSaveTargetInputSchema,
  selectSaveTargetOutputSchema,
} from "../../packages/contracts/src/index.js";

const requestId = "7b755d32-0970-4a62-8da4-cb506159a251";
const grantId = "fg_0123456789abcdefghijklmn";

describe("contratos IPC de plataforma", () => {
  it("acepta un sobre versionado y estricto", () => {
    const schema = requestEnvelopeSchema(cancelOperationInputSchema);
    expect(
      schema.parse({
        schemaVersion: 1,
        requestId,
        payload: { requestId },
      }),
    ).toEqual({ schemaVersion: 1, requestId, payload: { requestId } });

    expect(() =>
      schema.parse({ schemaVersion: 1, requestId, payload: { requestId }, channel: "arbitrary" }),
    ).toThrow();
  });

  it("rechaza IDs inválidos y campos desconocidos en payload", () => {
    expect(() => cancelOperationInputSchema.parse({ requestId: "cancel-all" })).toThrow();
    expect(() => cancelOperationInputSchema.parse({ requestId, owner: "otro-renderer" })).toThrow();
  });

  it("rechaza detalles internos o sensibles en errores públicos", () => {
    expect(() =>
      publicErrorSchema.parse({
        code: "INTERNAL_ERROR",
        message: "No fue posible completar la operación.",
        retryable: false,
        correlationId: requestId,
        details: { stack: "Error at C:\\secreto\\main.js" },
      }),
    ).toThrow();
  });

  it("impide rutas nativas en nombres de destino", () => {
    expect(() =>
      selectSaveTargetInputSchema.parse({
        purpose: "excel-report",
        defaultName: "C:\\Users\\reporte.xlsx",
      }),
    ).toThrow();
  });

  it("mantiene coherencia entre cancelación y grant", () => {
    expect(selectSaveTargetOutputSchema.parse({ cancelled: true })).toEqual({ cancelled: true });
    expect(
      selectSaveTargetOutputSchema.parse({ cancelled: false, fileName: "reporte.xlsx", grantId }),
    ).toEqual({ cancelled: false, fileName: "reporte.xlsx", grantId });
    expect(() => selectSaveTargetOutputSchema.parse({ cancelled: false })).toThrow();
  });

  it("publica únicamente las operaciones declaradas del primer corte", () => {
    expect(operationIdSchema.options).toEqual(Object.keys(operationContracts));
    expect(operationIdSchema.safeParse("api-route").success).toBe(false);
    expect(operationIdSchema.safeParse("desktop.directory.select").success).toBe(true);
  });

  it("deshabilita el timeout solo en los diálogos interactivos de selección nativa", () => {
    expect(operationContracts["desktop.directory.select"].timeoutMs).toBeNull();
    expect(operationContracts["desktop.saveTarget.select"].timeoutMs).toBeNull();
    expect(operationContracts["desktop.openFile.select"].timeoutMs).toBeNull();

    expect(operationContracts["desktop.pdf.generate"].timeoutMs).toBeGreaterThan(0);
    expect(operationContracts["desktop.excel.generate"].timeoutMs).toBeGreaterThan(0);
    expect(operationContracts["solicitudes.list"].timeoutMs).toBeGreaterThan(0);
  });

  it("exige targetMode explícito y prohíbe fileName en generación PDF de archivo único", () => {
    const documentModel = {
      title: "Reporte de prueba",
      subtitle: null,
      reportCode: null,
      generatedAt: "2026-11-24",
      summary: [],
      sections: [
        {
          heading: "Registros",
          columns: ["Folio"],
          rows: [["F-101"]],
        },
      ],
      footerNote: null,
    };

    expect(
      pdfGenerateInputSchema.parse({
        targetMode: "single-file",
        grantId,
        documentModel,
      }),
    ).toMatchObject({ targetMode: "single-file", grantId });

    expect(() =>
      pdfGenerateInputSchema.parse({
        targetMode: "single-file",
        grantId,
        fileName: "archivo.pdf",
        documentModel,
      }),
    ).toThrow();

    expect(
      pdfGenerateInputSchema.parse({
        targetMode: "bulk-directory",
        grantId,
        fileName: "archivo.pdf",
        documentModel,
      }),
    ).toMatchObject({ targetMode: "bulk-directory", grantId, fileName: "archivo.pdf" });

    expect(() =>
      pdfGenerateInputSchema.parse({
        targetMode: "bulk-directory",
        grantId,
        documentModel,
      }),
    ).toThrow();

    expect(() =>
      pdfGenerateInputSchema.parse({
        grantId,
        documentModel,
      }),
    ).toThrow();
  });

  it("acepta únicamente identificadores numéricos válidos para enlaces externos a la plataforma", () => {
    expect(
      externalPlatformLinkInputSchema.parse({ kind: "solicitud", recordId: " 123456 " }),
    ).toEqual({ kind: "solicitud", recordId: "123456" });
    expect(
      externalPlatformLinkInputSchema.parse({ kind: "publicada", recordId: "987654" }),
    ).toEqual({ kind: "publicada", recordId: "987654" });

    expect(() =>
      externalPlatformLinkInputSchema.parse({
        kind: "solicitud",
        recordId: "https://evil.example/123",
      }),
    ).toThrow();
    expect(() =>
      externalPlatformLinkInputSchema.parse({ kind: "publicada", recordId: "abc" }),
    ).toThrow();
  });
});
