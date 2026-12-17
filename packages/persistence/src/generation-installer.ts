import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { NodeSqliteAdapter } from "./sqlite-adapter.js";
import {
  DATABASE_NAMES,
  DEFAULT_PERSISTENCE_LIMITS,
  PersistenceError,
  type ActiveDatabaseReceipt,
  type ActiveGeneration,
  type DatabaseName,
  type InstallGenerationInput,
  type InstallationCrashPoint,
  type PersistenceLimits,
} from "./types.js";

interface InstallationJournal {
  readonly generationId: string;
  readonly state: "prepared" | "generation-ready" | "descriptor-switched";
  readonly previous: ActiveGeneration | null;
  readonly completed: readonly DatabaseName[];
}

function parseJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, "utf8")) as T;
}

function writeJsonAtomic(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    const descriptor = fs.openSync(temporary, "wx");
    try {
      fs.writeFileSync(descriptor, `${JSON.stringify(value, null, 2)}\n`, "utf8");
      fs.fsyncSync(descriptor);
    } finally {
      fs.closeSync(descriptor);
    }
    fs.renameSync(temporary, file);
  } catch (error) {
    try {
      fs.rmSync(temporary, { force: true });
    } catch {
      // Ignora errores secundarios al limpiar el archivo temporal de instalación.
    }
    throw error;
  }
}

function crashIf(
  actual: InstallationCrashPoint | undefined,
  expected: InstallationCrashPoint,
): void {
  if (actual === expected) {
    throw new PersistenceError("SIMULATED_CRASH", `Caída simulada en ${expected}.`);
  }
}

export function assertGenerationId(value: string): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(value)) {
    throw new PersistenceError(
      "GENERATION_INVALID",
      "El identificador de generación no es válido.",
    );
  }
}

interface CachedValidationEntry {
  readonly active: ActiveGeneration;
  readonly activeFileStamp: string;
  readonly databaseStamps: Readonly<Record<DatabaseName, string>>;
}

// Combina inodo, tamaño y marcas de tiempo de base y WAL para invalidar caché sin re-hashear en cada consulta.
function statStamp(file: string): string | null {
  try {
    const stat = fs.statSync(file, { bigint: true });
    let walStamp = "no-wal";
    try {
      const wal = fs.statSync(`${file}-wal`, { bigint: true });
      walStamp = `${wal.ino}:${wal.size}:${wal.mtimeNs}:${wal.ctimeNs}`;
    } catch {
      // Sin archivo WAL activo.
    }
    return `${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}:${walStamp}`;
  } catch {
    return null;
  }
}

function isTransientWindowsLock(error: unknown): boolean {
  if (!(error instanceof Error) || !("code" in error)) return false;
  return error.code === "EPERM" || error.code === "EBUSY" || error.code === "EACCES";
}

// Absorbe bloqueos transitorios de antivirus o handles en Windows justo tras cerrar conexiones SQLite.
async function renameDirectoryWithRetry(source: string, target: string): Promise<void> {
  const backoffMs = [50, 100, 200] as const;
  for (let attempt = 0; ; attempt += 1) {
    try {
      fs.renameSync(source, target);
      return;
    } catch (error) {
      const waitMs = backoffMs[attempt];
      if (waitMs === undefined || !isTransientWindowsLock(error)) {
        throw error;
      }
      await delay(waitMs);
    }
  }
}

/** Administra instalación atómica, recuperación por journal y validación con caché de generaciones SQLite. */
export class GenerationInstaller {
  private readonly sqlite: NodeSqliteAdapter;
  private readonly validationCache = new Map<string, CachedValidationEntry>();

  public constructor(
    private readonly limits: PersistenceLimits = DEFAULT_PERSISTENCE_LIMITS,
    sqlite: NodeSqliteAdapter = new NodeSqliteAdapter(limits),
  ) {
    this.sqlite = sqlite;
  }

  /** Lee el descriptor `active.json` si existe en el directorio raíz. */
  public readActive(rootDirectory: string): ActiveGeneration | null {
    const activeFile = path.join(rootDirectory, "active.json");
    return fs.existsSync(activeFile) ? parseJson<ActiveGeneration>(activeFile) : null;
  }

