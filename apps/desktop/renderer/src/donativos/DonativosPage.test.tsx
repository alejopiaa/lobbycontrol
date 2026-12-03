import { DonativosApplicationService } from "@lobbycontrol/application";
import type { DonativoListInput, DonativoListItem } from "@lobbycontrol/contracts";
import axe from "axe-core";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../app/App";
import { SessionGate } from "../session/SessionGate";
import { SessionProvider } from "../session/SessionContext";
import { ok, testSessionService } from "../test/session-fixture";
import { DonativosPage } from "./DonativosPage";

const item: DonativoListItem = {
  id: "1",
  sujetoPasivo: "Persona Uno",
  position: "Director",
  receivedAt: "2026-08-01",
  source: "Junta vecinal",
  description: "Libro conmemorativo",
  occasion: "Aniversario",
  type: "Obsequio",
  modifiedAt: "2026-08-02",
  current: true,
};

describe("donativos de solo lectura", () => {
  it("filtra, muestra resumen y detalle accesible con retorno de foco", async () => {
    const user = userEvent.setup();
    const observed: DonativoListInput[] = [];
    const service = new DonativosApplicationService({
      list: async (input) => {
        observed.push(input);
        return ok({
          items: [item],
          total: 1,
          page: input.page,
          limit: input.limit,
          summary: {
            totalDonations: 1,
            totalSubjects: 1,
            totalSources: 1,
            currentYearDonations: 1,
          },
        });
      },
    });
    const { container } = render(
      <MemoryRouter>
        <AppProviders>
          <SessionProvider service={testSessionService()}>
            <SessionGate>
              <DonativosPage service={service} />
            </SessionGate>
          </SessionProvider>
        </AppProviders>
      </MemoryRouter>,
    );

    expect(await screen.findByText("Junta vecinal")).toBeVisible();
    await user.type(screen.getByPlaceholderText("Descripción, Procedencia u Ocasión..."), "junta");
    await waitFor(() => expect(observed.at(-1)?.search).toBe("junta"));
    const trigger = screen.getByRole("button", { name: "01-08-2026" });
    await user.click(trigger);
    expect(screen.getByRole("complementary", { name: "Donativo de Junta vecinal" })).toBeVisible();
    await user.keyboard("{Escape}");
    expect(trigger).toHaveFocus();
    const results = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations).toEqual([]);
  });
});
