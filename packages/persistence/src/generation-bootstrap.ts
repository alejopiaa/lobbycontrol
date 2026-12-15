import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { assertGenerationId, GenerationInstaller } from "./generation-installer.js";
import { NodeSqliteAdapter } from "./sqlite-adapter.js";
import {
  DATABASE_NAMES,
  DEFAULT_PERSISTENCE_LIMITS,
  PersistenceError,
  type ActiveGeneration,
  type DatabaseHealth,
  type DatabaseName,
  type PersistenceLimits,
} from "./types.js";

/** Política de validación de confianza aplicada a `users.db` durante el arranque de generación. */
export interface UsersBootstrapTrustPolicy {
  /** Exige coincidencia de hash/digest (`expected-hashes`) o permite copia local sin hash prefijado en desarrollo. */
  readonly mode: "expected-hashes" | "dev-local-checkout";
  readonly expectedFileSha256?: string;
  readonly expectedLogicalDigest?: string;
  readonly requireNonEmptyDirectory?: boolean;
  readonly requireUniqueEmails?: boolean;
}

/** Semilla inicial de ETag por entidad inyectada en `_entity_etags` de `app.db`. */
export interface BootstrapEntityEtagSeed {
  readonly collection: string;
  readonly entityId: string;
  readonly etag: string;
  readonly operationId: string;
  readonly updatedAt: string;
}

/** Semilla inicial de estado de sincronización inyectada en `_publication_state` de `local.db`. */
export interface BootstrapPublicationStateSeed {
  readonly kind: "data" | "users";
  readonly generation: number;
  readonly etag: string;
  readonly sha256: string;
  readonly operationId: string;
  readonly updatedAt: string;
}

/** Parámetros para inicializar la primera generación versionada a partir de cuatro bases origen. */
export interface BootstrapGenerationInput {
  readonly rootDirectory: string;
  readonly stagingDirectory: string;
  readonly generationId: string;
  readonly sources: Readonly<Record<DatabaseName, string>>;
  readonly usersTrust: UsersBootstrapTrustPolicy;
  readonly seedEntityEtags?: readonly BootstrapEntityEtagSeed[];
  readonly seedPublicationStates?: readonly BootstrapPublicationStateSeed[];
  readonly receiptPath?: string;
  /** Permite devolver éxito idempotente si la misma generación ya está activa y verificada. */
  readonly idempotent?: boolean;
}

/** Mapa de conteo de filas por tabla de usuario en una base SQLite. */
export interface TableCountSnapshot {
  readonly [tableName: string]: number;
}

/** Evidencia criptográfica y conteos antes/después del staging para una base de la generación. */
export interface DatabaseBootstrapEvidence {
  readonly database: DatabaseName;
  readonly sourceSha256: string;
  readonly sourceHealth: DatabaseHealth;
  readonly sourceTableCounts: TableCountSnapshot;
  readonly stagedSha256: string;
  readonly stagedHealth: DatabaseHealth;
  readonly stagedTableCounts: TableCountSnapshot;
  readonly preservedExistingTables: boolean;
}

/** Resultado auditado de integridad, columnas requeridas y unicidad sobre `users.db`. */
export interface UsersTrustVerification {
  readonly mode: UsersBootstrapTrustPolicy["mode"];
  readonly verified: boolean;
  readonly userCount: number;
  readonly uniqueEmailCount: number;
  readonly hasRequiredColumns: boolean;
  readonly sourceFileSha256: string;
  readonly sourceLogicalDigest: string;
}

/** Recibo estructurado emitido al completar o confirmar idempotentemente un bootstrap. */
export interface BootstrapGenerationReceipt {
  readonly schemaVersion: 1;
  readonly status: "bootstrapped" | "already-bootstrapped";
  readonly generationId: string;
  readonly bootstrappedAt: string;
  readonly usersTrust: UsersTrustVerification;
  readonly databases: Readonly<Record<DatabaseName, DatabaseBootstrapEvidence>>;
  readonly activeGeneration: ActiveGeneration;
}

