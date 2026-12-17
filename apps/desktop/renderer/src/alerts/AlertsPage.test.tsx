import type { AlertsGateway } from "@lobbycontrol/application";
import type { AlertsListResult, ReportSequence, SessionView } from "@lobbycontrol/contracts";
import axe from "axe-core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../app/App";
import { SessionGate } from "../session/SessionGate";
import { SessionProvider } from "../session/SessionContext";
import { ok, testSession, testSessionService } from "../test/session-fixture";
import { AlertsPage } from "./AlertsPage";

const initialAlerts: AlertsListResult = {
  items: [
    {
      id: "SOL-1",
      type: "solicitud",
      folio: "AU0022-101",
      sujetoPasivo: "Autoridad Uno",
      sujetoActivo: "Juan Pérez",
      materia: "Consulta normativa",
      detalleMateria: "Revisión técnica de proyecto de alumbrado público",
      deadline: "2026-11-05",
      daysRemaining: -3,
      severity: "danger",
      message: "Folio AU0022-101 - Solicitud vencida hace 3d",
      managedState: null,
    },
    {
      id: "SOL-2",
      type: "agenda",
      folio: "AU0022-102",
      sujetoPasivo: "Autoridad Uno",
      sujetoActivo: "María Soto",
      materia: "Reunión de coordinación",
      deadline: "2026-11-10",
      daysRemaining: 0,
      severity: "info",
      message: "Audiencia hoy (2026-11-10) - Sujeto activo: María Soto",
      managedState: "leida",
    },
  ],
  summary: {
    total: 2,
    pending: 1,
    snoozed: 0,
    read: 1,
    solicitud: 1,
    publicacion: 0,
    agenda: 1,
  },
};

describe("alertas estatutarias", () => {
  it("filtra alertas, persiste búsqueda entre subpestañas, ejecuta mutaciones locales y cumple axe", async () => {
    const user = userEvent.setup();
    let currentAlerts: AlertsListResult = initialAlerts;
    let currentSequence: ReportSequence = {
      current: 5,
      formattedNext: "RAP261110-005",
    };

    const gateway: AlertsGateway = {
      list: async () => ok(currentAlerts),
      manage: async (input) => {
        const updatedItems = currentAlerts.items.map((item) => {
          const match = input.items.find(
            (target) => target.type === item.type && target.requestId === item.id,
          );
          if (!match) return item;
          if (match.state === "pospuesta") {
            return {
              ...item,
              managedState: "pospuesta" as const,
              snoozedUntil: match.snoozedUntil ?? null,
            };
          }
          if (match.state === "leida") {
            return {
              ...item,
              managedState: "leida" as const,
              snoozedUntil: null,
            };
          }
          return {
            ...item,
            managedState: null,
            snoozedUntil: null,
          };
        });
        const readCount = updatedItems.filter((item) => item.managedState === "leida").length;
        const snoozedCount = updatedItems.filter(
          (item) => item.managedState === "pospuesta",
        ).length;
        currentAlerts = {
          items: updatedItems,
          summary: {
            total: updatedItems.length,
            pending: updatedItems.length - readCount - snoozedCount,
            snoozed: snoozedCount,
            read: readCount,
            solicitud: updatedItems.filter((item) => item.type === "solicitud").length,
            publicacion: updatedItems.filter((item) => item.type === "publicacion").length,
            agenda: updatedItems.filter((item) => item.type === "agenda").length,
          },
        };
        return ok({
          operationId: "7b755d32-0970-4a62-8da4-cb506159a251",
          committed: true,
        });
      },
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

    const adminSession: SessionView = { ...testSession, role: "Administrador" };
    const { container } = render(
      <MemoryRouter>
        <AppProviders>
          <SessionProvider
            service={testSessionService({
              login: async () => ok(adminSession),
              session: async () => ok(adminSession),
            })}
          >
            <SessionGate>
              <AlertsPage gateway={gateway} />
            </SessionGate>
          </SessionProvider>
        </AppProviders>
      </MemoryRouter>,
    );

    const firstRowFolio = await screen.findByText("AU0022-101");
    expect(firstRowFolio).toBeVisible();
    await user.click(firstRowFolio.closest("tr")!);
    expect(
      await screen.findByText(/Revisión técnica de proyecto de alumbrado público/i),
    ).toBeVisible();
    await user.type(screen.getByPlaceholderText("Folio o Sujeto Pasivo..."), "AU0022");
    expect(within(screen.getByRole("table")).getByText("AU0022-101")).toBeVisible();
    expect(screen.getByRole("heading", { name: "AU0022-101" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Marcar leída AU0022-101" }));
    await user.click(screen.getByRole("tab", { name: /Leídas/i }));
    expect(await screen.findByText("AU0022-102")).toBeVisible();
    expect(screen.getByPlaceholderText("Folio o Sujeto Pasivo...")).toHaveValue("AU0022");

    await user.click(screen.getByRole("button", { name: "Reactivar AU0022-101" }));
    await user.click(screen.getByRole("tab", { name: /Activas/i }));
    expect(await screen.findByText("AU0022-101")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Posponer AU0022-101" }));
    await user.click(await screen.findByRole("button", { name: /En 3 días/i }));
    await user.click(screen.getByRole("tab", { name: /Pospuestas/i }));
    expect(await screen.findByText("AU0022-101")).toBeVisible();

    expect(
      (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations,
    ).toEqual([]);
  });
});
