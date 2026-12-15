import { CalendarApplicationService } from "@lobbycontrol/application";
import type { CalendarEvent, CalendarEventsInput } from "@lobbycontrol/contracts";
import axe from "axe-core";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AppProviders } from "../app/App";
import { SessionGate } from "../session/SessionGate";
import { SessionProvider } from "../session/SessionContext";
import { ok, testSessionService } from "../test/session-fixture";
import { CalendarPage } from "./CalendarPage";
import { markCalendarConflicts } from "./calendar-conflicts";

const item: CalendarEvent = {
  id: "2",
  lobbyId: "102",
  folio: "F-102",
  scheduledAt: "2026-11-10 09:00",
  sujetoPasivo: "Persona Uno",
  position: "Director",
  cleanPosition: "Director",
  sujetoActivo: "Gestor Dos",
  sujetoActivoRut: "2-7",
  represented: null,
  materia: "Ciudad",
  detalleMateria: "Plan regulador",
  status: "Aceptada",
  responseDate: "2026-11-06",
  current: true,
  published: false,
  publishedAt: null,
  publicationDeadline: "2099-11-20",
};

function renderPage(
  service: CalendarApplicationService,
  initialEntries: readonly string[] = ["/calendario"],
) {
  return render(
    <MemoryRouter initialEntries={[...initialEntries]}>
      <AppProviders>
        <SessionProvider service={testSessionService()}>
          <SessionGate>
            <CalendarPage initialDate={new Date(2026, 10, 10, 12)} service={service} />
          </SessionGate>
        </SessionProvider>
      </AppProviders>
    </MemoryRouter>,
  );
}