/** Parámetros para restaurar el puntero activo hacia una generación previa en disco. */
export interface RollbackGenerationInput {
  readonly rootDirectory: string;
  readonly targetGenerationId: string;
  readonly receiptPath?: string;
}

/** Evidencia emitida tras completar un rollback validado de generación activa. */
export interface RollbackGenerationReceipt {
  readonly schemaVersion: 1;
  readonly status: "rolled-back";
  readonly rolledBackAt: string;
  readonly previousGenerationId: string | null;
  readonly targetGenerationId: string;
  readonly activeGeneration: ActiveGeneration;
}

// Crea un archivo temporal exclusivo, fuerza escritura a disco y reemplaza atómicamente el destino.
function writeJsonAtomic(filePath: string, payload: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${crypto.randomUUID()}.tmp`;
  try {
    const fd = fs.openSync(tempPath, "wx");
    try {
      fs.writeFileSync(fd, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tempPath, filePath);
  } catch (error) {
    try {
      fs.rmSync(tempPath, { force: true });
    } catch {
      // Ignora errores secundarios al limpiar el archivo temporal de recibo.
    }
    throw error;
  }
}

function readTableCounts(filePath: string): TableCountSnapshot {
  const handle = new DatabaseSync(filePath, { readOnly: true });
  try {
    const tables = handle
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all() as { name: string }[];
    const counts: Record<string, number> = {};
    for (const table of tables) {
      const escaped = `"${table.name.replaceAll('"', '""')}"`;
      const row = handle.prepare(`SELECT COUNT(*) AS count FROM ${escaped}`).get() as {
        count: number;
      };
      counts[table.name] = Number(row.count);
    }
    return Object.freeze(counts);
  } finally {
    handle.close();
  }
}

