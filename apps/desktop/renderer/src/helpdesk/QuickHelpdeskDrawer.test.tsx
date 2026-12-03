import { ok, testSession, testSessionService } from "../test/session-fixture";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppProviders } from "../app/App";
import { SessionGate } from "../session/SessionGate";
import { SessionProvider } from "../session/SessionContext";
import { QuickHelpdeskDrawer } from "./QuickHelpdeskDrawer";

describe("panel lateral de asistencia técnica rápida", () => {
  const createEntryMock = vi.fn();
  const updateEntryMock = vi.fn();
  const openEmailDraftMock = vi.fn();
  const selectSaveTargetMock = vi.fn();
  const generatePdfMock = vi.fn();
  const revealArtifactMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    Object.defineProperty(window, "lobbyControl", {
      configurable: true,
      writable: true,
      value: {
        ...(window.lobbyControl ?? {}),
        helpdesk: {
          read: vi.fn(async () =>
            ok({
              tickets: [
                {
                  id: "1",
                  code: "AST-2026-0001",
                  occurredAt: "2026-11-20 10:00",
                  channel: "telefono",
                  requesterName: "Ana Pérez",
                  department: "DITEC",
                  email: "ana@maipu.cl",
                  phone: "1234",
                  category: "Incidencias técnicas",
                  lobbyFolio: "MU163AW999",
                  reason: "Error previo",
                  solution: "Solucionado",
                  status: "resuelta",
                  represented: null,
                  createdBy: "admin@maipu.cl",
                  etag: "1",
                },
              ],
              total: 1,
              page: 1,
              limit: 20,
              summary: {
                totalTickets: 1,
                currentMonthTickets: 1,
                resolvedTickets: 1,
                pendingTickets: 0,
                totalContacts: 1,
                topDepartment: "DITEC",
              },
              contacts: [
                {
                  id: "9",
                  name: "Patricia San Martín",
                  department: "DOM",
                  email: "psanmartin@maipu.cl",
                  phone: "6646",
                  notes: null,
                  totalTickets: 5,
                  lastAssistanceAt: "2026-11-17 12:00",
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
              ],
              departments: [
                {
                  id: "1",
                  acronym: "DOM",
                  name: "Dirección de Obras",
                  description: null,
                  order: 1,
                  etag: "1",
                },
              ],
              categoriesOrderEtag: "1",
              departmentsOrderEtag: "1",
            }),
          ),
          createEntry: createEntryMock.mockImplementation(async (input) =>
            ok({
              operationId: "11111111-1111-4111-8111-111111111101",
              committed: true,
              etag: '"2"',
              ticket: {
                id: "42",
                code: "AST-2026-0042",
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
                etag: '"2"',
              },
            }),
          ),
          updateEntry: updateEntryMock,
        },
        desktop: {
          ...(window.lobbyControl?.desktop ?? {}),
          openEmailDraft: openEmailDraftMock.mockResolvedValue(
            ok({
              operationId: "11111111-1111-4111-8111-111111111102",
              committed: true,
              fileName: "temp_ast_AST-2026-0042.eml",
              artifactId: "ar_0123456789abcdefghijklmn",
            }),
          ),
          selectSaveTarget: selectSaveTargetMock.mockResolvedValue(
            ok({
              cancelled: false,
              fileName: "ficha_AST-2026-0042.pdf",
              grantId: "fg_0123456789abcdefghijklmn",
            }),
          ),
          generatePdf: generatePdfMock.mockResolvedValue(
            ok({
              operationId: "11111111-1111-4111-8111-111111111103",
              committed: true,
              artifactId: "ar_1123456789abcdefghijklmn",
            }),
          ),
          revealArtifact: revealArtifactMock.mockResolvedValue(
            ok({
              operationId: "11111111-1111-4111-8111-111111111104",
              committed: true,
            }),
          ),
        },
      },
    });
  });

  function renderDrawer(open: boolean, onOpenChange = vi.fn(), onDraftStateChange = vi.fn()) {
    const admin = {
      ...testSession,
      role: "Administrador" as const,
      representations: [{ rut: "768792-1", name: "Francisco Llanos Clavijo" }],
    };
    return render(
      <MemoryRouter>
        <AppProviders>
          <SessionProvider
            service={testSessionService({
              login: async () => ok(admin),
              session: async () => ok(admin),
              representations: async () => ok(admin.representations),
            })}
          >
            <SessionGate>
              <QuickHelpdeskDrawer
                onDraftStateChange={onDraftStateChange}
                onOpenChange={onOpenChange}
                open={open}
              />
            </SessionGate>
          </SessionProvider>
        </AppProviders>
      </MemoryRouter>,
    );
  }

  it("autocompleta contacto y sujeto pasivo, conserva borrador al ocultar y genera correo/PDF", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    const onDraftStateChange = vi.fn();
    const view = renderDrawer(true, onOpenChange, onDraftStateChange);

    expect(
      await screen.findByRole("complementary", { name: "Asistencia Técnica Rápida" }),
    ).toBeVisible();
    await waitFor(() =>
      expect(screen.getByRole("option", { name: /DOM — Dirección de Obras/i })).toBeInTheDocument(),
    );

    const requesterInput = screen.getByLabelText(/Nombre completo del solicitante/i);
    await user.type(requesterInput, "Patri");
    await user.click(await screen.findByText("Patricia San Martín"));

    expect(requesterInput).toHaveValue("Patricia San Martín");
    expect(screen.getByLabelText(/Correo electrónico/i)).toHaveValue("psanmartin@maipu.cl");
    expect(screen.getByLabelText(/Teléfono/i)).toHaveValue("6646");
    expect(screen.getByLabelText(/Dirección \/ Unidad/i)).toHaveValue("DOM");

    const repInput = screen.getByLabelText(/En representación de algún sujeto pasivo/i);
    await user.type(repInput, "Llanos");
    await user.click(await screen.findByText("Francisco Llanos Clavijo"));
    expect(repInput).toHaveValue("Francisco Llanos Clavijo");

    await user.type(
      screen.getByLabelText(/Motivo de la Consulta/i),
      "Consulta de audiencias pendientes",
    );
    await user.type(
      screen.getByLabelText(/Orientación o Solución Entregada/i),
      "Se orienta al solicitante",
    );

    await user.click(screen.getByRole("button", { name: "Ocultar" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(onDraftStateChange).toHaveBeenLastCalledWith(true);

    const buildTree = (isOpen: boolean) => (
      <MemoryRouter>
        <AppProviders>
          <SessionProvider
            service={testSessionService({
              login: async () => ok({ ...testSession, role: "Administrador" }),
              session: async () => ok({ ...testSession, role: "Administrador" }),
            })}
          >
            <SessionGate>
              <QuickHelpdeskDrawer
                onDraftStateChange={onDraftStateChange}
                onOpenChange={onOpenChange}
                open={isOpen}
              />
            </SessionGate>
          </SessionProvider>
        </AppProviders>
      </MemoryRouter>
    );
    view.rerender(buildTree(false));
    expect(screen.queryByRole("complementary", { name: "Asistencia Técnica Rápida" })).toBeNull();
    view.rerender(buildTree(true));
    expect(screen.getByLabelText(/Nombre completo del solicitante/i)).toHaveValue(
      "Patricia San Martín",
    );

    await user.click(screen.getByRole("button", { name: /Guardar/i }));
    await waitFor(() => expect(createEntryMock).toHaveBeenCalledTimes(1));
    expect(createEntryMock.mock.calls[0]?.[0]).toMatchObject({
      channel: "telefono",
      requesterName: "Patricia San Martín",
      department: "DOM",
      email: "psanmartin@maipu.cl",
      phone: "6646",
      category: "Incidencias técnicas",
      represented: "Francisco Llanos Clavijo",
      contactId: "9",
      status: "resuelta",
    });
    expect(await screen.findByText("AST-2026-0042")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Correo" }));
    await waitFor(() => expect(openEmailDraftMock).toHaveBeenCalledTimes(1));
    expect(openEmailDraftMock.mock.calls[0]?.[0]).toMatchObject({
      to: "psanmartin@maipu.cl",
      ticketCode: "AST-2026-0042",
    });

    await user.click(screen.getByRole("button", { name: "PDF" }));
    await waitFor(() => expect(generatePdfMock).toHaveBeenCalledTimes(1));
    expect(revealArtifactMock).toHaveBeenCalledWith("ar_1123456789abcdefghijklmn");

    await user.click(screen.getByRole("button", { name: "Descartar" }));
    expect(screen.getByLabelText(/Nombre completo del solicitante/i)).toHaveValue("");
    expect(screen.getByText("AST-NUEVA")).toBeVisible();
  }, 15000);
});
