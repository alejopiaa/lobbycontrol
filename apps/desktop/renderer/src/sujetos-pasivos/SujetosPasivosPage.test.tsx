import { SujetosPasivosApplicationService } from "@lobbycontrol/application";
import type {
  SujetoPasivoIncorporacionItem,
  SujetoPasivoIncorporacionListInput,
  SujetoPasivoListInput,
  SujetoPasivoListItem,
} from "@lobbycontrol/contracts";
import axe from "axe-core";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../app/App";
import { SessionGate } from "../session/SessionGate";
import { SessionProvider } from "../session/SessionContext";
import { ok, testSessionService } from "../test/session-fixture";
import { SujetosPasivosPage } from "./SujetosPasivosPage";

const item: SujetoPasivoListItem = {
  id: "1",
  lobbyId: "1",
  name: "Persona Uno",
  rut: "11-1",
  position: "Director",
  type: "Autoridad",
  zone: "Zona Poniente",
  legalSupport: "Decreto Alcaldicio 100",
  technicalAssistant: "Asistente Uno",
  incorporatedAt: "2024-01-01",
  endedAt: "Indefinido",
  current: true,
  acceptedRequestsCount: 14,
  totalRequestsCount: 16,
  lastScheduledAt: "2026-11-10 09:00",
  nextScheduledAt: "2026-12-15 11:30",
  travelsCount: 2,
  lastTravelAt: "2026-10-05",
  totalTravelCost: 450000,
  donationsCount: 1,
  lastDonationAt: "2026-09-20",
};

const incorporacionItem: SujetoPasivoIncorporacionItem = {
  id: "1",
  folio: "SISPH-2026-010",
  entryDate: "2026-11-02",
  deadline: "2026-11-16",
  daysRemaining: -10,
  complianceStatus: "PENDIENTE_VENCIDA",
  sujetoPasivo: "Carolina Pérez",
  funcion: "Jefa de Presupuesto",
  requesterName: "María Rojas",
  requesterRut: "14.222.333-4",
  observations: "Requiere decreto de designación.",
  status: "Ingresada",
};

describe("directorio de sujetos pasivos", () => {
  it("filtra y abre un detalle accesible con retorno de foco", async () => {
    const user = userEvent.setup();
    const observed: SujetoPasivoListInput[] = [];
    const service = new SujetosPasivosApplicationService({
      list: async (input) => {
        observed.push(input);
        return ok({
          items: [item],
          total: 1,
          page: input.page,
          limit: input.limit,
          summary: { totalSubjects: 1, currentSubjects: 1, expiredSubjects: 0, uniquePositions: 1 },
        });
      },
    });
    const { container } = render(
      <MemoryRouter>
        <AppProviders>
          <SessionProvider service={testSessionService()}>
            <SessionGate>
              <SujetosPasivosPage service={service} />
            </SessionGate>
          </SessionProvider>
        </AppProviders>
      </MemoryRouter>,
    );
    expect(await screen.findByText("Persona Uno")).toBeVisible();
    expect(screen.getByText("16 sol.")).toBeVisible();
    expect(screen.getByText("10-11-2026")).toBeVisible();
    expect(screen.getByText("15-12-2026")).toBeVisible();
    await user.type(screen.getByPlaceholderText("Nombre, RUT o Cargo..."), "director");
    await waitFor(() => expect(observed.at(-1)?.search).toBe("director"));
    const trigger = screen.getByRole("button", { name: "Persona Uno" });
    await user.click(trigger);
    expect(screen.getByRole("complementary", { name: "Persona Uno" })).toBeVisible();
    expect(screen.getByText("Decreto Alcaldicio 100")).toBeVisible();
    expect(screen.getByRole("button", { name: "Ver solicitudes" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Ver viajes" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Ver donativos" })).toBeVisible();
    await user.keyboard("{Escape}");
    expect(trigger).toHaveFocus();
    expect(
      (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations,
    ).toEqual([]);
  });

  it("consulta la pestaña Solicitudes de incorporación (SISPH) con plazo de 10 días hábiles", async () => {
    const user = userEvent.setup();
    const observed: SujetoPasivoIncorporacionListInput[] = [];
    const service = new SujetosPasivosApplicationService({
      list: async (input) =>
        ok({
          items: [item],
          total: 1,
          page: input.page,
          limit: input.limit,
          summary: { totalSubjects: 1, currentSubjects: 1, expiredSubjects: 0, uniquePositions: 1 },
        }),
      listIncorporaciones: async (input) => {
        observed.push(input);
        return ok({
          items: [incorporacionItem],
          total: 1,
          page: input.page,
          limit: input.limit,
          summary: {
            total: 1,
            entered: 1,
            accepted: 0,
            rejected: 0,
            finalized: 0,
            overdueEntered: 1,
          },
        });
      },
    });
    const { container } = render(
      <MemoryRouter>
        <AppProviders>
          <SessionProvider service={testSessionService()}>
            <SessionGate>
              <SujetosPasivosPage service={service} />
            </SessionGate>
          </SessionProvider>
        </AppProviders>
      </MemoryRouter>,
    );

    await user.click(await screen.findByRole("tab", { name: /Solicitudes de incorporación/i }));
    expect(await screen.findByText("SISPH-2026-010")).toBeVisible();
    expect(screen.getByText("Vencida (10 d.h.)")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "SISPH-2026-010" }));
    expect(screen.getByRole("complementary", { name: "SISPH-2026-010" })).toBeVisible();
    expect(screen.getByText("Requiere decreto de designación.")).toBeVisible();
    await user.keyboard("{Escape}");

    await user.click(screen.getByRole("button", { name: "+ Estado" }));
    await user.click(await screen.findByRole("combobox", { name: "Estado" }));
    await user.click(await screen.findByRole("option", { name: "Ingresada" }));
    await waitFor(() => expect(observed.at(-1)?.status).toBe("Ingresada"));
    expect(
      (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations,
    ).toEqual([]);
  });
});
