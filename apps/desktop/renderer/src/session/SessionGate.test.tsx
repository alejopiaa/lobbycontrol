import { SessionApplicationService } from "@lobbycontrol/application";
import type { ResultEnvelope, SessionView } from "@lobbycontrol/contracts";
import axe from "axe-core";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../app/App";
import { ok, testSession, testSessionService } from "../test/session-fixture";
import { SessionGate } from "./SessionGate";
import { SessionProvider } from "./SessionContext";

function renderGate(service: SessionApplicationService) {
  return render(
    <AppProviders>
      <SessionProvider service={service}>
        <SessionGate>
          <p>Área privada</p>
        </SessionGate>
      </SessionProvider>
    </AppProviders>,
  );
}

describe("gate de sesión", () => {
  it("restaura una sesión válida durante bootstrap", async () => {
    renderGate(testSessionService());
    expect(await screen.findByText("Área privada")).toBeVisible();
  });

  it("permite iniciar sesión desde estado anónimo", async () => {
    const user = userEvent.setup();
    renderGate(testSessionService({ session: async () => ok(null) }));
    await user.click(await screen.findByRole("button", { name: "Continuar con Microsoft" }));
    expect(await screen.findByText("Área privada")).toBeVisible();
  });

  it("cancela el mismo requestId y descarta una respuesta tardía", async () => {
    const user = userEvent.setup();
    const observed: string[] = [];
    let completeLogin: ((value: ResultEnvelope<SessionView>) => void) | undefined;
    const loginResult = new Promise<ResultEnvelope<SessionView>>((resolve) => {
      completeLogin = resolve;
    });
    renderGate(
      testSessionService({
        session: async () => ok(null),
        login: async (requestId) => {
          observed.push(requestId);
          return loginResult;
        },
        cancel: async (requestId) => {
          observed.push(requestId);
          return ok({ cancelled: true, committed: false });
        },
      }),
    );
    await user.click(await screen.findByRole("button", { name: "Continuar con Microsoft" }));
    await user.click(await screen.findByRole("button", { name: "Cancelar" }));
    expect(await screen.findByRole("button", { name: "Continuar con Microsoft" })).toBeVisible();
    expect(observed[0]).toBe(observed[1]);
    await act(async () => {
      completeLogin?.(ok(testSession));
      await loginResult;
    });
    expect(screen.queryByText("Área privada")).not.toBeInTheDocument();
  });

  it("permite iniciar sesión para descarga inicial cuando falta el directorio local", async () => {
    const user = userEvent.setup();
    renderGate(
      testSessionService({
        session: async () => ok(null),
        directoryStatus: async () => ok({ initialized: false, state: "missing" }),
      }),
    );
    expect(await screen.findByText(/Primer inicio en este equipo/i)).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Continuar con Microsoft" }));
    expect(await screen.findByText("Área privada")).toBeVisible();
  });

  it("informa directorio en error y ofrece reintento", async () => {
    renderGate(
      testSessionService({
        session: async () => ok(null),
        directoryStatus: async () => ok({ initialized: false, state: "error" }),
      }),
    );
    expect(await screen.findByText("Directorio no disponible")).toBeVisible();
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeVisible();
  });

  it("no presenta violaciones automáticas en el acceso anónimo", async () => {
    const { container } = renderGate(testSessionService({ session: async () => ok(null) }));
    expect(await screen.findByRole("button", { name: "Continuar con Microsoft" })).toBeVisible();
    const results = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations).toEqual([]);
  });
});