describe("calendario de solo lectura", () => {
  it("consulta el rango, filtra y mantiene el panel inspector unificado en Mes, Semana y Día", async () => {
    const user = userEvent.setup();
    const observed: CalendarEventsInput[] = [];
    renderPage(
      new CalendarApplicationService({
        list: async (input) => {
          observed.push(input);
          return ok({ items: [item] });
        },
      }),
    );

    const trigger = await screen.findByRole(
      "button",
      {
        name: /09:00 · F-102 · Persona Uno/i,
      },
      { timeout: 4000 },
    );
    expect(observed[0]).toMatchObject({ startDate: "2026-10-26", endDate: "2026-12-06" });
    expect(screen.queryByText(/registros/i)).toBeNull();

    const inspector = screen.getByRole("complementary", { name: "Dossier de audiencia" });
    expect(inspector).toBeVisible();
    expect(within(inspector).getByRole("heading", { name: "F-102" })).toBeVisible();
    expect(within(inspector).getByText("Persona Uno")).toBeVisible();
    expect(within(inspector).getByText("10-11-2026 · 09:00 hrs")).toBeVisible();
    expect(within(inspector).getByText("Fecha de respuesta")).toBeVisible();
    expect(within(inspector).getByText("06-11-2026")).toBeVisible();
    expect(within(inspector).getAllByText("Por publicar")).toHaveLength(1);
    expect(within(inspector).getByText("Límite de publicación")).toBeVisible();
    expect(within(inspector).getByText("20-11-2099")).toBeVisible();
    expect(within(inspector).getByText("10-11-2026 · 09:00 hrs · DDL 20-11-2099")).toBeVisible();
    expect(within(inspector).queryByText("Sujeto pasivo vigente")).toBeNull();
    expect(within(inspector).queryByText("Vigencia")).toBeNull();
    expect(within(inspector).getByText("Especificación de la materia")).toBeVisible();
    expect(within(inspector).getByText("Plan regulador")).toBeVisible();
    expect(within(inspector).getByText(/Clasificación:/i)).toBeVisible();
    expect(within(inspector).getByText(/Ciudad/i)).toBeVisible();
    expect(within(inspector).getByRole("button", { name: "Ver en PLDL" })).toBeVisible();

    await user.type(screen.getByPlaceholderText("Folio, Sujeto Pasivo o Solicitante"), "director");
    await waitFor(() => expect(observed.at(-1)?.search).toBe("director"));

    await user.click(screen.getByRole("button", { name: "Ocultar panel" }));
    expect(screen.queryByRole("complementary", { name: "Dossier de audiencia" })).toBeNull();

    await user.click(trigger);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      await screen.findByRole("complementary", { name: "Dossier de audiencia" }),
    ).toBeVisible();

    await user.click(screen.getByRole("tab", { name: "Semana (L–V)" }));
    const weekCard = await screen.findByRole("button", { name: /09:00 · F-102 · Persona Uno/i });
    expect(weekCard).toBeVisible();
    expect(weekCard).toHaveTextContent("F-102");
    const weekInspector = screen.getByRole("complementary", { name: "Dossier de audiencia" });
    expect(weekInspector).toBeVisible();
    expect(within(weekInspector).getByText("Fecha de respuesta")).toBeVisible();
    expect(within(weekInspector).getByText("06-11-2026")).toBeVisible();

    await user.click(screen.getByRole("tab", { name: "Día" }));
    const dayInspector = await screen.findByRole("complementary", { name: "Dossier de audiencia" });
    expect(dayInspector).toBeVisible();
    expect(within(dayInspector).getByText("Fecha de respuesta")).toBeVisible();
    expect(within(dayInspector).getByText("06-11-2026")).toBeVisible();
    expect(screen.queryByText(/Hora · Sujeto Pasivo \/ Materia/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /Abrir ficha/i })).toBeNull();
  });

  it("muestra hasta 3 tarjetas compactas de 1 línea con folio por día en Mes y navega las excedentes en el panel sin modales", async () => {
    const user = userEvent.setup();
    const dayEvents: CalendarEvent[] = [
      {
        ...item,
        id: "d1",
        folio: "F-201",
        scheduledAt: "2026-11-10 09:00",
        sujetoPasivo: "Sujeto Uno",
      },
      {
        ...item,
        id: "d2",
        folio: "F-202",
        scheduledAt: "2026-11-10 10:00",
        sujetoPasivo: "Sujeto Dos",
      },
      {
        ...item,
        id: "d3",
        folio: "F-203",
        scheduledAt: "2026-11-10 11:00",
        sujetoPasivo: "Sujeto Tres",
      },
      {
        ...item,
        id: "d4",
        folio: "F-204",
        scheduledAt: "2026-11-10 12:00",
        sujetoPasivo: "Sujeto Cuatro",
      },
      {
        ...item,
        id: "d5",
        folio: "F-205",
        scheduledAt: "2026-11-10 15:00",
        sujetoPasivo: "Sujeto Cinco",
      },
    ];

    renderPage(new CalendarApplicationService({ list: async () => ok({ items: dayEvents }) }));

    expect(
      await screen.findByRole("button", { name: /09:00 · F-201 · Sujeto Uno/i }),
    ).toBeVisible();
    const thirdCard = screen.getByRole("button", { name: /11:00 · F-203 · Sujeto Tres/i });
    expect(thirdCard).toBeVisible();
    expect(thirdCard).toHaveTextContent("Sujeto Tres");
    expect(screen.queryByRole("button", { name: /12:00 · F-204 · Sujeto Cuatro/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /15:00 · F-205 · Sujeto Cinco/i })).toBeNull();

    const overflowButton = screen.getByRole("button", { name: "+2 más en panel →" });
    await user.click(overflowButton);

    expect(screen.queryByRole("dialog")).toBeNull();
    const inspector = screen.getByRole("complementary", { name: "Dossier de audiencia" });
    expect(within(inspector).getByText("Todas las audiencias del día")).toBeVisible();
    expect(within(inspector).getByText("F-201")).toBeVisible();
    expect(within(inspector).getByText("Sujeto Cinco")).toBeVisible();

    await user.click(
      within(inspector).getByRole("button", { name: "Siguiente audiencia del día" }),
    );
    expect(within(inspector).getByText("F-202")).toBeVisible();

    await user.click(screen.getByRole("tab", { name: "Día" }));
    const dayInspector = screen.getByRole("complementary", { name: "Dossier de audiencia" });
    expect(within(dayInspector).queryByText("Todas las audiencias del día")).toBeNull();
    expect(within(dayInspector).getByText("2 / 5")).toBeVisible();
    await user.click(within(dayInspector).getByRole("button", { name: "Siguiente registro" }));
    expect(within(dayInspector).getByText("F-203")).toBeVisible();
  });

  it("muestra estado Publicada con fecha en el panel cuando la audiencia ya fue publicada", async () => {
    const publishedItem: CalendarEvent = {
      ...item,
      id: "pub-1",
      folio: "F-301",
      published: true,
      publishedAt: "2026-11-12",
      publicationDeadline: "2026-11-20",
    };

    renderPage(
      new CalendarApplicationService({ list: async () => ok({ items: [publishedItem] }) }),
    );

    const inspector = await screen.findByRole("complementary", { name: "Dossier de audiencia" });
    expect(within(inspector).getByText("F-301")).toBeVisible();
    expect(within(inspector).getByText("Publicada")).toBeVisible();
    expect(within(inspector).getByText("Fecha de publicación")).toBeVisible();
    expect(within(inspector).getByText("12-11-2026")).toBeVisible();
    expect(within(inspector).getByText(/Publicada el 12-11-2026/)).toBeVisible();
    expect(within(inspector).queryByText("Sujeto pasivo vigente")).toBeNull();
  });

  it("permite expandir y contraer especificaciones de materia muy extensas sin romper accesibilidad", async () => {
    const user = userEvent.setup();
    const longDetail = "Detalle extenso sobre proyecto de pavimentación y mejoras viales. ".repeat(
      12,
    );
    const longItem: CalendarEvent = {
      ...item,
      id: "long-1",
      folio: "F-401",
      materia: "Celebración o modificación de contratos",
      detalleMateria: longDetail,
    };

    const { container } = renderPage(
      new CalendarApplicationService({ list: async () => ok({ items: [longItem] }) }),
    );

    const inspector = await screen.findByRole("complementary", { name: "Dossier de audiencia" });
    const expandButton = within(inspector).getByRole("button", { name: "Ver todo" });
    expect(expandButton).toHaveAttribute("aria-expanded", "false");

    await user.click(expandButton);
    const collapseButton = within(inspector).getByRole("button", { name: "Contraer" });
    expect(collapseButton).toHaveAttribute("aria-expanded", "true");

    const results = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations).toEqual([]);
  });

  it("detecta choques menores a treinta minutos y cumple axe", async () => {
    const conflict = { ...item, id: "3", scheduledAt: "2026-11-10 09:20", folio: "F-103" };
    expect(markCalendarConflicts([item, conflict]).every((event) => event.conflict)).toBe(true);
    const { container } = renderPage(
      new CalendarApplicationService({ list: async () => ok({ items: [item, conflict] }) }),
    );
    expect((await screen.findAllByText(/Choque horario/i)).length).toBeGreaterThan(0);
    const results = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
    expect(results.violations).toEqual([]);
  });

  it("permite reintentar una consulta fallida", async () => {
    const user = userEvent.setup();
    let attempts = 0;
    renderPage(
      new CalendarApplicationService({
        list: async () => {
          attempts += 1;
          return attempts === 1
            ? {
                ok: false,
                error: {
                  code: "CALENDAR_UNAVAILABLE",
                  message: "No fue posible cargar el calendario.",
                  retryable: true,
                  correlationId: "11111111-1111-4111-8111-111111111111",
                },
              }
            : ok({ items: [item] });
        },
      }),
    );
    await user.click(await screen.findByRole("button", { name: "Reintentar" }));
    expect(
      await screen.findByRole("button", { name: /09:00 · F-102 · Persona Uno/i }),
    ).toBeVisible();
  });

  it("abre directamente en la vista Día cuando recibe el parámetro ?tab=dia", async () => {
    renderPage(new CalendarApplicationService({ list: async () => ok({ items: [item] }) }), [
      "/calendario?tab=dia",
    ]);
    expect(
      await screen.findByRole("complementary", { name: "Dossier de audiencia" }),
    ).toBeVisible();
  });

  it("muestra tarjeta de próxima reunión solo cuando HOY no tiene audiencias y permite ir a ella", async () => {
    const user = userEvent.setup();
    const today = new Date();
    const futureDate = new Date(today);
    futureDate.setDate(futureDate.getDate() + 2);
    const futureIso = `${futureDate.getFullYear()}-${String(futureDate.getMonth() + 1).padStart(
      2,
      "0",
    )}-${String(futureDate.getDate()).padStart(2, "0")}`;
    const otherEmptyDate = new Date(today);
    otherEmptyDate.setDate(otherEmptyDate.getDate() + 1);

    const futureEvent: CalendarEvent = {
      ...item,
      id: "future-1",
      folio: "F-909",
      scheduledAt: `${futureIso} 10:30`,
      sujetoPasivo: "Autoridad Futura",
    };

    const mockService = new CalendarApplicationService({
      list: async (input) =>
        input.endDate >= futureIso && input.startDate <= futureIso
          ? ok({ items: [futureEvent] })
          : ok({ items: [] }),
    });

    const firstRender = render(
      <MemoryRouter initialEntries={["/calendario?tab=dia"]}>
        <AppProviders>
          <SessionProvider service={testSessionService()}>
            <SessionGate>
              <CalendarPage initialDate={otherEmptyDate} service={mockService} />
            </SessionGate>
          </SessionProvider>
        </AppProviders>
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { name: "Día sin audiencias" })).toBeVisible();
    expect(screen.queryByRole("region", { name: "Próxima reunión programada" })).toBeNull();
    firstRender.unmount();

    render(
      <MemoryRouter initialEntries={["/calendario?tab=dia"]}>
        <AppProviders>
          <SessionProvider service={testSessionService()}>
            <SessionGate>
              <CalendarPage initialDate={today} service={mockService} />
            </SessionGate>
          </SessionProvider>
        </AppProviders>
      </MemoryRouter>,
    );

    const previewSection = await screen.findByRole("region", {
      name: "Próxima reunión programada",
    });
    expect(previewSection).toBeVisible();
    expect(within(previewSection).getByText("F-909")).toBeVisible();
    expect(within(previewSection).getByText("Autoridad Futura")).toBeVisible();

    await user.click(within(previewSection).getByRole("button", { name: "Ir a próxima reunión" }));

    const inspector = await screen.findByRole("complementary", { name: "Dossier de audiencia" });
    expect(within(inspector).getByRole("heading", { name: "F-909" })).toBeVisible();
    expect(within(inspector).getByText("Autoridad Futura")).toBeVisible();
    expect(within(inspector).queryByText("Por publicar")).toBeNull();
    expect(within(inspector).queryByText("Publicación atrasada")).toBeNull();
    expect(within(inspector).queryByText("Pendiente de publicación")).toBeNull();
  });
});
