import {
  PublicadasApplicationService,
  SolicitudesApplicationService,
} from "@lobbycontrol/application";
import type {
  PdfGenerateInput,
  PublicadaListInput,
  PublicadaListItem,
  SolicitudListInput,
  SolicitudListItem,
} from "@lobbycontrol/contracts";
import axe from "axe-core";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AppProviders } from "../app/App";
import { SessionGate } from "../session/SessionGate";
import { SessionProvider } from "../session/SessionContext";
import { ok, testSessionService } from "../test/session-fixture";
import { SolicitudesPage, SolicitudesTabContent } from "./SolicitudesPage";
import { SolicitudesShellPage } from "./SolicitudesShellPage";

const item: SolicitudListItem = {
  id: "1",
  lobbyId: "101",
  folio: "F-101",
  entryDate: "2026-11-01",
  responseDate: null,
  scheduledDate: null,
  sujetoPasivo: "Persona Uno",
  position: "Director",
  sujetoActivo: "Gestora Álvarez",
  sujetoActivoRut: "1-9",
  represented: "Empresa Uno",
  gender: "F",
  materia: "Agua",
  detalleMateria: "Gestión hídrica",
  status: "Ingresada",
  cleanPosition: "Director",
  procurementCode: null,
  responseDeadline: "2026-11-08",
  businessDaysToRespond: null,
  complianceStatus: "EN_PLAZO",
  publicationDeadline: null,
  delegatedBy: null,
  current: true,
};

const publicadasSample: PublicadaListItem = {
  id: "10",
  lobbyId: "201",
  folio: "P-201",
  status: "Publicada",
  format: "Presencial",
  materia: "Agua",
  detalleMateria: "Gestión hídrica",
  place: "Edificio Municipal",
  municipality: "Maipú",
  sujetoPasivo: "Persona Uno",
  position: "Director",
  sujetoActivo: "Gestora Álvarez",
  sujetoActivoRut: "1-9",
  gender: "F",
  type: "Audiencia",
  represented: "Empresa Uno",
  startDate: "2026-11-08 09:00",
  endDate: "2026-11-08 10:00",
  duration: "60",
  publishedAt: "2026-11-09",
  compliance: "Dentro de plazo",
  solicitudLobbyId: "101",
  current: true,
};

function renderPage(service: SolicitudesApplicationService) {
  return render(
    <MemoryRouter>
      <AppProviders>
        <SessionProvider service={testSessionService()}>
          <SessionGate>
            <SolicitudesPage service={service} />
          </SessionGate>
        </SessionProvider>
      </AppProviders>
    </MemoryRouter>,
  );
}

