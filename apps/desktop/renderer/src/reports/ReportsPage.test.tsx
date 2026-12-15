import {
  SolicitudesApplicationService,
  type AlertsGateway,
  type SolicitudesGateway,
} from "@lobbycontrol/application";
import type {
  ExcelGenerateInput,
  PdfGenerateInput,
  ReportSequence,
  SolicitudListInput,
  SolicitudListItem,
} from "@lobbycontrol/contracts";
import axe from "axe-core";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../app/App";
import { SessionGate } from "../session/SessionGate";
import { SessionProvider } from "../session/SessionContext";
import { ok, testSession, testSessionService } from "../test/session-fixture";
import { ReportsPage } from "./ReportsPage";

function buildSolicitudItem(overrides: Partial<SolicitudListItem>): SolicitudListItem {
  return {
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
    complianceStatus: "FUERA_PLAZO",
    publicationDeadline: null,
    delegatedBy: null,
    current: true,
    ...overrides,
  };
}

const sampleSolicitud: SolicitudListItem = buildSolicitudItem({});

function buildAlertsGateway(initialSequence = 5): AlertsGateway {
  let currentSequence: ReportSequence = {
    current: initialSequence,
    formattedNext: `RAP261110-${String(initialSequence).padStart(3, "0")}`,
  };
  return {
    list: async () =>
      ok({
        items: [],
        summary: {
          total: 0,
          pending: 0,
          snoozed: 0,
          read: 0,
          solicitud: 0,
          publicacion: 0,
          agenda: 0,
        },
      }),
    manage: async () =>
      ok({
        operationId: "7b755d32-0970-4a62-8da4-cb506159a251",
        committed: true,
      }),
    getSequence: async () => ok(currentSequence),
    consumeSequence: async (input) => {
      const start = currentSequence.current;
      const next = start + input.count;
      const codes = Array.from(
        { length: input.count },
        (_, idx) => `RAP261110-${String(start + idx).padStart(3, "0")}`,
      );
      currentSequence = {
        current: next,
        formattedNext: `RAP261110-${String(next).padStart(3, "0")}`,
      };
      return ok({
        operationId: "7b755d32-0970-4a62-8da4-cb506159a251",
        committed: true,
        start,
        count: input.count,
        next,
        firstCode: codes[0] ?? "RAP261110-005",
        codes,
      });
    },
    setSequence: async (input) => {
      currentSequence = {
        current: input.value,
        formattedNext: `RAP261110-${String(input.value).padStart(3, "0")}`,
      };
      return ok({
        operationId: "7b755d32-0970-4a62-8da4-cb506159a251",
        committed: true,
        ...currentSequence,
      });
    },
  };
}

function buildNoopExportPort(): Pick<
  SolicitudesGateway,
  | "selectDirectory"
  | "selectSaveTarget"
  | "releaseFileGrant"
  | "generateExcel"
  | "generatePdf"
  | "revealArtifact"
> {
  return {
    selectDirectory: async () => ok({ cancelled: true }),
    selectSaveTarget: async () => ok({ cancelled: true }),
    releaseFileGrant: async () => ok({ released: true }),
    generateExcel: async () =>
      ok({
        operationId: "11111111-1111-4111-8111-111111111111",
        committed: true,
        artifactId: "ar_0123456789abcdefghijklmn",
      }),
    generatePdf: async () =>
      ok({
        operationId: "11111111-1111-4111-8111-111111111112",
        committed: true,
        artifactId: "ar_9876543210abcdefghijklmn",
      }),
    revealArtifact: async () =>
      ok({
        operationId: "11111111-1111-4111-8111-111111111113",
        committed: true,
      }),
  };
}

function renderReportsPage(
  solicitudesService: SolicitudesApplicationService,
  alertsGateway: AlertsGateway,
) {
  const adminSession = { ...testSession, role: "Administrador" as const };
  return render(
    <MemoryRouter>
      <AppProviders>
        <SessionProvider
          service={testSessionService({
            login: async () => ok(adminSession),
            session: async () => ok(adminSession),
          })}
        >
          <SessionGate>
            <ReportsPage alertsGateway={alertsGateway} solicitudesService={solicitudesService} />
          </SessionGate>
        </SessionProvider>
      </AppProviders>
    </MemoryRouter>,
  );
}

