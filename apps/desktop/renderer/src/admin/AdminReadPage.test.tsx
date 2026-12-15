import { AdminApplicationService } from "@lobbycontrol/application";
import type {
  AdminAuditCreateInput,
  AdminAuditDeleteInput,
  AdminAuditUpdateInput,
  AdminReadInput,
  AdminReadResult,
  AdminUserCreateInput,
  SessionView,
} from "@lobbycontrol/contracts";
import axe from "axe-core";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { AppProviders } from "../app/App";
import { SessionGate } from "../session/SessionGate";
import { SessionProvider } from "../session/SessionContext";
import { ok, testSession, testSessionService } from "../test/session-fixture";
import { AdminReadPage } from "./AdminReadPage";

const result: AdminReadResult = {
  users: [
    {
      id: "3",
      email: "admin@maipu.cl",
      firstNames: "Admin",
      lastNames: "Prueba",
      name: "Admin Prueba",
      role: "Administrador",
      rut: "11-1",
      assistedRuts: null,
    },
  ],
  userSummary: {
    total: 3,
    administrators: 1,
    analysts: 1,
    auditors: 1,
    technicalAssistants: 0,
    sujetosPasivos: 0,
  },
  audits: [
    {
      id: "1",
      etag: "1",
      occurredAt: "2026-11-08 09:00",
      total: 4,
      entered: 1,
      accepted: 2,
      rejected: 1,
      suspended: 0,
      cancelled: 0,
      delegated: 0,
      published: 2,
      user: "Admin Prueba",
      status: "Cerrado",
    },
  ],
  auditTotal: 1,
  auditPage: 1,
  auditLimit: 10,
  auditSnapshot: {
    entered: 1,
    accepted: 2,
    rejected: 1,
    suspended: 0,
    cancelled: 0,
    delegated: 0,
    published: 2,
  },
  databaseHealth: [
    {
      database: "data",
      fileName: "data.db",
      userVersion: 1,
      bytes: 16384,
      integrity: "ok",
      foreignKeys: "ok",
      tableCount: 6,
      tables: [
        "solicitudes_sh",
        "publicadas_ph",
        "sujetos_pasivos_sph",
        "sujetos_pasivos_vigentes",
        "viajes_vh",
        "donativos_dh",
      ],
    },
    {
      database: "users",
      fileName: "users.db",
      userVersion: 1,
      bytes: 8192,
      integrity: "ok",
      foreignKeys: "ok",
      tableCount: 1,
      tables: ["usuarios"],
    },
    {
      database: "app",
      fileName: "app.db",
      userVersion: 1,
      bytes: 12288,
      integrity: "ok",
      foreignKeys: "ok",
      tableCount: 7,
      tables: [
        "auditoria_semanal",
        "bitacora_asistencias",
        "contactos_asistencia",
        "asistencia_categorias",
        "direcciones_municipales",
        "configuracion",
        "historial_sincronizaciones",
      ],
    },
    {
      database: "local",
      fileName: "local.db",
      userVersion: 2,
      bytes: 8192,
      integrity: "ok",
      foreignKeys: "ok",
      tableCount: 3,
      tables: ["alertas_gestionadas", "configuracion_local", "local_database_sync"],
    },
  ],
  inspector: {
    database: "data",
    table: "solicitudes_sh",
    availableTables: {
      data: [
        "solicitudes_sh",
        "publicadas_ph",
        "sujetos_pasivos_sph",
        "sujetos_pasivos_vigentes",
        "viajes_vh",
        "donativos_dh",
      ],
      users: ["usuarios"],
      app: [
        "auditoria_semanal",
        "bitacora_asistencias",
        "contactos_asistencia",
        "asistencia_categorias",
        "direcciones_municipales",
        "configuracion",
        "historial_sincronizaciones",
      ],
      local: ["alertas_gestionadas", "configuracion_local", "local_database_sync"],
    },
    columns: ["id_solicitud", "folio", "estado"],
    rows: [{ id_solicitud: "SOL-1", folio: "AU0022-1", estado: "Aceptada" }],
    total: 1,
    page: 1,
    limit: 10,
  },
  logs: {
    items: [
      {
        id: "log-1",
        occurredAt: "2026-11-10 10:05:00",
        code: "ERR-AUTH-01",
        severity: "auth",
        message: "Sesión validada con token [REDACTED]",
        details: "[REDACTED_PATH]",
      },
    ],
    total: 1,
    page: 1,
    limit: 10,
    summary: { total: 1, error: 0, warn: 0, auth: 1, info: 0 },
  },
  lastImport: {
    occurredAt: "2026-11-24T12:30:00-03:00",
    user: "admin@maipu.cl",
    status: "Exitoso",
    fileName: "consolidado-previo.xlsx",
    insertedCount: 15,
    updatedCount: 3,
  },
};