describe("solicitudes de solo lectura", () => {
  it("carga, filtra y pagina mediante el caso de uso", async () => {
    const user = userEvent.setup();
    const observed: SolicitudListInput[] = [];
    renderPage(
      new SolicitudesApplicationService({
        list: async (input) => {
          observed.push(input);
          return ok({ items: [item], total: 20, page: input.page, limit: input.limit });
        },
      }),
    );

    expect(await screen.findByText("F-101")).toBeVisible();
    const clearBtn = screen.getByRole("button", { name: "Limpiar filtros" });
    const excelBtn = screen.getByRole("button", { name: "Exportar Excel" });
    const pdfBtn = screen.getByRole("button", { name: "Exportar PDF" });
    expect(clearBtn).toBeDisabled();
    expect(clearBtn.parentElement).toBe(excelBtn.parentElement);
    expect(excelBtn.parentElement).toBe(pdfBtn.parentElement);

    await user.type(screen.getByPlaceholderText("Folio, Sujeto Activo, RUT o Materia..."), "F-101");
    expect(clearBtn).toBeEnabled();
    await waitFor(() => expect(observed.at(-1)?.search).toBe("F-101"));
    await user.click(screen.getByRole("button", { name: "Página siguiente" }));
    await waitFor(() => expect(observed.at(-1)?.page).toBe(2));
  });

  it("navega entre Solicitudes, Por Publicar y Publicadas y activa filtro relacionado", async () => {
    const user = userEvent.setup();
    const reqObserved: SolicitudListInput[] = [];
    const pubObserved: PublicadaListInput[] = [];
    render(
      <MemoryRouter>
        <AppProviders>
          <SessionProvider service={testSessionService()}>
            <SessionGate>
              <SolicitudesShellPage
                solicitudesService={
                  new SolicitudesApplicationService({
                    list: async (input) => {
                      reqObserved.push(input);
                      return ok({ items: [item], total: 1, page: input.page, limit: input.limit });
                    },
                  })
                }
                publicadasService={
                  new PublicadasApplicationService({
                    list: async (input) => {
                      pubObserved.push(input);
                      return ok({
                        items: [publicadasSample],
                        total: 1,
                        page: input.page,
                        limit: input.limit,
                      });
                    },
                  })
                }
              />
            </SessionGate>
          </SessionProvider>
        </AppProviders>
      </MemoryRouter>,
    );

    const relatedBtn = await screen.findByRole("button", {
      name: "Ver solicitudes relacionadas con Gestora Álvarez",
    });
    await user.type(screen.getByPlaceholderText("Folio, Sujeto Activo, RUT o Materia..."), "Agua");
    await waitFor(() => expect(reqObserved.at(-1)?.search).toBe("Agua"));
    await user.click(relatedBtn);
    expect(await screen.findByText(/Filtrando solicitudes relacionadas con:/i)).toBeVisible();
    await waitFor(() => expect(reqObserved.at(-1)?.sujetoActivo).toBe("Gestora Álvarez"));

    await user.click(screen.getByRole("tab", { name: /Por Publicar/i }));
    await waitFor(() => {
      const activeTabQuery = reqObserved.filter((entry) => entry.limit > 1).at(-1);
      expect(activeTabQuery?.pendingPublication).toBe(true);
      expect(activeTabQuery?.search).toBe("Agua");
    });

    await user.click(screen.getByRole("tab", { name: /Publicadas/i }));
    expect(await screen.findByText("P-201")).toBeVisible();
    expect(pubObserved.at(-1)?.sujetoActivo).toBe("Gestora Álvarez");
    expect(pubObserved.at(-1)?.search).toBe("Agua");

    await user.click(screen.getByRole("button", { name: "Limpiar filtro" }));
    await waitFor(() => expect(pubObserved.at(-1)?.sujetoActivo).toBe(""));
    expect(pubObserved.at(-1)?.search).toBe("Agua");

    await user.click(screen.getByRole("button", { name: "Limpiar filtros" }));
    await waitFor(() => expect(pubObserved.at(-1)?.search).toBeUndefined());
  });

  it("abre el detalle con foco administrado y lo cierra con Escape", async () => {
    const user = userEvent.setup();
    renderPage(
      new SolicitudesApplicationService({
        list: async (input) =>
          ok({ items: [item], total: 1, page: input.page, limit: input.limit }),
      }),
    );

    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    await user.click(await screen.findByRole("button", { name: "Copiar folio F-101" }));
    expect(writeText).toHaveBeenCalledWith("F-101");
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();

    const trigger = await screen.findByRole("button", { name: "Ver detalle de F-101" });
    await user.click(trigger);
    expect(screen.getByRole("complementary", { name: "Detalle de solicitud F-101" })).toBeVisible();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("permite reintentar cuando la consulta falla", async () => {
    const user = userEvent.setup();
    let attempts = 0;
    renderPage(
      new SolicitudesApplicationService({
        list: async (input) => {
          attempts += 1;
          return attempts === 1
            ? {
                ok: false,
                error: {
                  code: "REQUESTS_UNAVAILABLE",
                  message: "No fue posible cargar las solicitudes.",
                  retryable: true,
                  correlationId: "11111111-1111-4111-8111-111111111111",
                },
              }
            : ok({ items: [item], total: 1, page: input.page, limit: input.limit });
        },
      }),
    );

    expect(await screen.findByText("Solicitudes no disponibles")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("F-101")).toBeVisible();
    expect(attempts).toBe(2);
  });

  it("no presenta violaciones automáticas de accesibilidad", async () => {
    const { container } = renderPage(
      new SolicitudesApplicationService({
        list: async (input) =>
          ok({ items: [item], total: 1, page: input.page, limit: input.limit }),
      }),
    );
    expect(await screen.findByText("F-101")).toBeVisible();
    const results = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations).toEqual([]);
  });

  it("exporta solicitudes a Excel y PDF mediante grants temporales y revela el artefacto generado", async () => {
    const user = userEvent.setup();
    const revealed: string[] = [];
    let excelCalls = 0;
    let pdfCalls = 0;
    const capturedPdfInputs: PdfGenerateInput[] = [];
    renderPage(
      new SolicitudesApplicationService({
        list: async (input) =>
          ok({ items: [item], total: 1, page: input.page, limit: input.limit }),
        selectSaveTarget: async (input) =>
          ok({
            cancelled: false,
            fileName:
              input.purpose === "excel-report"
                ? "solicitudes_lobby.xlsx"
                : "reporte_solicitudes.pdf",
            grantId: "fg_0123456789abcdefghijklmn",
          }),
        generateExcel: async () => {
          excelCalls += 1;
          return ok({
            operationId: "11111111-1111-4111-8111-111111111111",
            committed: true,
            artifactId: "ar_0123456789abcdefghijklmn",
          });
        },
        generatePdf: async (input) => {
          pdfCalls += 1;
          capturedPdfInputs.push(input);
          return ok({
            operationId: "11111111-1111-4111-8111-111111111112",
            committed: true,
            artifactId: "ar_9876543210abcdefghijklmn",
          });
        },
        revealArtifact: async (artifactId) => {
          revealed.push(artifactId);
          return ok({
            operationId: "11111111-1111-4111-8111-111111111113",
            committed: true,
          });
        },
      }),
    );

    expect(await screen.findByText("F-101")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Exportar Excel" }));
    const excelDialog = await screen.findByRole("dialog", {
      name: /Confirmar exportación a Excel/i,
    });
    expect(excelDialog).toBeVisible();
    expect(excelDialog).toHaveTextContent("1 solicitud (1 en página)");
    expect(within(excelDialog).getByRole("radio", { name: /Página actual/i })).toBeEnabled();
    expect(
      within(excelDialog).getByRole("radio", { name: /Todo el listado filtrado/i }),
    ).toBeChecked();
    expect(
      within(excelDialog).getByRole("radio", { name: /Cantidad personalizada/i }),
    ).toBeDisabled();
    for (const preset of ["50", "100", "250", "500"]) {
      expect(within(excelDialog).getByRole("button", { name: preset })).toBeDisabled();
    }
    await user.click(screen.getByRole("button", { name: "Confirmar exportación" }));
    const excelStatus = await screen.findByRole("status");
    expect(excelStatus).toHaveTextContent("Planilla Excel generada (solicitudes_lobby.xlsx).");
    expect(excelStatus).toHaveTextContent("Se exportó 1 solicitud.");
    expect(excelCalls).toBe(1);

    await user.click(screen.getByRole("button", { name: "Mostrar en carpeta" }));
    expect(revealed).toEqual(["ar_0123456789abcdefghijklmn"]);
    await user.click(screen.getAllByRole("button", { name: "Cerrar" })[0]!);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Exportar PDF" }));
    expect(
      await screen.findByRole("dialog", { name: /Confirmar exportación a PDF/i }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Confirmar exportación" }));
    const pdfStatus = await screen.findByRole("status");
    expect(pdfStatus).toHaveTextContent("Reporte PDF generado (reporte_solicitudes.pdf).");
    expect(pdfStatus).toHaveTextContent("Se exportó 1 solicitud.");
    expect(pdfCalls).toBe(1);
    const capturedPdfInput = capturedPdfInputs[0];
    expect(capturedPdfInput?.targetMode).toBe("single-file");
    const model = capturedPdfInput!.documentModel;
    expect(model.footerNote).toBeNull();
    expect(model.sections[0]?.columns).toEqual([
      "Folio",
      "Fechas",
      "Sujeto Pasivo",
      "Sujeto Activo",
      "Estado",
    ]);
    const exportedRow = model.sections[0]?.rows[0];
    expect(exportedRow?.[0]).toBe("F-101");
    expect(exportedRow?.[1]).toContain("Ing.: 01-11-2026");
    expect(exportedRow?.[1]).toContain("Resp.: —");
    expect(exportedRow?.[1]).toContain("Ag.: —");
    expect(exportedRow?.[2]).toContain("Persona Uno");
    expect(exportedRow?.[2]).toContain("Director");
    expect(exportedRow?.[3]).toContain("Gestora Álvarez");
    expect(exportedRow?.[3]).toContain("Empresa Uno");
    expect(exportedRow?.[4]).toMatch(/^Ingresada\n(DDP|FDP|RDP|RFP)/);
    await user.click(screen.getAllByRole("button", { name: "Cerrar" })[0]!);
  });

  it("permite seleccionar cantidad personalizada en el modal al exportar más de una página", async () => {
    const user = userEvent.setup();
    let exportedRowCount = 0;
    renderPage(
      new SolicitudesApplicationService({
        list: async (input) =>
          ok({
            items: Array.from(
              { length: Math.min(input.limit, 60 - (input.page - 1) * input.limit) },
              (_, idx) => ({
                ...item,
                id: `${input.page}-${idx}`,
                folio: `F-${input.page}-${idx + 1}`,
              }),
            ),
            total: 60,
            page: input.page,
            limit: input.limit,
          }),
        selectSaveTarget: async () =>
          ok({
            cancelled: false,
            fileName: "lote_solicitudes.xlsx",
            grantId: "fg_0123456789abcdefghijklmn",
          }),
        generateExcel: async (input) => {
          exportedRowCount = input.rows.length;
          return ok({
            operationId: "11111111-1111-4111-8111-111111111114",
            committed: true,
            artifactId: "ar_0123456789abcdefghijklmn",
          });
        },
        revealArtifact: async () =>
          ok({
            operationId: "11111111-1111-4111-8111-111111111115",
            committed: true,
          }),
      }),
    );

    expect(await screen.findByText("F-1-1")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Exportar Excel" }));
    const dialog = await screen.findByRole("dialog", { name: /Confirmar exportación a Excel/i });
    const customRadio = within(dialog).getByRole("radio", { name: /Cantidad personalizada/i });
    const qtyInput = within(dialog).getByLabelText("Cantidad de registros a exportar");
    expect(qtyInput).toHaveValue(60);
    expect(within(dialog).getByRole("button", { name: "50" })).toBeEnabled();
    for (const preset of ["100", "250", "500"]) {
      expect(within(dialog).getByRole("button", { name: preset })).toBeDisabled();
    }
    await user.click(customRadio);
    await user.clear(qtyInput);
    await user.type(qtyInput, "25");
    await user.click(within(dialog).getByRole("button", { name: "Confirmar exportación" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Se exportaron 25 solicitudes.");
    expect(exportedRowCount).toBe(25);
  });

  it("estandariza el modal PDF cuando el listado supera el máximo de 500 registros", async () => {
    const user = userEvent.setup();
    renderPage(
      new SolicitudesApplicationService({
        list: async (input) =>
          ok({
            items: Array.from({ length: Math.min(input.limit, 10) }, (_, idx) => ({
              ...item,
              id: `${input.page}-${idx}`,
              folio: `F-${input.page}-${idx + 1}`,
            })),
            total: 13774,
            page: input.page,
            limit: input.limit,
          }),
      }),
    );

    expect(await screen.findByText("F-1-1")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Exportar PDF" }));
    const dialog = await screen.findByRole("dialog", { name: /Confirmar exportación a PDF/i });
    expect(dialog).toHaveTextContent("13.774 solicitudes (10 en página)");
    expect(within(dialog).getByRole("radio", { name: /Página actual/i })).toBeEnabled();
    expect(within(dialog).getByRole("radio", { name: /Todo el listado filtrado/i })).toBeDisabled();
    expect(dialog).toHaveTextContent(/supera el máximo de 500 en PDF/i);
    expect(within(dialog).getByRole("radio", { name: /Cantidad personalizada/i })).toBeChecked();
    expect(within(dialog).getByLabelText("Cantidad de registros a exportar")).toHaveValue(100);
    for (const preset of ["50", "100", "250", "500"]) {
      expect(within(dialog).getByRole("button", { name: preset })).toBeEnabled();
    }
    expect(dialog).toHaveTextContent(
      /Se exportarán 100 de 13\.774 solicitudes · Máximo en PDF: 500\./,
    );
  });

  it("muestra fecha límite en Ingreso, fecha de agenda bajo Estado Aceptada, códigos DDP/RDP y hover completo", async () => {
    const user = userEvent.setup();
    const acceptedRow: SolicitudListItem = {
      ...item,
      id: "2",
      folio: "F-102",
      entryDate: "2026-11-05",
      responseDeadline: "2026-11-19",
      responseDate: "2026-11-17",
      scheduledDate: "2026-11-25",
      status: "Aceptada",
      complianceStatus: "EN_PLAZO",
      cleanPosition: "Directora de Administración y Finanzas Subrogante",
      detalleMateria: "Audiencia sobre renovación integral de convenios municipales 2027",
    };
    renderPage(
      new SolicitudesApplicationService({
        list: async (input) =>
          ok({ items: [item, acceptedRow], total: 2, page: input.page, limit: input.limit }),
      }),
    );

    expect(await screen.findByText("F-102")).toBeVisible();
    expect(screen.getByText("DDL 08-11-2026")).toBeVisible();
    expect(screen.getByText("Resp. 17-11-2026")).toBeVisible();
    expect(screen.queryByText("DDL 19-11-2026")).toBeNull();
    expect(screen.getByText("RDP")).toBeVisible();
    expect(screen.getByText("17-11-26 (+2d)")).toBeVisible();
    expect(screen.getByText("FDP")).toBeVisible();
    expect(screen.getByText("Directora de Administración y Finanzas Subrogante")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Ver detalle de F-102" }));
    const inspector = await screen.findByRole("complementary", {
      name: "Detalle de solicitud F-102",
    });
    expect(inspector).toBeVisible();
    expect(
      await screen.findByText("Audiencia sobre renovación integral de convenios municipales 2027"),
    ).toBeVisible();
    expect(screen.getByText("Agenda: 25-11-2026")).toBeVisible();
  });

  it("renderiza la pestaña Tablero con 4 columnas operativas, abre detalle accesible y cumple axe", async () => {
    const user = userEvent.setup();
    const observedInputs: SolicitudListInput[] = [];
    const col2Row: SolicitudListItem = {
      ...item,
      id: "20",
      folio: "F-AG-1",
      status: "Aceptada",
      scheduledDate: "2099-05-10 10:00",
      complianceStatus: "EN_PLAZO",
    };
    const col3Row: SolicitudListItem = {
      ...item,
      id: "25",
      folio: "F-SUSP-1",
      status: "Suspendida",
      scheduledDate: null,
      complianceStatus: "EN_PLAZO",
    };
    const col4Row: SolicitudListItem = {
      ...item,
      id: "30",
      folio: "F-PUB-1",
      status: "Aceptada",
      scheduledDate: "2020-01-10 10:00",
      publicationDeadline: "2020-01-31",
      complianceStatus: "EN_PLAZO",
    };

    const { container } = render(
      <MemoryRouter>
        <AppProviders>
          <SessionProvider service={testSessionService()}>
            <SessionGate>
              <SolicitudesShellPage
                solicitudesService={
                  new SolicitudesApplicationService({
                    list: async (input) => {
                      observedInputs.push(input);
                      if (input.boardStage === "scheduled_future") {
                        return ok({ items: [col2Row], total: 1, page: 1, limit: input.limit });
                      }
                      if (input.status === "Suspendida") {
                        return ok({ items: [col3Row], total: 1, page: 1, limit: input.limit });
                      }
                      if (input.boardStage === "pending_publication_past") {
                        return ok({ items: [col4Row], total: 1, page: 1, limit: input.limit });
                      }
                      return ok({ items: [item], total: 1, page: 1, limit: input.limit });
                    },
                  })
                }
                publicadasService={
                  new PublicadasApplicationService({
                    list: async (input) =>
                      ok({
                        items: [publicadasSample],
                        total: 1,
                        page: 1,
                        limit: input.limit,
                      }),
                  })
                }
              />
            </SessionGate>
          </SessionProvider>
        </AppProviders>
      </MemoryRouter>,
    );

    await user.click(await screen.findByRole("tab", { name: /^Tablero/i }));
    expect(await screen.findByRole("region", { name: "1. Por Responder" })).toBeVisible();
    const pendingRegion = screen.getByRole("region", { name: "1. Por Responder" });
    expect(within(pendingRegion).getByText(/^DDL 08-11-26/)).toBeVisible();
    expect(screen.getByRole("region", { name: "2. En Agenda" })).toBeVisible();
    expect(screen.getByRole("region", { name: "3. Suspendidas" })).toBeVisible();
    expect(screen.getByRole("region", { name: "4. Por Publicar" })).toBeVisible();

    expect(await screen.findByText("F-AG-1")).toBeVisible();
    expect(screen.getByText("F-SUSP-1")).toBeVisible();
    expect(screen.getByText("F-PUB-1")).toBeVisible();
    expect(observedInputs.some((entry) => entry.boardStage === "scheduled_future")).toBe(true);
    expect(observedInputs.some((entry) => entry.boardStage === "pending_publication_past")).toBe(
      true,
    );

    const cardBtn = screen.getByText("F-AG-1").closest("button");
    expect(cardBtn).not.toBeNull();
    if (cardBtn) await user.click(cardBtn);
    expect(
      await screen.findByRole("complementary", { name: /Detalle de solicitud F-AG-1/i }),
    ).toBeVisible();
    const boardGrid = pendingRegion.closest(".lc-board-grid");
    expect(boardGrid).toHaveAttribute("data-active-lane", "agenda");
    expect(screen.getByRole("region", { name: "3. Suspendidas" })).toBeVisible();
    expect(screen.getByRole("region", { name: "4. Por Publicar" })).toBeVisible();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("complementary")).not.toBeInTheDocument());
    expect(boardGrid).toHaveAttribute("data-active-lane", "none");

    const results = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations).toEqual([]);
  });

  it("muestra desde el inicio los conteos de las cuatro subpestañas sin abrirlas una por una", async () => {
    render(
      <MemoryRouter>
        <AppProviders>
          <SessionProvider service={testSessionService()}>
            <SessionGate>
              <SolicitudesShellPage
                solicitudesService={
                  new SolicitudesApplicationService({
                    list: async (input) => {
                      if (input.pendingPublication) {
                        return ok({
                          items: [item],
                          total: 12,
                          page: input.page,
                          limit: input.limit,
                        });
                      }
                      if (input.boardStage === "scheduled_future") {
                        return ok({
                          items: [item],
                          total: 3,
                          page: input.page,
                          limit: input.limit,
                        });
                      }
                      if (input.boardStage === "pending_publication_past") {
                        return ok({
                          items: [item],
                          total: 7,
                          page: input.page,
                          limit: input.limit,
                        });
                      }
                      if (input.status === "Ingresada") {
                        return ok({
                          items: [item],
                          total: 4,
                          page: input.page,
                          limit: input.limit,
                        });
                      }
                      if (input.status === "Suspendida") {
                        return ok({
                          items: [item],
                          total: 2,
                          page: input.page,
                          limit: input.limit,
                        });
                      }
                      return ok({ items: [item], total: 45, page: input.page, limit: input.limit });
                    },
                  })
                }
                publicadasService={
                  new PublicadasApplicationService({
                    list: async (input) =>
                      ok({
                        items: [publicadasSample],
                        total: 18,
                        page: input.page,
                        limit: input.limit,
                      }),
                  })
                }
              />
            </SessionGate>
          </SessionProvider>
        </AppProviders>
      </MemoryRouter>,
    );

    expect(await screen.findByRole("tab", { name: /Solicitudes.*\(45\)/i })).toBeVisible();
    expect(await screen.findByRole("tab", { name: /Por Publicar.*\(12\)/i })).toBeVisible();
    expect(await screen.findByRole("tab", { name: /Publicadas.*\(18\)/i })).toBeVisible();
    expect(await screen.findByRole("tab", { name: /Tablero.*\(16\)/i })).toBeVisible();
  });

  it("impide seleccionar fechas invertidas (Hasta < Desde y Desde > Hasta) con alerta inline sin romper la carga", async () => {
    const user = userEvent.setup();
    const observed: SolicitudListInput[] = [];
    renderPage(
      new SolicitudesApplicationService({
        list: async (input) => {
          observed.push(input);
          return ok({ items: [item], total: 1, page: input.page, limit: input.limit });
        },
      }),
    );

    expect(await screen.findByText("F-101")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "+ Fecha Desde" }));
    fireEvent.change(await screen.findByLabelText("Fecha Desde"), {
      target: { value: "2026-11-01" },
    });
    await waitFor(() => expect(observed.at(-1)?.dateFrom).toBe("2026-11-01"));
    await user.keyboard("{Escape}");

    await user.click(screen.getByRole("button", { name: "+ Fecha Hasta" }));
    const hastaInput = await screen.findByLabelText("Fecha Hasta");
    expect(hastaInput).toHaveAttribute("min", "2026-11-01");
    fireEvent.change(hastaInput, { target: { value: "2026-10-01" } });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "La fecha debe ser igual o posterior al 01-11-2026.",
    );
    expect(observed.some((q) => q.dateTo === "2026-10-01")).toBe(false);
    expect(screen.queryByText("Solicitudes no disponibles")).toBeNull();

    // Limpiar Fecha Desde y probar restricción inversa (Desde > Hasta)
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Quitar filtro Fecha Desde" }));
    await waitFor(() => expect(observed.at(-1)?.dateFrom).toBe(""));

    await user.click(screen.getByRole("button", { name: "+ Fecha Hasta" }));
    fireEvent.change(await screen.findByLabelText("Fecha Hasta"), {
      target: { value: "2026-10-01" },
    });
    await waitFor(() => expect(observed.at(-1)?.dateTo).toBe("2026-10-01"));
    await user.keyboard("{Escape}");

    await user.click(screen.getByRole("button", { name: "+ Fecha Desde" }));
    const desdeInput = await screen.findByLabelText("Fecha Desde");
    expect(desdeInput).toHaveAttribute("max", "2026-10-01");
    fireEvent.change(desdeInput, { target: { value: "2026-11-01" } });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "La fecha debe ser igual o anterior al 01-10-2026.",
    );
    expect(observed.some((q) => q.dateFrom === "2026-11-01" && q.dateTo === "2026-10-01")).toBe(
      false,
    );
    expect(screen.queryByText("Solicitudes no disponibles")).toBeNull();
  });

  it("en modo por-publicar exporta estado Pendiente de publicación en el PDF", async () => {
    const user = userEvent.setup();
    const capturedPdfInputs: PdfGenerateInput[] = [];
    const pendingItem: SolicitudListItem = {
      ...item,
      status: "Aceptada",
      responseDate: "2026-11-03",
      scheduledDate: "2026-11-10 10:00",
      publicationDeadline: "2026-11-20",
    };

    const service = new SolicitudesApplicationService({
      list: async (input) =>
        ok({ items: [pendingItem], total: 1, page: input.page, limit: input.limit }),
      selectSaveTarget: async () =>
        ok({
          cancelled: false,
          fileName: "reporte_por_publicar.pdf",
          grantId: "fg_0123456789abcdefghijklmn",
        }),
      generatePdf: async (input) => {
        capturedPdfInputs.push(input);
        return ok({
          operationId: "11111111-1111-4111-8111-111111111112",
          committed: true,
          artifactId: "ar_9876543210abcdefghijklmn",
        });
      },
    });

    render(
      <MemoryRouter>
        <AppProviders>
          <SessionProvider service={testSessionService()}>
            <SessionGate>
              <SolicitudesTabContent mode="por-publicar" service={service} />
            </SessionGate>
          </SessionProvider>
        </AppProviders>
      </MemoryRouter>,
    );

    expect(await screen.findByText("F-101")).toBeVisible();
    expect(screen.getByRole("columnheader", { name: "Agendada / Resp." })).toBeVisible();
    expect(screen.getByText("10-11-2026 10:00")).toBeVisible();
    expect(screen.getByText("Resp. 03-11-2026")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Exportar PDF" }));
    await user.click(await screen.findByRole("button", { name: "Confirmar exportación" }));

    await waitFor(() => expect(capturedPdfInputs).toHaveLength(1));
    const statusCell = capturedPdfInputs[0]?.documentModel.sections[0]?.rows[0]?.[4] ?? "";
    expect(statusCell).toMatch(/^Pendiente de publicación\n(DDP|FDP)/);
  });

  it("usa tabCounts consolidado en SolicitudesShellPage cuando el gateway lo provee", async () => {
    const listCalls: Array<{ status: string; pendingPublication?: boolean; boardStage?: string }> =
      [];
    let tabCountsCalls = 0;

    const solicitudesService = new SolicitudesApplicationService({
      list: async (input) => {
        listCalls.push({
          status: input.status,
          ...(input.pendingPublication !== undefined
            ? { pendingPublication: input.pendingPublication }
            : {}),
          ...(input.boardStage !== undefined ? { boardStage: input.boardStage } : {}),
        });
        return ok({ items: [item], total: 42, page: 1, limit: input.limit });
      },
      tabCounts: async () => {
        tabCountsCalls += 1;
        return ok({ solicitudes: 42, pendingPublication: 7, board: 13 });
      },
    });
    const publicadasService = new PublicadasApplicationService({
      list: async (input) =>
        ok({
          items: [publicadasSample],
          total: 19,
          page: 1,
          limit: input.limit,
        }),
    });

    render(
      <MemoryRouter>
        <AppProviders>
          <SessionProvider service={testSessionService()}>
            <SessionGate>
              <SolicitudesShellPage
                solicitudesService={solicitudesService}
                publicadasService={publicadasService}
              />
            </SessionGate>
          </SessionProvider>
        </AppProviders>
      </MemoryRouter>,
    );

    expect(await screen.findByText("F-101")).toBeVisible();
    await waitFor(() => expect(tabCountsCalls).toBe(1));
    await waitFor(() => expect(screen.getByText("(13)")).toBeVisible());
    expect(screen.getByText("(7)")).toBeVisible();
    expect(screen.getByText("(19)")).toBeVisible();
    expect(listCalls).toHaveLength(1);
  });

  it("muestra la columna Materia con el inspector cerrado y la oculta al abrir el detalle", async () => {
    const user = userEvent.setup();
    renderPage(
      new SolicitudesApplicationService({
        list: async (input) => ok({ items: [item], total: 1, page: 1, limit: input.limit }),
      }),
    );

    expect(await screen.findByText("F-101")).toBeVisible();
    expect(screen.getByRole("columnheader", { name: "Materia" })).toBeInTheDocument();
    expect(screen.getByText("Gestión hídrica")).toBeVisible();
    expect(screen.queryByText("Agua")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Ver detalle de F-101" }));
    expect(screen.queryByRole("columnheader", { name: "Materia" })).not.toBeInTheDocument();

    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(screen.getByRole("columnheader", { name: "Materia" })).toBeInTheDocument(),
    );
  });
});
