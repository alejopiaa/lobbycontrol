import { ViajesApplicationService } from "@lobbycontrol/application";
import type { ViajeListItem } from "@lobbycontrol/contracts";
import axe from "axe-core";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../app/App";
import { SessionGate } from "../session/SessionGate";
import { SessionProvider } from "../session/SessionContext";
import { ok, testSessionService } from "../test/session-fixture";
import { ViajesPage } from "./ViajesPage";

const item: ViajeListItem = {
  id: "1",
  sujetoPasivo: "Persona Uno",
  position: "Director",
  startDate: "2026-10-01",
  endDate: "2026-10-03",
  destination: "Valparaíso",
  purpose: "Seminario hídrico",
  items: "Pasajes | Viático",
  totalCost: 150000,
  fundedBy: "Municipalidad de Maipú",
  type: "Nacional",
  modifiedAt: "2026-10-04",
  current: true,
};
const summary = {
  totalTravels: 1,
  totalInvestment: 150000,
  internalFunding: 150000,
  externalFunding: 0,
  totalSubjects: 1,
};
function renderPage(service: ViajesApplicationService) {
  return render(
    <MemoryRouter>
      <AppProviders>
        <SessionProvider service={testSessionService()}>
          <SessionGate>
            <ViajesPage service={service} />
          </SessionGate>
        </SessionProvider>
      </AppProviders>
    </MemoryRouter>,
  );
}

describe("viajes de solo lectura", () => {
  it("filtra, muestra estadísticas y restaura el foco del detalle", async () => {
    const user = userEvent.setup();
    const observed: Array<string | undefined> = [];
    renderPage(
      new ViajesApplicationService({
        list: async (input) => {
          observed.push(input.search);
          return ok({ items: [item], total: 1, page: 1, limit: 15, summary });
        },
      }),
    );
    expect(await screen.findByText("Valparaíso")).toBeVisible();
    expect(screen.getByText(item.fundedBy ?? "")).toBeVisible();
    expect(screen.queryByText(/Fondos Propios/i)).toBeNull();
    expect(screen.queryByText(/Externo/i)).toBeNull();
    expect(screen.getByText("Total Viajes")).toBeVisible();
    expect(screen.getByText("Sujetos Pasivos")).toBeVisible();
    expect(screen.getByText("Inversión Total ($ CLP)")).toBeVisible();
    await user.type(screen.getByPlaceholderText("Destino u Objeto del viaje..."), "valparaiso");
    await waitFor(() => expect(observed.at(-1)).toBe("valparaiso"));
    const trigger = screen.getByRole("button", { name: /01-10-2026/i });
    await user.click(trigger);
    expect(screen.getByRole("complementary", { name: "Viaje a Valparaíso" })).toBeVisible();
    await user.keyboard("{Escape}");
    expect(trigger).toHaveFocus();
  });
  it("permite reintentar y cumple axe", async () => {
    const user = userEvent.setup();
    let attempts = 0;
    const { container } = renderPage(
      new ViajesApplicationService({
        list: async () => {
          attempts += 1;
          return attempts === 1
            ? {
                ok: false,
                error: {
                  code: "TRAVELS_UNAVAILABLE",
                  message: "No fue posible cargar los viajes.",
                  retryable: true,
                  correlationId: "11111111-1111-4111-8111-111111111111",
                },
              }
            : ok({ items: [item], total: 1, page: 1, limit: 10, summary });
        },
      }),
    );
    await user.click(await screen.findByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("Valparaíso")).toBeVisible();
    expect(
      (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations,
    ).toEqual([]);
  });
});
