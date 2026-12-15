import { render, screen, waitFor, within } from "@testing-library/react";
import axe from "axe-core";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";
import { DashboardApplicationService } from "@lobbycontrol/application";
import type {
  DashboardAnalytics,
  DashboardAnalyticsInput,
  SessionView,
} from "@lobbycontrol/contracts";
import { DashboardProvider } from "../dashboard/DashboardContext";
import { SessionGate } from "../session/SessionGate";
import { SessionProvider } from "../session/SessionContext";
import { ok, testSession, testSessionService } from "../test/session-fixture";
import { AppProviders } from "./App";
import { RootErrorBoundary } from "./RootErrorBoundary";
import { routes } from "./router";

const dashboardSummary = {
  users: 3,
  solicitudes: 4,
  receivedRequests: 1,
  todayHearings: 2,
  publishedHearings: 2,
  sujetosPasivos: 2,
};

const dashboardAnalytics: DashboardAnalytics = {
  total: 4,
  pending: 1,
  overduePending: 0,
  inTimePending: 1,
  suspended: 0,
  accepted: 2,
  rejected: 1,
  cancelled: 0,
  delegated: 0,
  responded: 3,
  respondedInTime: 2,
  respondedOverdue: 1,
  published: 2,
  pendingPublication: 1,
  overduePendingPublication: 0,
  inTimePendingPublication: 1,
  overdueCritical: 1,
  nextFutureHearingDate: "2026-11-18",
  inbox: [
    {
      id: "1",
      folio: "F-101",
      entryDate: "2026-11-01",
      responseDeadline: "2026-11-12",
      daysRemaining: 2,
      sujetoPasivo: "Persona Uno",
      position: "Director",
      sujetoActivo: "Gestora Álvarez",
      sujetoActivoRut: "1-9",
      represented: "Empresa Uno",
      materia: "Gestión hídrica municipal",
      status: "Ingresada",
      complianceStatus: "EN_PLAZO",
      actionKind: "pending_response",
    },
  ],
  suspendedInbox: [
    {
      id: "3",
      folio: "F-105",
      entryDate: "2026-11-04",
      responseDeadline: "2026-11-11",
      daysRemaining: 1,
      sujetoPasivo: "Persona Uno",
      position: "Director",
      sujetoActivo: "Gestor Tres",
      sujetoActivoRut: "3-5",
      represented: null,
      materia: "Reagendamiento pendiente",
      status: "Suspendida",
      complianceStatus: "EN_PLAZO",
      actionKind: "suspended",
    },
  ],
  pendingPublicationInbox: [
    {
      id: "4",
      folio: "F-107",
      entryDate: "2026-10-20",
      responseDeadline: "2026-10-27",
      daysRemaining: -2,
      sujetoPasivo: "Persona Uno",
      position: "Director",
      sujetoActivo: "Gestor Cuatro",
      sujetoActivoRut: "4-3",
      represented: null,
      materia: "Publicación atrasada",
      status: "Aceptada",
      complianceStatus: "EN_PLAZO",
      actionKind: "pending_publication",
      scheduledDate: "2026-11-02 10:00",
      publicationDeadline: "2026-11-06",
    },
  ],
  todayHearings: [
    {
      id: "2",
      folio: "F-102",
      scheduledAt: "2026-11-10 09:00",
      sujetoPasivo: "Persona Uno",
      position: "Director",
      sujetoActivo: "Gestor Dos",
      sujetoActivoRut: "2-7",
      represented: null,
      materia: "Plan regulador",
      status: "Aceptada",
    },
  ],
  statusBreakdown: [
    { status: "Ingresada", count: 1 },
    { status: "Aceptada", count: 2 },
    { status: "Rechazada", count: 1 },
    { status: "Suspendida", count: 0 },
    { status: "Cancelada", count: 0 },
    { status: "Encomendada", count: 0 },
    { status: "Publicada", count: 2 },
  ],
  yearlyEvolution: [{ year: "2026", solicitudes: 4, published: 2 }],
  monthlyCompliance: [{ month: "2026-11", inTime: 3, overdue: 1 }],
  topSujetosPasivos: [
    { name: "Persona Uno", count: 2 },
    { name: "Persona Dos", count: 2 },
  ],
  filterCatalog: [
    { name: "Carla Sánchez", position: "Directora Jurídica", current: true },
    { name: "Persona Uno", position: "Director", current: true },
    { name: "Persona Dos", position: "Jefatura", current: false },
    { name: "Tomás Vodanovic Escudero", position: "Alcalde", current: true },
  ],
};

