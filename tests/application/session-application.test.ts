import { describe, expect, test } from "vitest";
import {
  ApplicationError,
  CalendarApplicationService,
  DashboardApplicationService,
  DonativosApplicationService,
  PublicadasApplicationService,
  SessionApplicationService,
  SolicitudesApplicationService,
  SujetosPasivosApplicationService,
  ViajesApplicationService,
  type SessionGateway,
} from "@lobbycontrol/application";
import type { ResultEnvelope, SessionView } from "@lobbycontrol/contracts";

const correlationId = "11111111-1111-4111-8111-111111111111";
const session: SessionView = {
  email: "persona@maipu.cl",
  displayName: "Persona Prueba",
  role: "Analista",
  representation: null,
  canPublish: false,
  expiresAt: "2030-01-01T12:00:00.000Z",
};

function ok<T>(data: T): ResultEnvelope<T> {
  return { ok: true, data, correlationId };
}

function gateway(overrides: Partial<SessionGateway> = {}): SessionGateway {
  return {
    login: async () => ok(session),
    logout: async () => ok({ operationId: correlationId, committed: true }),
    session: async () => ok(null),
    extend: async () => ok({ expiresAt: "2030-01-01T13:00:00.000Z" }),
    directoryStatus: async () => ok({ initialized: true, state: "ready", userCount: 4 }),
    representations: async () => ok([{ rut: "11-1", name: "Persona Uno" }]),
    switchRepresentation: async (input) =>
      ok({
        ...session,
        representation:
          input.targetRut && input.targetName
            ? { rut: input.targetRut, name: input.targetName }
            : null,
      }),
    cancel: async () => ok({ cancelled: true, committed: false }),
    ...overrides,
  };
}

describe("caso de uso de sesión", () => {
  test("carga directorio y sesión en un único bootstrap", async () => {
    const service = new SessionApplicationService(gateway({ session: async () => ok(session) }));
    await expect(service.bootstrap()).resolves.toEqual({
      directory: { initialized: true, state: "ready", userCount: 4 },
      session,
    });
  });

  test("conserva el requestId al iniciar y cancelar login", async () => {
    const observed: string[] = [];
    const service = new SessionApplicationService(
      gateway({
        login: async (requestId) => {
          observed.push(requestId);
          return ok(session);
        },
        cancel: async (requestId) => {
          observed.push(requestId);
          return ok({ cancelled: true, committed: false });
        },
      }),
    );
    await service.login(correlationId);
    await service.cancelLogin(correlationId);
    expect(observed).toEqual([correlationId, correlationId]);
  });

  test("renueva expiración sin cambiar identidad ni autorización", async () => {
    const service = new SessionApplicationService(gateway());
    await expect(service.extend(session)).resolves.toEqual({
      ...session,
      expiresAt: "2030-01-01T13:00:00.000Z",
    });
  });

  test("cambia y restablece representación mediante DTO estricto", async () => {
    const service = new SessionApplicationService(gateway());
    await expect(
      service.switchRepresentation({ rut: "11-1", name: "Persona Uno" }),
    ).resolves.toMatchObject({ representation: { rut: "11-1", name: "Persona Uno" } });
    await expect(service.switchRepresentation(null)).resolves.toMatchObject({
      representation: null,
    });
  });

  test("traduce el error público sin exponer detalles internos", async () => {
    const service = new SessionApplicationService(
      gateway({
        login: async () => ({
          ok: false,
          error: {
            code: "AUTH_NETWORK_UNAVAILABLE",
            message: "No fue posible iniciar sesión.",
            retryable: true,
            correlationId,
          },
        }),
      }),
    );
    await expect(service.login(correlationId)).rejects.toEqual(
      new ApplicationError(
        "AUTH_NETWORK_UNAVAILABLE",
        "No fue posible iniciar sesión.",
        true,
        correlationId,
      ),
    );
  });
});

