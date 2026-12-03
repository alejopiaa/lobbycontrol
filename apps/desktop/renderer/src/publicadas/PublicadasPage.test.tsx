import { PublicadasApplicationService } from "@lobbycontrol/application";
import type { PublicadaListInput, PublicadaListItem } from "@lobbycontrol/contracts";
import axe from "axe-core";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../app/App";
import { SessionGate } from "../session/SessionGate";
import { SessionProvider } from "../session/SessionContext";
import { ok, testSessionService } from "../test/session-fixture";
import { PublicadasPage } from "./PublicadasPage";

const item: PublicadaListItem = {
  id: "1",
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

function renderPage(service: PublicadasApplicationService) {
  return render(
    <MemoryRouter>
      <AppProviders>
        <SessionProvider service={testSessionService()}>
          <SessionGate>
            <PublicadasPage service={service} />
          </SessionGate>
        </SessionProvider>
      </AppProviders>
    </MemoryRouter>,
  );
}

describe("audiencias publicadas de solo lectura", () => {
  it("filtra y abre un detalle que restaura el foco", async () => {
    const user = userEvent.setup();
    const observed: PublicadaListInput[] = [];
    renderPage(
      new PublicadasApplicationService({
        list: async (input) => {
          observed.push(input);
          return ok({ items: [item], total: 1, page: input.page, limit: input.limit });
        },
      }),
    );
    expect(await screen.findByText("P-201")).toBeVisible();
    expect(screen.getByRole("columnheader", { name: "Materia" })).toBeInTheDocument();
    expect(screen.getByText("Gestión hídrica")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "+ Plazo" }));
    await user.click(screen.getByRole("combobox", { name: "Plazo" }));
    await user.click(await screen.findByRole("option", { name: "En plazo" }));
    await waitFor(() => expect(observed.at(-1)?.compliance).toBe("en plazo"));
    const trigger = screen.getByRole("button", { name: "Ver detalle de P-201" });
    await user.click(trigger);
    expect(screen.getByRole("complementary", { name: "Audiencia publicada P-201" })).toBeVisible();
    expect(screen.queryByRole("columnheader", { name: "Materia" })).not.toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(trigger).toHaveFocus();
    await waitFor(() =>
      expect(screen.getByRole("columnheader", { name: "Materia" })).toBeInTheDocument(),
    );
  });

  it("permite reintentar y no presenta violaciones automáticas", async () => {
    const user = userEvent.setup();
    let attempts = 0;
    const { container } = renderPage(
      new PublicadasApplicationService({
        list: async (input) => {
          attempts += 1;
          return attempts === 1
            ? {
                ok: false,
                error: {
                  code: "PUBLICADAS_UNAVAILABLE",
                  message: "No fue posible cargar las audiencias publicadas.",
                  retryable: true,
                  correlationId: "11111111-1111-4111-8111-111111111111",
                },
              }
            : ok({ items: [item], total: 1, page: input.page, limit: input.limit });
        },
      }),
    );
    await user.click(await screen.findByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("P-201")).toBeVisible();
    const results = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations).toEqual([]);
  });

  it("habilita Exportar Excel y PDF cuando hay audiencias cargadas y abre el modal de confirmación", async () => {
    const user = userEvent.setup();
    renderPage(
      new PublicadasApplicationService({
        list: async (input) =>
          ok({ items: [item], total: 1, page: input.page, limit: input.limit }),
      }),
    );

    expect(await screen.findByText("P-201")).toBeVisible();
    const excelBtn = screen.getByRole("button", { name: "Exportar Excel" });
    const pdfBtn = screen.getByRole("button", { name: "Exportar PDF" });
    expect(excelBtn).toBeEnabled();
    expect(pdfBtn).toBeEnabled();

    await user.click(pdfBtn);
    expect(
      await screen.findByRole("dialog", { name: /Confirmar exportación a PDF/i }),
    ).toBeVisible();
  });
});
