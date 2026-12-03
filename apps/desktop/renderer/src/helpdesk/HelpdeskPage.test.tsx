import { HelpdeskApplicationService } from "@lobbycontrol/application";
import {
  helpdeskReadInputSchema,
  type HelpdeskEntryCreateInput,
  type HelpdeskEntryUpdateInput,
  type HelpdeskReadInput,
  type HelpdeskReadResult,
  type SessionView,
} from "@lobbycontrol/contracts";
import axe from "axe-core";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../app/App";
import { SessionGate } from "../session/SessionGate";
import { SessionProvider } from "../session/SessionContext";
import { ok, testSession, testSessionService } from "../test/session-fixture";
import { HelpdeskPage } from "./HelpdeskPage";

const result: HelpdeskReadResult = {
  tickets: [
    {
      id: "1",
      code: "AST-001",
      occurredAt: "2026-11-10 09:00",
      channel: "correo",
      requesterName: "Ana Pérez",
      department: "DITEC",
      email: "ana@example.cl",
      phone: "1234",
      category: "Incidencias técnicas",
      lobbyFolio: "F-101",
      reason: "Error de acceso",
      solution: "Cuenta restablecida",
      status: "resuelta",
      represented: null,
      createdBy: "admin@example.cl",
      etag: "1",
    },
  ],
  total: 1,
  page: 1,
  limit: 10,
  summary: {
    totalTickets: 1,
    currentMonthTickets: 1,
    resolvedTickets: 1,
    pendingTickets: 0,
    totalContacts: 2,
    topDepartment: "DITEC",
  },
  contacts: [
    {
      id: "1",
      name: "Ana Pérez",
      department: "DITEC",
      email: "ana@example.cl",
      phone: "1234",
      notes: null,
      totalTickets: 1,
      lastAssistanceAt: "2026-11-10 09:00",
      etag: "1",
    },
    {
      id: "2",
      name: "Carlos Ruiz",
      department: "SECPLA",
      email: "carlos@example.cl",
      phone: "5678",
      notes: null,
      totalTickets: 0,
      lastAssistanceAt: null,
      etag: "1",
    },
  ],
  categories: [
    {
      id: "1",
      name: "Incidencias técnicas",
      description: "Plataforma",
      order: 1,
      etag: "1",
    },
    {
      id: "2",
      name: "Audiencias",
      description: "Gestión",
      order: 2,
      etag: "1",
    },
  ],
  departments: [
    {
      id: "1",
      acronym: "DITEC",
      name: "Dirección de Tecnologías",
      description: null,
      order: 1,
      etag: "1",
    },
    {
      id: "2",
      acronym: "SECPLA",
      name: "Secretaría Comunal de Planificación",
      description: null,
      order: 2,
      etag: "1",
    },
  ],
  categoriesOrderEtag: "1",
  departmentsOrderEtag: "1",
};