function applyAppEtagSeeds(appDbPath: string, seeds: readonly BootstrapEntityEtagSeed[]): void {
  if (seeds.length === 0) return;
  const handle = new DatabaseSync(appDbPath);
  try {
    handle.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS _entity_etags (
        collection TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        etag TEXT NOT NULL,
        operation_id TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (collection, entity_id)
      );
      BEGIN IMMEDIATE;
    `);
    try {
      const statement = handle.prepare(
        `INSERT INTO _entity_etags(collection, entity_id, etag, operation_id, updated_at)
         VALUES(?, ?, ?, ?, ?)
         ON CONFLICT(collection, entity_id) DO UPDATE SET
           etag = excluded.etag,
           operation_id = excluded.operation_id,
           updated_at = excluded.updated_at`,
      );
      for (const seed of seeds) {
        statement.run(seed.collection, seed.entityId, seed.etag, seed.operationId, seed.updatedAt);
      }
      handle.exec("COMMIT");
    } catch (error) {
      handle.exec("ROLLBACK");
      throw error;
    }
  } finally {
    handle.close();
  }
}

function applyLocalPublicationStateSeeds(
  localDbPath: string,
  seeds: readonly BootstrapPublicationStateSeed[],
): void {
  if (seeds.length === 0) return;
  const handle = new DatabaseSync(localDbPath);
  try {
    handle.exec("PRAGMA foreign_keys = ON; BEGIN IMMEDIATE;");
    try {
      const statement = handle.prepare(
        `INSERT INTO _publication_state(kind, generation, etag, sha256, operation_id, updated_at)
         VALUES(?, ?, ?, ?, ?, ?)
         ON CONFLICT(kind) DO UPDATE SET
           generation = excluded.generation,
           etag = excluded.etag,
           sha256 = excluded.sha256,
           operation_id = excluded.operation_id,
           updated_at = excluded.updated_at`,
      );
      for (const seed of seeds) {
        statement.run(
          seed.kind,
          seed.generation,
          seed.etag,
          seed.sha256,
          seed.operationId,
          seed.updatedAt,
        );
      }
      handle.exec("COMMIT");
    } catch (error) {
      handle.exec("ROLLBACK");
      throw error;
    }
  } finally {
    handle.close();
  }
}

function verifyUsersDirectoryTrust(
  usersDbPath: string,
  sourceSha256: string,
  sourceHealth: DatabaseHealth,
  policy: UsersBootstrapTrustPolicy,
): UsersTrustVerification {
  const requireNonEmpty = policy.requireNonEmptyDirectory ?? true;
  const requireUniqueEmails = policy.requireUniqueEmails ?? true;
  const requiredColumns = ["id", "correo", "nombres", "apellidos", "rol", "rut", "asistido_rut"];

  if (policy.mode === "expected-hashes") {
    if (!policy.expectedFileSha256 && !policy.expectedLogicalDigest) {
      throw new PersistenceError(
        "BOOTSTRAP_TRUST_INVALID",
        "La política expected-hashes requiere expectedFileSha256 o expectedLogicalDigest.",
      );
    }
    if (policy.expectedFileSha256 && policy.expectedFileSha256 !== sourceSha256) {
      throw new PersistenceError(
        "BOOTSTRAP_TRUST_MISMATCH",
        "El SHA-256 de users.db no coincide con la raíz de confianza declarada.",
      );
    }
    if (
      policy.expectedLogicalDigest &&
      policy.expectedLogicalDigest !== sourceHealth.logicalDigest
    ) {
      throw new PersistenceError(
        "BOOTSTRAP_TRUST_MISMATCH",
        "El digest lógico de users.db no coincide con la raíz de confianza declarada.",
      );
    }
  }

  const handle = new DatabaseSync(usersDbPath, { readOnly: true });
  try {
    const table = handle
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='usuarios'")
      .get() as { name?: string } | undefined;
    if (table?.name !== "usuarios") {
      throw new PersistenceError("SCHEMA_INVALID", "users.db no contiene la tabla usuarios.");
    }
    const columns = (
      handle.prepare("PRAGMA table_info('usuarios')").all() as { name: string }[]
    ).map((column) => column.name);
    const hasRequiredColumns = requiredColumns.every((column) => columns.includes(column));
    if (!hasRequiredColumns) {
      throw new PersistenceError(
        "SCHEMA_INVALID",
        "La tabla usuarios no contiene todas las columnas requeridas por v4.",
      );
    }

    const counts = handle
      .prepare(
        `SELECT
          COUNT(*) AS total,
          COUNT(DISTINCT CASE WHEN TRIM(COALESCE(correo, '')) <> '' THEN LOWER(TRIM(correo)) END) AS unique_emails,
          SUM(CASE WHEN TRIM(COALESCE(correo, '')) = '' THEN 1 ELSE 0 END) AS empty_emails
        FROM usuarios`,
      )
      .get() as { total: number; unique_emails: number; empty_emails: number };

    const userCount = Number(counts.total);
    const uniqueEmailCount = Number(counts.unique_emails);
    const emptyEmails = Number(counts.empty_emails);

    if (requireNonEmpty && userCount < 1) {
      throw new PersistenceError(
        "BOOTSTRAP_TRUST_EMPTY",
        "users.db no contiene usuarios para inicializar la autorización.",
      );
    }
    if (requireUniqueEmails && (emptyEmails > 0 || uniqueEmailCount !== userCount)) {
      throw new PersistenceError(
        "BOOTSTRAP_TRUST_DUPLICATE_EMAIL",
        "users.db contiene correos vacíos o duplicados.",
      );
    }

    return Object.freeze({
      mode: policy.mode,
      verified: true,
      userCount,
      uniqueEmailCount,
      hasRequiredColumns,
      sourceFileSha256: sourceSha256,
      sourceLogicalDigest: sourceHealth.logicalDigest,
    });
  } finally {
    handle.close();
  }
}

/** Orquestador de inicialización verificada y rollback sobre generaciones SQLite locales. */
export class GenerationBootstrapper {
  private readonly sqlite: NodeSqliteAdapter;
  private readonly generations: GenerationInstaller;

  public constructor(limits: PersistenceLimits = DEFAULT_PERSISTENCE_LIMITS) {
    this.sqlite = new NodeSqliteAdapter(limits);
    this.generations = new GenerationInstaller(limits);
  }

  /**
   * Valida bases origen, migra en staging, instala la generación inicial y emite su recibo verificable.
   *
   * @param input - Rutas origen, directorio de generaciones, política de confianza y semillas opcionales.
   * @returns Recibo con hashes, digests, conteos de tablas y descriptor de generación activa.
   */
  public async bootstrap(input: BootstrapGenerationInput): Promise<BootstrapGenerationReceipt> {
    assertGenerationId(input.generationId);
    const recovered = this.generations.recover(input.rootDirectory);
    if (recovered) {
      if (input.idempotent && recovered.generationId === input.generationId) {
        const evidence = {} as Record<DatabaseName, DatabaseBootstrapEvidence>;
        for (const name of DATABASE_NAMES) {
          const activeFile = path.join(
            input.rootDirectory,
            "generations",
            recovered.generationId,
            `${name}.db`,
          );
          const sourceSha = this.sqlite.sha256(input.sources[name]);
          const sourceHealth = this.sqlite.inspect(name, input.sources[name]);
          const sourceCounts = readTableCounts(input.sources[name]);
          const activeSha = this.sqlite.sha256(activeFile);
          const activeHealth = this.sqlite.inspect(name, activeFile);
          const activeCounts = readTableCounts(activeFile);
          evidence[name] = Object.freeze({
            database: name,
            sourceSha256: sourceSha,
            sourceHealth,
            sourceTableCounts: sourceCounts,
            stagedSha256: activeSha,
            stagedHealth: activeHealth,
            stagedTableCounts: activeCounts,
            preservedExistingTables: Object.entries(sourceCounts).every(
              ([tableName, count]) => activeCounts[tableName] === count,
            ),
          });
        }
        const usersTrust = verifyUsersDirectoryTrust(
          input.sources.users,
          evidence.users.sourceSha256,
          evidence.users.sourceHealth,
          input.usersTrust,
        );
        const receipt: BootstrapGenerationReceipt = Object.freeze({
          schemaVersion: 1,
          status: "already-bootstrapped",
          generationId: input.generationId,
          bootstrappedAt: new Date().toISOString(),
          usersTrust,
          databases: Object.freeze(evidence),
          activeGeneration: recovered,
        });
        if (input.receiptPath) writeJsonAtomic(input.receiptPath, receipt);
        return receipt;
      }
      throw new PersistenceError(
        "GENERATION_EXISTS",
        `Ya existe una generación activa (${recovered.generationId}); no se ejecutará bootstrap inicial.`,
      );
    }

    const stagingRunDir = path.join(input.stagingDirectory, input.generationId);
    fs.rmSync(stagingRunDir, { recursive: true, force: true });
    fs.mkdirSync(stagingRunDir, { recursive: true });

    try {
      const sourceSnapshots = {} as Record<
        DatabaseName,
        { sha256: string; health: DatabaseHealth; counts: TableCountSnapshot }
      >;
      for (const name of DATABASE_NAMES) {
        const sourcePath = input.sources[name];
        if (!fs.existsSync(sourcePath)) {
          throw new PersistenceError("DATABASE_FILE_MISSING", `Falta la base fuente ${name}.db.`);
        }
        sourceSnapshots[name] = {
          sha256: this.sqlite.sha256(sourcePath),
          health: this.sqlite.inspect(name, sourcePath),
          counts: readTableCounts(sourcePath),
        };
      }

      const usersTrust = verifyUsersDirectoryTrust(
        input.sources.users,
        sourceSnapshots.users.sha256,
        sourceSnapshots.users.health,
        input.usersTrust,
      );

      const stagedSources = {} as Record<DatabaseName, string>;
      const evidence = {} as Record<DatabaseName, DatabaseBootstrapEvidence>;

      for (const name of DATABASE_NAMES) {
        const stagedFile = path.join(stagingRunDir, `${name}.db`);
        await this.sqlite.backup(name, input.sources[name], stagedFile);
        this.sqlite.migrate(name, stagedFile);
        if (name === "app" && input.seedEntityEtags?.length) {
          applyAppEtagSeeds(stagedFile, input.seedEntityEtags);
        }
        if (name === "local" && input.seedPublicationStates?.length) {
          applyLocalPublicationStateSeeds(stagedFile, input.seedPublicationStates);
        }
        const stagedHealth = this.sqlite.inspect(name, stagedFile);
        const stagedSha256 = this.sqlite.sha256(stagedFile);
        const stagedTableCounts = readTableCounts(stagedFile);
        const preservedExistingTables = Object.entries(sourceSnapshots[name].counts).every(
          ([tableName, count]) => stagedTableCounts[tableName] === count,
        );
        if (!preservedExistingTables) {
          // Falla ante cualquier pérdida de filas en migraciones para impedir promover bases truncadas.
          throw new PersistenceError(
            "BOOTSTRAP_COUNT_MISMATCH",
            `La migración en staging alteró conteos de tablas preexistentes en ${name}.db.`,
          );
        }
        stagedSources[name] = stagedFile;
        evidence[name] = Object.freeze({
          database: name,
          sourceSha256: sourceSnapshots[name].sha256,
          sourceHealth: sourceSnapshots[name].health,
          sourceTableCounts: sourceSnapshots[name].counts,
          stagedSha256,
          stagedHealth,
          stagedTableCounts,
          preservedExistingTables,
        });
      }

      const activeGeneration = await this.generations.install({
        rootDirectory: input.rootDirectory,
        generationId: input.generationId,
        sources: stagedSources,
      });

      const validated = this.generations.validateActive(input.rootDirectory);
      if (!validated || validated.generationId !== activeGeneration.generationId) {
        throw new PersistenceError(
          "BOOTSTRAP_VALIDATION_FAILED",
          "La generación recién instalada no superó la validación activa.",
        );
      }

      const receipt: BootstrapGenerationReceipt = Object.freeze({
        schemaVersion: 1,
        status: "bootstrapped",
        generationId: input.generationId,
        bootstrappedAt: new Date().toISOString(),
        usersTrust,
        databases: Object.freeze(evidence),
        activeGeneration: validated,
      });
      if (input.receiptPath) writeJsonAtomic(input.receiptPath, receipt);
      return receipt;
    } finally {
      fs.rmSync(stagingRunDir, { recursive: true, force: true });
    }
  }

  /**
   * Revierte `active.json` hacia una generación previa en disco verificando su integridad antes de confirmarla.
   *
   * @param input - Directorio raíz, identificador destino y ruta opcional de recibo.
   * @returns Recibo con el identificador previo y la generación restaurada.
   */
  public rollback(input: RollbackGenerationInput): RollbackGenerationReceipt {
    assertGenerationId(input.targetGenerationId);
    const previous = this.generations.recover(input.rootDirectory);
    const targetDir = path.join(input.rootDirectory, "generations", input.targetGenerationId);
    if (!fs.existsSync(targetDir)) {
      throw new PersistenceError(
        "GENERATION_NOT_FOUND",
        `La generación objetivo ${input.targetGenerationId} no existe para rollback.`,
      );
    }

    const databases = {} as Record<DatabaseName, DatabaseHealth & { readonly sha256: string }>;
    for (const name of DATABASE_NAMES) {
      const file = path.join(targetDir, `${name}.db`);
      const health = this.sqlite.inspect(name, file);
      databases[name] = Object.freeze({
        ...health,
        sha256: this.sqlite.sha256(file),
      });
    }

    const restoredActive: ActiveGeneration = Object.freeze({
      generationId: input.targetGenerationId,
      activatedAt: new Date().toISOString(),
      databases: Object.freeze(databases),
    });
    writeJsonAtomic(path.join(input.rootDirectory, "active.json"), restoredActive);
    const validated = this.generations.validateActive(input.rootDirectory);
    if (!validated || validated.generationId !== input.targetGenerationId) {
      throw new PersistenceError(
        "ROLLBACK_VALIDATION_FAILED",
        "La generación restaurada no superó validateActive().",
      );
    }

    const receipt: RollbackGenerationReceipt = Object.freeze({
      schemaVersion: 1,
      status: "rolled-back",
      rolledBackAt: new Date().toISOString(),
      previousGenerationId: previous?.generationId ?? null,
      targetGenerationId: input.targetGenerationId,
      activeGeneration: validated,
    });
    if (input.receiptPath) writeJsonAtomic(input.receiptPath, receipt);
    return receipt;
  }
}
