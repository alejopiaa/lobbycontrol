import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  adminReadInputSchema,
  calendarEventsSchema,
  helpdeskReadInputSchema,
  helpdeskReadResultSchema,
  solicitudListInputSchema,
  solicitudListPageSchema,
  solicitudTabCountsInputSchema,
  solicitudTabCountsSchema,
} from "@lobbycontrol/contracts";
import {
  DATABASE_NAMES,
  PersistenceService,
  executePersistenceRequest,
  generateExcelWorkbookFile,
  generateMultiSheetExcelWorkbookFile,
  generateStructuredPdfFile,
  neutralizeSpreadsheetFormula,
  readExcelWorkbookFile,
  parsePersistenceRequest,
  type DatabaseName,
} from "@lobbycontrol/persistence";
import { migrationsFor } from "../../packages/persistence/src/migrations/index.js";

const temporaryDirectories: string[] = [];

function temporary(): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "lobby-application-dashboard-"));
  temporaryDirectories.push(directory);
  return directory;
}

function sources(directory: string): Record<DatabaseName, string> {
  fs.mkdirSync(directory, { recursive: true });
  const result = {} as Record<DatabaseName, string>;
  for (const name of DATABASE_NAMES) {
    const file = path.join(directory, `${name}.db`);
    const database = new DatabaseSync(file);
    database.exec("PRAGMA foreign_keys=ON; CREATE TABLE fixture(id INTEGER PRIMARY KEY);");
    if (name === "data") {
      database.exec(`
        CREATE TABLE sujetos_pasivos_sph (
          id_sujeto_lobby INTEGER PRIMARY KEY,
          rut TEXT UNIQUE NOT NULL,
          nombre TEXT NOT NULL,
          cargo TEXT,
          tipo TEXT,
          fecha_incorporacion TEXT,
          fecha_termino TEXT
        );
        CREATE TABLE solicitudes_sh (
          id INTEGER PRIMARY KEY,
          id_lobby INTEGER,
          folio_lobby TEXT,
          fecha_ingreso TEXT,
          fecha_respuesta TEXT,
          fecha_agendada TEXT,
          sujeto_pasivo TEXT,
          cargo TEXT,
          sujeto_pasivo_id INTEGER,
          sujeto_activo TEXT,
          rut TEXT,
          genero TEXT,
          representado TEXT,
          materia TEXT,
          especificacion_materia TEXT,
          estado TEXT NOT NULL,
          cargo_limpio TEXT,
          codigo_licitacion TEXT,
          fecha_limite_sh TEXT,
          dias_habiles_respuesta INTEGER,
          estado_cumplimiento_sh TEXT,
          fecha_limite_publicacion TEXT,
          encomendado_por TEXT
        );
        CREATE TABLE publicadas_ph (
          id INTEGER PRIMARY KEY,
          id_lobby INTEGER,
          folio_lobby TEXT,
          estado TEXT,
          forma TEXT,
          materia TEXT,
          especificacion_materia TEXT,
          lugar TEXT,
          comuna TEXT,
          sujeto_pasivo TEXT NOT NULL,
          cargo TEXT,
          sujeto_activo TEXT,
          rut TEXT,
          genero TEXT,
          tipo TEXT,
          representado TEXT,
          fecha_inicio TEXT,
          fecha_termino TEXT,
          duracion TEXT,
          fecha_publicacion TEXT,
          cumplimiento TEXT,
          id_solicitud_lobby INTEGER
        );
        CREATE TABLE viajes_vh (
          id INTEGER PRIMARY KEY,
          id_sujeto_pasivo INTEGER,
          sujeto_pasivo TEXT,
          cargo TEXT,
          fecha_inicio TEXT,
          fecha_termino TEXT,
          destino TEXT,
          objeto TEXT,
          items TEXT,
          costo_total REAL,
          financiado_por TEXT,
          tipo TEXT,
          fecha_ultima_modificacion TEXT
        );
        CREATE TABLE donativos_dh (id INTEGER PRIMARY KEY,id_sujeto_pasivo INTEGER,sujeto_pasivo TEXT,cargo TEXT,fecha TEXT,procedencia TEXT,descripcion TEXT,ocasion TEXT,tipo TEXT,fecha_ultima_modificacion TEXT);
        CREATE TABLE sujetos_pasivos_vigentes (id_sujeto_lobby INTEGER PRIMARY KEY);
        INSERT INTO sujetos_pasivos_sph(id_sujeto_lobby,rut,nombre) VALUES
          (1,'11-1','Persona Uno'),
          (2,'22-2','Persona Dos');
        UPDATE sujetos_pasivos_sph SET cargo='Director',tipo='Autoridad',fecha_incorporacion='2024-01-01',fecha_termino='Indefinido' WHERE id_sujeto_lobby=1;
        UPDATE sujetos_pasivos_sph SET cargo='Jefatura',tipo='Directivo',fecha_incorporacion='2020-01-01',fecha_termino='2025-12-31' WHERE id_sujeto_lobby=2;
        INSERT INTO sujetos_pasivos_vigentes(id_sujeto_lobby) VALUES (1);
        INSERT INTO solicitudes_sh(
          id,id_lobby,folio_lobby,fecha_ingreso,fecha_respuesta,fecha_agendada,
          sujeto_pasivo,cargo,sujeto_pasivo_id,sujeto_activo,rut,genero,representado,
          materia,especificacion_materia,estado,cargo_limpio,codigo_licitacion,
          fecha_limite_sh,dias_habiles_respuesta,estado_cumplimiento_sh,
          fecha_limite_publicacion,encomendado_por
        ) VALUES
          (1,101,'F-101','2026-11-01',NULL,NULL,'Persona Uno','Director',1,'Gestora Álvarez','1-9','F','Empresa Uno','Agua','Gestión hídrica','Ingresada','Director',NULL,'2026-11-08',NULL,'EN_PLAZO',NULL,NULL),
          (2,102,'F-102','2026-11-02','2026-11-04','2026-11-10 09:00','Persona Uno','Director',1,'Gestor Dos','2-7','M',NULL,'Ciudad','Plan regulador','Aceptada','Director','LIC-1','2026-11-09',2,'EN_PLAZO','2099-11-20',NULL),
          (3,103,'F-103','2026-11-03','2026-11-05','2026-11-10 11:00','Persona Dos','Jefatura',2,'Gestora Tres','3-5','F',NULL,'Salud','Atención primaria','Aceptada','Jefatura',NULL,'2026-11-10',2,'FUERA_PLAZO','2026-11-21',NULL),
          (4,104,'F-104','2026-11-04','2026-11-06',NULL,'Persona Dos','Jefatura',2,'Gestor Cuatro','4-3','M','Empresa Dos','Educación','Infraestructura escolar','Rechazada','Jefatura',NULL,'2026-11-11',2,'EN_PLAZO',NULL,'Persona Uno');
        INSERT INTO publicadas_ph(
          id,id_lobby,folio_lobby,estado,forma,materia,especificacion_materia,lugar,
          comuna,sujeto_pasivo,cargo,sujeto_activo,rut,genero,tipo,representado,
          fecha_inicio,fecha_termino,duracion,fecha_publicacion,cumplimiento,id_solicitud_lobby
        ) VALUES
          (1,201,'P-201','Publicada','Presencial','Agua','Gestión hídrica','Edificio Municipal','Maipú','Persona Uno','Director','Gestora Álvarez','1-9','F','Audiencia','Empresa Uno','2026-11-08 09:00','2026-11-08 10:00','60','2026-11-09','Dentro de plazo',101),
          (2,202,'P-202','Publicada','Video','Salud','Atención primaria',NULL,NULL,'Persona Dos','Jefatura','Gestor Dos','2-7','M','Audiencia',NULL,'2026-11-09 11:00','2026-11-09 11:30','30','2026-11-12','Fuera de plazo',103);
        INSERT INTO viajes_vh(id,id_sujeto_pasivo,sujeto_pasivo,cargo,fecha_inicio,
          fecha_termino,destino,objeto,items,costo_total,financiado_por,tipo,fecha_ultima_modificacion) VALUES
          (1,1,'Persona Uno','Director','2026-10-01','2026-10-03','Valparaíso','Seminario hídrico','Pasajes | Viático',150000,'Municipalidad de Maipú','Nacional','2026-10-04'),
          (2,2,'Persona Dos','Jefatura','2026-09-10','2026-09-15','Lima','Encuentro de salud','Pasajes | Estadía',450000,'Organización externa','Internacional','2026-09-16');
        INSERT INTO donativos_dh VALUES
          (1,1,'Persona Uno','Director','2026-08-01','Junta vecinal','Libro conmemorativo','Aniversario','Obsequio','2026-08-02'),
          (2,2,'Persona Dos','Jefatura','2025-12-10','Fundación Salud','Placa institucional','Ceremonia','Reconocimiento','2025-12-11');
      `);
    }
    if (name === "users") {
      database.exec(`
        CREATE TABLE usuarios (
          id INTEGER PRIMARY KEY,
          correo TEXT UNIQUE NOT NULL,
          nombres TEXT,
          apellidos TEXT,
          rol TEXT NOT NULL,
          rut TEXT,
          asistido_rut TEXT
        );
        INSERT INTO usuarios(id,correo,nombres,apellidos,rol) VALUES
          (1,'uno@maipu.cl','Uno','Prueba','Analista'),
          (2,'dos@maipu.cl','Dos','Prueba','Analista'),
          (3,'tres@maipu.cl','Tres','Prueba','Administrador');
      `);
    }
    if (name === "app") {
      database.exec(`
        CREATE TABLE asistencia_categorias (id INTEGER PRIMARY KEY AUTOINCREMENT,nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,descripcion TEXT,activo INTEGER NOT NULL DEFAULT 1,orden INTEGER DEFAULT 0,created_at DATETIME DEFAULT (datetime('now', 'localtime')),updated_at DATETIME DEFAULT (datetime('now', 'localtime')));
        CREATE TABLE contactos_asistencia (id INTEGER PRIMARY KEY AUTOINCREMENT,uuid TEXT UNIQUE,nombre TEXT NOT NULL,direccion TEXT,correo TEXT,telefono TEXT,notas TEXT,activo INTEGER NOT NULL DEFAULT 1,created_at DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),updated_at DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')));
        CREATE TABLE bitacora_asistencias (id INTEGER PRIMARY KEY AUTOINCREMENT,uuid TEXT UNIQUE NOT NULL,ticket_codigo TEXT UNIQUE NOT NULL,contacto_id INTEGER,contacto_uuid TEXT,fecha_hora DATETIME DEFAULT (datetime('now', 'localtime')),canal TEXT NOT NULL DEFAULT 'telefono',solicitante_nombre TEXT NOT NULL,solicitante_direccion TEXT,solicitante_correo TEXT,solicitante_telefono TEXT,categoria TEXT NOT NULL,folio_lobby TEXT,motivo_consulta TEXT NOT NULL,solucion_orientacion TEXT,estado TEXT NOT NULL DEFAULT 'resuelta',representado TEXT,representado_id_lobby INTEGER,creado_por TEXT,updated_by TEXT,created_at DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),updated_at DATETIME DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),FOREIGN KEY (contacto_id) REFERENCES contactos_asistencia(id) ON DELETE SET NULL);
        CREATE TABLE direcciones_municipales (id INTEGER PRIMARY KEY AUTOINCREMENT,acronimo TEXT NOT NULL UNIQUE COLLATE NOCASE,nombre TEXT NOT NULL,orden INTEGER DEFAULT 0,activo INTEGER NOT NULL DEFAULT 1,created_at DATETIME DEFAULT (datetime('now', 'localtime')),updated_at DATETIME DEFAULT (datetime('now', 'localtime')));
        CREATE TABLE auditoria_semanal (id INTEGER PRIMARY KEY AUTOINCREMENT,fecha TEXT NOT NULL,total INTEGER NOT NULL,ingresada INTEGER NOT NULL,aceptada INTEGER NOT NULL,rechazada INTEGER NOT NULL,suspendida INTEGER NOT NULL,cancelada INTEGER NOT NULL,encomendada INTEGER NOT NULL,publicada INTEGER NOT NULL,usuario TEXT,estado TEXT DEFAULT 'Cerrado');
        INSERT INTO asistencia_categorias (id,nombre,descripcion,activo,orden) VALUES (1,'Incidencias técnicas','Problemas de plataforma',1,1),(2,'Consultas generales','Orientación',1,2);
        INSERT INTO contactos_asistencia (id,uuid,nombre,direccion,correo,telefono,notas,activo) VALUES (1,'c0000000-0000-4000-8000-000000000001','Ana Pérez','DITEC','ana@example.cl','1234','Contacto principal',1),(2,'c0000000-0000-4000-8000-000000000002','Inactivo','DAF',NULL,NULL,NULL,0);
        INSERT INTO bitacora_asistencias (id,uuid,ticket_codigo,contacto_id,contacto_uuid,fecha_hora,canal,solicitante_nombre,solicitante_direccion,solicitante_correo,solicitante_telefono,categoria,folio_lobby,motivo_consulta,solucion_orientacion,estado,representado,creado_por) VALUES
          (1,'b0000000-0000-4000-8000-000000000001','AST-001',1,'c0000000-0000-4000-8000-000000000001','2026-11-10 09:00','correo','Ana Pérez','DITEC','ana@example.cl','1234','Incidencias técnicas','F-101','Error de acceso','Se restableció la cuenta','resuelta',NULL,'admin@example.cl'),
          (2,'b0000000-0000-4000-8000-000000000002','AST-002',NULL,NULL,'2026-11-11 10:00','telefono','Luis Soto','DAF',NULL,NULL,'Consultas generales',NULL,'Consulta de plazo',NULL,'pendiente',NULL,'admin@example.cl');
        INSERT INTO direcciones_municipales (id,acronimo,nombre,orden,activo) VALUES (1,'DITEC','Dirección de Tecnologías',1,1),(2,'DAF','Dirección de Administración y Finanzas',2,1);
        INSERT INTO auditoria_semanal (id,fecha,total,ingresada,aceptada,rechazada,suspendida,cancelada,encomendada,publicada,usuario,estado) VALUES
          (1,'2026-11-01 09:00',4,1,2,1,0,0,0,2,'Admin Uno','Cerrado'),
          (2,'2026-11-08 09:00',4,1,2,1,0,0,0,2,'Admin Uno','En Proceso');
      `);
    }
    database.close();
    result[name] = file;
  }
  return result;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

describe("preparación de mutaciones del directorio de usuarios", () => {
  test("crea un snapshot separado y conserva el users.db activo firmado sin cambios", async () => {
    const rootDirectory = temporary();
    const sourceFiles = sources(temporary());
    const service = new PersistenceService();
    await service.install({
      rootDirectory,
      generationId: "users-stage-base",
      sources: sourceFiles,
    });
    const operationId = "11111111-1111-4111-8111-111111111111";
    const staged = await service.users.stageMutation(rootDirectory, operationId, {
      type: "create",
      currentEmail: "tres@maipu.cl",
      email: "cuatro@maipu.cl",
      firstNames: "Cuatro",
      lastNames: "Prueba",
      role: "Analista",
      rut: null,
      assistedRuts: null,
    });
    expect(staged.fileName).toBe(`${operationId}.db`);
    expect(staged.user).toMatchObject({
      id: "4",
      email: "cuatro@maipu.cl",
      name: "Cuatro Prueba",
      role: "Analista",
    });
    expect(staged.requiresLogin).toBe(false);

    const active = service.active(rootDirectory);
    expect(active).not.toBeNull();
    const activeUsers = new DatabaseSync(
      path.join(rootDirectory, "generations", active!.generationId, "users.db"),
      { readOnly: true },
    );
    try {
      expect(activeUsers.prepare("SELECT COUNT(*) AS count FROM usuarios").get()?.count).toBe(3);
    } finally {
      activeUsers.close();
    }
    const stagedUsers = new DatabaseSync(
      path.join(rootDirectory, "staging", "users", staged.fileName),
      { readOnly: true },
    );
    try {
      expect(stagedUsers.prepare("SELECT COUNT(*) AS count FROM usuarios").get()?.count).toBe(4);
    } finally {
      stagedUsers.close();
    }
  });

  test("rechaza eliminar la cuenta activa y borra el staging fallido", async () => {
    const rootDirectory = temporary();
    const sourceFiles = sources(temporary());
    const service = new PersistenceService();
    await service.install({
      rootDirectory,
      generationId: "users-stage-delete",
      sources: sourceFiles,
    });
    const operationId = "22222222-2222-4222-8222-222222222222";
    await expect(
      service.users.stageMutation(rootDirectory, operationId, {
        type: "delete",
        id: "3",
        currentEmail: "tres@maipu.cl",
      }),
    ).rejects.toMatchObject({ code: "USER_INVALID" });
    expect(fs.existsSync(path.join(rootDirectory, "staging", "users", `${operationId}.db`))).toBe(
      false,
    );
  });

  test("busca sujetos pasivos con consultas acotadas y métricas de vigencia", async () => {
    const rootDirectory = temporary();
    const sourceFiles = sources(temporary());
    const service = new PersistenceService();
    await service.install({
      rootDirectory,
      generationId: "subjects-search-base",
      sources: sourceFiles,
    });
    expect(service.data.sujetoPasivoSearch(rootDirectory, { q: "Persona", limit: 20 })).toEqual([
      { rut: "22-2", name: "Persona Dos", currentCount: 0, expiredCount: 1 },
      { rut: "11-1", name: "Persona Uno", currentCount: 1, expiredCount: 0 },
    ]);
  });
});

describe("consulta de solo lectura del escritorio", () => {
  test("calcula el resumen global y el acotado por representación", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    await service.install({
      rootDirectory,
      generationId: "dashboard-generation",
      sources: sources(path.join(directory, "sources")),
    });

    expect(service.data.dashboardSummary(rootDirectory, "2026-11-10", null)).toEqual({
      users: 3,
      solicitudes: 4,
      receivedRequests: 1,
      todayHearings: 2,
      publishedHearings: 2,
      sujetosPasivos: 2,
    });
    expect(service.data.dashboardSummary(rootDirectory, "2026-11-10", "11-1")).toEqual({
      users: 1,
      solicitudes: 2,
      receivedRequests: 1,
      todayHearings: 1,
      publishedHearings: 1,
      sujetosPasivos: 1,
    });
  });

  test("rechaza fechas no canónicas en el protocolo aislado", () => {
    expect(() =>
      parsePersistenceRequest({
        id: "request-1",
        operation: "dashboard-summary",
        rootDirectory: "C:/profile",
        today: "10/11/2026",
        targetRut: null,
      }),
    ).toThrowError("La fecha de consulta no es válida.");
    expect(() =>
      parsePersistenceRequest({
        id: "request-2",
        operation: "dashboard-analytics",
        rootDirectory: "C:/profile",
        today: "2026-11-10",
        query: {
          validity: "all",
          sujetoPasivo: "",
          position: "",
          dateFrom: "2026-12-01",
          dateTo: "2026-11-01",
        },
        targetRut: null,
      }),
    ).toThrowError("El rango de fechas no es válido.");
  });

  test("calcula analítica enriquecida de escritorio global y acotada por representación", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    await service.install({
      rootDirectory,
      generationId: "dashboard-analytics-gen",
      sources: sources(path.join(directory, "sources")),
    });

    const baseQuery = {
      validity: "all" as const,
      sujetoPasivo: "",
      position: "",
      dateFrom: "",
      dateTo: "",
    };

    const globalResult = service.data.dashboardAnalytics(
      rootDirectory,
      "2026-11-10",
      baseQuery,
      null,
    );
    expect(globalResult.total).toBe(4);
    expect(globalResult.pending).toBe(1);
    expect(globalResult.accepted).toBe(2);
    expect(globalResult.rejected).toBe(1);
    expect(globalResult.published).toBe(2);
    expect(globalResult.pendingPublication).toBe(2);
    expect(globalResult.inTimePendingPublication).toBe(2);
    expect(globalResult.overduePendingPublication).toBe(0);
    expect(globalResult.nextFutureHearingDate).toBeNull();
    expect(globalResult.inbox).toHaveLength(1);
    expect(globalResult.inbox[0]?.folio).toBe("F-101");
    expect(globalResult.inbox[0]?.materia).toBe("Agua");
    expect(globalResult.inbox[0]?.detalleMateria).toBe("Gestión hídrica");
    expect(globalResult.todayHearings.map((item) => item.folio)).toEqual(["F-102", "F-103"]);
    expect(globalResult.topSujetosPasivos).toHaveLength(2);
    expect(globalResult.yearlyEvolution).toEqual([{ year: "2026", solicitudes: 4, published: 2 }]);

    const scopedResult = service.data.dashboardAnalytics(
      rootDirectory,
      "2026-11-10",
      { ...baseQuery, validity: "current" },
      "11-1",
    );
    expect(scopedResult.total).toBe(2);
    expect(scopedResult.inbox.map((item) => item.folio)).toEqual(["F-101"]);
    expect(scopedResult.todayHearings.map((item) => item.folio)).toEqual(["F-102"]);

    const cleanPosResult = service.data.dashboardAnalytics(
      rootDirectory,
      "2026-11-10",
      { ...baseQuery, position: "Director" },
      null,
    );
    expect(cleanPosResult.total).toBe(2);
    expect(cleanPosResult.published).toBe(1);

    const suffixedPosResult = service.data.dashboardAnalytics(
      rootDirectory,
      "2026-11-10",
      { ...baseQuery, position: "Director - Persona Uno" },
      null,
    );
    expect(suffixedPosResult.total).toBe(2);
    expect(suffixedPosResult.published).toBe(1);
    expect(globalResult.filterCatalog).toEqual([
      { name: "Persona Dos", position: "Jefatura", current: false },
      { name: "Persona Uno", position: "Director", current: true },
    ]);
    expect(service.data.dashboardCatalog(rootDirectory, "11-1")).toEqual({
      items: [{ name: "Persona Uno", position: "Director", current: true }],
    });

    const nextDayResult = service.data.dashboardAnalytics(
      rootDirectory,
      "2026-11-11",
      baseQuery,
      "11-1",
    );
    expect(nextDayResult.inbox.map((item) => [item.folio, item.actionKind])).toEqual([
      ["F-101", "pending_response"],
    ]);
    expect(
      nextDayResult.pendingPublicationInbox.map((item) => [item.folio, item.actionKind]),
    ).toEqual([["F-102", "pending_publication"]]);
    expect(nextDayResult.inbox[0]?.daysRemaining).toBe(-3);
  });

  test("separa Pendientes de respuesta, Suspendidas y Pendientes de publicación ordenadas de lo más atrasado/antiguo a lo más nuevo", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const sourceFiles = sources(path.join(directory, "sources"));
    const db = new DatabaseSync(sourceFiles.data);
    db.exec(`
      INSERT INTO solicitudes_sh(
        id,id_lobby,folio_lobby,fecha_ingreso,fecha_respuesta,fecha_agendada,
        sujeto_pasivo,cargo,sujeto_pasivo_id,sujeto_activo,rut,genero,representado,
        materia,especificacion_materia,estado,cargo_limpio,codigo_licitacion,
        fecha_limite_sh,dias_habiles_respuesta,estado_cumplimiento_sh,
        fecha_limite_publicacion,encomendado_por
      ) VALUES
        (5,105,'F-105','2026-11-05',NULL,NULL,'Persona Uno','Director',1,'Gestor Cinco','5-1','M',NULL,'Obras','Permiso obra','Suspendida','Director',NULL,'2026-11-12',NULL,'EN_PLAZO',NULL,NULL),
        (6,106,'F-106','2026-11-09',NULL,NULL,'Persona Uno','Director',1,'Gestor Seis','6-1','F',NULL,'Salud','Convenio salud','Ingresada','Director',NULL,'2026-11-14',NULL,'EN_PLAZO',NULL,NULL),
        (7,107,'F-107','2026-10-20','2026-10-22','2026-11-02 10:00','Persona Uno','Director',1,'Gestor Siete','7-1','M',NULL,'Agua','Tarifas agua','Aceptada','Director',NULL,'2026-10-27',2,'EN_PLAZO','2026-11-04',NULL);
    `);
    db.close();

    const service = new PersistenceService();
    await service.install({
      rootDirectory,
      generationId: "dashboard-pending-order-gen",
      sources: sourceFiles,
    });

    const result = service.data.dashboardAnalytics(
      rootDirectory,
      "2026-11-11",
      { validity: "current", sujetoPasivo: "", position: "", dateFrom: "", dateTo: "" },
      "11-1",
    );
    expect(
      result.inbox.map((item) => ({
        folio: item.folio,
        actionKind: item.actionKind,
        daysRemaining: item.daysRemaining,
      })),
    ).toEqual([
      { folio: "F-101", actionKind: "pending_response", daysRemaining: -3 },
      { folio: "F-106", actionKind: "pending_response", daysRemaining: 2 },
    ]);
    expect(
      result.suspendedInbox.map((item) => ({
        folio: item.folio,
        actionKind: item.actionKind,
        daysRemaining: item.daysRemaining,
      })),
    ).toEqual([{ folio: "F-105", actionKind: "suspended", daysRemaining: 1 }]);
    expect(
      result.pendingPublicationInbox.map((item) => ({
        folio: item.folio,
        actionKind: item.actionKind,
        daysRemaining: item.daysRemaining,
      })),
    ).toEqual([
      { folio: "F-107", actionKind: "pending_publication", daysRemaining: -5 },
      { folio: "F-102", actionKind: "pending_publication", daysRemaining: expect.any(Number) },
    ]);
  });

  test("pagina, filtra texto sin tildes y respeta representación y vigencia", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    await service.install({
      rootDirectory,
      generationId: "requests-generation",
      sources: sources(path.join(directory, "sources")),
    });
    const base = {
      page: 1,
      limit: 2,
      folio: "",
      sujetoPasivo: "",
      sujetoActivo: "",
      materia: "",
      status: "",
      validity: "all" as const,
      dateFrom: "",
      dateTo: "",
    };

    expect(service.data.solicitudList(rootDirectory, base, null)).toMatchObject({
      total: 4,
      page: 1,
      limit: 2,
      items: [{ folio: "F-104" }, { folio: "F-103" }],
    });
    expect(
      service.data.solicitudList(rootDirectory, { ...base, materia: "gestion" }, null),
    ).toMatchObject({ total: 1, items: [{ folio: "F-101", current: true }] });
    expect(
      service.data.solicitudList(
        rootDirectory,
        { ...base, limit: 10, validity: "current" },
        "11-1",
      ),
    ).toMatchObject({ total: 2, items: [{ folio: "F-102" }, { folio: "F-101" }] });
    expect(
      service.data.solicitudList(
        rootDirectory,
        { ...base, limit: 10, search: "gestion", position: "Director - Persona Uno" },
        null,
      ),
    ).toMatchObject({ total: 1, items: [{ folio: "F-101" }] });
    expect(
      service.data.solicitudList(
        rootDirectory,
        { ...base, limit: 10, pendingPublication: true },
        null,
      ),
    ).toMatchObject({ total: 2, items: [{ folio: "F-103" }, { folio: "F-102" }] });
    expect(
      service.data.solicitudList(
        rootDirectory,
        { ...base, limit: 10, pendingPublication: true, compliance: "EN_PLAZO" },
        null,
      ),
    ).toMatchObject({ total: 1, items: [{ folio: "F-102" }] });
    expect(
      service.data.solicitudList(
        rootDirectory,
        { ...base, limit: 10, status: "Ingresada", compliance: "fuera de plazo" },
        null,
      ),
    ).toMatchObject({ total: 1, items: [{ folio: "F-101" }] });
  });

  test("consulta publicadas por cumplimiento, materia y representación", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    await service.install({
      rootDirectory,
      generationId: "published-generation",
      sources: sources(path.join(directory, "sources")),
    });
    const base = {
      page: 1,
      limit: 10,
      folio: "",
      sujetoPasivo: "",
      sujetoActivo: "",
      materia: "",
      status: "",
      validity: "all" as const,
      dateFrom: "",
      dateTo: "",
    };

    expect(service.data.publicadaList(rootDirectory, base, null)).toMatchObject({
      total: 2,
      items: [{ folio: "P-202" }, { folio: "P-201", current: true }],
    });
    expect(
      service.data.publicadaList(
        rootDirectory,
        { ...base, materia: "gestion", status: "en plazo" },
        "11-1",
      ),
    ).toMatchObject({ total: 1, items: [{ folio: "P-201" }] });
    expect(
      service.data.publicadaList(
        rootDirectory,
        { ...base, search: "alvarez", position: "Director - Persona Uno" },
        null,
      ),
    ).toMatchObject({ total: 1, items: [{ folio: "P-201" }] });
  });

  test("consulta la agenda aceptada por rango, vigencia y representación", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    await service.install({
      rootDirectory,
      generationId: "calendar-generation",
      sources: sources(path.join(directory, "sources")),
    });
    const range = {
      startDate: "2026-11-10",
      endDate: "2026-11-10",
      search: "",
      validity: "all" as const,
    };

    const allEvents = calendarEventsSchema.parse(
      service.data.calendarEvents(rootDirectory, range, null),
    );
    expect(allEvents).toMatchObject({
      items: [
        {
          folio: "F-102",
          scheduledAt: "2026-11-10 09:00",
          current: true,
          published: false,
          publishedAt: null,
          publicationDeadline: "2099-11-20",
        },
        {
          folio: "F-103",
          scheduledAt: "2026-11-10 11:00",
          current: false,
          published: false,
          publishedAt: null,
          publicationDeadline: "2026-11-21",
        },
      ],
    });
    expect(
      service.data.calendarEvents(
        rootDirectory,
        { ...range, search: "director", validity: "current" },
        "11-1",
      ),
    ).toMatchObject({ items: [{ folio: "F-102" }] });

    const publishedDirectory = temporary();
    const publishedRoot = path.join(publishedDirectory, "profile");
    const publishedSources = sources(path.join(publishedDirectory, "sources"));
    const sourceDb = new DatabaseSync(publishedSources.data);
    sourceDb.exec(`
      INSERT INTO publicadas_ph(
        id,id_lobby,folio_lobby,estado,forma,materia,especificacion_materia,lugar,
        comuna,sujeto_pasivo,cargo,sujeto_activo,rut,genero,tipo,representado,
        fecha_inicio,fecha_termino,duracion,fecha_publicacion,cumplimiento,id_solicitud_lobby
      ) VALUES
        (3,203,'F-102','Publicada','Presencial','Ciudad','Plan regulador',NULL,NULL,'Persona Uno','Director','Gestor Dos','2-7','M','Audiencia',NULL,'2026-11-10 09:00','2026-11-10 10:00','60','2026-11-15','Dentro de plazo',102);
    `);
    sourceDb.close();
    await service.install({
      rootDirectory: publishedRoot,
      generationId: "calendar-published-generation",
      sources: publishedSources,
    });
    expect(
      calendarEventsSchema.parse(service.data.calendarEvents(publishedRoot, range, null)),
    ).toMatchObject({
      items: [
        { folio: "F-102", published: true, publishedAt: "2026-11-15" },
        { folio: "F-103", published: false, publishedAt: null },
      ],
    });
  });

  test("pagina viajes y calcula estadísticas con los mismos filtros", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    await service.install({
      rootDirectory,
      generationId: "travels-generation",
      sources: sources(path.join(directory, "sources")),
    });
    const base = {
      page: 1,
      limit: 10,
      sujetoPasivo: "",
      position: "",
      funder: "",
      destination: "",
      validity: "all" as const,
      dateFrom: "",
      dateTo: "",
    };
    expect(service.data.viajeList(rootDirectory, base, null)).toMatchObject({
      total: 2,
      items: [
        { destination: "Valparaíso", current: true },
        { destination: "Lima", current: false },
      ],
      summary: {
        totalTravels: 2,
        totalInvestment: 600000,
        internalFunding: 150000,
        externalFunding: 450000,
        totalSubjects: 2,
      },
    });
    expect(
      service.data.viajeList(
        rootDirectory,
        { ...base, destination: "valparaiso", validity: "current" },
        "11-1",
      ),
    ).toMatchObject({ total: 1, items: [{ destination: "Valparaíso" }] });
    expect(
      service.data.viajeList(
        rootDirectory,
        { ...base, search: "seminario", funder: "__propio__" },
        null,
      ),
    ).toMatchObject({ total: 1, items: [{ destination: "Valparaíso" }] });
  });

  test("pagina donativos y calcula estadísticas con los mismos filtros", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    await service.install({
      rootDirectory,
      generationId: "donations-generation",
      sources: sources(path.join(directory, "sources")),
    });
    const base = {
      page: 1,
      limit: 10,
      sujetoPasivo: "",
      position: "",
      source: "",
      type: "",
      occasion: "",
      validity: "all" as const,
      dateFrom: "",
      dateTo: "",
    };
    expect(service.data.donativoList(rootDirectory, base, null)).toMatchObject({
      total: 2,
      items: [
        { source: "Junta vecinal", current: true },
        { source: "Fundación Salud", current: false },
      ],
      summary: { totalDonations: 2, totalSubjects: 2, totalSources: 2, currentYearDonations: 1 },
    });
    expect(
      service.data.donativoList(
        rootDirectory,
        { ...base, source: "junta", validity: "current" },
        "11-1",
      ),
    ).toMatchObject({ total: 1, items: [{ source: "Junta vecinal" }] });
    expect(
      service.data.donativoList(
        rootDirectory,
        { ...base, search: "conmemorativo", position: "Director - Persona Uno" },
        null,
      ),
    ).toMatchObject({ total: 1, items: [{ source: "Junta vecinal" }] });
  });

  test("pagina y filtra el directorio de sujetos pasivos", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    await service.install({
      rootDirectory,
      generationId: "passive-subjects-generation",
      sources: sources(path.join(directory, "sources")),
    });
    const base = {
      page: 1,
      limit: 10,
      search: "",
      validity: "all" as const,
      dateType: "incorporation" as const,
      dateFrom: "",
      dateTo: "",
    };
    expect(service.data.sujetoPasivoList(rootDirectory, base)).toMatchObject({
      total: 2,
      items: [
        { name: "Persona Uno", current: true },
        { name: "Persona Dos", current: false },
      ],
      summary: { totalSubjects: 2, currentSubjects: 1, expiredSubjects: 1, uniquePositions: 2 },
    });
    expect(
      service.data.sujetoPasivoList(rootDirectory, {
        ...base,
        search: "director",
        validity: "current",
      }),
    ).toMatchObject({ total: 1, items: [{ name: "Persona Uno" }] });
  });

  test("consulta la bitácora y los catálogos de mesa de ayuda sin mutar app.db", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    await service.install({
      rootDirectory,
      generationId: "helpdesk-generation",
      sources: sources(path.join(directory, "sources")),
    });
    const base = {
      page: 1,
      limit: 10,
      ticketSearch: "",
      channel: "",
      category: "",
      status: "",
      dateFrom: "",
      dateTo: "",
      contactSearch: "",
    };
    expect(service.app.read(rootDirectory, base)).toMatchObject({
      total: 2,
      tickets: [{ code: "AST-002" }, { code: "AST-001", requesterName: "Ana Pérez" }],
      summary: { totalTickets: 2, resolvedTickets: 1, pendingTickets: 1, totalContacts: 1 },
      contacts: [{ name: "Ana Pérez", totalTickets: 1 }],
      categories: [{ name: "Incidencias técnicas" }, { name: "Consultas generales" }],
      departments: [{ acronym: "DITEC" }, { acronym: "DAF" }],
    });
    expect(
      service.app.read(rootDirectory, {
        ...base,
        ticketSearch: "acceso",
        status: "resuelta",
        contactSearch: "ditec",
      }),
    ).toMatchObject({
      total: 1,
      tickets: [{ code: "AST-001" }],
      contacts: [{ name: "Ana Pérez" }],
    });
    expect(
      service.app.read(
        rootDirectory,
        helpdeskReadInputSchema.parse({
          ...base,
          department: "DAF",
        }),
      ),
    ).toMatchObject({
      total: 1,
      tickets: [{ code: "AST-002" }],
      contacts: [],
    });

    const realSchemaDir = path.join(directory, "real-schema");
    const realSources = sources(path.join(directory, "real-sources"));
    const appDb = new DatabaseSync(realSources.app);
    try {
      appDb.exec(
        "DROP TABLE IF EXISTS bitacora_asistencias; DROP TABLE IF EXISTS contactos_asistencia; DROP TABLE IF EXISTS asistencia_categorias; DROP TABLE IF EXISTS direcciones_municipales; DROP TABLE IF EXISTS auditoria_semanal; DROP TABLE IF EXISTS _entity_etags;",
      );
      for (const migration of migrationsFor("app")) {
        appDb.exec(migration.sql);
      }
    } finally {
      appDb.close();
    }
    await service.install({
      rootDirectory: realSchemaDir,
      generationId: "helpdesk-real-schema",
      sources: realSources,
    });
    const realEntry = service.app.createEntry(
      realSchemaDir,
      {
        occurredAt: "2026-11-12 09:15",
        channel: "correo",
        requesterName: "Sofía Rojas",
        department: "DITEC",
        email: "sofia@maipu.cl",
        phone: null,
        category: "Incidencias técnicas",
        lobbyFolio: null,
        reason: "Acceso bloqueado",
        solution: "Clave restablecida",
        status: "resuelta",
        represented: null,
        contactId: null,
      },
      "admin@maipu.cl",
      "11111111-1111-4111-8111-111111111190",
    );
    expect(realEntry.ticket.code).toMatch(/^AST-2026-/);
    const realRead = helpdeskReadResultSchema.parse(
      service.app.read(realSchemaDir, { ...base, department: "DITEC" }),
    );
    expect(realRead.total).toBe(1);
    expect(realRead.contacts).toHaveLength(1);

    const reconcileDir = path.join(directory, "reconcile-profile");
    const reconcileSources = sources(path.join(directory, "reconcile-sources"));
    const reconcileDb = new DatabaseSync(reconcileSources.app);
    try {
      reconcileDb.exec(
        "DROP TABLE IF EXISTS bitacora_asistencias; DROP TABLE IF EXISTS contactos_asistencia; DROP TABLE IF EXISTS asistencia_categorias; DROP TABLE IF EXISTS direcciones_municipales; DROP TABLE IF EXISTS auditoria_semanal; DROP TABLE IF EXISTS _entity_etags;",
      );
      for (const migration of migrationsFor("app")) {
        reconcileDb.exec(migration.sql);
      }
    } finally {
      reconcileDb.close();
    }
    await service.install({
      rootDirectory: reconcileDir,
      generationId: "helpdesk-reconcile",
      sources: reconcileSources,
    });
    const reconciled = service.app.reconcileMutations(reconcileDir, [
      {
        operationId: "10000000-0000-4000-8000-000000000001",
        collection: "helpdesk_categories",
        entityId: "1",
        payloadJson: JSON.stringify({
          id: 1,
          nombre: "Soporte",
          descripcion: "Ayuda",
          activo: 1,
          orden: 1,
        }),
        etag: '"cat-etag-1"',
        committedAt: "2026-11-16T16:00:00Z",
      },
      {
        operationId: "10000000-0000-4000-8000-000000000002",
        collection: "departments",
        entityId: "1",
        payloadJson: JSON.stringify({
          id: 1,
          acronimo: "DOM",
          nombre: "Obras",
          orden: 1,
          activo: 1,
        }),
        etag: '"dept-etag-1"',
        committedAt: "2026-11-16T16:01:00Z",
      },
      {
        operationId: "10000000-0000-4000-8000-000000000003",
        collection: "helpdesk_contacts",
        entityId: "9",
        payloadJson: JSON.stringify({
          id: 9,
          uuid: "f5e24b6e-c1bd-46f4-bdaa-bc740e2575f9",
          nombre: "Patricia San Martín",
          direccion: "DOM",
          correo: "psanmartin@maipu.cl",
          telefono: "6646",
          notas: null,
          activo: 1,
        }),
        etag: '"contact-etag-1"',
        committedAt: "2026-11-16T16:02:00Z",
      },
      {
        operationId: "10000000-0000-4000-8000-000000000004",
        collection: "helpdesk_entries",
        entityId: "1",
        payloadJson: JSON.stringify({
          id: 1,
          uuid: "2f771451-6fbf-41f1-8fdf-b46f66ed72cd",
          ticket_codigo: "AST26AB-001",
          contacto_id: 9,
          fecha_hora: "2026-08-26 16:02:00",
          canal: "telefono",
          solicitante_nombre: "Patricia San Martín",
          solicitante_direccion: "DOM",
          solicitante_correo: "psanmartin@maipu.cl",
          solicitante_telefono: "6646",
          categoria: "Soporte",
          folio_lobby: "MU163AW2290892",
          motivo_consulta: "Consulta migrada desde SharePoint",
          solucion_orientacion: "Resuelta",
          estado: "resuelta",
          representado: null,
          creado_por: "admin@maipu.cl",
        }),
        etag: '"entry-etag-1"',
        committedAt: "2026-11-16T16:03:00Z",
      },
      {
        operationId: "10000000-0000-4000-8000-000000000005",
        collection: "audit_weekly",
        entityId: "1",
        payloadJson: JSON.stringify({
          id: 1,
          fecha: "2026-11-15",
          total: 5,
          ingresada: 2,
          aceptada: 2,
          rechazada: 1,
          suspendida: 0,
          cancelada: 0,
          encomendada: 0,
          publicada: 2,
          usuario: "admin@maipu.cl",
          estado: "Cerrado",
        }),
        etag: '"audit-etag-1"',
        committedAt: "2026-11-16T16:04:00Z",
      },
    ]);
    expect(reconciled).toEqual({ applied: 5, skipped: 0 });
    const hydrated = helpdeskReadResultSchema.parse(service.app.read(reconcileDir, base));
    expect(hydrated.tickets).toHaveLength(1);
    expect(hydrated.tickets[0]).toMatchObject({
      code: "AST26AB-001",
      etag: '"entry-etag-1"',
      requesterName: "Patricia San Martín",
    });
    expect(hydrated.contacts).toHaveLength(1);
    expect(hydrated.categories).toHaveLength(1);
    expect(hydrated.departments).toHaveLength(1);
  });

  test("consulta usuarios, auditorías, salud, inspector preparado y logs redactados", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    await service.install({
      rootDirectory,
      generationId: "admin-read-generation",
      sources: sources(path.join(directory, "sources")),
    });
    fs.mkdirSync(path.join(rootDirectory, "logs"), { recursive: true });
    fs.writeFileSync(
      path.join(rootDirectory, "logs", "app.log"),
      [
        "[2026-11-10 10:00:00] [SYS-INFO] Inicio del sistema | Detalle: ok",
        "[2026-11-10 10:05:00] [ERR-AUTH-01] Fallo de sesión token=secreto123 | Detalle: C:\\Users\\admin\\secret.json",
        "[2026-11-10 10:10:00] [ERR-SYNC-02] Conflicto remoto Bearer abc.def.ghi",
      ].join("\n"),
      "utf8",
    );
    const baseQuery = {
      userSearch: "",
      role: "" as const,
      auditPage: 1,
      auditLimit: 1,
      inspectorDatabase: "users" as const,
      inspectorTable: "usuarios" as const,
      inspectorSearch: "",
      inspectorPage: 1,
      inspectorLimit: 2,
      logSeverity: "all" as const,
      logSearch: "",
      logPage: 1,
      logLimit: 10,
    };
    const initial = service.admin.read(rootDirectory, baseQuery);
    expect(initial).toMatchObject({
      users: [
        { email: "tres@maipu.cl", role: "Administrador" },
        { email: "dos@maipu.cl", role: "Analista" },
        { email: "uno@maipu.cl", role: "Analista" },
      ],
      userSummary: { total: 3, administrators: 1 },
      audits: [{ occurredAt: "2026-11-08 09:00", status: "En Proceso" }],
      auditMonthly: [{ occurredAt: "2026-11-08 09:00", status: "En Proceso" }],
      auditTotal: 2,
      auditPage: 1,
      auditLimit: 1,
      auditSnapshot: { entered: 1, accepted: 2, rejected: 1, published: 2 },
      databaseHealth: [
        { database: "data", fileName: "data.db", integrity: "ok" },
        { database: "users", fileName: "users.db", integrity: "ok" },
        { database: "app", fileName: "app.db", integrity: "ok" },
        { database: "local", fileName: "local.db", integrity: "ok" },
      ],
      inspector: {
        database: "users",
        table: "usuarios",
        total: 3,
        page: 1,
        limit: 2,
      },
      logs: {
        total: 3,
        items: [
          {
            code: "ERR-SYNC-02",
            severity: "warn",
            message: "Conflicto remoto Bearer [REDACTED]",
          },
          {
            code: "ERR-AUTH-01",
            severity: "auth",
            message: "Fallo de sesión [REDACTED]",
            details: "[REDACTED_PATH]",
          },
          {
            code: "SYS-INFO",
            severity: "info",
            message: "Inicio del sistema",
          },
        ],
      },
    });
    expect(initial.inspector.rows).toHaveLength(2);
    expect(
      service.admin.read(rootDirectory, {
        ...baseQuery,
        userSearch: "tres",
        role: "Administrador",
        auditPage: 2,
        auditLimit: 1,
        inspectorSearch: "tres@maipu.cl",
        logSeverity: "auth",
        logSearch: "sesion",
      }),
    ).toMatchObject({
      users: [{ email: "tres@maipu.cl" }],
      audits: [{ occurredAt: "2026-11-01 09:00", status: "Cerrado" }],
      inspector: {
        total: 1,
        rows: [{ correo: "tres@maipu.cl" }],
      },
      logs: {
        total: 1,
        items: [{ code: "ERR-AUTH-01", severity: "auth" }],
      },
    });
    expect(() =>
      parsePersistenceRequest({
        id: "invalid-inspector-table",
        operation: "admin-read",
        rootDirectory,
        query: {
          ...baseQuery,
          inspectorDatabase: "users",
          inspectorTable: "solicitudes_sh",
        },
      }),
    ).toThrow(/no está permitida/i);
    expect(() =>
      parsePersistenceRequest({
        id: "sql-injection-attempt",
        operation: "admin-read",
        rootDirectory,
        query: {
          ...baseQuery,
          inspectorDatabase: "users",
          inspectorTable: "usuarios; DROP TABLE usuarios;--",
        },
      }),
    ).toThrow(/no está permitida/i);
  });

  test("gestiona alertas estatutarias y correlativos RAP locales en local.db con alcance de representación", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    await service.install({
      rootDirectory,
      generationId: "alerts-generation",
      sources: sources(path.join(directory, "sources")),
    });

    const initialAlerts = service.local.alertsList(
      rootDirectory,
      "2026-11-08",
      "11-1",
      "user-a@maipu.cl::11-1",
    );
    expect(initialAlerts.summary).toEqual({
      total: 1,
      pending: 1,
      snoozed: 0,
      read: 0,
      solicitud: 1,
      publicacion: 0,
      agenda: 0,
    });
    expect(initialAlerts.items[0]?.severity).toBe("warning");

    // Al marcar como leída en estado preventivo ("warning"), otro alcance de usuario no se ve afectado.
    service.local.alertsManage(
      rootDirectory,
      [{ type: "solicitud", requestId: "1", state: "leida" }],
      "11-1",
      "user-a@maipu.cl::11-1",
      "2026-11-08",
    );
    const sameDayOtherUser = service.local.alertsList(
      rootDirectory,
      "2026-11-08",
      "11-1",
      "user-b@maipu.cl::11-1",
    );
    expect(sameDayOtherUser.summary.pending).toBe(1);

    // Al avanzar a 2026-11-10, la alerta pasa a crítica ("danger") y escala automáticamente a activa.
    const escalatedAlerts = service.local.alertsList(
      rootDirectory,
      "2026-11-10",
      "11-1",
      "user-a@maipu.cl::11-1",
    );
    expect(escalatedAlerts.summary).toEqual({
      total: 2,
      pending: 2,
      snoozed: 0,
      read: 0,
      solicitud: 1,
      publicacion: 0,
      agenda: 1,
    });
    expect(escalatedAlerts.items.map((item) => `${item.type}:${item.id}`)).toEqual([
      "solicitud:1",
      "agenda:2",
    ]);
    expect(escalatedAlerts.items[0]?.escalated).toBe(true);
    expect(escalatedAlerts.items[0]?.detalleMateria).toBe("Gestión hídrica");
    expect(escalatedAlerts.items[1]?.detalleMateria).toBe("Plan regulador");

    // Marcar leída en estado crítico la mueve a leídas sin desaparecer del centro de alertas.
    service.local.alertsManage(
      rootDirectory,
      [{ type: "solicitud", requestId: "1", state: "leida" }],
      "11-1",
      "user-a@maipu.cl::11-1",
      "2026-11-10",
    );
    const afterMarkRead = service.local.alertsList(
      rootDirectory,
      "2026-11-10",
      "11-1",
      "user-a@maipu.cl::11-1",
    );
    expect(afterMarkRead.summary.pending).toBe(1);
    expect(afterMarkRead.summary.read).toBe(1);
    expect(afterMarkRead.items.find((item) => item.id === "1")?.managedState).toBe("leida");

    // Posponer la agenda hasta 2026-11-12 la oculta antes de la fecha y la reactiva al cumplirse.
    service.local.alertsManage(
      rootDirectory,
      [{ type: "agenda", requestId: "2", state: "pospuesta", snoozedUntil: "2026-11-12" }],
      "11-1",
      "user-a@maipu.cl::11-1",
      "2026-11-10",
    );
    const afterSnooze = service.local.alertsList(
      rootDirectory,
      "2026-11-10",
      "11-1",
      "user-a@maipu.cl::11-1",
    );
    expect(afterSnooze.summary.pending).toBe(0);
    expect(afterSnooze.summary.snoozed).toBe(1);
    expect(afterSnooze.items.find((item) => item.id === "2")?.managedState).toBe("pospuesta");
    expect(afterSnooze.items.find((item) => item.id === "2")?.snoozedUntil).toBe("2026-11-12");

    service.local.alertsManage(
      rootDirectory,
      [{ type: "solicitud", requestId: "1", state: "activa" }],
      "11-1",
      "user-a@maipu.cl::11-1",
      "2026-11-12",
    );
    const reactivated = service.local.alertsList(
      rootDirectory,
      "2026-11-12",
      "11-1",
      "user-a@maipu.cl::11-1",
    );
    expect(reactivated.items.find((item) => item.id === "1")?.managedState).toBeNull();

    expect(() =>
      service.local.alertsManage(
        rootDirectory,
        [{ type: "agenda", requestId: "3", state: "leida" }],
        "11-1",
        "user-a@maipu.cl::11-1",
        "2026-11-10",
      ),
    ).toThrow(/alcance/i);

    const initialSeq = service.local.reportSequenceGet(rootDirectory, "2026-11-10");
    expect(initialSeq).toEqual({
      current: 1,
      formattedNext: "RAP261110-001",
    });

    const consumed = service.local.reportSequenceConsume(rootDirectory, 3, "2026-11-10");
    expect(consumed).toEqual({
      start: 1,
      count: 3,
      next: 4,
      firstCode: "RAP261110-001",
      codes: ["RAP261110-001", "RAP261110-002", "RAP261110-003"],
    });

    const configured = service.local.reportSequenceSet(rootDirectory, 25, "2026-11-10");
    expect(configured).toEqual({
      current: 25,
      formattedNext: "RAP261110-025",
    });
  });

  test("ejecuta mutaciones de mesa de ayuda y direcciones en app.db con concurrencia ETag If-Match", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    await service.install({
      rootDirectory,
      generationId: "helpdesk-mutations-generation",
      sources: sources(path.join(directory, "sources")),
    });

    const createdEntry = service.app.createEntry(
      rootDirectory,
      {
        occurredAt: "2026-11-11 10:30",
        channel: "teams",
        requesterName: "Pedro Soto",
        department: "SECPLA",
        email: "pedro@maipu.cl",
        phone: "+56911112222",
        category: "Audiencias",
        lobbyFolio: "MU143-999",
        reason: "Orientación en registro de audiencia",
        solution: "Caso resuelto en línea",
        status: "resuelta",
        represented: "Empresa Sur",
        contactId: null,
      },
      "admin@maipu.cl",
      "11111111-1111-4111-8111-111111111101",
    );
    expect(createdEntry.etag).toBe("1");
    expect(createdEntry.ticket.code).toMatch(/^AST-2026-/);
    expect(createdEntry.ticket.requesterName).toBe("Pedro Soto");

    const updatedEntry = service.app.updateEntry(
      rootDirectory,
      {
        id: createdEntry.ticket.id,
        expectedEtag: createdEntry.etag,
        occurredAt: "2026-11-11 11:00",
        channel: "teams",
        requesterName: "Pedro Soto",
        department: "SECPLA",
        email: "pedro@maipu.cl",
        phone: "+56911112222",
        category: "Audiencias",
        lobbyFolio: "MU143-999",
        reason: "Orientación actualizada",
        solution: "Documentación validada",
        status: "resuelta",
        represented: "Empresa Sur",
        contactId: null,
      },
      "11111111-1111-4111-8111-111111111102",
    );
    expect(updatedEntry.etag).toBe("2");
    expect(updatedEntry.ticket.reason).toBe("Orientación actualizada");

    expect(() =>
      service.app.updateEntry(
        rootDirectory,
        {
          id: createdEntry.ticket.id,
          expectedEtag: "1",
          occurredAt: "2026-11-11 11:15",
          channel: "teams",
          requesterName: "Pedro Soto",
          department: "SECPLA",
          email: "pedro@maipu.cl",
          phone: "+56911112222",
          category: "Audiencias",
          lobbyFolio: "MU143-999",
          reason: "Intento con ETag obsoleto",
          solution: null,
          status: "pendiente",
          represented: null,
          contactId: null,
        },
        "11111111-1111-4111-8111-111111111103",
      ),
    ).toThrow(/ETag actual: 2/i);

    const deletedEntry = service.app.deleteEntry(
      rootDirectory,
      { id: createdEntry.ticket.id, expectedEtag: updatedEntry.etag },
      "11111111-1111-4111-8111-111111111104",
    );
    expect(deletedEntry.etag).toBe("3");

    const createdContact = service.app.createContact(
      rootDirectory,
      {
        name: "Lucía Gómez",
        department: "DAF",
        email: "lucia@maipu.cl",
        phone: "225770000",
        notes: "Contacto financiero",
      },
      "11111111-1111-4111-8111-111111111105",
    );
    expect(createdContact.contact.name).toBe("Lucía Gómez");

    const updatedContact = service.app.updateContact(
      rootDirectory,
      {
        id: createdContact.contact.id,
        expectedEtag: createdContact.etag,
        name: "Lucía Gómez R.",
        department: "DAF",
        email: "lucia.gomez@maipu.cl",
        phone: "225770001",
        notes: "Actualizado",
      },
      "11111111-1111-4111-8111-111111111106",
    );
    expect(updatedContact.etag).toBe("2");

    const mergedContacts = service.app.mergeContacts(
      rootDirectory,
      {
        targetId: "1",
        sourceIds: [createdContact.contact.id],
        expectedEtag: "1",
      },
      "11111111-1111-4111-8111-111111111107",
    );
    expect(mergedContacts.mergedCount).toBe(1);
    expect(mergedContacts.etag).toBe("2");

    const createdCategory = service.app.createCategory(
      rootDirectory,
      { name: "Capacitación", description: "Talleres internos" },
      "11111111-1111-4111-8111-111111111108",
    );
    const updatedCategory = service.app.updateCategory(
      rootDirectory,
      {
        id: createdCategory.category.id,
        expectedEtag: createdCategory.etag,
        name: "Capacitación Ley Lobby",
        description: "Talleres institucionales",
      },
      "11111111-1111-4111-8111-111111111109",
    );
    expect(updatedCategory.etag).toBe("2");

    const reorderedCategories = service.app.reorderCategories(
      rootDirectory,
      {
        ids: [createdCategory.category.id, "1", "2"],
        expectedEtag: "1",
      },
      "11111111-1111-4111-8111-111111111110",
    );
    expect(reorderedCategories.etag).toBe("2");

    const deletedCategory = service.app.deleteCategory(
      rootDirectory,
      { id: createdCategory.category.id, expectedEtag: updatedCategory.etag },
      "11111111-1111-4111-8111-111111111111",
    );
    expect(deletedCategory.etag).toBe("3");

    const createdDept = service.app.createDepartment(
      rootDirectory,
      { acronym: "DIDECO", name: "Dirección de Desarrollo Comunitario" },
      "11111111-1111-4111-8111-111111111112",
    );
    const updatedDept = service.app.updateDepartment(
      rootDirectory,
      {
        id: createdDept.department.id,
        expectedEtag: createdDept.etag,
        acronym: "DIDECO",
        name: "Dirección Desarrollo Comunitario",
      },
      "11111111-1111-4111-8111-111111111113",
    );
    expect(updatedDept.etag).toBe("2");

    const reorderedDepts = service.app.reorderDepartments(
      rootDirectory,
      {
        ids: [createdDept.department.id, "1", "2"],
        expectedEtag: "1",
      },
      "11111111-1111-4111-8111-111111111114",
    );
    expect(reorderedDepts.etag).toBe("2");

    const deletedDept = service.app.deleteDepartment(
      rootDirectory,
      { id: createdDept.department.id, expectedEtag: updatedDept.etag },
      "11111111-1111-4111-8111-111111111115",
    );
    expect(deletedDept.etag).toBe("3");

    const createdAudit = service.admin.createAudit(
      rootDirectory,
      {
        occurredAt: "2026-11-11 09:00",
        entered: 3,
        accepted: 4,
        rejected: 1,
        suspended: 0,
        cancelled: 0,
        delegated: 1,
        published: 4,
        status: "En revisión",
      },
      "Admin Prueba",
      "11111111-1111-4111-8111-111111111116",
    );
    expect(createdAudit.etag).toBe("1");
    expect(createdAudit.audit.total).toBe(9);
    expect(createdAudit.audit.user).toBe("Admin Prueba");

    const updatedAudit = service.admin.updateAudit(
      rootDirectory,
      {
        id: createdAudit.audit.id,
        expectedEtag: createdAudit.etag,
        occurredAt: "2026-11-11 09:30",
        entered: 3,
        accepted: 5,
        rejected: 1,
        suspended: 0,
        cancelled: 0,
        delegated: 1,
        published: 5,
        status: "Cerrado",
      },
      "Admin Prueba",
      "11111111-1111-4111-8111-111111111117",
    );
    expect(updatedAudit.etag).toBe("2");
    expect(updatedAudit.audit.total).toBe(10);
    expect(updatedAudit.audit.status).toBe("Cerrado");

    expect(() =>
      service.admin.updateAudit(
        rootDirectory,
        {
          id: createdAudit.audit.id,
          expectedEtag: "1",
          occurredAt: "2026-11-11 09:45",
          entered: 1,
          accepted: 1,
          rejected: 0,
          suspended: 0,
          cancelled: 0,
          delegated: 0,
          published: 1,
          status: "Borrador",
        },
        "Admin Prueba",
        "11111111-1111-4111-8111-111111111118",
      ),
    ).toThrow(/ETag actual: 2/i);

    const deletedAudit = service.admin.deleteAudit(
      rootDirectory,
      { id: createdAudit.audit.id, expectedEtag: updatedAudit.etag },
      "11111111-1111-4111-8111-111111111119",
    );
    expect(deletedAudit.etag).toBe("3");

    expect(service.active(rootDirectory)?.generationId).toBe("helpdesk-mutations-generation");
  });

  test("genera libros Excel OpenXML con neutralización de fórmulas y documentos PDF 1.4 estructurados en el utility process", async () => {
    const directory = temporary();
    const service = new PersistenceService();
    const excelPath = path.join(directory, "exports", "solicitudes.xlsx");
    const pdfPath = path.join(directory, "exports", "reporte.pdf");

    expect(neutralizeSpreadsheetFormula("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(neutralizeSpreadsheetFormula("+CMD|'/C calc'!A0")).toBe("'+CMD|'/C calc'!A0");
    expect(neutralizeSpreadsheetFormula("Texto seguro")).toBe("Texto seguro");

    const excelRequest = parsePersistenceRequest({
      id: "req-excel-1",
      operation: "excel-generate",
      targetPath: excelPath,
      sheetName: "Solicitudes",
      rows: [
        {
          Folio: "MU143-001",
          FormulaPeligrosa: '=HYPERLINK("http://malicioso")',
          Monto: 15000,
          Vigente: true,
        },
      ],
    });
    await executePersistenceRequest(service, excelRequest);
    expect(fs.existsSync(excelPath)).toBe(true);
    const excelBytes = fs.readFileSync(excelPath);
    // Cabecera PK\x03\x04 de contenedor OpenXML ZIP
    expect(excelBytes.subarray(0, 4).toString("binary")).toBe("PK\u0003\u0004");

    // Verificar con el lector OpenXML nativo que el libro generado es legible y neutralizó la fórmula
    const workbook = readExcelWorkbookFile(excelPath);
    expect(workbook.sheetNames).toEqual(["Solicitudes"]);
    const rows = workbook.sheets["Solicitudes"]?.rows ?? [];
    expect(rows).toEqual([
      {
        Folio: "MU143-001",
        FormulaPeligrosa: '\'=HYPERLINK("http://malicioso")',
        Monto: 15000,
        Vigente: true,
      },
    ]);

    const pdfRequest = parsePersistenceRequest({
      id: "req-pdf-1",
      operation: "pdf-generate",
      targetPath: pdfPath,
      documentModel: {
        title: "Reporte de Solicitudes de Audiencia — Ley del Lobby",
        subtitle: "Ilustre Municipalidad de Maipú",
        reportCode: "RAP261111-001",
        generatedAt: "2026-11-11",
        summary: [{ label: "Total solicitudes", value: "1" }],
        sections: [
          {
            heading: "Solicitudes vigentes",
            columns: ["Folio", "Sujeto Pasivo", "Estado"],
            rows: [["MU143-001", "Alcalde", "Aceptada"]],
          },
        ],
        footerNote: "Documento oficial generado sin HTML arbitrario",
      },
    });
    await executePersistenceRequest(service, pdfRequest);
    expect(fs.existsSync(pdfPath)).toBe(true);
    const pdfText = fs.readFileSync(pdfPath, "latin1");
    expect(pdfText.startsWith("%PDF-1.4\n")).toBe(true);
    expect(pdfText).toContain("Reporte de Solicitudes de Audiencia \\227 Ley del");
    expect(pdfText).toContain("(Lobby)");
    expect(pdfText).toContain("RAP261111-001");
    expect(pdfText).toContain("MU143-001");
    expect(pdfText).toContain("Alcalde");
    expect(pdfText).toContain("Aceptada");
    expect(pdfText).toContain("re f");
    expect(pdfText).toContain("P\\341gina 1 de 1");
    expect(pdfText.trimEnd().endsWith("%%EOF")).toBe(true);

    const multiPagePdfPath = path.join(directory, "reporte-multipagina.pdf");
    generateStructuredPdfFile(multiPagePdfPath, {
      title: "Nómina Extensa — Prueba Paginación",
      subtitle: "Consolidado general",
      reportCode: null,
      generatedAt: "2026-11-18",
      summary: [{ label: "Registros", value: "45" }],
      sections: [
        {
          heading: "Solicitudes",
          columns: ["Folio", "Sujeto Pasivo", "Estado"],
          rows: Array.from({ length: 45 }, (_, idx) => [
            `MU-${String(idx + 1).padStart(3, "0")}`,
            "Director de Tránsito y Transporte Público",
            idx % 2 === 0 ? "Aceptada" : "Ingresada",
          ]),
        },
      ],
      footerNote: null,
    });
    const multiText = fs.readFileSync(multiPagePdfPath, "latin1");
    expect(multiText).toContain("P\\341gina 1 de 2");
    expect(multiText).toContain("P\\341gina 2 de 2");

    const verticalRequestsPdfPath = path.join(directory, "reporte-vertical-solicitudes.pdf");
    generateStructuredPdfFile(verticalRequestsPdfPath, {
      title: "Solicitudes Completas — Ley del Lobby",
      subtitle: "Consolidado general",
      reportCode: null,
      generatedAt: "2026-11-19",
      summary: [
        { label: "Registros exportados", value: "1" },
        { label: "Total filtrado", value: "1" },
        { label: "Filtros activos", value: "Sin filtros" },
      ],
      sections: [
        {
          heading: "Solicitudes",
          columns: ["Folio", "Fechas", "Sujeto Pasivo", "Sujeto Activo", "Estado"],
          rows: [
            [
              "MU163AW2378335",
              "Ing.: 18-11-2026\nResp.: 20-11-2026\nAg.: 25-11-2026 10:30",
              "Persona Uno\nDirector de Control",
              "Gestora Uno\nEmpresa Demo SpA",
              "Ingresada\nDDP · 23-11-26 (+2d)",
            ],
          ],
        },
      ],
      footerNote: null,
    });
    const verticalRequestsText = fs.readFileSync(verticalRequestsPdfPath, "latin1");
    expect(verticalRequestsText).toContain("/MediaBox [0 0 612 792]");
    expect(verticalRequestsText).toContain("/MarkInfo << /Marked true >>");
    expect(verticalRequestsText).toContain("/StructTreeRoot");
    expect(verticalRequestsText).toContain("/ParentTree");
    expect(verticalRequestsText).toContain("/StructParents 0");
    expect(verticalRequestsText).toContain("/S /Table");
    expect(verticalRequestsText).toContain("/S /THead");
    expect(verticalRequestsText).toContain("/S /TBody");
    expect(verticalRequestsText).toContain("/S /TR");
    expect(verticalRequestsText).toContain("/S /TH");
    expect(verticalRequestsText).toContain("/S /TD");
    expect(verticalRequestsText).toContain("/Artifact BMC");
    expect(verticalRequestsText).toContain("(MU163AW2378335) Tj");
    expect(verticalRequestsText).toContain("(DDP \\267 23-11-26 \\(+2d\\)) Tj");
    expect(verticalRequestsText).toMatch(
      /\/TD << \/MCID \d+ >> BDC\nBT[\s\S]*?\(Ing\.: 18-11-2026\) Tj[\s\S]*?Td[\s\S]*?\(Resp\.: 20-11-2026\) Tj[\s\S]*?Td[\s\S]*?\(Ag\.: 25-11-2026 10:30\) Tj\nET\nEMC/,
    );
    expect(verticalRequestsText).toContain("Persona Uno");
    expect(verticalRequestsText).toContain("Director de Control");
    expect(verticalRequestsText).toContain("Empresa Demo SpA");
    expect(verticalRequestsText).toContain("Reporte generado el 19-11-2026");
    expect(verticalRequestsText).not.toMatch(/institucional|municipal|legal|Excel/i);

    const verticalBandPdfPath = path.join(directory, "reporte-vertical-banda.pdf");
    generateStructuredPdfFile(verticalBandPdfPath, {
      title: "Nómina con Banda de Detalle — Ley del Lobby",
      subtitle: "Consolidado general",
      reportCode: null,
      generatedAt: "2026-11-19",
      summary: [{ label: "Registros", value: "1" }],
      sections: [
        {
          heading: "Solicitudes con materia",
          columns: ["# / Folio", "Fechas", "Sujeto Pasivo", "Sujeto Activo", "Estado", "Materia"],
          rows: [
            [
              "#1\nMU163-001",
              "Ing.: 18-11-2026\nResp.: —\nAg.: —",
              "Persona Uno\nDirector de Control",
              "Gestora Uno\nEmpresa Demo SpA",
              "Ingresada\nDDP · 25-11-26 (+4d)",
              "Audiencia de prueba sobre desarrollo territorial",
            ],
          ],
        },
      ],
      footerNote: null,
    });
    const verticalBandText = fs.readFileSync(verticalBandPdfPath, "latin1");
    expect(verticalBandText).toContain("/MediaBox [0 0 612 792]");
    expect(verticalBandText).toContain("(Materia: ) Tj");
    expect(verticalBandText).toContain("(Audiencia de prueba sobre desarrollo territorial) Tj");
    expect(verticalBandText).not.toMatch(/institucional|municipal|legal/i);

    const consolidatedVerticalPdfPath = path.join(directory, "reporte-consolidado-vertical.pdf");
    generateStructuredPdfFile(consolidatedVerticalPdfPath, {
      title: "Consolidado de Solicitudes de Audiencia — Ley del Lobby",
      subtitle: "Filtros: Vigencia: Solo Vigentes",
      reportCode: null,
      generatedAt: "2026-11-20",
      summary: [
        { label: "Total Solicitudes", value: "10" },
        { label: "En Plazo", value: "8 (80.0%)" },
        { label: "Fuera de Plazo", value: "2 (20.0%)" },
        { label: "Pend. Publicación", value: "3" },
      ],
      sections: [
        {
          heading: "Resumen por Sujeto Pasivo y Cargo",
          columns: [
            "Sujeto Pasivo",
            "Total",
            "Ing.",
            "Acep.",
            "Rech.",
            "Susp.",
            "Canc.",
            "Enc.",
            "P.Pub.",
            "En Plazo",
            "F. Plazo",
          ],
          rows: [
            ["Tomás Vodanovic\nAlcalde [ALC]", "4", "2", "1", "0", "0", "0", "0", "1", "3", "1"],
            [
              "Persona Dos\nDirector de Obras (DOM) [DOM]",
              "4",
              "1",
              "0",
              "1",
              "0",
              "0",
              "0",
              "2",
              "3",
              "1",
            ],
            ["Persona Tres\nSecretaría [SECMUN]", "2", "1", "0", "0", "1", "0", "0", "0", "2", "0"],
            ["TOTALES CONSOLIDADOS", "10", "4", "1", "1", "1", "0", "0", "3", "8", "2"],
          ],
        },
      ],
      footerNote: "Consolidado de 3 sujetos pasivos / cargos · 10 solicitudes analizadas",
    });
    const consolidatedText = fs.readFileSync(consolidatedVerticalPdfPath, "latin1");
    expect(consolidatedText.startsWith("%PDF-1.4\n")).toBe(true);
    expect(consolidatedText).toContain("/MediaBox [0 0 612 792]");
    expect(consolidatedText).toContain("/StructTreeRoot");
    expect(consolidatedText).toContain("(3 registros)");
    expect(consolidatedText).toContain("(TOTALES CONSOLIDADOS)");
    expect(consolidatedText).not.toMatch(/institucional|municipal|legal/i);

    const rapSubjectPdfPath = path.join(directory, "reporte-rap-individual-7col.pdf");
    generateStructuredPdfFile(rapSubjectPdfPath, {
      title: "Reporte de Solicitudes de Audiencia",
      subtitle: "Tomás Vodanovic · Alcalde",
      reportCode: "RAP261120-001",
      generatedAt: "2026-11-20",
      summary: [
        { label: "Total Solicitudes", value: "1" },
        { label: "En Plazo", value: "1" },
        { label: "Fuera de Plazo", value: "0" },
        { label: "Pend. Publicación", value: "0" },
      ],
      sections: [
        {
          heading: "Detalle de solicitudes",
          columns: [
            "#",
            "Folio",
            "Cargo",
            "Ingreso / Plazo Resp.",
            "Agenda / Plazo Pub.",
            "Estado",
            "Plazo / Retraso",
          ],
          rows: [
            [
              "1",
              "MU163AW2379250",
              "Alcalde",
              "19-11-2026\nDDL 24-11-2026",
              "—",
              "Ingresada",
              "DDP\n24-11-26 (+3d)",
            ],
          ],
        },
      ],
      footerNote: "Correlativo RAP: RAP261120-001 · Filtros: Vigencia: Solo Vigentes",
    });
    const rapSubjectText = fs.readFileSync(rapSubjectPdfPath, "latin1");
    expect(rapSubjectText.startsWith("%PDF-1.4\n")).toBe(true);
    expect(rapSubjectText).toContain("RAP261120-001");
    expect(rapSubjectText).toContain("(MU163AW2379250)");
    expect(rapSubjectText).not.toMatch(/institucional|municipal|legal/i);

    const longFilters = [
      "Estados: Ingresada, Aceptada, Rechazada, Suspendida, Cancelada, Encomendada, Pendiente de publicación",
      "Vigencia: Solo Vigentes",
      "Dirección: Dirección de Administración y Finanzas",
      "Sujeto Pasivo: Persona Representante Con Nombre Compuesto",
      "Cargo: Director de Administración y Finanzas Subrogante",
      "Fecha Desde: 01-01-2026",
      "Fecha Hasta: 30-11-2026",
    ].join(" · ");
    expect(longFilters.length).toBeGreaterThan(250);

    const longSubtitle =
      "Resumen extendido de solicitudes de audiencia con detalle completo para verificación de cabecera sin recortes ni puntos suspensivos";

    const fullFiltersPdfPath = path.join(directory, "reporte-filtros-completos.pdf");
    generateStructuredPdfFile(fullFiltersPdfPath, {
      title: "Consolidado de Solicitudes de Audiencia — Ley del Lobby",
      subtitle: longSubtitle,
      reportCode: "RAP261120-099",
      generatedAt: "2026-11-20",
      summary: [
        { label: "Total Solicitudes", value: "10" },
        { label: "En Plazo", value: "8 (80.0%)" },
        { label: "Fuera de Plazo", value: "2 (20.0%)" },
        { label: "Pend. Publicación", value: "3" },
        { label: "Filtros aplicados", value: longFilters },
      ],
      sections: [
        {
          heading: "Resumen por Sujeto Pasivo y Cargo",
          columns: [
            "Sujeto Pasivo",
            "Total",
            "Ing.",
            "Acep.",
            "Rech.",
            "Susp.",
            "Canc.",
            "Enc.",
            "P.Pub.",
            "En Plazo",
            "F. Plazo",
          ],
          rows: [["TOTALES CONSOLIDADOS", "10", "4", "1", "1", "1", "0", "0", "3", "8", "2"]],
        },
      ],
      footerNote: "Consolidado de 1 sujeto pasivo · 10 solicitudes analizadas",
    });
    const fullFiltersRaw = fs.readFileSync(fullFiltersPdfPath, "latin1");
    expect(fullFiltersRaw.startsWith("%PDF-1.4\n")).toBe(true);
    expect(fullFiltersRaw).toContain("/MediaBox [0 0 612 792]");
    expect(fullFiltersRaw).toContain("/StructTreeRoot");
    const decodedFilterStream = fullFiltersRaw
      .replace(/\\([0-7]{3})/g, (_m, oct: string) => String.fromCharCode(parseInt(oct, 8)))
      .replace(/\\([()\\])/g, "$1")
      .replace(/\)\s*Tj[\s\S]*?\(/g, " ");
    expect(decodedFilterStream).toContain("FILTROS APLICADOS");
    for (const part of longFilters.split(" · ")) {
      for (const word of part.split(/\s+/)) {
        expect(decodedFilterStream).toContain(word);
      }
    }
    for (const subWord of longSubtitle.split(/\s+/)) {
      expect(decodedFilterStream).toContain(subWord);
    }
    expect(decodedFilterStream).not.toContain("...");
    expect(fullFiltersRaw).not.toMatch(/institucional|municipal|legal/i);

    // También expuestos como helpers directos
    expect(typeof generateExcelWorkbookFile).toBe("function");
    expect(typeof generateStructuredPdfFile).toBe("function");
  });

  test("valida las 6 hojas obligatorias del libro Excel e instala atómicamente una nueva generación con auditoría de sincronización", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "storage");
    const service = new PersistenceService();

    await service.install({
      rootDirectory,
      generationId: "initial-import-base",
      sources: sources(path.join(directory, "source")),
    });

    const invalidExcelPath = path.join(directory, "invalid-missing-sisph.xlsx");
    generateMultiSheetExcelWorkbookFile(invalidExcelPath, {
      SH: [],
      PH: [],
      SPH: [],
      VH: [],
      DH: [],
    });

    await expect(
      service.importExcel({
        rootDirectory,
        excelPath: invalidExcelPath,
        generationId: "invalid-import-gen",
        operationId: "33333333-3333-4333-8333-333333333301",
        userEmail: "admin@maipu.cl",
      }),
    ).rejects.toThrow(/Falta la pestaña obligatoria "SISPH"/i);
    expect(service.active(rootDirectory)?.generationId).toBe("initial-import-base");

    const validExcelPath = path.join(directory, "consolidado-lobby.xlsx");
    const baseImportSheets = {
      SH: [
        {
          id: "9001",
          folio: "AU0022-900",
          fechaIngreso: "2026-11-02 10:00",
          fechaRespuesta: "",
          fechaAgenda: "2026-11-15 11:00",
          sujetoPasivo: "Tomás Vodanovic Escudero",
          cargoSujetoPasivo: "Alcalde",
          idSujetoPasivo: "5001",
          sujetoActivo: "María Soto",
          runSujetoActivo: "15.111.222-3",
          generoSujetoActivo: "F",
          representado: "Fundación Ciudad",
          materia: "Infraestructura",
          especificacionMateria: "Veredas",
          estado: "Encomendada",
        },
        {
          id: "9002",
          folio: "AU0022-900",
          fechaIngreso: "2026-11-02 10:30",
          fechaRespuesta: "2026-11-04 09:00",
          fechaAgenda: "2026-11-15 11:00",
          sujetoPasivo: "Directora de Obras",
          cargoSujetoPasivo: "Directora",
          idSujetoPasivo: "5001",
          sujetoActivo: "María Soto",
          runSujetoActivo: "15.111.222-3",
          generoSujetoActivo: "F",
          representado: "Fundación Ciudad",
          materia: "Infraestructura",
          especificacionMateria: "Veredas",
          estado: "Aceptada",
        },
      ],
      PH: [
        {
          id: "8001",
          folio: "AU0022-900",
          fechaInicio: "2026-11-15 11:00",
          fechaTermino: "2026-11-15 11:45",
          duracion: "45",
          fechaPublicacion: "2026-11-20",
          cumplimiento: "Cumple",
          estado: "Finalizada",
          forma: "Presencial",
          materia: "Infraestructura",
          especificacionMateria: "Veredas",
          lugar: "Alcaldía",
          comuna: "Maipú",
          sujetoPasivo: "Directora de Obras",
          cargoSujetoPasivo: "Directora",
          sujetoActivo: "María Soto",
          runSujetoActivo: "15.111.222-3",
          generoSujetoActivo: "F",
          tipoSujetoActivo: "Gestor de intereses",
          representado: "Fundación Ciudad",
        },
      ],
      SPH: [
        {
          id: "5001",
          nombre: "Tomás Vodanovic Escudero",
          run: "17.777.888-9",
          cargo: "Alcalde",
          tipo: "Titular",
          zona: "Maipú",
          fechaInicio: "2021-06-28",
          fechaTermino: "Indefinido",
          respaldoJuridico: "Ley 20.730",
          asistenteTecnico: "Asistente Alcaldía",
        },
      ],
      VH: [
        {
          fechaInicio: "2026-10-10",
          fechaTermino: "2026-10-12",
          fechaUltimaModificacion: "2026-10-15",
          destino: "Valparaíso",
          objeto: "Congreso Municipal",
          tipo: "Nacional",
          sujetoPasivo: "Tomás Vodanovic Escudero",
          cargo: "Alcalde",
          idSujetoPasivo: "5001",
          items: "Pasajes y estadía",
          costoTotal: "180000",
          financiadoPor: "Municipalidad",
        },
      ],
      DH: [
        {
          fecha: "2026-10-20",
          fechaUltimaModificacion: "2026-10-21",
          sujetoPasivo: "Tomás Vodanovic Escudero",
          cargo: "Alcalde",
          idSujetoPasivo: "5001",
          ocasion: "Aniversario comunal",
          descripcion: "Libro histórico",
          procedencia: "Editorial Comunal",
          tipo: "Protocolar",
        },
      ],
      SISPH: [
        {
          fechaIngreso: "2026-11-02",
          folio: "SISPH-2026-001",
          sujetoPasivo: "Carolina Pérez",
          funcion: "Jefa de Presupuesto",
          nombreSolicitante: "María Rojas",
          runSolicitante: "14.222.333-4",
          observaciones: "Solicitud ingresada por jefatura de área.",
          estado: "ingresada",
        },
        {
          fechaIngreso: "2026-10-15",
          folio: "SISPH-2026-002",
          sujetoPasivo: "Luis Soto",
          funcion: "Inspector Técnico",
          nombreSolicitante: "Carlos Díaz",
          runSolicitante: "12.333.444-5",
          observaciones: "Incorporación completada.",
          estado: "finalizada",
        },
      ],
    };
    generateMultiSheetExcelWorkbookFile(validExcelPath, baseImportSheets);

    const importRequest = parsePersistenceRequest({
      id: "req-import-1",
      operation: "data-import",
      rootDirectory,
      excelPath: validExcelPath,
      generationId: "imported-gen-1",
      operationId: "33333333-3333-4333-8333-333333333302",
      userEmail: "admin@maipu.cl",
    });
    const importResult = (await executePersistenceRequest(service, importRequest)) as {
      generationId: string;
      sha256: string;
      stats: {
        sh: { inserts: number };
        ph: { inserts: number };
        sph: { inserts: number };
        vh: { inserts: number };
        dh: { inserts: number };
        sisph: { inserts: number };
      };
    };
    expect(importResult.generationId).toBe("imported-gen-1");
    expect(importResult.stats.sh.inserts).toBe(2);
    expect(importResult.stats.ph.inserts).toBe(1);
    expect(importResult.stats.sph.inserts).toBe(1);
    expect(importResult.stats.vh.inserts).toBe(1);
    expect(importResult.stats.dh.inserts).toBe(1);
    expect(importResult.stats.sisph.inserts).toBe(2);
    expect(service.active(rootDirectory)?.generationId).toBe("imported-gen-1");

    const sisphPage = service.data.sujetoPasivoIncorporacionList(rootDirectory, {
      page: 1,
      limit: 10,
      search: "",
      status: "",
      dateFrom: "",
      dateTo: "",
    });
    expect(sisphPage.total).toBe(2);
    expect(sisphPage.items.map((item) => item.folio)).toEqual(["SISPH-2026-001", "SISPH-2026-002"]);
    // 2026-11-02 + 10 días hábiles chilenos (incluyendo feriado Día de Todos los Santos si aplica; día hábil exacto >= 2026-11-16)
    expect(sisphPage.items[0]?.deadline).toBe("2026-11-16");
    expect(sisphPage.items[0]?.status).toBe("Ingresada");
    expect(sisphPage.items[1]?.status).toBe("Finalizada");
    expect(sisphPage.summary).toMatchObject({
      total: 2,
      entered: 1,
      finalized: 1,
    });

    const adminAfterImport = service.admin.read(rootDirectory, {
      userSearch: "",
      role: "",
      auditPage: 1,
      auditLimit: 10,
      inspectorDatabase: "app",
      inspectorTable: "historial_sincronizaciones",
      inspectorSearch: "",
      inspectorPage: 1,
      inspectorLimit: 10,
      logSeverity: "all",
      logSearch: "",
      logPage: 1,
      logLimit: 10,
    });
    expect(adminAfterImport.lastImport).toMatchObject({
      fileName: path.basename(validExcelPath),
      insertedCount: 8,
      updatedCount: 0,
      user: "admin@maipu.cl",
      status: "Exitoso",
    });

    const requestsList = service.data.solicitudList(
      rootDirectory,
      {
        page: 1,
        limit: 10,
        folio: "AU0022-900",
        sujetoPasivo: "",
        sujetoActivo: "",
        materia: "",
        status: "",
        validity: "all",
        dateFrom: "",
        dateTo: "",
      },
      null,
    );
    expect(requestsList.total).toBe(2);
    expect(requestsList.items[0]).toMatchObject({
      folio: "AU0022-900",
      status: "Aceptada",
      responseDeadline: "2026-11-05",
      delegatedBy: "Tomás Vodanovic Escudero (Alcalde)",
    });

    // Al instalar un snapshot remoto de SharePoint sin tabla SISPH, los registros locales de SISPH se preservan.
    const remoteSources = sources(path.join(directory, "remote-without-sisph"));
    const remoteRaw = fs.readFileSync(remoteSources.data);
    const remoteGzipped = zlib.gzipSync(remoteRaw);
    const remoteGzPath = path.join(directory, "remote-data.db.gz");
    fs.writeFileSync(remoteGzPath, remoteGzipped);
    await service.installSnapshot({
      rootDirectory,
      database: "data",
      generationId: "data-24-remote-without-sisph",
      compressedFile: remoteGzPath,
      expectedSha256: crypto.createHash("sha256").update(remoteRaw).digest("hex"),
      expectedSourceBytes: remoteRaw.length,
      expectedCompressedBytes: remoteGzipped.length,
      remoteGeneration: 24,
      etag: '"24"',
      operationId: "33333333-3333-4333-8333-333333333309",
      direction: "pull",
    });

    const sisphAfterRemotePull = service.data.sujetoPasivoIncorporacionList(rootDirectory, {
      page: 1,
      limit: 10,
      search: "",
      status: "",
      dateFrom: "",
      dateTo: "",
    });
    expect(sisphAfterRemotePull.total).toBe(2);
    expect(sisphAfterRemotePull.items.map((item) => item.folio)).toEqual([
      "SISPH-2026-001",
      "SISPH-2026-002",
    ]);

    // Folios duplicados dentro de SISPH no rompen la restricción UNIQUE.
    const dupExcelPath = path.join(directory, "consolidado-dup-sisph.xlsx");
    generateMultiSheetExcelWorkbookFile(dupExcelPath, {
      ...baseImportSheets,
      SISPH: [
        {
          fechaIngreso: "2026-11-02",
          folio: "SISPH-2026-DUP",
          sujetoPasivo: "Carolina Pérez",
          funcion: "Jefa de Presupuesto",
          nombreSolicitante: "María Rojas",
          runSolicitante: "14.222.333-4",
          observaciones: "Primera fila.",
          estado: "ingresada",
        },
        {
          fechaIngreso: "2026-11-02",
          folio: "SISPH-2026-DUP",
          sujetoPasivo: "Carolina Pérez",
          funcion: "Jefa de Presupuesto",
          nombreSolicitante: "María Rojas",
          runSolicitante: "14.222.333-4",
          observaciones: "Actualización duplicada.",
          estado: "finalizada",
        },
      ],
    });
    const dupImport = await service.importExcel({
      rootDirectory,
      excelPath: dupExcelPath,
      generationId: "imported-dup-sisph",
      operationId: "33333333-3333-4333-8333-333333333310",
      userEmail: "admin@maipu.cl",
    });
    expect(dupImport.stats.sisph.inserts).toBe(1);
    expect(dupImport.stats.sisph.updates).toBe(1);
  });

  test("filtra por dirección agrupando género, subrogancia, comisiones 2770 y preservando cargos oficiales", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    const srcMap = sources(path.join(directory, "sources-directions"));
    const db = new DatabaseSync(srcMap.data);
    db.exec(`
      DELETE FROM solicitudes_sh;
      DELETE FROM publicadas_ph;
      DELETE FROM sujetos_pasivos_vigentes;
      DELETE FROM sujetos_pasivos_sph;
      INSERT INTO sujetos_pasivos_sph(id_sujeto_lobby, rut, nombre, cargo, tipo, fecha_incorporacion, fecha_termino) VALUES
        (1, '11-1', 'Persona A', 'Director de Obras Municipales (DOM)', 'Directivo', '2024-01-01', 'Indefinido'),
        (2, '22-2', 'Persona B', 'Directora de Obras Municipales Subrogante', 'Directivo', '2024-01-01', 'Indefinido'),
        (3, '33-3', 'Persona C', 'Directora de Inspección', 'Directivo', '2024-01-01', 'Indefinido');
      INSERT INTO sujetos_pasivos_vigentes VALUES (1), (2), (3);
      INSERT INTO solicitudes_sh(
        id, id_lobby, folio_lobby, fecha_ingreso, fecha_respuesta, fecha_agendada,
        sujeto_pasivo, cargo, sujeto_pasivo_id, sujeto_activo, rut, genero, representado,
        materia, especificacion_materia, estado, cargo_limpio, codigo_licitacion,
        fecha_limite_sh, dias_habiles_respuesta, estado_cumplimiento_sh, fecha_limite_publicacion, encomendado_por
      ) VALUES
        (1, 1001, 'F-1', '2026-11-01', NULL, NULL, 'Persona A', 'Director de Obras Municipales (DOM) - Persona A', 1, 'Act 1', '1-9', 'M', NULL, 'Permiso', NULL, 'Ingresada', 'Director de Obras Municipales (DOM)', NULL, '2026-11-05', NULL, 'PENDIENTE_EN_PLAZO', NULL, NULL),
        (2, 1002, 'F-2', '2026-11-02', NULL, NULL, 'Persona B', 'Directora de Obras Municipales Subrogante - Persona B', 2, 'Act 2', '2-7', 'F', NULL, 'Obra', NULL, 'Ingresada', 'Directora de Obras Municipales Subrogante', NULL, '2026-11-06', NULL, 'PENDIENTE_EN_PLAZO', NULL, NULL),
        (3, 1003, 'F-3', '2026-11-03', NULL, NULL, 'Persona C', 'Directora de Inspección - Persona C', 3, 'Act 3', '3-5', 'F', NULL, 'Fiscalización', NULL, 'Ingresada', 'Directora de Inspección', NULL, '2026-11-07', NULL, 'PENDIENTE_EN_PLAZO', NULL, NULL),
        (4, 1004, 'F-4', '2026-11-04', NULL, NULL, 'Persona A', '2770-12-LE26 Integrante Comisión Evaluadora - Persona A', 1, 'Act 4', '4-3', 'M', NULL, 'Licitación', NULL, 'Ingresada', '2770-12-LE26 Integrante Comisión Evaluadora', '2770-12-LE26', '2026-11-08', NULL, 'PENDIENTE_EN_PLAZO', NULL, NULL),
        (5, 1005, 'F-5', '2026-11-04', NULL, NULL, 'Persona B', '770-45-LE20 - Persona B', 2, 'Act 5', '5-1', 'F', NULL, 'Licitación', NULL, 'Ingresada', '770-45-LE20', NULL, '2026-11-08', NULL, 'PENDIENTE_EN_PLAZO', NULL, NULL),
        (6, 1006, 'F-6', '2026-11-04', NULL, NULL, 'Persona C', '22770-59-LE26 - Persona C', 3, 'Act 6', '6-K', 'F', NULL, 'Licitación', NULL, 'Ingresada', '22770-59-LE26', NULL, '2026-11-08', NULL, 'PENDIENTE_EN_PLAZO', NULL, NULL);
    `);
    db.close();
    await service.install({
      rootDirectory,
      generationId: "dir-filter-gen",
      sources: srcMap,
    });

    const baseReq = {
      page: 1,
      limit: 10,
      folio: "",
      sujetoPasivo: "",
      sujetoActivo: "",
      materia: "",
      status: "",
      validity: "all" as const,
      dateFrom: "",
      dateTo: "",
    };

    const obras = service.data.solicitudList(
      rootDirectory,
      { ...baseReq, direction: "dir:obras municipales" },
      null,
    );
    expect(obras.total).toBe(2);
    expect(obras.items.map((r) => r.cleanPosition).sort()).toEqual([
      "Director de Obras Municipales (DOM)",
      "Directora de Obras Municipales Subrogante",
    ]);

    const comisiones = service.data.solicitudList(
      rootDirectory,
      { ...baseReq, direction: "__comisiones_evaluadoras__" },
      null,
    );
    expect(comisiones.total).toBe(3);
    expect(comisiones.items.map((r) => r.folio).sort()).toEqual(["F-4", "F-5", "F-6"]);

    const analyticsObras = service.data.dashboardAnalytics(
      rootDirectory,
      "2026-11-18",
      {
        validity: "all",
        sujetoPasivo: "",
        position: "",
        direction: "dir:obras municipales",
        dateFrom: "",
        dateTo: "",
      },
      null,
    );
    expect(analyticsObras.total).toBe(2);
  });

  test("separa etapas boardStage del tablero sin duplicar audiencias entre Agenda y Por Publicar", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    const srcMap = sources(path.join(directory, "sources-board"));
    const db = new DatabaseSync(srcMap.data);
    db.exec(`
      DELETE FROM solicitudes_sh;
      DELETE FROM publicadas_ph;
      INSERT INTO solicitudes_sh(
        id, id_lobby, folio_lobby, fecha_ingreso, fecha_respuesta, fecha_agendada,
        sujeto_pasivo, cargo, sujeto_pasivo_id, sujeto_activo, rut, genero, representado,
        materia, especificacion_materia, estado, cargo_limpio, codigo_licitacion,
        fecha_limite_sh, dias_habiles_respuesta, estado_cumplimiento_sh, fecha_limite_publicacion, encomendado_por
      ) VALUES
        (1, 2001, 'B-FUTURE', '2026-11-01', '2026-11-02', '2099-05-10 09:00', 'Persona Uno', 'Director', 1, 'Act 1', '1-9', 'M', NULL, 'Tema futuro', NULL, 'Aceptada', 'Director', NULL, '2026-11-05', -1, 'EN_PLAZO', '2099-05-31', NULL),
        (2, 2002, 'B-SUSP', '2026-11-01', '2026-11-02', NULL, 'Persona Uno', 'Director', 1, 'Act 2', '2-7', 'M', NULL, 'Tema susp', NULL, 'Suspendida', 'Director', NULL, '2026-11-05', -1, 'EN_PLAZO', NULL, NULL),
        (3, 2003, 'B-PAST-UNPUB', '2026-10-01', '2026-10-02', '2020-01-10 10:00', 'Persona Uno', 'Director', 1, 'Act 3', '3-5', 'M', NULL, 'Tema pasado', NULL, 'Aceptada', 'Director', NULL, '2026-10-06', -1, 'EN_PLAZO', '2020-01-31', NULL),
        (4, 2004, 'B-PAST-PUB', '2026-10-01', '2026-10-02', '2020-01-11 10:00', 'Persona Uno', 'Director', 1, 'Act 4', '4-3', 'M', NULL, 'Tema publicado', NULL, 'Aceptada', 'Director', NULL, '2026-10-06', -1, 'EN_PLAZO', '2020-01-31', NULL);
      INSERT INTO publicadas_ph(id, id_lobby, folio_lobby, sujeto_pasivo) VALUES (1, 3001, 'B-PAST-PUB', 'Persona Uno');
    `);
    db.close();
    await service.install({ rootDirectory, generationId: "board-gen", sources: srcMap });

    const baseReq = {
      page: 1,
      limit: 10,
      folio: "",
      sujetoPasivo: "",
      sujetoActivo: "",
      materia: "",
      status: "",
      validity: "all" as const,
      dateFrom: "",
      dateTo: "",
    };

    const col2 = service.data.solicitudList(
      rootDirectory,
      { ...baseReq, boardStage: "scheduled_future" },
      null,
    );
    expect(col2.items.map((r) => r.folio)).toEqual(["B-FUTURE"]);

    const col3 = service.data.solicitudList(
      rootDirectory,
      { ...baseReq, status: "Suspendida" },
      null,
    );
    expect(col3.items.map((r) => r.folio)).toEqual(["B-SUSP"]);

    const col4 = service.data.solicitudList(
      rootDirectory,
      { ...baseReq, boardStage: "pending_publication_past" },
      null,
    );
    expect(col4.items.map((r) => r.folio)).toEqual(["B-PAST-UNPUB"]);
  });

  test("dashboardCatalog preserva guiones internos en cargos de sujetos_pasivos_sph y cargo_limpio", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    const srcMap = sources(path.join(directory, "sources-catalog-hyphen"));
    const db = new DatabaseSync(srcMap.data);
    db.exec(`
      DELETE FROM solicitudes_sh;
      DELETE FROM sujetos_pasivos_vigentes;
      DELETE FROM sujetos_pasivos_sph;
      INSERT INTO sujetos_pasivos_sph(id_sujeto_lobby, rut, nombre, cargo, tipo, fecha_incorporacion, fecha_termino) VALUES
        (1, '11-1', 'Persona Rentas', 'Jefe de Departamento - Rentas', 'Jefatura', '2024-01-01', 'Indefinido');
      INSERT INTO sujetos_pasivos_vigentes VALUES (1);
      INSERT INTO solicitudes_sh(
        id, id_lobby, folio_lobby, fecha_ingreso, fecha_respuesta, fecha_agendada,
        sujeto_pasivo, cargo, sujeto_pasivo_id, sujeto_activo, rut, genero, representado,
        materia, especificacion_materia, estado, cargo_limpio, codigo_licitacion,
        fecha_limite_sh, dias_habiles_respuesta, estado_cumplimiento_sh, fecha_limite_publicacion, encomendado_por
      ) VALUES
        (1, 3001, 'F-RENTAS', '2026-11-01', NULL, NULL, 'Persona Rentas', 'Jefe de Departamento - Rentas - Persona Rentas', 1, 'Act 1', '1-9', 'M', NULL, 'Patente', NULL, 'Ingresada', 'Jefe de Departamento - Rentas', NULL, '2026-11-05', NULL, 'PENDIENTE_EN_PLAZO', NULL, NULL),
        (2, 3002, 'F-FALLBACK', '2026-11-02', NULL, NULL, 'Persona Legacy', 'Director de Tránsito - Persona Legacy', 2, 'Act 2', '2-7', 'M', NULL, 'Permiso', NULL, 'Ingresada', NULL, NULL, '2026-11-06', NULL, 'PENDIENTE_EN_PLAZO', NULL, NULL);
    `);
    db.close();
    await service.install({ rootDirectory, generationId: "catalog-hyphen-gen", sources: srcMap });

    const catalog = service.data.dashboardCatalog(rootDirectory, null);
    expect(catalog.items).toContainEqual({
      name: "Persona Rentas",
      position: "Jefe de Departamento - Rentas",
      current: true,
    });
    expect(catalog.items).toContainEqual({
      name: "Persona Legacy",
      position: "Director de Tránsito",
      current: false,
    });
  });

  test("solicitudList soporta multi-estado con pendingPublication, summary exacto, cargos >200 y materias >10000 sin fallar contratos", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    const srcMap = sources(path.join(directory, "sources-reports-multi"));
    const longPosition = `2770-99-LP26 - ${"X".repeat(240)}`;
    const longDetail = `Detalle extenso: ${"A".repeat(13_500)}`;
    const db = new DatabaseSync(srcMap.data);
    db.exec(`
      DELETE FROM solicitudes_sh;
      DELETE FROM publicadas_ph;
      DELETE FROM sujetos_pasivos_vigentes;
      DELETE FROM sujetos_pasivos_sph;
      INSERT INTO sujetos_pasivos_sph(id_sujeto_lobby, rut, nombre, cargo, tipo, fecha_incorporacion, fecha_termino) VALUES
        (1, '11-1', 'Persona Uno', '${longPosition}', 'Comisión', '2026-01-01', 'Indefinido');
      INSERT INTO sujetos_pasivos_vigentes VALUES (1);
    `);
    db.prepare(
      `
      INSERT INTO solicitudes_sh(
        id, id_lobby, folio_lobby, fecha_ingreso, fecha_respuesta, fecha_agendada,
        sujeto_pasivo, cargo, sujeto_pasivo_id, sujeto_activo, rut, genero, representado,
        materia, especificacion_materia, estado, cargo_limpio, codigo_licitacion,
        fecha_limite_sh, dias_habiles_respuesta, estado_cumplimiento_sh, fecha_limite_publicacion, encomendado_por
      ) VALUES
        (1, 5001, 'F-ING-VENC', '2026-10-01', NULL, NULL, 'Persona Uno', ?, 1, 'Act 1', '1-9', 'M', NULL, 'Tema 1', ?, 'Ingresada', ?, NULL, '2026-10-06', NULL, 'PENDIENTE_VENCIDA', NULL, NULL),
        (2, 5002, 'F-ING-PLAZO', '2099-01-01', NULL, NULL, 'Persona Uno', 'Director', 1, 'Act 2', '2-7', 'M', NULL, 'Tema 2', NULL, 'Ingresada', 'Director', NULL, '2099-01-08', NULL, 'PENDIENTE_EN_PLAZO', NULL, NULL),
        (3, 5003, 'F-SUSP', '2026-11-01', '-', NULL, 'Persona Uno', 'Director', 1, 'Act 3', '3-5', 'M', NULL, 'Tema 3', NULL, 'Suspendida', 'Director', NULL, '2026-11-06', 0, 'EN_PLAZO', NULL, NULL),
        (4, 5004, 'F-PEND-PUB', '2026-11-02', '2026-11-03', '2026-11-20 10:00', 'Persona Uno', 'Director', 1, 'Act 4', '4-3', 'M', NULL, 'Tema 4', ?, 'Aceptada', 'Director', NULL, '2026-11-07', -2, 'EN_PLAZO', '2099-11-30', NULL),
        (5, 5005, 'F-PUB-YA', '2026-10-02', '2026-10-03', '2026-10-20 10:00', 'Persona Uno', 'Director', 1, 'Act 5', '5-1', 'M', NULL, 'Tema 5', ?, 'Aceptada', 'Director', NULL, '2026-10-07', -2, 'EN_PLAZO', '2026-10-30', NULL);
    `,
    ).run(longPosition, longDetail, longPosition, longDetail, longDetail);
    db.exec(`
      INSERT INTO publicadas_ph(id, id_lobby, folio_lobby, sujeto_pasivo)
      VALUES (1, 9001, 'F-PUB-YA', 'Persona Uno');
    `);
    db.close();
    await service.install({ rootDirectory, generationId: "reports-multi-gen", sources: srcMap });

    const multiQuery = solicitudListInputSchema.parse({
      page: 1,
      limit: 10,
      folio: "",
      sujetoPasivo: "",
      sujetoActivo: "",
      materia: "",
      status: "",
      statuses: ["Ingresada", "Suspendida"],
      pendingPublication: true,
      includeSummary: true,
      validity: "current",
      dateFrom: "",
      dateTo: "",
    });
    const parsedMulti = parsePersistenceRequest({
      id: "req-multi-1",
      operation: "solicitudes-list",
      rootDirectory,
      query: multiQuery,
      targetRut: null,
    });
    const resMulti = await executePersistenceRequest(service, parsedMulti);
    const validatedMulti = solicitudListPageSchema.parse(resMulti);

    expect(validatedMulti.total).toBe(4);
    expect(validatedMulti.items.map((r) => r.folio)).toEqual([
      "F-PEND-PUB",
      "F-SUSP",
      "F-ING-PLAZO",
      "F-ING-VENC",
    ]);
    expect(validatedMulti.items[0]?.pendingPublication).toBe(true);
    expect(validatedMulti.summary).toEqual({
      total: 4,
      withoutResponse: 3,
      pendingPublication: 1,
      overdue: 1,
    });

    const dedupQuery = solicitudListInputSchema.parse({
      page: 1,
      limit: 10,
      folio: "",
      sujetoPasivo: "",
      sujetoActivo: "",
      materia: "",
      status: "",
      statuses: ["Aceptada"],
      pendingPublication: true,
      includeSummary: true,
      validity: "all",
      dateFrom: "",
      dateTo: "",
    });
    const resDedup = solicitudListPageSchema.parse(
      service.data.solicitudList(rootDirectory, dedupQuery, null),
    );
    expect(resDedup.total).toBe(2);
    expect(resDedup.items.map((r) => r.folio)).toEqual(["F-PUB-YA", "F-PEND-PUB"]);
    expect(resDedup.summary?.pendingPublication).toBe(1);

    const longPosQuery = solicitudListInputSchema.parse({
      page: 1,
      limit: 10,
      folio: "",
      sujetoPasivo: "",
      sujetoActivo: "",
      materia: "",
      status: "",
      position: longPosition,
      validity: "all",
      dateFrom: "",
      dateTo: "",
    });
    const parsedLongPos = parsePersistenceRequest({
      id: "req-long-pos",
      operation: "solicitudes-list",
      rootDirectory,
      query: longPosQuery,
      targetRut: null,
    });
    const resLongPos = solicitudListPageSchema.parse(
      await executePersistenceRequest(service, parsedLongPos),
    );
    expect(resLongPos.total).toBe(1);
    expect(resLongPos.items[0]?.folio).toBe("F-ING-VENC");
    expect(resLongPos.items[0]?.detalleMateria?.length).toBe(longDetail.length);
  });

  test("pendingPublicationDateMode scheduled aplica rango de fechas sobre fecha_agendada solo en pendientes de publicación", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-26T15:00:00.000Z"));
    try {
      const directory = temporary();
      const rootDirectory = path.join(directory, "profile");
      const service = new PersistenceService();
      const srcMap = sources(path.join(directory, "sources-pending-date-mode"));
      const db = new DatabaseSync(srcMap.data);
      db.exec(`
      DELETE FROM solicitudes_sh;
      DELETE FROM publicadas_ph;
      DELETE FROM sujetos_pasivos_vigentes;
      DELETE FROM sujetos_pasivos_sph;
      INSERT INTO sujetos_pasivos_sph(id_sujeto_lobby, rut, nombre, cargo, tipo, fecha_incorporacion, fecha_termino) VALUES
        (1, '11-1', 'Persona Uno', 'Director', 'Directivo', '2026-01-01', 'Indefinido');
      INSERT INTO sujetos_pasivos_vigentes VALUES (1);
      INSERT INTO solicitudes_sh(
        id, id_lobby, folio_lobby, fecha_ingreso, fecha_respuesta, fecha_agendada,
        sujeto_pasivo, cargo, sujeto_pasivo_id, sujeto_activo, rut, genero, representado,
        materia, especificacion_materia, estado, cargo_limpio, codigo_licitacion,
        fecha_limite_sh, dias_habiles_respuesta, estado_cumplimiento_sh, fecha_limite_publicacion, encomendado_por
      ) VALUES
        (1, 6001, 'F-PP-OCT-AG', '2026-09-28', '2026-09-30', '2026-10-05 10:00', 'Persona Uno', 'Director', 1, 'Act 1', '1-9', 'M', NULL, 'Tema 1', NULL, 'Aceptada', 'Director', NULL, '2026-10-01', -1, 'EN_PLAZO', '2026-10-30', NULL),
        (2, 6002, 'F-PP-NOV-AG', '2026-11-10', '2026-11-11', '2026-11-12 09:00', 'Persona Uno', 'Director', 1, 'Act 2', '2-7', 'M', NULL, 'Tema 2', NULL, 'Aceptada', 'Director', NULL, '2026-11-13', -2, 'EN_PLAZO', '2026-11-30', NULL),
        (3, 6003, 'F-PP-FUT-AG', '2026-11-10', '2026-11-11', '2026-11-25 11:00', 'Persona Uno', 'Director', 1, 'Act 3', '3-5', 'M', NULL, 'Tema 3', NULL, 'Aceptada', 'Director', NULL, '2026-11-13', -2, 'EN_PLAZO', '2026-11-30', NULL),
        (4, 6004, 'F-ING-IN', '2026-11-10', NULL, NULL, 'Persona Uno', 'Director', 1, 'Act 4', '4-3', 'M', NULL, 'Tema 4', NULL, 'Ingresada', 'Director', NULL, '2026-11-13', NULL, 'PENDIENTE_VENCIDA', NULL, NULL),
        (5, 6005, 'F-ING-OUT', '2026-11-18', NULL, NULL, 'Persona Uno', 'Director', 1, 'Act 5', '5-1', 'M', NULL, 'Tema 5', NULL, 'Ingresada', 'Director', NULL, '2026-11-23', NULL, 'PENDIENTE_EN_PLAZO', NULL, NULL),
        (6, 6006, 'F-PUB-NOV', '2026-11-10', '2026-11-11', '2026-11-25 12:00', 'Persona Uno', 'Director', 1, 'Act 6', '6-K', 'M', NULL, 'Tema 6', NULL, 'Aceptada', 'Director', NULL, '2026-11-13', -2, 'EN_PLAZO', '2026-11-30', NULL);
      INSERT INTO publicadas_ph(id, id_lobby, folio_lobby, sujeto_pasivo)
      VALUES (1, 9100, 'F-PUB-NOV', 'Persona Uno');
    `);
      db.close();
      await service.install({
        rootDirectory,
        generationId: "pending-date-mode-gen",
        sources: srcMap,
      });

      const baseReq = {
        page: 1,
        limit: 20,
        folio: "",
        sujetoPasivo: "",
        sujetoActivo: "",
        materia: "",
        status: "",
        validity: "all" as const,
        dateFrom: "",
        dateTo: "",
        includeSummary: true,
      };

      // Modo por defecto ("entry"): usa fecha_ingreso (ej. F-PP-FUT-AG sí entra con dateTo 2026-11-15 y F-PP-OCT-AG queda fuera de octubre)
      const defaultUntilNov15 = solicitudListPageSchema.parse(
        service.data.solicitudList(
          rootDirectory,
          solicitudListInputSchema.parse({
            ...baseReq,
            pendingPublication: true,
            dateTo: "2026-11-15",
          }),
          null,
        ),
      );
      expect(defaultUntilNov15.items.map((r) => r.folio)).toEqual([
        "F-PP-FUT-AG",
        "F-PP-NOV-AG",
        "F-PP-OCT-AG",
      ]);

      const defaultOctober = solicitudListPageSchema.parse(
        service.data.solicitudList(
          rootDirectory,
          solicitudListInputSchema.parse({
            ...baseReq,
            pendingPublication: true,
            dateFrom: "2026-10-01",
            dateTo: "2026-10-31",
          }),
          null,
        ),
      );
      expect(defaultOctober.items).toEqual([]);

      // Modo "scheduled" (Reportes): Pendiente de publicación usa fecha_agendada
      const scheduledOctober = solicitudListPageSchema.parse(
        service.data.solicitudList(
          rootDirectory,
          solicitudListInputSchema.parse({
            ...baseReq,
            pendingPublication: true,
            pendingPublicationDateMode: "scheduled",
            dateFrom: "2026-10-01",
            dateTo: "2026-10-31",
          }),
          null,
        ),
      );
      expect(scheduledOctober.items.map((r) => r.folio)).toEqual(["F-PP-OCT-AG"]);

      // Combinado multi-estado hasta 2026-11-15: Pendiente de publicación por agenda y el resto por ingreso
      const combinedHybrid = solicitudListPageSchema.parse(
        await executePersistenceRequest(
          service,
          parsePersistenceRequest({
            id: "req-hybrid-date",
            operation: "solicitudes-list",
            rootDirectory,
            query: solicitudListInputSchema.parse({
              ...baseReq,
              statuses: ["Ingresada", "Suspendida"],
              pendingPublication: true,
              pendingPublicationDateMode: "scheduled",
              dateTo: "2026-11-15",
            }),
            targetRut: null,
          }),
        ),
      );
      expect(combinedHybrid.total).toBe(3);
      expect(combinedHybrid.items.map((r) => r.folio)).toEqual([
        "F-ING-IN",
        "F-PP-NOV-AG",
        "F-PP-OCT-AG",
      ]);
      expect(combinedHybrid.summary).toEqual({
        total: 3,
        withoutResponse: 1,
        pendingPublication: 2,
        overdue: 2,
      });

      // Sin filtro de estado: ya publicada (F-PUB-NOV) sigue evaluándose por fecha_ingreso (entra en dateTo 2026-11-15)
      const allStatusesHybrid = solicitudListPageSchema.parse(
        service.data.solicitudList(
          rootDirectory,
          solicitudListInputSchema.parse({
            ...baseReq,
            pendingPublicationDateMode: "scheduled",
            dateTo: "2026-11-15",
          }),
          null,
        ),
      );
      expect(allStatusesHybrid.items.map((r) => r.folio)).toEqual([
        "F-PUB-NOV",
        "F-ING-IN",
        "F-PP-NOV-AG",
        "F-PP-OCT-AG",
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  test("calcula solicitudTabCounts en una pasada equivalente a solicitudList y resuelve búsqueda indexada en memoria", async () => {
    const rootDirectory = temporary();
    const sourceDirectory = temporary();
    const dbs = sources(sourceDirectory);
    const dataDb = new DatabaseSync(dbs.data);
    try {
      dataDb.exec(`
        DELETE FROM publicadas_ph;
        DELETE FROM solicitudes_sh;
        DELETE FROM sujetos_pasivos_vigentes;
        DELETE FROM sujetos_pasivos_sph;
        INSERT INTO sujetos_pasivos_sph (id_sujeto_lobby, rut, nombre, cargo, tipo, fecha_incorporacion, fecha_termino) VALUES
          (10, '11-1', 'Ana García', 'Directora', 'Autoridad', '2024-01-01', 'Indefinido');
        INSERT INTO sujetos_pasivos_vigentes (id_sujeto_lobby) VALUES (10);
        INSERT INTO publicadas_ph (id_lobby, folio_lobby, sujeto_pasivo, cargo, sujeto_activo, rut, representado, materia, especificacion_materia, fecha_inicio, fecha_publicacion, cumplimiento) VALUES
          (901, 'F-PUB-01', 'Ana García', 'Directora', 'Carlos Peña', '77-7', 'Org Norte', 'Licitación', 'Obra pública', '2026-04-02', '2026-04-10', 'Dentro de plazo');
        INSERT INTO solicitudes_sh (
          id_lobby, folio_lobby, fecha_ingreso, fecha_respuesta, fecha_agendada,
          sujeto_pasivo, cargo, sujeto_pasivo_id, sujeto_activo, rut, representado,
          materia, especificacion_materia, estado, cargo_limpio, codigo_licitacion,
          fecha_limite_sh, dias_habiles_respuesta, estado_cumplimiento_sh, fecha_limite_publicacion
        ) VALUES
          (101, 'F-ING-01', '2026-04-01', NULL, NULL, 'Ana García', 'Directora', 10, 'José Núñez', '88-8', 'Org Sur', 'Urbanismo', 'Consulta vialidad', 'Ingresada', 'Directora', NULL, '2020-01-05', NULL, 'FDP', NULL),
          (102, 'F-SUSP-01', '2026-04-02', '2026-04-03', NULL, 'Ana García', 'Directora', 10, 'María López', '99-9', 'Org Este', 'Salud', 'Atención primaria', 'Suspendida', 'Directora', NULL, '2030-12-31', 1, 'DDP', NULL),
          (103, 'F-AG-FUT', '2026-04-03', '2026-04-04', '2099-05-10 10:00', 'Ana García', 'Directora', 10, 'Pedro Soto', '55-5', 'Org Oeste', 'Educación', 'Becas escolares', 'Aceptada', 'Directora', NULL, '2030-12-31', 1, 'DDP', '2099-05-20'),
          (104, 'F-PP-PAST', '2026-04-04', '2026-04-05', '2020-02-01 10:00', 'Ana García', 'Directora', 10, 'Lucía Muñoz', '66-6', 'Org Centro', 'Seguridad', 'Luminarias', 'Aceptada', 'Directora', NULL, '2030-12-31', 1, 'DDP', '2020-02-15'),
          (105, 'F-PUB-01', '2026-04-05', '2026-04-06', '2026-04-12 09:00', 'Ana García', 'Directora', 10, 'Carlos Peña', '77-7', 'Org Norte', 'Licitación', 'Obra pública', 'Aceptada', 'Directora', NULL, '2030-12-31', 1, 'DDP', '2026-04-20');
      `);
    } finally {
      dataDb.close();
    }

    const service = new PersistenceService();
    await service.install({
      rootDirectory,
      generationId: "gen-tabcounts",
      sources: dbs,
    });

    const baseCountsFilter = {
      folio: "",
      sujetoPasivo: "",
      sujetoActivo: "",
      materia: "",
      status: "",
      validity: "all" as const,
      dateFrom: "",
      dateTo: "",
    };

    const assertMatchesSingleQueries = async (
      overrides: Partial<ReturnType<typeof solicitudTabCountsInputSchema.parse>>,
    ) => {
      const countsInput = solicitudTabCountsInputSchema.parse({
        ...baseCountsFilter,
        ...overrides,
      });
      const fastCounts = solicitudTabCountsSchema.parse(
        await executePersistenceRequest(
          service,
          parsePersistenceRequest({
            id: "req-tab-counts",
            operation: "solicitudes-tab-counts",
            rootDirectory,
            query: countsInput,
            targetRut: null,
          }),
        ),
      );
      const listBase = { ...countsInput, page: 1, limit: 1 };
      const expectedSolicitudes = service.data.solicitudList(rootDirectory, listBase, null).total;
      const expectedPendingPub = service.data.solicitudList(
        rootDirectory,
        { ...listBase, status: "", pendingPublication: true },
        null,
      ).total;
      const expectedBoard =
        service.data.solicitudList(rootDirectory, { ...listBase, status: "Ingresada" }, null)
          .total +
        service.data.solicitudList(
          rootDirectory,
          { ...listBase, status: "", boardStage: "scheduled_future" },
          null,
        ).total +
        service.data.solicitudList(rootDirectory, { ...listBase, status: "Suspendida" }, null)
          .total +
        service.data.solicitudList(
          rootDirectory,
          { ...listBase, status: "", boardStage: "pending_publication_past" },
          null,
        ).total;

      expect(fastCounts).toEqual({
        solicitudes: expectedSolicitudes,
        pendingPublication: expectedPendingPub,
        board: expectedBoard,
      });
      return fastCounts;
    };

    expect(await assertMatchesSingleQueries({})).toEqual({
      solicitudes: 5,
      pendingPublication: 2,
      board: 4,
    });
    expect(await assertMatchesSingleQueries({ compliance: "Fuera de plazo" })).toEqual({
      solicitudes: 1,
      pendingPublication: 1,
      board: 2,
    });
    expect(await assertMatchesSingleQueries({ compliance: "En plazo" })).toEqual({
      solicitudes: 4,
      pendingPublication: 1,
      board: 2,
    });
    // Búsqueda sin tildes contra texto con tildes (José Núñez -> jose nunez)
    expect(await assertMatchesSingleQueries({ search: "jose nunez" })).toEqual({
      solicitudes: 1,
      pendingPublication: 0,
      board: 1,
    });
    // Coincidencia total en cache (todas comparten 'Ana García')
    expect(await assertMatchesSingleQueries({ search: "ana garcia" })).toEqual({
      solicitudes: 5,
      pendingPublication: 2,
      board: 4,
    });
    // Sin coincidencias (corta antes de tocar SQLite)
    expect(await assertMatchesSingleQueries({ search: "inexistente-xyz" })).toEqual({
      solicitudes: 0,
      pendingPublication: 0,
      board: 0,
    });

    // Paginación más allá del total conserva el total exacto y búsqueda de publicadas por id_lobby
    const beyondLastPage = service.data.solicitudList(
      rootDirectory,
      solicitudListInputSchema.parse({ ...baseCountsFilter, page: 10, limit: 25 }),
      null,
    );
    expect(beyondLastPage.items).toHaveLength(0);
    expect(beyondLastPage.total).toBe(5);

    const publishedSearch = service.data.publicadaList(
      rootDirectory,
      solicitudListInputSchema.parse({ ...baseCountsFilter, page: 1, limit: 10, search: "901" }),
      null,
    );
    expect(publishedSearch.total).toBe(1);
    expect(publishedSearch.items[0]?.folio).toBe("F-PUB-01");
  });

  test("adminReadInputSchema admite forceSync y reconcile restaura ETag SharePoint y usuario tras desfase en auditoría semanal", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    await service.install({
      rootDirectory,
      generationId: "audit-etag-reconcile",
      sources: sources(path.join(directory, "sources")),
    });

    const baseAdminQuery = {
      userSearch: "",
      role: "" as const,
      auditPage: 1,
      auditLimit: 10,
      inspectorDatabase: "app" as const,
      inspectorTable: "auditoria_semanal" as const,
      inspectorSearch: "",
      inspectorPage: 1,
      inspectorLimit: 10,
      logSeverity: "all" as const,
      logSearch: "",
      logPage: 1,
      logLimit: 10,
    };

    expect(adminReadInputSchema.parse({ ...baseAdminQuery, forceSync: true })).toMatchObject({
      forceSync: true,
    });

    const createOpId = "20000000-0000-4000-8000-000000000001";
    const remoteCreateEtag = '"ed33886f-b271-460d-9a6c-0ac80c03cff3,1"';
    const created = service.admin.createAudit(
      rootDirectory,
      {
        occurredAt: "2026-11-30 16:28",
        entered: 179,
        accepted: 5505,
        rejected: 4760,
        suspended: 5,
        cancelled: 1212,
        delegated: 2212,
        published: 5299,
        status: "En revisión",
      },
      "admin@maipu.cl",
      createOpId,
    );
    service.app.syncEntityEtag(
      rootDirectory,
      "audit_weekly",
      created.audit.id,
      remoteCreateEtag,
      createOpId,
    );

    // Simular un fallo previo de sincronización que dejó un ETag local derivado (-v2)
    service.admin.updateAudit(
      rootDirectory,
      {
        id: created.audit.id,
        expectedEtag: remoteCreateEtag,
        occurredAt: "2026-11-30 16:28",
        entered: 180,
        accepted: 5505,
        rejected: 4760,
        suspended: 5,
        cancelled: 1212,
        delegated: 2212,
        published: 5299,
        status: "En revisión",
      },
      "admin@maipu.cl",
      "20000000-0000-4000-8000-000000000002",
    );
    const poisoned = service.admin.read(rootDirectory, baseAdminQuery);
    expect(poisoned.audits[0]?.etag).toBe("ed33886f-b271-460d-9a6c-0ac80c03cff3,1-v2");

    // Reconciliación forzada desde SharePoint restaura ETag autoritativo y preserva user
    const reconciled = service.app.reconcileMutations(rootDirectory, [
      {
        operationId: createOpId,
        collection: "audit_weekly",
        entityId: created.audit.id,
        payloadJson: JSON.stringify({
          id: created.audit.id,
          occurredAt: "2026-11-30 16:28",
          entered: 179,
          accepted: 5505,
          rejected: 4760,
          suspended: 5,
          cancelled: 1212,
          delegated: 2212,
          published: 5299,
          status: "En revisión",
          user: "admin@maipu.cl",
        }),
        etag: remoteCreateEtag,
        committedAt: "2026-11-30T19:28:00Z",
      },
    ]);
    expect(reconciled).toEqual({ applied: 1, skipped: 0 });

    const healed = service.admin.read(rootDirectory, baseAdminQuery);
    expect(healed.audits[0]).toMatchObject({
      id: created.audit.id,
      etag: remoteCreateEtag,
      user: "admin@maipu.cl",
      entered: 179,
    });

    const remoteUpdateEtag = '"ed33886f-b271-460d-9a6c-0ac80c03cff3,2"';
    const updated = service.admin.updateAudit(
      rootDirectory,
      {
        id: created.audit.id,
        expectedEtag: healed.audits[0]!.etag,
        occurredAt: "2026-11-30 16:28",
        entered: 185,
        accepted: 5505,
        rejected: 4760,
        suspended: 5,
        cancelled: 1212,
        delegated: 2212,
        published: 5299,
        status: "Cerrado",
      },
      "admin@maipu.cl",
      "20000000-0000-4000-8000-000000000003",
      remoteUpdateEtag,
    );
    expect(updated.etag).toBe(remoteUpdateEtag);
    expect(updated.audit).toMatchObject({
      entered: 185,
      status: "Cerrado",
      user: "admin@maipu.cl",
      etag: remoteUpdateEtag,
    });
  });

  test("pendingPublicationDateMode by_status_deadline aplica fechas por estado, excluye nulos y reporta excludedWithoutDateCount", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    const srcMap = sources(path.join(directory, "sources-by-status-deadline"));
    const database = new DatabaseSync(srcMap.data);
    try {
      database.exec(`
        DELETE FROM solicitudes_sh;
        DELETE FROM publicadas_ph;
        DELETE FROM sujetos_pasivos_vigentes;
        DELETE FROM sujetos_pasivos_sph;
        INSERT INTO sujetos_pasivos_sph(id_sujeto_lobby, rut, nombre, cargo, tipo, fecha_incorporacion, fecha_termino) VALUES
          (1, '11-1', 'Sujeto A', 'Alcalde', 'Directivo', '2026-01-01', 'Indefinido');
        INSERT INTO sujetos_pasivos_vigentes VALUES (1);
        INSERT INTO publicadas_ph(id, id_lobby, folio_lobby, sujeto_pasivo) VALUES (1, 9200, 'F-ACEP-PUB', 'Sujeto A');

        -- Ingresada: filtra por fecha_limite_sh (DDL = 2026-11-12 entra en Nov, ingreso Oct no importa)
        INSERT INTO solicitudes_sh (id, id_lobby, folio_lobby, fecha_ingreso, fecha_limite_sh, estado, sujeto_pasivo, cargo, sujeto_pasivo_id)
        VALUES (1, 101, 'F-ING-DDL', '2026-10-30', '2026-11-12', 'Ingresada', 'Sujeto A', 'Alcalde', 1);

        -- Ingresada sin DDL: debe excluirse y sumarse en excludedWithoutDateCount
        INSERT INTO solicitudes_sh (id, id_lobby, folio_lobby, fecha_ingreso, fecha_limite_sh, estado, sujeto_pasivo, cargo, sujeto_pasivo_id)
        VALUES (2, 102, 'F-ING-SIN-DDL', '2026-11-05', NULL, 'Ingresada', 'Sujeto A', 'Alcalde', 1);

        -- Aceptada ya publicada: filtra por fecha_limite_publicacion (2026-11-30)
        INSERT INTO solicitudes_sh (id, id_lobby, folio_lobby, fecha_ingreso, fecha_agendada, fecha_limite_publicacion, estado, sujeto_pasivo, cargo, sujeto_pasivo_id)
        VALUES (3, 103, 'F-ACEP-PUB', '2026-10-01', '2026-11-10 09:00', '2026-11-30', 'Aceptada', 'Sujeto A', 'Alcalde', 1);

        -- Pendiente de publicación: filtra por fecha_limite_publicacion (2026-11-30)
        INSERT INTO solicitudes_sh (id, id_lobby, folio_lobby, fecha_ingreso, fecha_agendada, fecha_limite_publicacion, estado, sujeto_pasivo, cargo, sujeto_pasivo_id)
        VALUES (4, 104, 'F-PEND-PUB', '2026-10-15', '2026-11-05 10:00', '2026-11-30', 'Aceptada', 'Sujeto A', 'Alcalde', 1);

        -- Rechazada / Cancelada / Encomendada: filtran por fecha_ingreso
        INSERT INTO solicitudes_sh (id, id_lobby, folio_lobby, fecha_ingreso, fecha_limite_sh, estado, sujeto_pasivo, cargo, sujeto_pasivo_id)
        VALUES
          (5, 105, 'F-RECH-NOV', '2026-11-03', '2026-11-06', 'Rechazada', 'Sujeto A', 'Alcalde', 1),
          (6, 106, 'F-CANC-OCT', '2026-10-28', '2026-11-02', 'Cancelada', 'Sujeto A', 'Alcalde', 1),
          (7, 107, 'F-ENCOM-NOV', '2026-11-18', '2026-11-23', 'Encomendada', 'Sujeto A', 'Alcalde', 1);

        -- Suspendida sin fecha_limite_publicacion guardada: deriva último día hábil del mes de fecha_agendada (2026-11 -> 2026-11-30)
        INSERT INTO solicitudes_sh (id, id_lobby, folio_lobby, fecha_ingreso, fecha_agendada, fecha_limite_publicacion, estado, sujeto_pasivo, cargo, sujeto_pasivo_id)
        VALUES (8, 108, 'F-SUSP-NOV', '2026-10-20', '2026-11-07 12:30', NULL, 'Suspendida', 'Sujeto A', 'Alcalde', 1);

        -- Suspendida sin fecha_agendada ni fecha_limite_publicacion: debe excluirse
        INSERT INTO solicitudes_sh (id, id_lobby, folio_lobby, fecha_ingreso, fecha_agendada, fecha_limite_publicacion, estado, sujeto_pasivo, cargo, sujeto_pasivo_id)
        VALUES (9, 109, 'F-SUSP-SIN-FECHA', '2026-11-10', NULL, NULL, 'Suspendida', 'Sujeto A', 'Alcalde', 1);
      `);
    } finally {
      database.close();
    }

    await service.install({
      rootDirectory,
      generationId: "by-status-deadline-gen",
      sources: srcMap,
    });

    const res = solicitudListPageSchema.parse(
      service.data.solicitudList(
        rootDirectory,
        solicitudListInputSchema.parse({
          page: 1,
          limit: 50,
          folio: "",
          sujetoPasivo: "",
          sujetoActivo: "",
          materia: "",
          status: "",
          validity: "all",
          dateFrom: "2026-11-01",
          dateTo: "2026-11-30",
          pendingPublicationDateMode: "by_status_deadline",
          includeSummary: true,
        }),
        null,
      ),
    );

    // Orden siempre por COALESCE(id_lobby, id) DESC; F-CANC-OCT fuera por ingreso Oct; 102 y 109 excluidos por fecha faltante
    expect(res.items.map((r) => r.folio)).toEqual([
      "F-SUSP-NOV",
      "F-ENCOM-NOV",
      "F-RECH-NOV",
      "F-PEND-PUB",
      "F-ACEP-PUB",
      "F-ING-DDL",
    ]);
    expect(res.total).toBe(6);
    expect(res.excludedWithoutDateCount).toBe(2);
  });

  test("ordena sujetos pasivos por fecha de incorporación desde la más reciente a la más antigua", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    const srcMap = sources(path.join(directory, "sources-subjects-order"));
    const db = new DatabaseSync(srcMap.data);
    try {
      db.exec(`
        DELETE FROM sujetos_pasivos_vigentes;
        DELETE FROM sujetos_pasivos_sph;
        INSERT INTO sujetos_pasivos_sph(id_sujeto_lobby, rut, nombre, cargo, tipo, fecha_incorporacion, fecha_termino) VALUES
          (10, '10-1', 'Indefinido Antiguo', 'Director', 'Directivo', '2024-01-01', 'Indefinido'),
          (20, '20-2', 'Reciente Con Termino', 'Jefatura', 'Directivo', '2026-11-25', '2026-12-04'),
          (30, '30-3', 'Intermedio', 'Comisión', 'Directivo', '2026-10-26', '2026-11-05'),
          (40, '40-4', 'Sin Fecha', 'Encargado', 'Directivo', NULL, 'Indefinido');
        INSERT INTO sujetos_pasivos_vigentes VALUES (10), (20), (40);
      `);
    } finally {
      db.close();
    }

    await service.install({
      rootDirectory,
      generationId: "subjects-order-gen",
      sources: srcMap,
    });

    const page = service.data.sujetoPasivoList(rootDirectory, {
      page: 1,
      limit: 10,
      search: "",
      validity: "all",
      dateType: "incorporation",
      dateFrom: "",
      dateTo: "",
    });
    expect(page.items.map((item) => item.name)).toEqual([
      "Reciente Con Termino",
      "Intermedio",
      "Indefinido Antiguo",
      "Sin Fecha",
    ]);
  });

  test("calcula actividad y agendas pasada/futura por id_sujeto_lobby sin mezclar cargos homónimos", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    const srcMap = sources(path.join(directory, "sources-subjects-activity-by-id"));
    const db = new DatabaseSync(srcMap.data);
    try {
      db.exec(`
        DROP TABLE sujetos_pasivos_sph;
        CREATE TABLE sujetos_pasivos_sph (
          id_sujeto_lobby INTEGER PRIMARY KEY,
          rut TEXT,
          nombre TEXT NOT NULL,
          cargo TEXT,
          tipo TEXT,
          zona TEXT,
          fecha_incorporacion TEXT,
          fecha_termino TEXT,
          respaldo_juridico TEXT,
          asistente_tecnico TEXT
        );
        DELETE FROM sujetos_pasivos_vigentes;
        DELETE FROM solicitudes_sh;
        DELETE FROM viajes_vh;
        DELETE FROM donativos_dh;

        INSERT INTO sujetos_pasivos_sph(
          id_sujeto_lobby, rut, nombre, cargo, tipo, zona, fecha_incorporacion, fecha_termino, respaldo_juridico, asistente_tecnico
        ) VALUES
          (101, '18.111.222-3', 'Camila Rojas', '2770-90-LP26 - Comisión A', 'Comisión', 'Salud', '2026-07-09', 'Indefinido', 'Decreto 101', 'Asistente A'),
          (102, '18.111.222-3', 'Camila Rojas', '2770-126-LP26 - Comisión B', 'Comisión', 'Salud', '2026-08-21', 'Indefinido', 'Decreto 102', 'Asistente B');
        INSERT INTO sujetos_pasivos_vigentes VALUES (101), (102);

        INSERT INTO solicitudes_sh(
          id, id_lobby, folio_lobby, fecha_ingreso, fecha_agendada, sujeto_pasivo, cargo, sujeto_pasivo_id, estado
        ) VALUES
          (1, 5001, 'F-5001', '2026-09-01', '2026-10-15 10:00', 'Camila Rojas', 'Comisión A', 101, 'Aceptada'),
          (2, 5002, 'F-5002', '2026-09-05', '2026-11-20 15:30', 'Camila Rojas', 'Comisión A', 101, 'Aceptada'),
          (3, 5003, 'F-5003', '2026-11-25', '2099-03-10 09:30', 'Camila Rojas', 'Comisión A', 101, 'Aceptada'),
          (4, 5004, 'F-5004', '2026-11-26', '2099-04-01 11:00', 'Camila Rojas', 'Comisión A', 101, 'Ingresada'),
          (5, 5005, 'F-5005', '2026-10-01', NULL, 'Camila Rojas', 'Comisión B', 102, 'Rechazada');

        INSERT INTO viajes_vh(id, id_sujeto_pasivo, sujeto_pasivo, fecha_inicio, costo_total) VALUES
          (1, 101, 'Camila Rojas', '2026-08-10', 120000),
          (2, 101, 'Camila Rojas', '2026-10-22', 80000);

        INSERT INTO donativos_dh(id, id_sujeto_pasivo, sujeto_pasivo, fecha) VALUES
          (1, 102, 'Camila Rojas', '2026-09-18');
      `);
    } finally {
      db.close();
    }

    await service.install({
      rootDirectory,
      generationId: "subjects-activity-gen",
      sources: srcMap,
    });

    const page = service.data.sujetoPasivoList(rootDirectory, {
      page: 1,
      limit: 10,
      search: "",
      validity: "all",
      dateType: "incorporation",
      dateFrom: "",
      dateTo: "",
    });
    expect(page.items).toHaveLength(2);
    expect(page.items[0]).toMatchObject({
      id: "102",
      name: "Camila Rojas",
      legalSupport: "Decreto 102",
      technicalAssistant: "Asistente B",
      acceptedRequestsCount: 0,
      totalRequestsCount: 1,
      lastScheduledAt: null,
      nextScheduledAt: null,
      travelsCount: 0,
      lastTravelAt: null,
      totalTravelCost: 0,
      donationsCount: 1,
      lastDonationAt: "2026-09-18",
    });
    expect(page.items[1]).toMatchObject({
      id: "101",
      name: "Camila Rojas",
      legalSupport: "Decreto 101",
      technicalAssistant: "Asistente A",
      acceptedRequestsCount: 3,
      totalRequestsCount: 4,
      lastScheduledAt: "2026-11-20 15:30",
      nextScheduledAt: "2099-03-10 09:30",
      travelsCount: 2,
      lastTravelAt: "2026-10-22",
      totalTravelCost: 200000,
      donationsCount: 0,
      lastDonationAt: null,
    });
  });
});