  /**
   * Instala en staging una nueva generación de las cuatro bases, registra puntos de recuperación y conmuta `active.json`.
   *
   * @param input - Directorio raíz, identificador único, rutas origen y punto de fallo simulado opcional.
   * @returns Descriptor congelado de la generación recién activada.
   */
  public async install(input: InstallGenerationInput): Promise<ActiveGeneration> {
    assertGenerationId(input.generationId);
    this.recover(input.rootDirectory);
    const generations = path.join(input.rootDirectory, "generations");
    const staging = path.join(generations, `.install-${input.generationId}`);
    const target = path.join(generations, input.generationId);
    const journalFile = path.join(input.rootDirectory, "install-journal.json");
    if (fs.existsSync(staging) || fs.existsSync(target)) {
      throw new PersistenceError("GENERATION_EXISTS", "La generación ya existe.");
    }
    const totalBytes = DATABASE_NAMES.reduce(
      (sum, name) => sum + fs.statSync(input.sources[name]).size,
      0,
    );
    if (totalBytes > this.limits.maxTotalBytes) {
      throw new PersistenceError("GENERATION_TOO_LARGE", "La generación excede el tamaño máximo.");
    }

    const previous = this.readActive(input.rootDirectory);
    fs.mkdirSync(staging, { recursive: true });
    let journal: InstallationJournal = Object.freeze({
      generationId: input.generationId,
      state: "prepared",
      previous,
      completed: Object.freeze([]),
    });
    writeJsonAtomic(journalFile, journal);
    crashIf(input.crashAt, "after-journal");

    const receipts = {} as Record<DatabaseName, ActiveDatabaseReceipt>;
    for (const name of DATABASE_NAMES) {
      const destination = path.join(staging, `${name}.db`);
      await this.sqlite.copyConsistent(input.sources[name], destination);
      const health = this.sqlite.migrate(name, destination);
      receipts[name] = Object.freeze({ ...health, sha256: this.sqlite.sha256(destination) });
      journal = Object.freeze({
        ...journal,
        completed: Object.freeze([...journal.completed, name]),
      });
      writeJsonAtomic(journalFile, journal);
      crashIf(input.crashAt, `after-${name}` as InstallationCrashPoint);
    }

    this.sqlite.closeReadOnlyHandles(staging);
    await renameDirectoryWithRetry(staging, target);
    journal = Object.freeze({ ...journal, state: "generation-ready" });
    writeJsonAtomic(journalFile, journal);
    crashIf(input.crashAt, "after-generation");

    const active: ActiveGeneration = Object.freeze({
      generationId: input.generationId,
      activatedAt: new Date().toISOString(),
      databases: Object.freeze(receipts),
    });
    const activeFile = path.join(input.rootDirectory, "active.json");
    writeJsonAtomic(activeFile, active);
    this.validationCache.delete(path.resolve(input.rootDirectory));
    journal = Object.freeze({ ...journal, state: "descriptor-switched" });
    writeJsonAtomic(journalFile, journal);
    crashIf(input.crashAt, "after-switch");
    fs.rmSync(journalFile, { force: true });
    this.pruneOldGenerations(input.rootDirectory, active.generationId);

    const activeFileStamp = statStamp(activeFile);
    const databaseStamps = {} as Record<DatabaseName, string>;
    for (const name of DATABASE_NAMES) {
      const stamp = statStamp(path.join(target, `${name}.db`));
      if (stamp) databaseStamps[name] = stamp;
    }
    if (
      activeFileStamp &&
      DATABASE_NAMES.every((name) => typeof databaseStamps[name] === "string")
    ) {
      this.validationCache.set(path.resolve(input.rootDirectory), {
        active,
        activeFileStamp,
        databaseStamps: Object.freeze(databaseStamps),
      });
    }
    return active;
  }

