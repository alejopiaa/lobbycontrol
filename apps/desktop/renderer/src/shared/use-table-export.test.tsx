import { pdfGenerateInputSchema, type PdfGenerateInput } from "@lobbycontrol/contracts";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "../app/App";
import { useTableExport } from "./use-table-export";

const CORRELATION_ID = "7b755d32-0970-4a62-8da4-cb506159a251";
const OPERATION_ID = "11111111-1111-4111-8111-111111111112";
const GRANT_ID = "fg_0123456789abcdefghijklmn";
const ARTIFACT_ID = "ar_9876543210abcdefghijklmn";

function TableExportHarness() {
  const { exportModal, openPdfExport } = useTableExport();

  return (
    <>
      <button
        type="button"
        onClick={() =>
          openPdfExport({
            defaultFileName: "viajes_lobby.pdf",
            moduleTitle: "Registro de Viajes",
            itemLabel: "viajes",
            totalCount: 1,
            currentPageCount: 1,
            loadDocumentModel: async () => ({
              exportedCount: 1,
              model: {
                title: "Registro de Viajes — Ley del Lobby",
                subtitle: "Consolidado general",
                reportCode: null,
                generatedAt: "2026-11-24",
                summary: [{ label: "Registros exportados", value: "1" }],
                sections: [
                  {
                    heading: "Viajes registrados",
                    columns: ["Sujeto Pasivo", "Destino"],
                    rows: [["Persona Uno", "Valparaíso"]],
                  },
                ],
                footerNote: null,
              },
            }),
          })
        }
      >
        Exportar PDF
      </button>
      <button
        type="button"
        onClick={() =>
          openPdfExport({
            defaultFileName: "donativos_largos.pdf",
            moduleTitle: "Registro de Donativos",
            itemLabel: "donativos",
            totalCount: 1,
            currentPageCount: 1,
            loadDocumentModel: async () => ({
              exportedCount: 1,
              model: {
                title: "Registro de Donativos — Ley del Lobby",
                subtitle: "Consolidado general",
                reportCode: null,
                generatedAt: "2026-11-24",
                summary: [{ label: "Registros exportados", value: "1" }],
                sections: [
                  {
                    heading: "Donativos registrados",
                    columns: ["Fecha", "Descripción"],
                    rows: [["24-11-2026", "X".repeat(2500)]],
                  },
                ],
                footerNote: null,
              },
            }),
          })
        }
      >
        Exportar PDF Largo
      </button>
      {exportModal}
    </>
  );
}

describe("useTableExport", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("envía targetMode single-file sin fileName al generar PDF desde selectSaveTarget", async () => {
    const user = userEvent.setup();
    const capturedPdfInputs: PdfGenerateInput[] = [];

    const selectSaveTarget = vi.fn().mockResolvedValue({
      ok: true,
      correlationId: CORRELATION_ID,
      data: {
        cancelled: false,
        fileName: "viajes_elegido.pdf",
        grantId: GRANT_ID,
      },
    });
    const generatePdf = vi.fn(async (input: PdfGenerateInput) => {
      capturedPdfInputs.push(input);
      return {
        ok: true,
        correlationId: CORRELATION_ID,
        data: {
          operationId: OPERATION_ID,
          committed: true,
          artifactId: ARTIFACT_ID,
        },
      };
    });
    const releaseFileGrant = vi.fn().mockResolvedValue({
      ok: true,
      correlationId: CORRELATION_ID,
      data: { released: true },
    });
    const revealArtifact = vi.fn().mockResolvedValue({
      ok: true,
      correlationId: CORRELATION_ID,
      data: { operationId: OPERATION_ID, committed: true },
    });

    vi.stubGlobal("lobbyControl", {
      desktop: {
        selectSaveTarget,
        generatePdf,
        releaseFileGrant,
        revealArtifact,
      },
    } as unknown as Window["lobbyControl"]);

    render(
      <AppProviders>
        <TableExportHarness />
      </AppProviders>,
    );

    await user.click(screen.getByRole("button", { name: "Exportar PDF" }));
    expect(
      await screen.findByRole("dialog", { name: /Confirmar exportación a PDF/i }),
    ).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Confirmar exportación" }));

    await waitFor(() => expect(generatePdf).toHaveBeenCalledTimes(1));
    expect(selectSaveTarget).toHaveBeenCalledWith({
      purpose: "pdf-report",
      defaultName: "viajes_lobby.pdf",
    });
    const capturedPdfInput = capturedPdfInputs[0];
    expect(capturedPdfInput).toBeDefined();
    expect(capturedPdfInput?.targetMode).toBe("single-file");
    expect(capturedPdfInput?.grantId).toBe(GRANT_ID);
    expect("fileName" in (capturedPdfInput as object)).toBe(false);
    expect(() => pdfGenerateInputSchema.parse(capturedPdfInput)).not.toThrow();

    await waitFor(() => expect(releaseFileGrant).toHaveBeenCalledWith(GRANT_ID));
    expect(await screen.findByRole("status")).toHaveTextContent("viajes_elegido.pdf");
  });

  it("recorta celdas mayores a 2000 caracteres antes de validar el esquema PDF", async () => {
    const user = userEvent.setup();
    const capturedPdfInputs: PdfGenerateInput[] = [];

    vi.stubGlobal("lobbyControl", {
      desktop: {
        selectSaveTarget: vi.fn().mockResolvedValue({
          ok: true,
          correlationId: CORRELATION_ID,
          data: {
            cancelled: false,
            fileName: "donativos_largos.pdf",
            grantId: GRANT_ID,
          },
        }),
        generatePdf: vi.fn(async (input: PdfGenerateInput) => {
          capturedPdfInputs.push(input);
          return {
            ok: true,
            correlationId: CORRELATION_ID,
            data: {
              operationId: OPERATION_ID,
              committed: true,
              artifactId: ARTIFACT_ID,
            },
          };
        }),
        releaseFileGrant: vi.fn().mockResolvedValue({
          ok: true,
          correlationId: CORRELATION_ID,
          data: { released: true },
        }),
        revealArtifact: vi.fn(),
      },
    } as unknown as Window["lobbyControl"]);

    render(
      <AppProviders>
        <TableExportHarness />
      </AppProviders>,
    );

    await user.click(screen.getByRole("button", { name: "Exportar PDF Largo" }));
    await user.click(await screen.findByRole("button", { name: "Confirmar exportación" }));

    await waitFor(() => expect(capturedPdfInputs).toHaveLength(1));
    const cellText = capturedPdfInputs[0]?.documentModel.sections[0]?.rows[0]?.[1] ?? "";
    expect(cellText.length).toBe(2000);
    expect(cellText.endsWith("...")).toBe(true);
    expect(() => pdfGenerateInputSchema.parse(capturedPdfInputs[0])).not.toThrow();
  });
});