describe("mesa de ayuda con mutaciones y concurrencia", () => {
  it("filtra, navega catálogos y conserva accesibilidad y foco", async () => {
    const user = userEvent.setup();
    const observed: HelpdeskReadInput[] = [];
    const service = new HelpdeskApplicationService({
      read: async (input) => {
        const parsed = helpdeskReadInputSchema.parse(input);
        observed.push(parsed);
        return ok({ ...result, page: parsed.page, limit: parsed.limit });
      },
    });
    const admin: SessionView = { ...testSession, role: "Administrador" };
    const { container } = render(
      <MemoryRouter>
        <AppProviders>
          <SessionProvider
            service={testSessionService({
              login: async () => ok(admin),
              session: async () => ok(admin),
            })}
          >
            <SessionGate>
              <HelpdeskPage service={service} />
            </SessionGate>
          </SessionProvider>
        </AppProviders>
      </MemoryRouter>,
    );
    expect(await screen.findByText("AST-001")).toBeVisible();
    await user.type(screen.getByPlaceholderText("Buscar asistencia..."), "acceso");
    await waitFor(() => expect(observed.at(-1)?.ticketSearch).toBe("acceso"));
    const detail = screen.getByRole("button", { name: "AST-001" });
    await user.click(detail);
    expect(screen.getByRole("complementary", { name: "AST-001" })).toBeVisible();
    await user.keyboard("{Escape}");
    expect(detail).toHaveFocus();
    await user.click(screen.getByRole("tab", { name: /Directorio/i }));
    expect(screen.getByText("ana@example.cl")).toBeVisible();
    await user.click(screen.getByRole("tab", { name: /Categorías/i }));
    expect(screen.getByText("Plataforma")).toBeVisible();
    await user.click(screen.getByRole("tab", { name: /Direcciones/i }));
    expect(screen.getByText("Dirección de Tecnologías")).toBeVisible();
    expect(
      (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations,
    ).toEqual([]);
  }, 15000);

  it("ejecuta creación, edición con If-Match y expone conflictos PUBLICATION_CONFLICT", async () => {
    const user = userEvent.setup();
    const createdInputs: HelpdeskEntryCreateInput[] = [];
    const updatedInputs: HelpdeskEntryUpdateInput[] = [];
    let failWithConflict = false;
    const service = new HelpdeskApplicationService({
      read: async (input) => {
        const parsed = helpdeskReadInputSchema.parse(input);
        return ok({ ...result, page: parsed.page, limit: parsed.limit });
      },
      createEntry: async (input) => {
        createdInputs.push(input);
        return ok({
          operationId: "11111111-1111-4111-8111-111111111101",
          committed: true,
          etag: "1",
          ticket: {
            id: "2",
            code: "AST-002",
            occurredAt: input.occurredAt,
            channel: input.channel,
            requesterName: input.requesterName,
            department: input.department,
            email: input.email,
            phone: input.phone,
            category: input.category,
            lobbyFolio: input.lobbyFolio,
            reason: input.reason,
            solution: input.solution,
            status: input.status,
            represented: input.represented,
            createdBy: "admin@example.cl",
            etag: "1",
          },
        });
      },
      updateEntry: async (input) => {
        updatedInputs.push(input);
        if (failWithConflict) {
          return {
            schemaVersion: 1,
            ok: false,
            error: {
              code: "PUBLICATION_CONFLICT",
              message: "El registro cambió en otra operación. Recarga antes de reintentar.",
              retryable: false,
              correlationId: "11111111-1111-4111-8111-111111111199",
            },
          };
        }
        return ok({
          operationId: "11111111-1111-4111-8111-111111111102",
          committed: true,
          etag: "2",
          ticket: {
            ...result.tickets[0]!,
            reason: input.reason,
            etag: "2",
          },
        });
      },
    });
    const admin: SessionView = { ...testSession, role: "Administrador" };
    render(
      <MemoryRouter>
        <AppProviders>
          <SessionProvider
            service={testSessionService({
              login: async () => ok(admin),
              session: async () => ok(admin),
            })}
          >
            <SessionGate>
              <HelpdeskPage service={service} />
            </SessionGate>
          </SessionProvider>
        </AppProviders>
      </MemoryRouter>,
    );
    expect(await screen.findByText("AST-001")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Nueva asistencia" }));
    await user.type(screen.getByLabelText("Nombre solicitante"), "Pedro Soto");
    await user.type(screen.getByLabelText("Motivo de consulta"), "Consulta de plataforma");
    await user.click(screen.getByRole("button", { name: "Guardar asistencia" }));
    await waitFor(() => expect(createdInputs).toHaveLength(1));
    expect(createdInputs[0]?.requesterName).toBe("Pedro Soto");
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Asistencia registrada correctamente.",
    );

    failWithConflict = true;
    await user.click(screen.getByRole("button", { name: "Editar asistencia AST-001" }));
    await user.clear(screen.getByLabelText("Motivo de consulta"));
    await user.type(screen.getByLabelText("Motivo de consulta"), "Cambio concurrente");
    await user.click(screen.getByRole("button", { name: "Guardar asistencia" }));
    await waitFor(() => expect(updatedInputs).toHaveLength(1));
    expect(updatedInputs[0]?.expectedEtag).toBe("1");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Conflicto de concurrencia detectado",
    );
  }, 10000);

  it("genera borradores EML y exporta Excel/PDF en mesa de ayuda", async () => {
    const user = userEvent.setup();
    let draftTicketCode = "";
    const revealed: string[] = [];
    const pdfSummaryLabels: string[] = [];
    const service = new HelpdeskApplicationService({
      read: async (input) => ok(helpdeskReadInputSchema.parse(input) ? result : result),
      openEmailDraft: async (input) => {
        draftTicketCode = input.ticketCode;
        return ok({
          operationId: "33333333-3333-4333-8333-333333333302",
          committed: true,
          fileName: "temp_ast_AST-001_1000.eml",
          artifactId: "ar_0123456789abcdefghijklmn",
        });
      },
      selectSaveTarget: async (input) =>
        ok({
          cancelled: false,
          fileName:
            input.purpose === "excel-report"
              ? "bitacora_asistencias.xlsx"
              : "reporte_mesa_ayuda.pdf",
          grantId: "fg_0123456789abcdefghijklmn",
        }),
      generateExcel: async () =>
        ok({
          operationId: "33333333-3333-4333-8333-333333333303",
          committed: true,
          artifactId: "ar_1123456789abcdefghijklmn",
        }),
      generatePdf: async (input) => {
        pdfSummaryLabels.push(...input.documentModel.summary.map((item) => item.label));
        return ok({
          operationId: "33333333-3333-4333-8333-333333333304",
          committed: true,
          artifactId: "ar_2123456789abcdefghijklmn",
        });
      },
      revealArtifact: async (artifactId) => {
        revealed.push(artifactId);
        return ok({
          operationId: "33333333-3333-4333-8333-333333333305",
          committed: true,
        });
      },
    });
    const admin: SessionView = { ...testSession, role: "Administrador" };
    render(
      <MemoryRouter>
        <AppProviders>
          <SessionProvider
            service={testSessionService({
              login: async () => ok(admin),
              session: async () => ok(admin),
            })}
          >
            <SessionGate>
              <HelpdeskPage service={service} />
            </SessionGate>
          </SessionProvider>
        </AppProviders>
      </MemoryRouter>,
    );
    expect(await screen.findByText("AST-001")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Borrador correo AST-001" }));
    expect(draftTicketCode).toBe("AST-001");
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Borrador de correo preparado (temp_ast_AST-001_1000.eml).",
    );
    await user.click(screen.getByRole("button", { name: "Mostrar en carpeta" }));
    expect(revealed).toEqual(["ar_0123456789abcdefghijklmn"]);

    await user.click(screen.getByRole("button", { name: "Exportar Excel" }));
    expect(
      await screen.findByRole("dialog", { name: /Confirmar exportación a Excel/i }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Confirmar exportación" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Planilla Excel generada (bitacora_asistencias.xlsx).",
    );
    await user.click(screen.getAllByRole("button", { name: "Cerrar" })[0]!);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "Exportar PDF" }));
    expect(
      await screen.findByRole("dialog", { name: /Confirmar exportación a PDF/i }),
    ).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Confirmar exportación" }));
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Reporte PDF generado (reporte_mesa_ayuda.pdf).",
    );
    expect(pdfSummaryLabels).toContain("Filtros activos");
    await user.click(screen.getAllByRole("button", { name: "Cerrar" })[0]!);
  });
});