  private pruneOldGenerations(
    rootDirectory: string,
    activeGenerationId: string,
    keepRecent = 3,
  ): void {
    const generationsRoot = path.join(rootDirectory, "generations");
    if (!fs.existsSync(generationsRoot)) return;
    try {
      const candidates = fs
        .readdirSync(generationsRoot, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && !entry.name.startsWith(".install-"))
        .map((entry) => {
          const dirPath = path.join(generationsRoot, entry.name);
          const stat = fs.statSync(dirPath);
          return { name: entry.name, dirPath, mtimeMs: stat.mtimeMs };
        })
        .sort((left, right) => right.mtimeMs - left.mtimeMs);
      const protectedNames = new Set<string>([
        activeGenerationId,
        ...candidates.slice(0, keepRecent).map((item) => item.name),
      ]);
      for (const candidate of candidates) {
        if (protectedNames.has(candidate.name)) continue;
        this.sqlite.closeReadOnlyHandles(candidate.dirPath);
        try {
          fs.rmSync(candidate.dirPath, { recursive: true, force: true });
        } catch {
          // Tolera bloqueos transitorios de archivo en Windows durante la poda diferida.
        }
      }
    } catch {
      // La poda es best-effort y no debe invalidar una instalación confirmada.
    }
  }

  /**
   * Resuelve journals pendientes tras caídas intermedias completando la activación válida o revirtiendo al estado previo.
   *
   * @param rootDirectory - Directorio raíz que contiene `active.json`, `generations/` y el journal.
   * @returns Generación activa tras recuperar, o `null` si aún no existe ninguna.
   */
  public recover(rootDirectory: string): ActiveGeneration | null {
    this.validationCache.delete(path.resolve(rootDirectory));
    const journalFile = path.join(rootDirectory, "install-journal.json");
    if (!fs.existsSync(journalFile)) return this.validateActive(rootDirectory);
    const journal = parseJson<InstallationJournal>(journalFile);
    assertGenerationId(journal.generationId);
    const active = this.readActive(rootDirectory);
    const candidateIsActive = active?.generationId === journal.generationId;
    // Si el descriptor ya apuntaba a la nueva generación, intenta validarla antes de decidir rollback.
    if (journal.state === "descriptor-switched" && candidateIsActive) {
      try {
        const validated = this.validateActive(rootDirectory);
        fs.rmSync(journalFile, { force: true });
        return validated;
      } catch {
        const invalidDir = path.join(rootDirectory, "generations", journal.generationId);
        this.sqlite.closeReadOnlyHandles(invalidDir);
        fs.rmSync(invalidDir, {
          recursive: true,
          force: true,
        });
        const activeFile = path.join(rootDirectory, "active.json");
        if (journal.previous) writeJsonAtomic(activeFile, journal.previous);
        else fs.rmSync(activeFile, { force: true });
        fs.rmSync(journalFile, { force: true });
        return this.validateActive(rootDirectory);
      }
    }

    const generations = path.join(rootDirectory, "generations");
    const stagingDir = path.join(generations, `.install-${journal.generationId}`);
    const targetDir = path.join(generations, journal.generationId);
    this.sqlite.closeReadOnlyHandles(stagingDir);
    this.sqlite.closeReadOnlyHandles(targetDir);
    fs.rmSync(stagingDir, {
      recursive: true,
      force: true,
    });
    fs.rmSync(targetDir, { recursive: true, force: true });
    const activeFile = path.join(rootDirectory, "active.json");
    if (journal.previous) writeJsonAtomic(activeFile, journal.previous);
    else fs.rmSync(activeFile, { force: true });
    fs.rmSync(journalFile, { force: true });
    return this.validateActive(rootDirectory);
  }

