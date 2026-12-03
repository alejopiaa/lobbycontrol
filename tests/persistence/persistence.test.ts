import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, test } from "vitest";
import {
  DATABASE_NAMES,
  PersistenceError,
  PersistenceService,
  executePersistenceRequest,
  parsePersistenceRequest,
  readExcelWorkbookFile,
  type DatabaseName,
  type InstallationCrashPoint,
} from "@lobbycontrol/persistence";

const temporaryDirectories: string[] = [];

function temporary(): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "lobby-persistence-"));
  temporaryDirectories.push(directory);
  return directory;
}

function sha256(file: string): string {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function createSources(directory: string, marker: string): Record<DatabaseName, string> {
  fs.mkdirSync(directory, { recursive: true });
  const sources = {} as Record<DatabaseName, string>;
  for (const name of DATABASE_NAMES) {
    const file = path.join(directory, `source-${name}.db`);
    const database = new DatabaseSync(file);
    database.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE parent (id INTEGER PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE child (
        id INTEGER PRIMARY KEY,
        parent_id INTEGER NOT NULL REFERENCES parent(id),
        value TEXT NOT NULL
      );
    `);
    database.prepare("INSERT INTO parent(id, value) VALUES(1, ?)").run(`${marker}-${name}`);
    database.prepare("INSERT INTO child(id, parent_id, value) VALUES(1, 1, ?)").run(marker);
    if (name === "data") {
      database.exec(`
        CREATE TABLE sujetos_pasivos_sph (
          rut TEXT PRIMARY KEY,
          nombre TEXT NOT NULL
        );
        INSERT INTO sujetos_pasivos_sph(rut, nombre) VALUES
          ('11-1', 'Persona Uno'),
          ('22-2', 'Persona Dos');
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
        INSERT INTO usuarios(id, correo, nombres, apellidos, rol, rut, asistido_rut)
        VALUES
          (7, 'user@maipu.cl', 'Usuario', 'Prueba', 'Analista', NULL, NULL),
          (8, 'assistant@maipu.cl', 'Asistente', 'Prueba', 'Asistente técnico', NULL, '11-1,22-2'),
          (9, 'admin@maipu.cl', 'Admin', 'Prueba', 'Administrador', NULL, NULL);
      `);
    }
    database.close();
    sources[name] = file;
  }
  return sources;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

describe("persistencia aislable", () => {
  test("instala las cuatro bases sin modificar los orígenes", async () => {
    const directory = temporary();
    const sources = createSources(directory, "original");
    const before = Object.fromEntries(DATABASE_NAMES.map((name) => [name, sha256(sources[name])]));
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();

    const active = await service.install({ rootDirectory, generationId: "generation-1", sources });

    expect(active.generationId).toBe("generation-1");
    for (const name of DATABASE_NAMES) {
      expect(sha256(sources[name])).toBe(before[name]);
      expect(service[name].inspect(rootDirectory)).toMatchObject({
        database: name,
        userVersion: name === "local" ? 2 : 1,
        integrity: "ok",
        foreignKeys: "ok",
      });
    }
    expect(fs.existsSync(path.join(rootDirectory, "install-journal.json"))).toBe(false);
    expect(service.users.authorize(rootDirectory, " USER@MAIPU.CL ")).toEqual({
      userId: "7",
      email: "user@maipu.cl",
      displayName: "Usuario Prueba",
      role: "Analista",
      representedRut: null,
      representedName: null,
    });
    expect(service.users.authorize(rootDirectory, "assistant@maipu.cl")).toMatchObject({
      role: "Asistente técnico",
      representedRut: "11-1",
      representedName: "Persona Uno",
    });
    expect(service.users.listRepresentations(rootDirectory, "assistant@maipu.cl")).toEqual([
      { rut: "22-2", name: "Persona Dos" },
      { rut: "11-1", name: "Persona Uno" },
    ]);
    expect(service.users.listRepresentations(rootDirectory, "user@maipu.cl")).toEqual([]);
    expect(
      service.users.switchRepresentation(
        rootDirectory,
        "assistant@maipu.cl",
        "22-2",
        "Persona Dos",
      ),
    ).toMatchObject({ representedRut: "22-2", representedName: "Persona Dos" });
    expect(
      service.users.switchRepresentation(
        rootDirectory,
        "assistant@maipu.cl",
        "99-9",
        "No autorizada",
      ),
    ).toBeNull();
    expect(service.users.listRepresentations(rootDirectory, "admin@maipu.cl")).toEqual([
      { rut: "22-2", name: "Persona Dos" },
      { rut: "11-1", name: "Persona Uno" },
    ]);
    expect(
      service.users.switchRepresentation(rootDirectory, "admin@maipu.cl", "11-1", "Persona Uno"),
    ).toMatchObject({
      role: "Administrador",
      representedRut: "11-1",
      representedName: "Persona Uno",
    });
    expect(
      service.users.switchRepresentation(rootDirectory, "admin@maipu.cl", null, null),
    ).toMatchObject({
      role: "Administrador",
      representedRut: null,
      representedName: null,
    });
  });

  test("restaura un backup con el mismo contenido lógico verificado", async () => {
    const directory = temporary();
    const sources = createSources(directory, "backup");
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    await service.install({ rootDirectory, generationId: "generation-1", sources });

    const receipt = await service.app.backup(rootDirectory, path.join(directory, "app-backup.db"));

    expect(receipt.backupDigest).toBe(receipt.sourceDigest);
    expect(receipt.backupSha256).toMatch(/^[a-f0-9]{64}$/);
    const restored = new DatabaseSync(path.join(directory, "app-backup.db"), { readOnly: true });
    expect(restored.prepare("SELECT value FROM parent WHERE id=1").get()).toEqual({
      value: "backup-app",
    });
    restored.close();
  });

  test("incluye páginas confirmadas que permanecen en un WAL activo", async () => {
    const directory = temporary();
    const sources = createSources(directory, "wal");
    const writer = new DatabaseSync(sources.app);
    writer.exec("PRAGMA journal_mode=WAL");
    writer.prepare("INSERT INTO parent(id, value) VALUES(2, 'committed-in-wal')").run();
    const rootDirectory = path.join(directory, "profile");
    try {
      await new PersistenceService().install({
        rootDirectory,
        generationId: "wal-generation",
        sources,
      });
    } finally {
      writer.close();
    }
    const active = new DatabaseSync(
      path.join(rootDirectory, "generations", "wal-generation", "app.db"),
      { readOnly: true },
    );
    expect(active.prepare("SELECT value FROM parent WHERE id=2").get()).toEqual({
      value: "committed-in-wal",
    });
    active.close();
  });

  test("instala un snapshot gzip verificado sin alterar las otras bases", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    await service.install({
      rootDirectory,
      generationId: "generation-1",
      sources: createSources(path.join(directory, "original"), "original"),
    });
    const candidateSources = createSources(path.join(directory, "candidate"), "candidate");
    const sourceBytes = fs.readFileSync(candidateSources.data);
    const compressed = zlib.gzipSync(sourceBytes);
    const compressedFile = path.join(directory, "data.db.gz");
    fs.writeFileSync(compressedFile, compressed);

    const installed = await service.installSnapshot({
      rootDirectory,
      database: "data",
      generationId: "data-2-candidate",
      compressedFile,
      expectedSha256: crypto.createHash("sha256").update(sourceBytes).digest("hex"),
      expectedSourceBytes: sourceBytes.length,
      expectedCompressedBytes: compressed.length,
      remoteGeneration: 2,
      etag: '"2"',
      operationId: "11111111-1111-4111-8111-111111111111",
      direction: "pull",
    });
    expect(installed.generationId).toBe("data-2-candidate");
    const activeDirectory = path.join(rootDirectory, "generations", installed.generationId);
    const data = new DatabaseSync(path.join(activeDirectory, "data.db"), { readOnly: true });
    const app = new DatabaseSync(path.join(activeDirectory, "app.db"), { readOnly: true });
    try {
      expect(data.prepare("SELECT value FROM parent WHERE id=1").get()).toEqual({
        value: "candidate-data",
      });
      expect(app.prepare("SELECT value FROM parent WHERE id=1").get()).toEqual({
        value: "original-app",
      });
    } finally {
      data.close();
      app.close();
    }
    expect(service.local.synchronizationStates(rootDirectory)).toEqual([
      {
        kind: "data",
        generation: 2,
        etag: '"2"',
        sha256: crypto.createHash("sha256").update(sourceBytes).digest("hex"),
        operationId: "11111111-1111-4111-8111-111111111111",
        updatedAt: expect.any(String),
      },
    ]);
    expect(service.local.synchronizationHistory(rootDirectory, 10, 0)).toMatchObject([
      {
        kind: "data",
        direction: "pull",
        state: "confirmed",
        generation: 2,
      },
    ]);
  });

  test("rechaza corrupción, relaciones inválidas y versiones futuras", async () => {
    const corruptDirectory = temporary();
    const corruptSources = createSources(corruptDirectory, "corrupt");
    fs.writeFileSync(corruptSources.data, Buffer.from("not-sqlite"));
    await expect(
      new PersistenceService().install({
        rootDirectory: path.join(corruptDirectory, "profile"),
        generationId: "corrupt",
        sources: corruptSources,
      }),
    ).rejects.toThrow();

    const foreignDirectory = temporary();
    const foreignSources = createSources(foreignDirectory, "foreign");
    const foreign = new DatabaseSync(foreignSources.users);
    foreign.exec("PRAGMA foreign_keys=OFF; UPDATE child SET parent_id=999");
    foreign.close();
    await expect(
      new PersistenceService().install({
        rootDirectory: path.join(foreignDirectory, "profile"),
        generationId: "foreign",
        sources: foreignSources,
      }),
    ).rejects.toMatchObject({ code: "SQLITE_FOREIGN_KEY" });

    const futureDirectory = temporary();
    const futureSources = createSources(futureDirectory, "future");
    const before = sha256(futureSources.local);
    const future = new DatabaseSync(futureSources.local);
    future.exec("PRAGMA user_version=99");
    future.close();
    const changed = sha256(futureSources.local);
    expect(changed).not.toBe(before);
    await expect(
      new PersistenceService().install({
        rootDirectory: path.join(futureDirectory, "profile"),
        generationId: "future",
        sources: futureSources,
      }),
    ).rejects.toMatchObject({ code: "UPDATE_REQUIRED" });
    expect(sha256(futureSources.local)).toBe(changed);
  });

  test("aplica límites antes de activar una generación", async () => {
    const directory = temporary();
    const sources = createSources(directory, "large");
    const service = new PersistenceService({
      maxDatabaseBytes: 1,
      maxTotalBytes: 4,
      maxDurationMs: 30_000,
    });
    await expect(
      service.install({
        rootDirectory: path.join(directory, "profile"),
        generationId: "too-large",
        sources,
      }),
    ).rejects.toMatchObject({ code: "GENERATION_TOO_LARGE" });

    const timeoutService = new PersistenceService({
      maxDatabaseBytes: 1024 * 1024,
      maxTotalBytes: 4 * 1024 * 1024,
      maxDurationMs: -1,
    });
    await expect(
      timeoutService.install({
        rootDirectory: path.join(directory, "timeout-profile"),
        generationId: "timeout",
        sources,
      }),
    ).rejects.toMatchObject({ code: "PERSISTENCE_TIMEOUT" });
  });

  test("el protocolo rechaza SQL y operaciones fuera de la lista", async () => {
    expect(() =>
      parsePersistenceRequest({ id: "1", operation: "execute-sql", sql: "DROP TABLE users" }),
    ).toThrowError(PersistenceError);
    await expect(
      executePersistenceRequest(new PersistenceService(), { id: "2", operation: "ping" }),
    ).resolves.toEqual({ ready: true, driver: "node:sqlite" });
  });
});

describe("recuperación durable", () => {
  const crashPoints: readonly InstallationCrashPoint[] = [
    "after-journal",
    "after-data",
    "after-users",
    "after-app",
    "after-local",
    "after-generation",
    "after-switch",
  ];

  for (const crashAt of crashPoints) {
    test(`recupera una caída en ${crashAt}`, async () => {
      const directory = temporary();
      const rootDirectory = path.join(directory, "profile");
      const service = new PersistenceService();
      const original = createSources(path.join(directory, "original"), "original");
      await service.install({ rootDirectory, generationId: "generation-1", sources: original });
      const candidateDirectory = path.join(directory, "candidate");
      fs.mkdirSync(candidateDirectory, { recursive: true });
      const candidate = createSources(candidateDirectory, "candidate");

      await expect(
        service.install({
          rootDirectory,
          generationId: "generation-2",
          sources: candidate,
          crashAt,
        }),
      ).rejects.toMatchObject({ code: "SIMULATED_CRASH" });

      const recovered = new PersistenceService().recover(rootDirectory);
      expect(recovered?.generationId).toBe(
        crashAt === "after-switch" ? "generation-2" : "generation-1",
      );
      expect(fs.existsSync(path.join(rootDirectory, "install-journal.json"))).toBe(false);
      for (const name of DATABASE_NAMES) {
        expect(new PersistenceService()[name].inspect(rootDirectory).integrity).toBe("ok");
      }
    });
  }

  test("revierte el descriptor si el candidato activado queda corrupto antes de recuperar", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    await service.install({
      rootDirectory,
      generationId: "generation-1",
      sources: createSources(path.join(directory, "original"), "original"),
    });
    await expect(
      service.install({
        rootDirectory,
        generationId: "generation-2",
        sources: createSources(path.join(directory, "candidate"), "candidate"),
        crashAt: "after-switch",
      }),
    ).rejects.toMatchObject({ code: "SIMULATED_CRASH" });
    fs.writeFileSync(
      path.join(rootDirectory, "generations", "generation-2", "app.db"),
      Buffer.from("corrupt"),
    );

    expect(new PersistenceService().recover(rootDirectory)?.generationId).toBe("generation-1");
    expect(fs.existsSync(path.join(rootDirectory, "generations", "generation-2"))).toBe(false);
  });

  test("reutiliza validación en caché y detecta manipulación externa inmediata", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    await service.install({
      rootDirectory,
      generationId: "generation-1",
      sources: createSources(path.join(directory, "sources"), "cached"),
    });

    expect(service.users.authorize(rootDirectory, "user@maipu.cl")?.userId).toBe("7");
    expect(service.users.authorize(rootDirectory, "admin@maipu.cl")?.userId).toBe("9");

    const tampered = new DatabaseSync(
      path.join(rootDirectory, "generations", "generation-1", "app.db"),
    );
    tampered.prepare("UPDATE parent SET value = 'tampered' WHERE id = 1").run();
    tampered.close();

    expect(() => service.users.authorize(rootDirectory, "user@maipu.cl")).toThrowError(
      PersistenceError,
    );
  });

  test("permite múltiples administradores y exige conservar al menos uno", async () => {
    const directory = temporary();
    const rootDirectory = path.join(directory, "profile");
    const service = new PersistenceService();
    await service.install({
      rootDirectory,
      generationId: "generation-1",
      sources: createSources(path.join(directory, "sources"), "multi-admin"),
    });

    const staged = await service.users.stageMutation(
      rootDirectory,
      "11111111-1111-4111-8111-111111111111",
      {
        type: "create",
        currentEmail: "admin@maipu.cl",
        email: "admin2@maipu.cl",
        firstNames: "Segundo",
        lastNames: "Administrador",
        role: "Administrador",
        rut: null,
        assistedRuts: null,
      },
    );
    expect(staged.user).toMatchObject({
      email: "admin2@maipu.cl",
      role: "Administrador",
    });

    await expect(
      service.users.stageMutation(rootDirectory, "22222222-2222-4222-8222-222222222222", {
        type: "update",
        id: "9",
        currentEmail: "admin@maipu.cl",
        email: "admin@maipu.cl",
        firstNames: "Admin",
        lastNames: "Prueba",
        role: "Analista",
        rut: null,
        assistedRuts: null,
      }),
    ).rejects.toMatchObject({ code: "USERS_POLICY_INVALID" });
  });

  test("installBootstrap inicializa un perfil vacío usando las migraciones canónicas", async () => {
    const directory = temporary();
    const sources = createSources(path.join(directory, "sources"), "bootstrap");
    const usersRaw = fs.readFileSync(sources.users);
    const dataRaw = fs.readFileSync(sources.data);
    const usersGz = path.join(directory, "users.db.gz");
    const dataGz = path.join(directory, "data.db.gz");
    fs.writeFileSync(usersGz, zlib.gzipSync(usersRaw));
    fs.writeFileSync(dataGz, zlib.gzipSync(dataRaw));

    const rootDirectory = path.join(directory, "fresh-profile");
    const service = new PersistenceService();
    const active = await service.installBootstrap({
      rootDirectory,
      generationId: "bootstrap-u1-d1",
      users: {
        compressedFile: usersGz,
        expectedSha256: sha256(sources.users),
        expectedSourceBytes: usersRaw.length,
        expectedCompressedBytes: fs.statSync(usersGz).size,
        remoteGeneration: 1,
        etag: '"u1"',
        operationId: "33333333-3333-4333-8333-333333333331",
      },
      data: {
        compressedFile: dataGz,
        expectedSha256: sha256(sources.data),
        expectedSourceBytes: dataRaw.length,
        expectedCompressedBytes: fs.statSync(dataGz).size,
        remoteGeneration: 1,
        etag: '"d1"',
        operationId: "33333333-3333-4333-8333-333333333332",
      },
    });

    expect(active.generationId).toBe("bootstrap-u1-d1");
    expect(service.users.authorize(rootDirectory, "admin@maipu.cl")?.role).toBe("Administrador");
    expect(service.local.synchronizationStates(rootDirectory)).toHaveLength(2);
    const appFile = path.join(rootDirectory, "generations", active.generationId, "app.db");
    const db = new DatabaseSync(appFile, { readOnly: true });
    try {
      const tables = (
        db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as {
          name: string;
        }[]
      ).map((row) => row.name);
      expect(tables).toEqual(
        expect.arrayContaining([
          "_architecture_metadata",
          "_entity_etags",
          "asistencia_categorias",
          "auditoria_semanal",
          "bitacora_asistencias",
          "configuracion",
          "contactos_asistencia",
          "historial_sincronizaciones",
        ]),
      );
    } finally {
      db.close();
    }
  });
});

test("el proceso main nuevo no importa SQLite ni compresión síncrona", () => {
  const mainDirectory = path.resolve("apps/desktop/main/src");
  const source = fs
    .readdirSync(mainDirectory, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts"))
    .map((file) => fs.readFileSync(path.join(mainDirectory, file), "utf8"))
    .join("\n");
  expect(source).not.toMatch(
    /(?:from|require\s*\()\s*["']node:sqlite|DatabaseSync|gzipSync|gunzipSync|deflateSync|(?:from|require\s*\()\s*["']xlsx/i,
  );
});

test("readExcelWorkbookFile convierte fallas de descompresión deflate en IMPORT_INVALID", () => {
  const dir = temporary();
  const filePath = path.join(dir, "corrupt-deflate.xlsx");
  const entryName = Buffer.from("xl/workbook.xml", "utf8");
  const corruptedPayload = Buffer.from([0xde, 0xad, 0xbe, 0xef]);

  const localHeader = Buffer.alloc(30 + entryName.length);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(8, 8);
  localHeader.writeUInt32LE(corruptedPayload.length, 18);
  localHeader.writeUInt32LE(64, 22);
  localHeader.writeUInt16LE(entryName.length, 26);
  entryName.copy(localHeader, 30);

  const centralOffset = localHeader.length + corruptedPayload.length;
  const centralHeader = Buffer.alloc(46 + entryName.length);
  centralHeader.writeUInt32LE(0x02014b50, 0);
  centralHeader.writeUInt16LE(8, 10);
  centralHeader.writeUInt32LE(corruptedPayload.length, 20);
  centralHeader.writeUInt32LE(64, 24);
  centralHeader.writeUInt16LE(entryName.length, 28);
  centralHeader.writeUInt32LE(0, 42);
  entryName.copy(centralHeader, 46);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(centralHeader.length, 12);
  eocd.writeUInt32LE(centralOffset, 16);

  fs.writeFileSync(filePath, Buffer.concat([localHeader, corruptedPayload, centralHeader, eocd]));
  expect(() => readExcelWorkbookFile(filePath)).toThrowError(
    expect.objectContaining({ code: "IMPORT_INVALID" }),
  );
});
