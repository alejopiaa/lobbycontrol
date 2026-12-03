import fs from "node:fs";
import path from "node:path";
import {
  PublicationError,
  type PublicationJournal,
  type PublicationJournalEntry,
} from "./types.js";

const operationIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function fileName(operationId: string): string {
  if (!operationIdPattern.test(operationId)) {
    throw new PublicationError(
      "PUBLICATION_OPERATION_INVALID",
      "El identificador de operación no es válido.",
    );
  }
  return `${operationId}.json`;
}

function isEntry(value: unknown): value is PublicationJournalEntry {
  return (
    typeof value === "object" &&
    value !== null &&
    "operationId" in value &&
    typeof value.operationId === "string" &&
    operationIdPattern.test(value.operationId) &&
    "type" in value &&
    (value.type === "mutation" || value.type === "snapshot") &&
    "state" in value &&
    typeof value.state === "string" &&
    "updatedAt" in value &&
    typeof value.updatedAt === "string"
  );
}

export class FilePublicationJournal implements PublicationJournal {
  public constructor(private readonly directory: string) {}

  public async get(operationId: string): Promise<PublicationJournalEntry | null> {
    const target = path.join(this.directory, fileName(operationId));
    try {
      const value: unknown = JSON.parse(await fs.promises.readFile(target, "utf8"));
      if (!isEntry(value) || value.operationId !== operationId) {
        throw new PublicationError(
          "PUBLICATION_JOURNAL_INVALID",
          "El journal de publicación es inválido.",
        );
      }
      return value;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  public async put(entry: PublicationJournalEntry): Promise<void> {
    await fs.promises.mkdir(this.directory, { recursive: true });
    const target = path.join(this.directory, fileName(entry.operationId));
    const temporary = `${target}.${process.pid}.tmp`;
    const handle = await fs.promises.open(temporary, "wx", 0o600);
    try {
      await handle.writeFile(`${JSON.stringify(entry)}\n`, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    try {
      await fs.promises.rename(temporary, target);
    } catch (error) {
      await fs.promises.rm(temporary, { force: true });
      throw error;
    }
  }

  public async remove(operationId: string): Promise<void> {
    await fs.promises.rm(path.join(this.directory, fileName(operationId)), { force: true });
  }

  public async list(): Promise<readonly PublicationJournalEntry[]> {
    try {
      const names = (await fs.promises.readdir(this.directory))
        .filter((name) => name.endsWith(".json"))
        .sort();
      const entries: PublicationJournalEntry[] = [];
      for (const name of names) {
        const operationId = name.slice(0, -5);
        const entry = await this.get(operationId);
        if (entry) entries.push(entry);
      }
      return entries;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }
}