  /**
   * Verifica hashes SHA-256 y digests lógicos de la generación activa aprovechando stamps cacheados cuando no hay cambios.
   *
   * @param rootDirectory - Directorio raíz de persistencia.
   * @returns Descriptor validado o `null` cuando no hay generación instalada.
   */
  public validateActive(rootDirectory: string): ActiveGeneration | null {
    const cacheKey = path.resolve(rootDirectory);
    const activeFile = path.join(rootDirectory, "active.json");
    const activeFileStamp = statStamp(activeFile);
    if (!activeFileStamp) {
      this.validationCache.delete(cacheKey);
      return null;
    }

    const cached = this.validationCache.get(cacheKey);
    if (cached && cached.activeFileStamp === activeFileStamp) {
      const directory = path.join(rootDirectory, "generations", cached.active.generationId);
      const allMatch = DATABASE_NAMES.every((name) => {
        const stamp = statStamp(path.join(directory, `${name}.db`));
        return stamp !== null && stamp === cached.databaseStamps[name];
      });
      if (allMatch) {
        return cached.active;
      }
    }

    this.validationCache.delete(cacheKey);
    const active = this.readActive(rootDirectory);
    if (!active) return null;
    assertGenerationId(active.generationId);
    const directory = path.join(rootDirectory, "generations", active.generationId);
    const databaseStamps = {} as Record<DatabaseName, string>;
    for (const name of DATABASE_NAMES) {
      const expected = active.databases[name];
      const file = path.join(directory, `${name}.db`);
      const fileStamp = statStamp(file);
      const health = this.sqlite.inspect(name, file);
      if (
        this.sqlite.sha256(file) !== expected.sha256 ||
        health.logicalDigest !== expected.logicalDigest
      ) {
        throw new PersistenceError(
          "ACTIVE_GENERATION_INVALID",
          "La generación activa no coincide.",
        );
      }
      if (fileStamp) {
        databaseStamps[name] = fileStamp;
      }
    }
    const finalActiveStamp = statStamp(activeFile);
    // Solo memoriza el resultado si active.json no cambió mientras se inspeccionaban los cuatro archivos.
    if (
      finalActiveStamp === activeFileStamp &&
      DATABASE_NAMES.every((name) => typeof databaseStamps[name] === "string")
    ) {
      this.validationCache.set(cacheKey, {
        active,
        activeFileStamp: finalActiveStamp,
        databaseStamps: Object.freeze(databaseStamps),
      });
    }
    return active;
  }

  /**
   * Recalcula hash SHA-256 y digest lógico de una sola base tras una mutación local y actualiza `active.json`.
   *
   * @param rootDirectory - Directorio raíz de persistencia.
   * @param database - Nombre de la base mutada cuyo recibo debe refrescarse.
   * @returns Descriptor `ActiveGeneration` actualizado con el nuevo recibo.
   */
  public refreshDatabaseReceipt(rootDirectory: string, database: DatabaseName): ActiveGeneration {
    const cacheKey = path.resolve(rootDirectory);
    const previousCache = this.validationCache.get(cacheKey);
    this.validationCache.delete(cacheKey);

    const active = this.readActive(rootDirectory);
    if (!active) {
      throw new PersistenceError("NO_ACTIVE_GENERATION", "No existe una generación activa.");
    }
    assertGenerationId(active.generationId);
    const directory = path.join(rootDirectory, "generations", active.generationId);
    const file = path.join(directory, `${database}.db`);
    const health = this.sqlite.inspect(database, file);
    const updatedReceipt: ActiveDatabaseReceipt = Object.freeze({
      ...health,
      sha256: this.sqlite.sha256(file),
    });
    const updatedFileStamp = statStamp(file);
    const updatedActive: ActiveGeneration = Object.freeze({
      ...active,
      databases: Object.freeze({
        ...active.databases,
        [database]: updatedReceipt,
      }),
    });
    const activeFile = path.join(rootDirectory, "active.json");
    writeJsonAtomic(activeFile, updatedActive);
    const updatedActiveFileStamp = statStamp(activeFile);

    if (
      previousCache &&
      previousCache.active.generationId === active.generationId &&
      updatedActiveFileStamp &&
      updatedFileStamp &&
      DATABASE_NAMES.every(
        (name) =>
          name === database ||
          statStamp(path.join(directory, `${name}.db`)) === previousCache.databaseStamps[name],
      )
    ) {
      this.validationCache.set(cacheKey, {
        active: updatedActive,
        activeFileStamp: updatedActiveFileStamp,
        databaseStamps: Object.freeze({
          ...previousCache.databaseStamps,
          [database]: updatedFileStamp,
        }),
      });
    }
    return updatedActive;
  }
}