describe("caso de uso del escritorio", () => {
  test("entrega el resumen validado por el gateway", async () => {
    const summary = {
      users: 3,
      solicitudes: 4,
      receivedRequests: 1,
      todayHearings: 2,
      publishedHearings: 2,
      sujetosPasivos: 2,
    };
    const service = new DashboardApplicationService({ summary: async () => ok(summary) });
    await expect(service.loadSummary()).resolves.toEqual(summary);
  });

  test("conserva el error público del resumen", async () => {
    const service = new DashboardApplicationService({
      summary: async () => ({
        ok: false,
        error: {
          code: "DASHBOARD_UNAVAILABLE",
          message: "No fue posible cargar el resumen del escritorio.",
          retryable: true,
          correlationId,
        },
      }),
    });
    await expect(service.loadSummary()).rejects.toMatchObject({
      code: "DASHBOARD_UNAVAILABLE",
      retryable: true,
    });
  });
});

describe("caso de uso de donativos", () => {
  test("entrega la página y sus estadísticas", async () => {
    const page = {
      items: [],
      total: 0,
      page: 1,
      limit: 10,
      summary: { totalDonations: 0, totalSubjects: 0, totalSources: 0, currentYearDonations: 0 },
    };
    const service = new DonativosApplicationService({ list: async () => ok(page) });
    await expect(
      service.list({
        page: 1,
        limit: 10,
        sujetoPasivo: "",
        position: "",
        source: "",
        type: "",
        occasion: "",
        validity: "all",
        dateFrom: "",
        dateTo: "",
      }),
    ).resolves.toEqual(page);
  });
});

describe("caso de uso de sujetos pasivos", () => {
  test("entrega el directorio paginado", async () => {
    const page = {
      items: [],
      total: 0,
      page: 1,
      limit: 10,
      summary: { totalSubjects: 0, currentSubjects: 0, expiredSubjects: 0, uniquePositions: 0 },
    };
    const service = new SujetosPasivosApplicationService({ list: async () => ok(page) });
    await expect(
      service.list({
        page: 1,
        limit: 10,
        search: "",
        validity: "all",
        dateType: "incorporation",
        dateFrom: "",
        dateTo: "",
      }),
    ).resolves.toEqual(page);
  });
});

describe("caso de uso de solicitudes", () => {
  test("entrega la página tipada del gateway", async () => {
    const page = { items: [], total: 0, page: 1, limit: 10 };
    const service = new SolicitudesApplicationService({ list: async () => ok(page) });
    await expect(
      service.list({
        page: 1,
        limit: 10,
        folio: "",
        sujetoPasivo: "",
        sujetoActivo: "",
        materia: "",
        status: "",
        validity: "all",
        dateFrom: "",
        dateTo: "",
      }),
    ).resolves.toEqual(page);
  });
});

describe("caso de uso de calendario", () => {
  test("entrega los eventos tipados del rango", async () => {
    const events = { items: [] };
    const service = new CalendarApplicationService({ list: async () => ok(events) });
    await expect(
      service.list({
        startDate: "2026-11-01",
        endDate: "2026-11-30",
        search: "",
        validity: "all",
      }),
    ).resolves.toEqual(events);
  });
});

describe("caso de uso de audiencias publicadas", () => {
  test("entrega la página del gateway", async () => {
    const page = { items: [], total: 0, page: 1, limit: 10 };
    const service = new PublicadasApplicationService({ list: async () => ok(page) });
    await expect(
      service.list({
        page: 1,
        limit: 10,
        folio: "",
        sujetoPasivo: "",
        sujetoActivo: "",
        materia: "",
        status: "",
        validity: "all",
        dateFrom: "",
        dateTo: "",
      }),
    ).resolves.toEqual(page);
  });
});

describe("caso de uso de viajes", () => {
  test("entrega la página y sus estadísticas", async () => {
    const page = {
      items: [],
      total: 0,
      page: 1,
      limit: 10,
      summary: {
        totalTravels: 0,
        totalInvestment: 0,
        internalFunding: 0,
        externalFunding: 0,
        totalSubjects: 0,
      },
    };
    const service = new ViajesApplicationService({ list: async () => ok(page) });
    await expect(
      service.list({
        page: 1,
        limit: 10,
        sujetoPasivo: "",
        position: "",
        funder: "",
        destination: "",
        validity: "all",
        dateFrom: "",
        dateTo: "",
      }),
    ).resolves.toEqual(page);
  });
});
