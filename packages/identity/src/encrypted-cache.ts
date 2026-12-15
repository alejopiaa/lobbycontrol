import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { ICachePlugin, TokenCacheContext } from "@azure/msal-node";
import { IdentityError, type SafeStoragePort } from "./types.js";

const maximumCacheBytes = 16 * 1024 * 1024;

// Escribe primero en archivo temporal con permiso 0600, sincroniza a disco y reemplaza atómicamente.
function writeAtomic(file: string, value: Buffer): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${crypto.randomUUID()}.tmp`;
  try {
    const descriptor = fs.openSync(temporary, "wx", 0o600);
    try {
      fs.writeFileSync(descriptor, value);
      fs.fsyncSync(descriptor);
    } finally {
      fs.closeSync(descriptor);
    }
    fs.renameSync(temporary, file);
  } catch (error) {
    try {
      fs.rmSync(temporary, { force: true });
    } catch {
      // Ignora fallos secundarios al limpiar el archivo temporal.
    }
    throw error;
  }
}

/** Plugin de persistencia cifrada para la caché de tokens de MSAL sobre `SafeStoragePort`. */
export class EncryptedMsalCachePlugin implements ICachePlugin {
  public constructor(
    private readonly file: string,
    private readonly safeStorage: SafeStoragePort,
  ) {}

  /** Verifica que el backend de cifrado del sistema operativo esté operativo y no sea texto plano. */
  public async assertAvailable(): Promise<void> {
    const available = await this.safeStorage.isAsyncEncryptionAvailable();
    const backend = this.safeStorage.getSelectedStorageBackend?.();
    // Rechaza basic_text porque no ofrece cifrado respaldado por llavero del sistema operativo.
    if (!available || backend === "basic_text") {
      throw new IdentityError(
        "AUTH_SECURE_STORAGE_UNAVAILABLE",
        "El almacenamiento seguro del sistema no está disponible.",
      );
    }
  }

  public async beforeCacheAccess(context: TokenCacheContext): Promise<void> {
    await this.assertAvailable();
    if (!fs.existsSync(this.file)) return;
    const encrypted = fs.readFileSync(this.file);
    if (encrypted.length > maximumCacheBytes) {
      throw new IdentityError(
        "AUTH_CACHE_INVALID",
        "La caché de autenticación excede el límite permitido.",
      );
    }
    try {
      const decrypted = await this.safeStorage.decryptStringAsync(encrypted);
      context.tokenCache.deserialize(decrypted.result);
      // Re-cifra inmediatamente si el proveedor OS indica migración o rotación de clave interna.
      if (decrypted.shouldReEncrypt) await this.persist(decrypted.result);
    } catch (error) {
      if (error instanceof IdentityError) throw error;
      throw new IdentityError(
        "AUTH_CACHE_INVALID",
        "La caché de autenticación no se puede descifrar.",
      );
    }
  }

  public async afterCacheAccess(context: TokenCacheContext): Promise<void> {
    if (!context.cacheHasChanged) return;
    await this.persist(context.tokenCache.serialize());
  }

  public clear(): void {
    fs.rmSync(this.file, { force: true });
  }

  private async persist(serialized: string): Promise<void> {
    await this.assertAvailable();
    const encrypted = await this.safeStorage.encryptStringAsync(serialized);
    if (encrypted.length > maximumCacheBytes) {
      throw new IdentityError("AUTH_CACHE_INVALID", "La caché cifrada excede el límite permitido.");
    }
    writeAtomic(this.file, encrypted);
  }
}