function testDashboardService() {
  return new DashboardApplicationService({
    summary: async () => ok(dashboardSummary),
    analytics: async () => ok(dashboardAnalytics),
    catalog: async () => ok({ items: dashboardAnalytics.filterCatalog ?? [] }),
  });
}

function renderApp(
  initialEntry: string,
  service = testSessionService(),
  dashboardService = testDashboardService(),
) {
  const router = createMemoryRouter(routes, { initialEntries: [initialEntry] });
  return render(
    <AppProviders>
      <RootErrorBoundary>
        <SessionProvider service={service}>
          <SessionGate>
            <DashboardProvider service={dashboardService}>
              <RouterProvider router={router} />
            </DashboardProvider>
          </SessionGate>
        </SessionProvider>
      </RootErrorBoundary>
    </AppProviders>,
  );
}

describe("shell React autenticado", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it("restaura la sesión y renderiza la ruta inicial", async () => {
    const user = userEvent.setup();
    renderApp("/");

    expect(await screen.findByRole("heading", { name: "Escritorio" })).toBeVisible();
    expect(screen.getByRole("navigation", { name: "Navegación principal" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Perfil y cuenta" })).toBeVisible();
    expect(await screen.findByRole("heading", { name: "Gestión pendiente" })).toBeVisible();
    expect(screen.getByText("2d rest.")).toBeVisible();
    expect(screen.getByText("F-101")).toBeVisible();
    expect(screen.getByText("09:00")).toBeVisible();

    await user.click(screen.getByRole("tab", { name: "Suspendidas" }));
    expect(screen.getByText("F-105")).toBeVisible();
    expect(screen.queryByText("F-101")).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Pendientes de publicación" }));
    expect(screen.getByText("F-107")).toBeVisible();
    expect(screen.getByText("FDP 2d")).toBeVisible();

    await user.click(screen.getByRole("tab", { name: "Pendientes de respuesta" }));
    expect(screen.getByText("F-101")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Ficha" }));
    const detailPanel = await screen.findByRole("complementary", { name: /F-101/i });
    expect(detailPanel).toBeVisible();
    await user.click(within(detailPanel).getByRole("button", { name: "Cerrar panel" }));

    await user.click(screen.getByRole("tab", { name: /Analítica/i }));
    expect(await screen.findByRole("heading", { name: "Distribución por Estado" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Evolución Interanual" })).toBeVisible();
    expect(screen.getByRole("button", { name: "+ Fecha Desde" })).toBeVisible();
    expect(screen.getByRole("button", { name: "+ Fecha Hasta" })).toBeVisible();
  }, 15000);

  it("filtra sujetos pasivos y cargos con búsqueda sin tildes y filtros independientes", async () => {
    const user = userEvent.setup();
    renderApp("/");

    await user.click(await screen.findByRole("tab", { name: /Analítica/i }));
    await user.click(await screen.findByRole("button", { name: "+ Sujeto Pasivo" }));

    const searchInput = await screen.findByPlaceholderText("Buscar sujeto pasivo...");
    await user.type(searchInput, "tomas vodanovic");

    expect(await screen.findByText("Tomás Vodanovic Escudero")).toBeVisible();
    expect(screen.queryByText("Carla Sánchez")).toBeNull();

    await user.click(screen.getByText("Tomás Vodanovic Escudero"));
    expect(
      await screen.findByRole("button", { name: /Sujeto Pasivo: Tomás Vodanovic Escudero/i }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "+ Cargo" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Limpiar filtros" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "+ Cargo" }));
    await user.click(await screen.findByText("Alcalde"));
    expect(await screen.findByRole("button", { name: "Cargo: Alcalde" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Quitar filtro Sujeto Pasivo" }));
    expect(screen.getByRole("button", { name: "+ Sujeto Pasivo" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Cargo: Alcalde" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Limpiar filtros" })).toBeVisible();
  });

  it("mantiene coherencia bidireccional entre Vigencia, Dirección, Sujeto Pasivo y Cargo en Analítica", async () => {
    const user = userEvent.setup();
    renderApp("/");

    await user.click(await screen.findByRole("tab", { name: /Analítica/i }));

    // 1. Al elegir Dirección = Alcaldía, Cargo solo muestra Alcalde (excluye Directora Jurídica)
    await user.click(await screen.findByRole("button", { name: "+ Dirección" }));
    await user.click(await screen.findByText("Alcaldía"));
    expect(await screen.findByRole("button", { name: "Dirección: Alcaldía" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "+ Cargo" }));
    expect(await screen.findByText("Alcalde")).toBeVisible();
    expect(screen.queryByText("Directora Jurídica")).toBeNull();
    await user.click(screen.getByText("Alcalde"));
    expect(await screen.findByRole("button", { name: "Cargo: Alcalde" })).toBeVisible();

    // 2. Al cambiar Dirección a Dirección de Jurídica, limpia automáticamente Cargo: Alcalde incompatible
    await user.click(screen.getByRole("button", { name: "Dirección: Alcaldía" }));
    await user.click(await screen.findByText("Dirección de Jurídica"));
    expect(
      await screen.findByRole("button", { name: "Dirección: Dirección de Jurídica" }),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Cargo:/i })).toBeNull();

    // 3. Limpiar y elegir Cargo = Directora Jurídica acota Sujeto Pasivo, y cambiar Dirección limpia el Cargo incompatible
    await user.click(screen.getByRole("button", { name: "Limpiar filtros" }));
    await user.click(screen.getByRole("button", { name: "+ Cargo" }));
    await user.click(await screen.findByText("Directora Jurídica"));
    expect(await screen.findByRole("button", { name: "Cargo: Directora Jurídica" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "+ Sujeto Pasivo" }));
    expect(await screen.findByText("Carla Sánchez")).toBeVisible();
    expect(screen.queryByText("Tomás Vodanovic Escudero")).toBeNull();
    await user.keyboard("{Escape}");

    await user.click(screen.getByRole("button", { name: "+ Dirección" }));
    expect(await screen.findByText("Dirección de Jurídica")).toBeVisible();
    await user.click(await screen.findByText("Alcaldía"));
    expect(await screen.findByRole("button", { name: "Dirección: Alcaldía" })).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Cargo:/i })).toBeNull();

    // 4. Al cambiar Vigencia a Solo Vigentes, limpia un Sujeto Pasivo cesado (Persona Dos)
    await user.click(screen.getByRole("button", { name: "Limpiar filtros" }));
    await user.click(screen.getByRole("button", { name: "+ Sujeto Pasivo" }));
    await user.click(await screen.findByRole("option", { name: /Persona Dos/i }));
    expect(await screen.findByRole("button", { name: "Sujeto Pasivo: Persona Dos" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: "+ Vigencia" }));
    await user.click(screen.getByRole("combobox", { name: "Vigencia" }));
    await user.click(await screen.findByRole("option", { name: "Solo Vigentes" }));
    expect(await screen.findByRole("button", { name: "Vigencia: Solo Vigentes" })).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Sujeto Pasivo:/i })).toBeNull();
  });

  it("mantiene una salida declarativa para rutas desconocidas", async () => {
    renderApp("/inexistente");
    expect(await screen.findByRole("heading", { name: "Ruta no encontrada" })).toBeVisible();
  });

  it("vuelve al acceso anónimo al cerrar sesión", async () => {
    const user = userEvent.setup();
    renderApp("/");

    await user.click(await screen.findByRole("button", { name: "Perfil y cuenta" }));
    await user.click(await screen.findByRole("button", { name: "Cerrar sesión" }));

    expect(await screen.findByRole("button", { name: "Continuar con Microsoft" })).toBeVisible();
  });

  it("cambia la representación activa mediante el caso de uso tipado", async () => {
    const user = userEvent.setup();
    let selectedRut: string | null = null;
    renderApp(
      "/",
      testSessionService({
        representations: async () => ok([{ rut: "11-1", name: "Persona Uno" }]),
        switchRepresentation: async (input) => {
          selectedRut = input.targetRut;
          return ok({
            ...testSession,
            representation: { rut: "11-1", name: "Persona Uno" },
          });
        },
      }),
    );

    await user.click(await screen.findByRole("button", { name: "Perfil y cuenta" }));
    await user.click(await screen.findByRole("button", { name: "Cambiar perfil" }));
    expect(await screen.findByRole("heading", { name: "Perfil y Representación" })).toBeVisible();

    await user.click(screen.getByRole("button", { name: /Persona Uno/i }));

    expect(selectedRut).toBe("11-1");
    expect(await screen.findByText("Perfil Activo: Persona Uno")).toBeVisible();
  });

  it("filtra módulos administrativos en el Rail N3 según rol", async () => {
    renderApp(
      "/",
      testSessionService({
        session: async () => ok({ ...testSession, role: "Sujeto Pasivo" }),
      }),
    );

    const nav = await screen.findByRole("navigation", { name: "Navegación principal" });
    expect(within(nav).getByRole("link", { name: "Escritorio" })).toBeVisible();
    expect(within(nav).queryByRole("link", { name: "Sujetos Pasivos" })).toBeNull();
    expect(within(nav).queryByRole("link", { name: "Asistencia Técnica" })).toBeNull();
    expect(within(nav).queryByRole("link", { name: "Administración" })).toBeNull();
  });

  it("muestra reloj en tiempo real en la barra superior y abre asistencia rápida (Ctrl+Shift+A)", async () => {
    const user = userEvent.setup();
    renderApp(
      "/",
      testSessionService({
        session: async () => ok({ ...testSession, role: "Administrador" }),
      }),
    );

    await screen.findByRole("heading", { name: "Gestión pendiente" });
    expect(screen.getByLabelText("Fecha y hora actual")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Buscador rápido/i })).toBeNull();

    await user.keyboard("{Control>}{Shift>}A{/Shift}{/Control}");
    expect(
      await screen.findByRole("complementary", { name: /asistencia técnica rápida/i }),
    ).toBeVisible();
  });

  it("permite reintentar cuando el resumen falla", async () => {
    const user = userEvent.setup();
    let attempts = 0;
    const service = new DashboardApplicationService({
      summary: async () => {
        attempts += 1;
        return attempts === 1
          ? {
              ok: false,
              error: {
                code: "DASHBOARD_UNAVAILABLE",
                message: "No fue posible cargar el resumen del escritorio.",
                retryable: true,
                correlationId: "11111111-1111-4111-8111-111111111111",
              },
            }
          : ok(dashboardSummary);
      },
      analytics: async () => ok(dashboardAnalytics),
    });
    renderApp("/", testSessionService(), service);

    expect(await screen.findByText("Resumen no disponible")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Reintentar" }));

    expect(await screen.findByRole("heading", { name: "Gestión pendiente" })).toBeVisible();
    expect(screen.getByText("2d rest.")).toBeVisible();
    expect(attempts).toBe(2);
  });

  it("cuando Administrador representa a un Sujeto Pasivo oculta módulos administrativos, muestra badge y permite buscar por nombre o RUT", async () => {
    const user = userEvent.setup();
    const adminSession: SessionView = {
      ...testSession,
      role: "Administrador",
      representation: null,
    };
    renderApp(
      "/",
      testSessionService({
        session: async () => ok(adminSession),
        representations: async () =>
          ok([
            { rut: "11-1", name: "Persona Uno" },
            { rut: "5908211-6", name: "Aldo Bastías Zelaya" },
          ]),
        switchRepresentation: async (input) =>
          ok({
            ...adminSession,
            representation:
              input.targetRut && input.targetName
                ? { rut: input.targetRut, name: input.targetName }
                : null,
          }),
      }),
    );

    const nav = await screen.findByRole("navigation", { name: "Navegación principal" });
    expect(within(nav).getByRole("link", { name: "Sujetos Pasivos" })).toBeVisible();
    expect(within(nav).getByRole("link", { name: "Asistencia Técnica" })).toBeVisible();
    expect(within(nav).getByRole("link", { name: "Administración" })).toBeVisible();
    expect(screen.getByRole("button", { name: /asistencia técnica rápida/i })).toBeVisible();
    expect(screen.queryByText(/Modo asistencia · Viendo como Sujeto Pasivo/i)).toBeNull();

    await user.click(screen.getByRole("button", { name: "Perfil y cuenta" }));
    await user.click(await screen.findByRole("button", { name: "Cambiar perfil" }));
    const searchInput = await screen.findByRole("textbox", {
      name: "Buscar sujeto pasivo por nombre o RUT",
    });
    await user.type(searchInput, "5908211");
    expect(screen.queryByRole("button", { name: /Persona Uno/i })).toBeNull();
    await user.click(await screen.findByRole("button", { name: /Aldo Bastías Zelaya/i }));

    expect(await screen.findByText("Perfil Activo: Aldo Bastías Zelaya")).toBeVisible();
    expect(screen.getByText("Modo asistencia · Viendo como Sujeto Pasivo")).toBeVisible();
    expect(within(nav).queryByRole("link", { name: "Sujetos Pasivos" })).toBeNull();
    expect(within(nav).queryByRole("link", { name: "Asistencia Técnica" })).toBeNull();
    expect(within(nav).queryByRole("link", { name: "Administración" })).toBeNull();
    expect(screen.queryByRole("button", { name: /asistencia técnica rápida/i })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Volver a Global" }));

    expect(await within(nav).findByRole("link", { name: "Administración" })).toBeVisible();
    expect(screen.queryByText(/Modo asistencia · Viendo como Sujeto Pasivo/i)).toBeNull();
  });

  it("muestra el switch Solo vigentes activo por defecto solo en vista global de Administrador", async () => {
    const user = userEvent.setup();
    const observedInputs: DashboardAnalyticsInput[] = [];
    const trackedDashboardService = new DashboardApplicationService({
      summary: async () => ok(dashboardSummary),
      analytics: async (input) => {
        observedInputs.push(input);
        return ok(dashboardAnalytics);
      },
      catalog: async () => ok({ items: dashboardAnalytics.filterCatalog ?? [] }),
    });

    const firstRender = renderApp(
      "/",
      testSessionService({
        session: async () => ok({ ...testSession, role: "Administrador", representation: null }),
      }),
      trackedDashboardService,
    );

    const toggle = await screen.findByRole("switch", { name: "Solo vigentes" });
    expect(toggle).toHaveAttribute("aria-checked", "true");
    await waitFor(() => expect(observedInputs.at(-1)?.validity).toBe("current"));

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-checked", "false");
    await waitFor(() => expect(observedInputs.at(-1)?.validity).toBe("all"));
    firstRender.unmount();

    observedInputs.length = 0;
    renderApp(
      "/",
      testSessionService({
        session: async () => ok({ ...testSession, role: "Sujeto Pasivo", representation: null }),
      }),
      trackedDashboardService,
    );

    expect(await screen.findByRole("heading", { name: "Gestión pendiente" })).toBeVisible();
    expect(screen.queryByRole("switch", { name: "Solo vigentes" })).toBeNull();
    await waitFor(() => expect(observedInputs.at(-1)?.validity).toBe("all"));
  });

  it("no presenta violaciones automáticas en el resumen", async () => {
    const { container } = renderApp("/");
    expect(await screen.findByRole("heading", { name: "Gestión pendiente" })).toBeVisible();
    expect(screen.getByText("2d rest.")).toBeVisible();
    const results = await axe.run(container, {
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations).toEqual([]);
  });
});