describe("centro de reportes RAP", () => {
  it("muestra solo los 3 botones dedicados, agrupa Generación Masiva por Sujeto Pasivo con prioridad y asigna 1 folio RAP por archivo", async () => {
    const user = userEvent.setup();
    const observed: SolicitudListInput[] = [];
    const pdfCalls: PdfGenerateInput[] = [];
    const releasedGrants: string[] = [];
    let selectedDirPurposes: string[] = [];

    const batchItems: SolicitudListItem[] = [
      buildSolicitudItem({
        ...sampleSolicitud,
        id: "1",
        folio: "F-101",
        sujetoPasivo: "Persona Obras",
        position: "Director de Obras (DOM)",
        cleanPosition: "Director de Obras (DOM)",
        detalleMateria: "Texto extenso mayor a 2000 caracteres ".repeat(80),
      }),
      buildSolicitudItem({
        ...sampleSolicitud,
        id: "2",
        folio: "F-102",
        sujetoPasivo: "Tomás Alcalde",
        position: "Alcalde",
        cleanPosition: "Alcalde",
        detalleMateria: "Otro texto extenso mayor a 2000 caracteres ".repeat(80),
      }),
      buildSolicitudItem({
        ...sampleSolicitud,
        id: "3",
        folio: "F-103",
        sujetoPasivo: "Persona Obras",
        position: "Director de Obras (DOM)",
        cleanPosition: "Director de Obras (DOM)",
      }),
    ];

    const solicitudesService = new SolicitudesApplicationService({
      list: async (input) => {
        observed.push(input);
        return ok({
          items: batchItems,
          total: batchItems.length,
          page: input.page,
          limit: input.limit,
        });
      },
      selectDirectory: async (input) => {
        selectedDirPurposes = [...selectedDirPurposes, input.purpose];
        return ok({
          cancelled: false,
          grantId: "fg_0123456789abcdefghijklmn",
        });
      },
      selectSaveTarget: async () => ok({ cancelled: true }),
      releaseFileGrant: async (grantId) => {
        releasedGrants.push(grantId);
        return ok({ released: true });
      },
      generateExcel: async () =>
        ok({
          operationId: "11111111-1111-4111-8111-111111111111",
          committed: true,
          artifactId: "ar_0123456789abcdefghijklmn",
        }),
      generatePdf: async (input) => {
        pdfCalls.push(input);
        return ok({
          operationId: "11111111-1111-4111-8111-111111111112",
          committed: true,
          artifactId: "ar_9876543210abcdefghijklmn",
        });
      },
      revealArtifact: async () =>
        ok({
          operationId: "11111111-1111-4111-8111-111111111113",
          committed: true,
        }),
    });

    const { container } = renderReportsPage(solicitudesService, buildAlertsGateway(5));

    expect(await screen.findByText("Configura el alcance del reporte")).toBeVisible();
    expect(await screen.findByText("RAP261110-005")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Exportar Excel" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Exportar PDF" })).toBeNull();
    expect(screen.getByRole("button", { name: "Generación Masiva" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Consolidado PDF" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Consolidado Excel" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Ingresada" }));
    await waitFor(() => expect(observed.at(-1)?.status).toBe("Ingresada"));
    expect(await screen.findByText("F-101")).toBeVisible();
    expect(screen.getByText("Fuera de Plazo FDP")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Generación Masiva" }));
    expect(
      await screen.findByRole("dialog", { name: /Confirmar exportación a PDF/i }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Confirmar exportación" }));
    await waitFor(() => expect(pdfCalls).toHaveLength(2));
    expect(selectedDirPurposes).toEqual(["bulk-pdf"]);
    expect(releasedGrants).toEqual(["fg_0123456789abcdefghijklmn"]);
    expect(pdfCalls[0]).toMatchObject({
      targetMode: "bulk-directory",
      fileName: "RAP261110-005_ALC_TomasAlcalde.pdf",
    });
    expect(pdfCalls[1]).toMatchObject({
      targetMode: "bulk-directory",
      fileName: "RAP261110-006_DOM_PersonaObras.pdf",
    });
    expect(pdfCalls[0]?.documentModel.sections[0]?.columns).toEqual([
      "#",
      "Folio",
      "Cargo",
      "Ingreso / Plazo Resp.",
      "Agenda / Plazo Pub.",
      "Estado",
      "Plazo / Retraso",
    ]);
    expect(pdfCalls[1]?.documentModel.sections[0]?.rows).toHaveLength(2);
    expect(JSON.stringify(pdfCalls)).not.toContain("Texto extenso mayor a 2000 caracteres");

    expect(await screen.findByRole("status")).toHaveTextContent("Generación masiva completada");
    await user.click(screen.getAllByRole("button", { name: "Cerrar" })[0]!);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("RAP261110-007")).toBeVisible();

    const actionsRegion = screen.getByRole("region", { name: "Filtros y acciones" });
    const sequenceButton = within(actionsRegion).getByRole("button", {
      name: "Configurar correlativo RAP",
    });
    expect(sequenceButton).toBeVisible();

    await user.click(sequenceButton);
    expect(screen.queryByRole("button", { name: "Reservar correlativos" })).toBeNull();
    const setInput = await screen.findByLabelText("Nuevo correlativo RAP");
    await user.clear(setInput);
    await user.type(setInput, "20");
    await user.click(screen.getByRole("button", { name: "Actualizar correlativo" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("RAP261110-020")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Configurar correlativo RAP" }));
    await user.click(await screen.findByRole("button", { name: "Reiniciar a 1" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("RAP261110-001")).toBeVisible();

    const results = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations).toEqual([]);
  }, 15000);

  it("no consume folios al cancelar carpeta y genera Consolidado PDF vertical agrupado sin correlativo", async () => {
    const user = userEvent.setup();
    const baseAlerts = buildAlertsGateway(5);
    let consumeCalls = 0;
    const pdfCalls: PdfGenerateInput[] = [];

    const solicitudesService = new SolicitudesApplicationService({
      ...buildNoopExportPort(),
      list: async (input) =>
        ok({
          items: [
            buildSolicitudItem({
              id: "1",
              folio: "F-1",
              sujetoPasivo: "Tomás Alcalde",
              cleanPosition: "Alcalde",
              status: "Ingresada",
              complianceStatus: "PENDIENTE_VENCIDA",
            }),
            buildSolicitudItem({
              id: "2",
              folio: "F-2",
              sujetoPasivo: "Persona Control",
              cleanPosition: "Directora de Control",
              status: "Suspendida",
              complianceStatus: "EN_PLAZO",
            }),
          ],
          total: 2,
          page: input.page,
          limit: input.limit,
        }),
      selectDirectory: async () => ok({ cancelled: true }),
      selectSaveTarget: async () =>
        ok({
          cancelled: false,
          fileName: "MU163-RAPEJECUTIVO_20261120.pdf",
          grantId: "fg_0123456789abcdefghijklmn",
        }),
      generatePdf: async (input) => {
        pdfCalls.push(input);
        return ok({
          operationId: "11111111-1111-4111-8111-111111111112",
          committed: true,
          artifactId: "ar_9876543210abcdefghijklmn",
        });
      },
    });

    const alertsGateway: AlertsGateway = {
      ...baseAlerts,
      consumeSequence: async (input) => {
        consumeCalls += 1;
        return baseAlerts.consumeSequence(input);
      },
    };

    renderReportsPage(solicitudesService, alertsGateway);
    expect(await screen.findByText("Configura el alcance del reporte")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Ingresada" }));
    expect(await screen.findByText("F-1")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Generación Masiva" }));
    await user.click(await screen.findByRole("button", { name: "Confirmar exportación" }));
    expect(await screen.findByRole("button", { name: "Confirmar exportación" })).toBeVisible();
    expect(consumeCalls).toBe(0);
    expect(pdfCalls).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Cancelar" }));

    await user.click(screen.getByRole("button", { name: "Consolidado PDF" }));
    await user.click(await screen.findByRole("button", { name: "Confirmar exportación" }));
    await waitFor(() => expect(pdfCalls).toHaveLength(1));
    expect(consumeCalls).toBe(0);
    expect(pdfCalls[0]?.targetMode).toBe("single-file");
    expect(pdfCalls[0]?.documentModel.reportCode).toBeNull();
    expect(pdfCalls[0]?.documentModel.sections[0]?.columns).toHaveLength(11);
    expect(pdfCalls[0]?.documentModel.sections[0]?.rows).toHaveLength(3);
    expect(pdfCalls[0]?.documentModel.sections[0]?.rows[2]?.[0]).toBe("TOTALES CONSOLIDADOS");
    expect(screen.getByText("RAP261110-005")).toBeVisible();
  });

  it("combina múltiples estados en servidor y soporta filtros independientes sin estado explícito", async () => {
    const user = userEvent.setup();
    const observed: SolicitudListInput[] = [];

    const dataset: ReadonlyArray<{
      readonly row: SolicitudListItem;
      readonly pendingPublication: boolean;
    }> = [
      {
        row: buildSolicitudItem({
          id: "1",
          lobbyId: "1001",
          folio: "F-ING-VENC",
          status: "Ingresada",
          responseDate: null,
          responseDeadline: "2026-10-01",
          complianceStatus: "PENDIENTE_VENCIDA",
          current: true,
        }),
        pendingPublication: false,
      },
      {
        row: buildSolicitudItem({
          id: "2",
          lobbyId: "1002",
          folio: "F-ING-PLAZO",
          status: "Ingresada",
          responseDate: null,
          responseDeadline: "2099-12-30",
          complianceStatus: "PENDIENTE_EN_PLAZO",
          current: true,
        }),
        pendingPublication: false,
      },
      {
        row: buildSolicitudItem({
          id: "3",
          lobbyId: "1003",
          folio: "F-SUSP",
          status: "Suspendida",
          responseDate: "-",
          responseDeadline: "2026-11-10",
          complianceStatus: "EN_PLAZO",
          current: true,
        }),
        pendingPublication: false,
      },
      {
        row: buildSolicitudItem({
          id: "4",
          lobbyId: "1004",
          folio: "F-PEND-PUB",
          status: "Aceptada",
          responseDate: "2026-11-03",
          responseDeadline: "2026-11-08",
          scheduledDate: "2026-11-12 10:00",
          publicationDeadline: "2099-11-30",
          complianceStatus: "EN_PLAZO",
          current: true,
        }),
        pendingPublication: true,
      },
      {
        row: buildSolicitudItem({
          id: "5",
          lobbyId: "1005",
          folio: "F-PUB-VIG",
          status: "Aceptada",
          responseDate: "2026-10-02",
          responseDeadline: "2026-10-08",
          scheduledDate: "2026-10-12 10:00",
          publicationDeadline: "2026-10-30",
          complianceStatus: "EN_PLAZO",
          current: true,
        }),
        pendingPublication: false,
      },
      {
        row: buildSolicitudItem({
          id: "6",
          lobbyId: "1006",
          folio: "F-CESADO",
          status: "Rechazada",
          responseDate: "2026-10-04",
          responseDeadline: "2026-10-09",
          complianceStatus: "EN_PLAZO",
          current: false,
        }),
        pendingPublication: false,
      },
    ];

    const solicitudesService = new SolicitudesApplicationService({
      ...buildNoopExportPort(),
      list: async (input) => {
        observed.push(input);
        const filtered = dataset
          .filter((entry) => {
            if (input.validity === "current" && !entry.row.current) return false;
            if (input.validity === "expired" && entry.row.current) return false;
            const statusSet = input.statuses ?? [];
            if (statusSet.length > 0 || input.pendingPublication) {
              const matchesStatus = statusSet.includes(entry.row.status ?? "");
              const matchesPending = Boolean(input.pendingPublication && entry.pendingPublication);
              return matchesStatus || matchesPending;
            }
            if (input.status) {
              return entry.row.status === input.status;
            }
            return true;
          })
          .map((entry) => ({
            ...entry.row,
            pendingPublication: entry.pendingPublication,
          }));
        const startIdx = (input.page - 1) * input.limit;
        return ok({
          items: filtered.slice(startIdx, startIdx + input.limit),
          total: filtered.length,
          page: input.page,
          limit: input.limit,
          ...(input.includeSummary
            ? {
                summary: {
                  total: filtered.length,
                  withoutResponse: filtered.filter(
                    (row) => !row.responseDate || row.responseDate === "-",
                  ).length,
                  pendingPublication: filtered.filter((row) => row.pendingPublication).length,
                  overdue: filtered.filter((row) => row.complianceStatus === "PENDIENTE_VENCIDA")
                    .length,
                },
              }
            : {}),
        });
      },
    });

    renderReportsPage(solicitudesService, buildAlertsGateway(5));
    expect(await screen.findByText("Configura el alcance del reporte")).toBeVisible();
    expect(screen.getByRole("button", { name: "+ Fecha Desde" })).toBeVisible();
    expect(screen.getByRole("button", { name: "+ Fecha Hasta" })).toBeVisible();
    for (const kpiLabel of [
      "Total Filtrado",
      "Sin Respuesta",
      "Por Publicar",
      "Fuera de Plazo FDP",
    ]) {
      expect(within(screen.getByText(kpiLabel).parentElement!).getByText("—")).toBeVisible();
    }

    await user.click(screen.getByRole("button", { name: "+ Vigencia" }));
    await user.click(screen.getByRole("combobox", { name: "Vigencia" }));
    await user.click(await screen.findByRole("option", { name: "Solo Vigentes" }));

    expect(await screen.findByText("F-PUB-VIG")).toBeVisible();
    expect(screen.queryByText("F-CESADO")).not.toBeInTheDocument();
    expect(within(screen.getByText("Total Filtrado").parentElement!).getByText("5")).toBeVisible();
    expect(observed.at(-1)).toMatchObject({
      validity: "current",
      status: "",
      includeSummary: true,
    });

    const clearBtn = screen.getByRole("button", { name: /Limpiar filtros/i });
    await user.click(clearBtn);
    expect(await screen.findByText("Configura el alcance del reporte")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Ingresada" }));
    await user.click(screen.getByRole("button", { name: "Suspendida" }));
    await user.click(screen.getByRole("button", { name: "Pendiente de publicación" }));

    expect(await screen.findByText("F-PEND-PUB")).toBeVisible();
    expect(screen.getByText("F-ING-VENC")).toBeVisible();
    expect(screen.getByText("F-ING-PLAZO")).toBeVisible();
    expect(screen.getByText("F-SUSP")).toBeVisible();
    expect(screen.queryByText("F-PUB-VIG")).not.toBeInTheDocument();

    expect(within(screen.getByText("Total Filtrado").parentElement!).getByText("4")).toBeVisible();
    expect(within(screen.getByText("Sin Respuesta").parentElement!).getByText("3")).toBeVisible();
    expect(within(screen.getByText("Por Publicar").parentElement!).getByText("1")).toBeVisible();
    expect(
      within(screen.getByText("Fuera de Plazo FDP").parentElement!).getByText("1"),
    ).toBeVisible();

    expect(observed.at(-1)).toMatchObject({
      status: "",
      statuses: ["Ingresada", "Suspendida"],
      pendingPublication: true,
      pendingPublicationDateMode: "by_status_deadline",
      includeSummary: true,
    });

    expect(screen.getByRole("button", { name: /Limpiar filtros/i })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Aceptada" }));
    expect(await screen.findByText("F-PUB-VIG")).toBeVisible();
    expect(within(screen.getByText("Total Filtrado").parentElement!).getByText("5")).toBeVisible();
    expect(within(screen.getByText("Por Publicar").parentElement!).getByText("1")).toBeVisible();

    await user.click(screen.getByRole("button", { name: /Limpiar filtros/i }));
    expect(await screen.findByText("Configura el alcance del reporte")).toBeVisible();
    for (const kpiLabel of [
      "Total Filtrado",
      "Sin Respuesta",
      "Por Publicar",
      "Fuera de Plazo FDP",
    ]) {
      expect(within(screen.getByText(kpiLabel).parentElement!).getByText("—")).toBeVisible();
    }
  });

  it("pagina en servidor desde summary y recopila todas las páginas al exportar Consolidado Excel >1.500 registros", async () => {
    const user = userEvent.setup();
    const observedCalls: SolicitudListInput[] = [];
    const excelCalls: ExcelGenerateInput[] = [];
    const baseAlerts = buildAlertsGateway(5);
    let consumeCalls = 0;
    const totalRows = 1650;

    const solicitudesService = new SolicitudesApplicationService({
      ...buildNoopExportPort(),
      selectSaveTarget: async () =>
        ok({
          cancelled: false,
          fileName: "MU163-RAPEJECUTIVO_20261120.xlsx",
          grantId: "fg_0123456789abcdefghijklmn",
        }),
      generateExcel: async (input) => {
        excelCalls.push(input);
        return ok({
          operationId: "11111111-1111-4111-8111-111111111111",
          committed: true,
          artifactId: "ar_0123456789abcdefghijklmn",
        });
      },
      list: async (input) => {
        observedCalls.push(input);
        const startIdx = (input.page - 1) * input.limit;
        const count = Math.max(0, Math.min(input.limit, totalRows - startIdx));
        const items = Array.from({ length: count }, (_, offset) => {
          const idNum = startIdx + offset + 1;
          const isAlcalde = idNum % 2 === 0;
          return buildSolicitudItem({
            id: String(idNum),
            lobbyId: String(10_000 - idNum),
            folio: `F-${idNum}`,
            sujetoPasivo: isAlcalde ? "Tomás Alcalde" : "Persona Control",
            position: isAlcalde ? "Alcalde" : "Directora de Control",
            cleanPosition: isAlcalde ? "Alcalde" : "Directora de Control",
            status: "Ingresada",
            pendingPublication: false,
          });
        });
        return ok({
          items,
          total: totalRows,
          page: input.page,
          limit: input.limit,
          ...(input.includeSummary
            ? {
                summary: {
                  total: totalRows,
                  withoutResponse: totalRows,
                  pendingPublication: 0,
                  overdue: 250,
                },
              }
            : {}),
        });
      },
    });

    const alertsGateway: AlertsGateway = {
      ...baseAlerts,
      consumeSequence: async (input) => {
        consumeCalls += 1;
        return baseAlerts.consumeSequence(input);
      },
    };

    renderReportsPage(solicitudesService, alertsGateway);
    expect(await screen.findByText("Configura el alcance del reporte")).toBeVisible();
    expect(screen.getByRole("button", { name: "+ Fecha Desde" })).toBeVisible();
    expect(screen.getByRole("button", { name: "+ Fecha Hasta" })).toBeVisible();
    for (const kpiLabel of [
      "Total Filtrado",
      "Sin Respuesta",
      "Por Publicar",
      "Fuera de Plazo FDP",
    ]) {
      expect(within(screen.getByText(kpiLabel).parentElement!).getByText("—")).toBeVisible();
    }

    await user.click(screen.getByRole("button", { name: "Ingresada" }));

    await waitFor(() =>
      expect(
        within(screen.getByText("Total Filtrado").parentElement!).getByText("1650"),
      ).toBeVisible(),
    );
    expect(
      within(screen.getByText("Fuera de Plazo FDP").parentElement!).getByText("250"),
    ).toBeVisible();
    expect(observedCalls).toHaveLength(1);
    expect(observedCalls[0]).toMatchObject({ page: 1, limit: 10, includeSummary: true });
    expect(screen.getByText("F-1")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Página siguiente" }));
    expect(await screen.findByText("F-11")).toBeVisible();
    expect(observedCalls[1]).toMatchObject({ page: 2, limit: 10, includeSummary: true });

    await user.click(screen.getByRole("button", { name: "Consolidado Excel" }));
    expect(
      await screen.findByRole("dialog", { name: /Confirmar exportación a Excel/i }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Confirmar exportación" }));

    await waitFor(() => expect(excelCalls).toHaveLength(1));
    expect(consumeCalls).toBe(0);
    expect(excelCalls[0]?.sheetName).toBe("Consolidado");
    expect(excelCalls[0]?.rows).toHaveLength(3);
    expect(excelCalls[0]?.rows[0]).toMatchObject({
      "Sujeto Pasivo": "Tomás Alcalde",
      Sigla: "ALC",
      Total: 825,
    });
    expect(excelCalls[0]?.rows[2]).toMatchObject({
      "Sujeto Pasivo": "TOTALES CONSOLIDADOS",
      Total: 1650,
    });
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Planilla Excel generada (MU163-RAPEJECUTIVO_20261120.xlsx).",
    );
    expect(
      observedCalls.some((c) => c.page === 17 && c.limit === 100 && c.includeSummary === false),
    ).toBe(true);
  });

  it("muestra aviso toast cuando se omiten solicitudes sin fecha requerida para su estado", async () => {
    const user = userEvent.setup();
    const row = buildSolicitudItem({
      id: "1",
      folio: "F-CON-FECHA",
      status: "Ingresada",
      complianceStatus: "EN_PLAZO",
    });

    const solicitudesService = new SolicitudesApplicationService({
      ...buildNoopExportPort(),
      list: async () =>
        ok({
          items: [row],
          total: 1,
          page: 1,
          limit: 10,
          summary: { total: 1, withoutResponse: 1, pendingPublication: 0, overdue: 0 },
          excludedWithoutDateCount: 2,
        }),
    });

    renderReportsPage(solicitudesService, buildAlertsGateway());

    expect(await screen.findByText("Configura el alcance del reporte")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Ingresada" }));
    expect(await screen.findByText("F-CON-FECHA")).toBeVisible();
    expect(
      await screen.findByText(
        "Se omitieron 2 solicitudes por no tener la fecha requerida registrada para su estado.",
      ),
    ).toBeVisible();
  });
});