describe("consultas administrativas", () => {
  it("filtra usuarios y navega por auditoría, salud, seguridad, inspector y logs con accesibilidad", async () => {
    const user = userEvent.setup();
    const observed: AdminReadInput[] = [];
    const service = new AdminApplicationService({
      read: async (input) => {
        observed.push(input);
        return ok({
          ...result,
          auditPage: input.auditPage,
          auditLimit: input.auditLimit,
          inspector: {
            ...result.inspector,
            database: input.inspectorDatabase,
            table: input.inspectorTable,
            page: input.inspectorPage,
            limit: input.inspectorLimit,
          },
          logs: {
            ...result.logs,
            page: input.logPage,
            limit: input.logLimit,
          },
        });
      },
      syncStatus: async () =>
        ok({
          states: [
            {
              kind: "data",
              generation: 4,
              etag: "etag-data-4",
              sha256: "a".repeat(64),
              operationId: "7b755d32-0970-4a62-8da4-cb506159a251",
              updatedAt: "2026-11-10T10:00:00-03:00",
            },
          ],
        }),
      syncHistory: async () =>
        ok({
          items: [
            {
              id: "hist-1",
              kind: "data",
              direction: "pull",
              state: "confirmed",
              generation: 4,
              etag: "etag-data-4",
              sha256: "a".repeat(64),
              operationId: "7b755d32-0970-4a62-8da4-cb506159a251",
              createdAt: "2026-11-10T10:00:00-03:00",
            },
          ],
          hasMore: false,
        }),
      credentialStatus: async () =>
        ok({
          publisherEmail: "publicador@maipu.cl",
          encryptionAvailable: true,
          credentialReady: true,
          credentialBusy: false,
          keyId: "principal-2026",
          fingerprint: "4252e4a4e81515c780f52894ad3865d23116405a3b1e623c398eb9c4187bba18",
        }),
    });
    const admin: SessionView = { ...testSession, role: "Administrador" };
    const { container } = render(
      <MemoryRouter>
        <AppProviders>
          <SessionProvider
            service={testSessionService({
              login: async () => ok(admin),
              session: async () => ok(admin),
            })}
          >
            <SessionGate>
              <AdminReadPage service={service} />
            </SessionGate>
          </SessionProvider>
        </AppProviders>
      </MemoryRouter>,
    );
    expect(await screen.findAllByText("Gen #4")).not.toHaveLength(0);
    expect(screen.getByText("15 nuevos")).toBeVisible();
    expect(screen.getByText(/consolidado-previo\.xlsx · 24-11-2026 12:30/)).toBeVisible();
    expect(screen.getByText("Descarga")).toBeVisible();
    expect(screen.getByText("Confirmado")).toBeVisible();

    await user.click(screen.getByRole("tab", { name: /Control Semanal/i }));
    expect(screen.getByText("Admin Prueba")).toBeVisible();
    expect(screen.getByRole("region", { name: "Valores actuales del sistema" })).toBeVisible();
    expect(screen.getByRole("region", { name: "Evolución histórica mensual" })).toBeVisible();
    expect(screen.getByRole("region", { name: "Progresión Mensual" })).toBeVisible();
    expect(screen.getByRole("region", { name: "Registro Histórico Semanal" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Progresión Mensual (Cierres)" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Desglose Mensual por Estado" })).toBeVisible();
    const toggleMonthly = screen.getByRole("button", {
      name: /Progresión Mensual \(Cierres de mes\)/i,
    });
    expect(toggleMonthly).toHaveAttribute("aria-expanded", "false");
    await user.click(toggleMonthly);
    expect(toggleMonthly).toHaveAttribute("aria-expanded", "true");
    expect(screen.getAllByText("nov-26").length).toBeGreaterThanOrEqual(1);

    await user.click(screen.getByRole("tab", { name: /Usuarios/i }));
    expect(screen.getByText("admin@maipu.cl")).toBeVisible();
    expect(screen.getByText("Analistas / Auditores")).toBeVisible();
    await user.type(screen.getByPlaceholderText("Buscar usuario..."), "admin");
    await user.click(screen.getByRole("button", { name: "+ Rol" }));
    await user.click(screen.getByRole("combobox", { name: "Rol" }));
    await user.click(await screen.findByRole("option", { name: "Administrador" }));
    await waitFor(() =>
      expect(observed.at(-1)).toMatchObject({ userSearch: "admin", role: "Administrador" }),
    );

    await user.click(screen.getByRole("tab", { name: /Base de Datos/i }));
    expect(screen.getByRole("region", { name: "Salud de bases de datos" })).toBeVisible();
    expect(screen.getByText("AU0022-1")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Base de datos: data.db" }));
    await user.click(screen.getByRole("combobox", { name: "Base de datos" }));
    await user.click(await screen.findByRole("option", { name: "users.db" }));
    await waitFor(() =>
      expect(observed.at(-1)).toMatchObject({
        inspectorDatabase: "users",
        inspectorTable: "usuarios",
      }),
    );

    await user.click(screen.getByRole("tab", { name: /Seguridad/i }));
    expect(screen.getByText("publicador@maipu.cl")).toBeVisible();
    expect(screen.getByText("Lista para publicar")).toBeVisible();
    expect(screen.getByText("Firma digital activa")).toBeVisible();

    await user.click(screen.getByRole("tab", { name: /Logs/i }));
    expect(screen.getByText("ERR-AUTH-01")).toBeVisible();
    const logTrigger = screen.getByRole("button", { name: "10-11-2026 10:05:00" });
    await user.click(logTrigger);
    expect(await screen.findByRole("complementary", { name: /Evento ERR-AUTH-01/i })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Cerrar panel" }));
    expect(screen.queryByRole("complementary", { name: /Evento ERR-AUTH-01/i })).toBeNull();

    await user.click(screen.getByRole("tab", { name: /Sincronizaciones/i }));
    expect(screen.getAllByText("Gen #4").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Descarga")).toBeVisible();
    expect(screen.getByText("Confirmado")).toBeVisible();
    expect(
      (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations,
    ).toEqual([]);
  }, 15000);

  it("crea, edita y maneja conflictos de concurrencia ETag en controles de auditoría semanal", async () => {
    const user = userEvent.setup();
    const readPayloads: AdminReadInput[] = [];
    const createdPayloads: AdminAuditCreateInput[] = [];
    const updatedPayloads: AdminAuditUpdateInput[] = [];
    const deletedPayloads: AdminAuditDeleteInput[] = [];
    const service = new AdminApplicationService({
      read: async (input) => {
        readPayloads.push(input);
        return ok(result);
      },
      syncStatus: async () => ok({ states: [] }),
      syncHistory: async () => ok({ items: [], hasMore: false }),
      credentialStatus: async () =>
        ok({
          publisherEmail: "publicador@maipu.cl",
          encryptionAvailable: true,
          credentialReady: true,
          credentialBusy: false,
          keyId: "principal-2026",
          fingerprint: "4252e4a4e81515c780f52894ad3865d23116405a3b1e623c398eb9c4187bba18",
        }),
      createAudit: async (input) => {
        createdPayloads.push(input);
        return ok({
          operationId: "22222222-2222-4222-8222-222222222201",
          committed: true,
          etag: "1",
          audit: {
            id: "2",
            etag: "1",
            occurredAt: input.occurredAt,
            total:
              input.entered +
              input.accepted +
              input.rejected +
              input.suspended +
              input.cancelled +
              input.delegated,
            entered: input.entered,
            accepted: input.accepted,
            rejected: input.rejected,
            suspended: input.suspended,
            cancelled: input.cancelled,
            delegated: input.delegated,
            published: input.published,
            user: "Admin Prueba",
            status: input.status,
          },
        });
      },
      updateAudit: async (input) => {
        updatedPayloads.push(input);
        return ok({
          operationId: "22222222-2222-4222-8222-222222222202",
          committed: true,
          etag: "2",
          audit: {
            id: input.id,
            etag: "2",
            occurredAt: input.occurredAt,
            total:
              input.entered +
              input.accepted +
              input.rejected +
              input.suspended +
              input.cancelled +
              input.delegated,
            entered: input.entered,
            accepted: input.accepted,
            rejected: input.rejected,
            suspended: input.suspended,
            cancelled: input.cancelled,
            delegated: input.delegated,
            published: input.published,
            user: "Admin Prueba",
            status: input.status,
          },
        });
      },
      deleteAudit: async (input) => {
        deletedPayloads.push(input);
        return {
          ok: false,
          correlationId: "22222222-2222-4222-8222-222222222203",
          error: {
            code: "PUBLICATION_CONFLICT",
            message: "El control semanal fue modificado por otro operador (ETag actual: 5).",
            retryable: true,
            correlationId: "22222222-2222-4222-8222-222222222203",
          },
        };
      },
    });
    const admin: SessionView = { ...testSession, role: "Administrador" };
    const { container } = render(
      <MemoryRouter>
        <AppProviders>
          <SessionProvider
            service={testSessionService({
              login: async () => ok(admin),
              session: async () => ok(admin),
            })}
          >
            <SessionGate>
              <AdminReadPage service={service} />
            </SessionGate>
          </SessionProvider>
        </AppProviders>
      </MemoryRouter>,
    );
    await user.click(await screen.findByRole("tab", { name: /Control Semanal/i }));

    await user.click(screen.getByRole("button", { name: "Registrar control semanal" }));
    const fillCounts = async (counts: {
      entered: number;
      accepted: number;
      rejected: number;
      suspended: number;
      cancelled: number;
      delegated: number;
      published: number;
    }) => {
      const entries = [
        [/Ingresadas/, counts.entered],
        [/Aceptadas/, counts.accepted],
        [/Rechazadas/, counts.rejected],
        [/Suspendidas/, counts.suspended],
        [/Canceladas/, counts.cancelled],
        [/Encomendadas/, counts.delegated],
        [/Publicadas/, counts.published],
      ] as const;
      for (const [labelPattern, value] of entries) {
        const input = screen.getByLabelText(labelPattern);
        await user.clear(input);
        await user.type(input, String(value));
      }
    };
    await fillCounts({
      entered: 1,
      accepted: 2,
      rejected: 1,
      suspended: 0,
      cancelled: 0,
      delegated: 0,
      published: 2,
    });
    await user.selectOptions(screen.getByLabelText("Estado del control"), "Cerrado");
    await user.click(screen.getByRole("button", { name: "Guardar control semanal" }));
    await waitFor(() =>
      expect(createdPayloads.at(-1)).toMatchObject({
        entered: 1,
        accepted: 2,
        rejected: 1,
        published: 2,
        status: "Cerrado",
      }),
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Control semanal registrado correctamente.",
    );

    await user.click(screen.getByRole("button", { name: "Editar control semanal 1" }));
    await user.selectOptions(screen.getByLabelText("Estado del control"), "En revisión");
    await user.click(screen.getByRole("button", { name: "Guardar control semanal" }));
    await waitFor(() =>
      expect(updatedPayloads.at(-1)).toMatchObject({
        id: "1",
        expectedEtag: "1",
        status: "En revisión",
      }),
    );

    await user.click(screen.getByRole("button", { name: "Eliminar control semanal 1" }));
    const deleteDialog = screen.getByRole("dialog");
    expect(deleteDialog).toHaveTextContent(/¿Eliminar el control semanal/);
    await user.click(within(deleteDialog).getByRole("button", { name: "Eliminar" }));
    await waitFor(() =>
      expect(deletedPayloads.at(-1)).toEqual({
        id: "1",
        expectedEtag: "1",
      }),
    );
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Conflicto de concurrencia detectado",
    );
    await waitFor(() => expect(readPayloads[0]).toMatchObject({ skipRemoteSync: true }));
    await waitFor(() => expect(readPayloads.at(-1)).toMatchObject({ forceSync: true }));
    const readsBeforeReload = readPayloads.length;
    await user.click(screen.getByRole("button", { name: "Recargar" }));
    await waitFor(() => expect(readPayloads.length).toBeGreaterThan(readsBeforeReload));
    expect(readPayloads.at(-1)).toMatchObject({ forceSync: true });
    expect(
      (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations,
    ).toEqual([]);
  });

  it("importa un libro Excel mediante FileGrant de un solo uso en la pestaña de sincronización", async () => {
    const user = userEvent.setup();
    const importGrantIds: string[] = [];
    const service = new AdminApplicationService({
      read: async () => ok(result),
      syncStatus: async () => ok({ states: [] }),
      syncHistory: async () => ok({ items: [], hasMore: false }),
      credentialStatus: async () =>
        ok({
          publisherEmail: "publicador@maipu.cl",
          encryptionAvailable: true,
          credentialReady: true,
          credentialBusy: false,
          keyId: "principal-2026",
          fingerprint: "4252e4a4e81515c780f52894ad3865d23116405a3b1e623c398eb9c4187bba18",
        }),
      selectOpenFile: async () =>
        ok({
          cancelled: false,
          grantId: "99999999-9999-4999-8999-999999999999",
          fileName: "consolidado-lobby.xlsx",
        }),
      importData: async (input) => {
        importGrantIds.push(input.grantId);
        return ok({
          operationId: "88888888-8888-4888-8888-888888888888",
          committed: true,
          generationId: "gen-import-1",
          sha256: "a".repeat(64),
          stats: {
            sh: { inserts: 12, updates: 3, skipped: 0, deletes: 0 },
            ph: { inserts: 8, updates: 0, skipped: 0, deletes: 0 },
            sph: { inserts: 5, updates: 1, skipped: 0, deletes: 0 },
            vh: { inserts: 2, updates: 0, skipped: 0, deletes: 0 },
            dh: { inserts: 1, updates: 0, skipped: 0, deletes: 0 },
            sisph: { inserts: 3, updates: 0, skipped: 0, deletes: 0 },
          },
        });
      },
    });
    const admin: SessionView = { ...testSession, role: "Administrador" };
    const { container } = render(
      <MemoryRouter>
        <AppProviders>
          <SessionProvider
            service={testSessionService({
              login: async () => ok(admin),
              session: async () => ok(admin),
            })}
          >
            <SessionGate>
              <AdminReadPage service={service} />
            </SessionGate>
          </SessionProvider>
        </AppProviders>
      </MemoryRouter>,
    );
    await user.click(await screen.findByRole("button", { name: "Importar libro Excel (.xlsx)" }));
    expect(await screen.findByRole("dialog", { name: /Importar libro Excel/i })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Seleccionar archivo (.xlsx)" }));
    expect(await screen.findByText("consolidado-lobby.xlsx")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Confirmar importación" }));
    await waitFor(() => expect(importGrantIds).toEqual(["99999999-9999-4999-8999-999999999999"]));
    expect(
      await screen.findByText(/Importación completada \(consolidado-lobby\.xlsx\)/),
    ).toBeVisible();
    expect(screen.getByText(/\+12 nuevos · 3 act\./)).toBeVisible();
    expect(
      (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations,
    ).toEqual([]);
    await user.click(screen.getAllByRole("button", { name: "Cerrar" })[0]!);
  });

  it("crea un usuario con selección validada de sujeto pasivo y accesibilidad", async () => {
    const user = userEvent.setup();
    const created: AdminUserCreateInput[] = [];
    const service = new AdminApplicationService({
      read: async () => ok(result),
      searchSubjects: async () =>
        ok({
          items: [{ rut: "22-2", name: "Persona Dos", currentCount: 0, expiredCount: 1 }],
        }),
      createUser: async (input) => {
        created.push(input);
        return ok({
          operationId: "88888888-8888-4888-8888-888888888888",
          committed: true,
          requiresLogin: false,
          user: {
            id: "4",
            email: input.email,
            firstNames: input.firstNames,
            lastNames: input.lastNames,
            name: `${input.firstNames} ${input.lastNames ?? ""}`.trim(),
            role: input.role,
            rut: input.rut,
            assistedRuts: input.assistedRuts,
          },
        });
      },
    });
    const admin: SessionView = { ...testSession, role: "Administrador", canPublish: true };
    const { container } = render(
      <MemoryRouter>
        <AppProviders>
          <SessionProvider
            service={testSessionService({
              login: async () => ok(admin),
              session: async () => ok(admin),
            })}
          >
            <SessionGate>
              <AdminReadPage service={service} />
            </SessionGate>
          </SessionProvider>
        </AppProviders>
      </MemoryRouter>,
    );
    await user.click(await screen.findByRole("tab", { name: /Usuarios/i }));
    await user.click(await screen.findByRole("button", { name: "Agregar usuario" }));
    await user.type(screen.getByLabelText("Correo electrónico"), "nuevo@maipu.cl");
    await user.type(screen.getByLabelText("Nombres"), "Usuario");
    await user.type(screen.getByLabelText("Apellidos"), "Nuevo");
    await user.type(screen.getByLabelText(/RUT/i), "22");
    await user.click(await screen.findByRole("button", { name: /Persona Dos · 22-2/ }));
    await user.click(screen.getByRole("button", { name: "Guardar usuario" }));
    await waitFor(() =>
      expect(created).toEqual([
        {
          email: "nuevo@maipu.cl",
          firstNames: "Usuario",
          lastNames: "Nuevo",
          role: "Analista",
          rut: "22-2",
          assistedRuts: null,
        },
      ]),
    );
    expect(await screen.findByRole("status")).toHaveTextContent("Usuario creado.");
    expect(
      (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations,
    ).toEqual([]);
  });

  it("respalda la base elegida con destino concedido por el selector nativo", async () => {
    const user = userEvent.setup();
    const selected: unknown[] = [];
    const backedUp: unknown[] = [];
    const service = new AdminApplicationService({
      read: async () => ok(result),
      syncStatus: async () => ok({ states: [] }),
      syncHistory: async () => ok({ items: [], hasMore: false }),
      credentialStatus: async () =>
        ok({
          publisherEmail: "publicador@maipu.cl",
          encryptionAvailable: true,
          credentialReady: true,
          credentialBusy: false,
          keyId: "principal-2026",
          fingerprint: "4252e4a4e81515c780f52894ad3865d23116405a3b1e623c398eb9c4187bba18",
        }),
      selectBackupTarget: async (input) => {
        selected.push(input);
        return ok({
          cancelled: false,
          grantId: "99999999-9999-4999-8999-999999999999",
          fileName: "respaldo-data.db",
        });
      },
      backupDatabase: async (input) => {
        backedUp.push(input);
        return ok({
          operationId: "88888888-8888-4888-8888-888888888888",
          committed: true,
          artifactId: "artifact_1",
        });
      },
    });
    const admin: SessionView = { ...testSession, role: "Administrador" };
    render(
      <MemoryRouter>
        <AppProviders>
          <SessionProvider
            service={testSessionService({
              login: async () => ok(admin),
              session: async () => ok(admin),
            })}
          >
            <SessionGate>
              <AdminReadPage service={service} />
            </SessionGate>
          </SessionProvider>
        </AppProviders>
      </MemoryRouter>,
    );
    await user.click(await screen.findByRole("tab", { name: /Base de Datos/i }));
    await user.click(screen.getByRole("button", { name: "Respaldar data.db" }));
    await waitFor(() =>
      expect(backedUp).toEqual([
        { grantId: "99999999-9999-4999-8999-999999999999", database: "data" },
      ]),
    );
    expect(selected).toEqual([{ purpose: "database-backup", defaultName: "respaldo-data.db" }]);
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Respaldo creado: respaldo-data.db",
    );
  });

  it("actualiza snapshots firmados de Lobby y usuarios con confirmación y rol administrador", async () => {
    const user = userEvent.setup();
    const syncUsers = vi.fn(async () =>
      ok({
        operationId: "88888888-8888-4888-8888-888888888888",
        kind: "users" as const,
        generation: 5,
        sha256: "a".repeat(64),
        etag: "users-etag-5",
        confirmed: true as const,
      }),
    );
    const syncData = vi.fn(async () =>
      ok({
        operationId: "77777777-7777-4777-8777-777777777777",
        kind: "data" as const,
        generation: 7,
        sha256: "b".repeat(64),
        etag: "data-etag-7",
        confirmed: true as const,
      }),
    );
    const service = new AdminApplicationService({
      read: async () => ok(result),
      syncData,
      syncUsers,
      syncStatus: async () => ok({ states: [] }),
      syncHistory: async () => ok({ items: [], hasMore: false }),
      credentialStatus: async () =>
        ok({
          publisherEmail: "publicador@maipu.cl",
          encryptionAvailable: true,
          credentialReady: true,
          credentialBusy: false,
          keyId: "principal-2026",
          fingerprint: "4252e4a4e81515c780f52894ad3865d23116405a3b1e623c398eb9c4187bba18",
        }),
    });
    const admin: SessionView = {
      ...testSession,
      role: "Administrador",
      canPublish: false,
    };
    const { container } = render(
      <MemoryRouter>
        <AppProviders>
          <SessionProvider
            service={testSessionService({
              login: async () => ok(admin),
              session: async () => ok(admin),
            })}
          >
            <SessionGate>
              <AdminReadPage service={service} />
            </SessionGate>
          </SessionProvider>
        </AppProviders>
      </MemoryRouter>,
    );
    await user.click(await screen.findByRole("button", { name: "Actualizar users.db" }));
    const usersSyncDialog = screen.getByRole("dialog");
    expect(usersSyncDialog).toHaveTextContent(/users\.db desde SharePoint/);
    await user.click(within(usersSyncDialog).getByRole("button", { name: "Actualizar users.db" }));
    await waitFor(() => expect(syncUsers).toHaveBeenCalledOnce());
    expect(await screen.findByRole("status")).toHaveTextContent(
      "Base de usuarios actualizada desde SharePoint.",
    );
    await user.click(await screen.findByRole("button", { name: "Actualizar data.db" }));
    const dataSyncDialog = screen.getByRole("dialog");
    expect(dataSyncDialog).toHaveTextContent(/data\.db desde SharePoint/);
    await user.click(within(dataSyncDialog).getByRole("button", { name: "Actualizar data.db" }));
    await waitFor(() => expect(syncData).toHaveBeenCalledOnce());
    expect(await screen.findByText("Base de Lobby actualizada desde SharePoint.")).toBeVisible();
    expect(
      (await axe.run(container, { rules: { "color-contrast": { enabled: false } } })).violations,
    ).toEqual([]);
  });

  it("advierte discrepancias en el control semanal y bloquea el estado Cerrado hasta coincidir con el sistema", async () => {
    const user = userEvent.setup();
    const createdPayloads: AdminAuditCreateInput[] = [];
    const updatedPayloads: AdminAuditUpdateInput[] = [];
    const baseAudit = result.audits[0]!;
    const customResult: AdminReadResult = {
      ...result,
      audits: [
        {
          ...baseAudit,
          id: "10",
          occurredAt: "2026-11-30 16:28",
          entered: 0,
          total: 3,
          status: "En revisión",
        },
        {
          ...baseAudit,
          entered: 0,
          total: 3,
          status: "Cerrado",
        },
      ],
    };
    const service = new AdminApplicationService({
      read: async () => ok(customResult),
      syncStatus: async () => ok({ states: [] }),
      syncHistory: async () => ok({ items: [], hasMore: false }),
      credentialStatus: async () =>
        ok({
          publisherEmail: "publicador@maipu.cl",
          encryptionAvailable: true,
          credentialReady: true,
          credentialBusy: false,
          keyId: "principal-2026",
          fingerprint: "4252e4a4e81515c780f52894ad3865d23116405a3b1e623c398eb9c4187bba18",
        }),
      createAudit: async (input) => {
        createdPayloads.push(input);
        return ok({
          operationId: "22222222-2222-4222-8222-222222222211",
          committed: true,
          etag: "2",
          audit: {
            ...baseAudit,
            id: "2",
            etag: "2",
            occurredAt: input.occurredAt,
            total:
              input.entered +
              input.accepted +
              input.rejected +
              input.suspended +
              input.cancelled +
              input.delegated,
            entered: input.entered,
            accepted: input.accepted,
            rejected: input.rejected,
            suspended: input.suspended,
            cancelled: input.cancelled,
            delegated: input.delegated,
            published: input.published,
            status: input.status,
          },
        });
      },
      updateAudit: async (input) => {
        updatedPayloads.push(input);
        return ok({
          operationId: "22222222-2222-4222-8222-222222222212",
          committed: true,
          etag: "3",
          audit: {
            ...baseAudit,
            id: input.id,
            etag: "3",
            occurredAt: input.occurredAt,
            total:
              input.entered +
              input.accepted +
              input.rejected +
              input.suspended +
              input.cancelled +
              input.delegated,
            entered: input.entered,
            accepted: input.accepted,
            rejected: input.rejected,
            suspended: input.suspended,
            cancelled: input.cancelled,
            delegated: input.delegated,
            published: input.published,
            status: input.status,
          },
        });
      },
    });
    const admin: SessionView = { ...testSession, role: "Administrador" };

    render(
      <MemoryRouter>
        <AppProviders>
          <SessionProvider
            service={testSessionService({
              login: async () => ok(admin),
              session: async () => ok(admin),
            })}
          >
            <SessionGate>
              <AdminReadPage service={service} />
            </SessionGate>
          </SessionProvider>
        </AppProviders>
      </MemoryRouter>,
    );

    await user.click(await screen.findByRole("tab", { name: /Control Semanal/i }));
    await user.click(screen.getByRole("button", { name: "Registrar control semanal" }));

    // Al abrir un nuevo control semanal los campos numéricos inician vacíos y Cerrado está bloqueado
    const statusSelect = screen.getByLabelText("Estado del control") as HTMLSelectElement;
    const closedOption = screen.getByRole("option", { name: /Cerrado/ }) as HTMLOptionElement;
    const enteredInput = screen.getByLabelText(/Ingresadas/) as HTMLInputElement;
    expect(enteredInput.value).toBe("");
    expect(statusSelect.value).toBe("En revisión");
    expect(closedOption.disabled).toBe(true);
    expect(screen.getByText("Completa los campos")).toBeVisible();

    const fillModalCounts = async (enteredVal: number) => {
      const pairs = [
        [/Ingresadas/, enteredVal],
        [/Aceptadas/, 2],
        [/Rechazadas/, 1],
        [/Suspendidas/, 0],
        [/Canceladas/, 0],
        [/Encomendadas/, 0],
        [/Publicadas/, 2],
      ] as const;
      for (const [pattern, val] of pairs) {
        const input = screen.getByLabelText(pattern);
        await user.clear(input);
        await user.type(input, String(val));
      }
    };

    await fillModalCounts(4);

    expect(screen.getByText("Discrepancia: +3")).toBeVisible();
    expect(
      screen.getByText("Los valores ingresados no coinciden con el registro actual del sistema."),
    ).toBeVisible();
    expect(closedOption.disabled).toBe(true);
    expect(statusSelect.value).toBe("En revisión");

    await user.click(screen.getByRole("button", { name: "Guardar control semanal" }));
    await waitFor(() =>
      expect(createdPayloads.at(-1)).toMatchObject({
        entered: 4,
        status: "En revisión",
      }),
    );

    await user.click(screen.getByRole("button", { name: "Registrar control semanal" }));
    await fillModalCounts(4);
    expect((screen.getByRole("option", { name: /Cerrado/ }) as HTMLOptionElement).disabled).toBe(
      true,
    );
    const enteredAgain = screen.getByLabelText(/Ingresadas/);
    await user.clear(enteredAgain);
    await user.type(enteredAgain, "1");
    expect(screen.getByText("Cuadra con el sistema")).toBeVisible();
    const reenabledClosed = screen.getByRole("option", { name: /Cerrado/ }) as HTMLOptionElement;
    expect(reenabledClosed.disabled).toBe(false);
    await user.selectOptions(screen.getByLabelText("Estado del control"), "Cerrado");
    await user.click(screen.getByRole("button", { name: "Guardar control semanal" }));
    await waitFor(() =>
      expect(createdPayloads.at(-1)).toMatchObject({
        entered: 1,
        status: "Cerrado",
      }),
    );

    // Un corte histórico ya Cerrado no bloquea edición por diferencias frente al snapshot actual
    await user.click(screen.getByRole("button", { name: "Editar control semanal 1" }));
    expect(
      screen.queryByText("Los valores ingresados no coinciden con el registro actual del sistema."),
    ).toBeNull();
    expect((screen.getByRole("option", { name: /Cerrado/ }) as HTMLOptionElement).disabled).toBe(
      false,
    );
    await user.click(screen.getByRole("button", { name: "Cancelar" }));

    // Un corte abierto de una fecha anterior (ej. ayer) sí se puede pasar a Cerrado aunque difiera de hoy
    await user.click(screen.getByRole("button", { name: "Editar control semanal 10" }));
    expect(screen.getByText(/Control de fecha anterior \(2026-11-30\)/)).toBeVisible();
    expect((screen.getByRole("option", { name: /Cerrado/ }) as HTMLOptionElement).disabled).toBe(
      false,
    );
    await user.selectOptions(screen.getByLabelText("Estado del control"), "Cerrado");
    await user.click(screen.getByRole("button", { name: "Guardar control semanal" }));
    await waitFor(() =>
      expect(updatedPayloads.at(-1)).toMatchObject({
        id: "10",
        status: "Cerrado",
      }),
    );
  }, 15_000);
});
