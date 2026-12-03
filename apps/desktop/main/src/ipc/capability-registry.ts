import type { DirectoryPurpose, OpenFilePurpose, SaveTargetPurpose } from "@lobbycontrol/contracts";
import { randomBytes } from "node:crypto";

type FileGrantPurpose = DirectoryPurpose | OpenFilePurpose | SaveTargetPurpose;

interface FileGrant {
  readonly ownerId: number;
  readonly purpose: FileGrantPurpose;
  readonly nativePath: string;
  readonly expiresAt: number;
}

interface ArtifactGrant {
  readonly ownerId: number;
  readonly nativePath: string;
  readonly expiresAt: number;
}

function opaqueId(prefix: "ar" | "fg"): string {
  return `${prefix}_${randomBytes(24).toString("base64url")}`;
}

/**
 * Registro de permisos temporales y efímeros sobre rutas nativas del sistema de archivos,
 * ligados al `webContents.id` que originó la selección mediante diálogo del sistema operativo.
 */
export class FileGrantRegistry {
  readonly #grants = new Map<string, FileGrant>();

  /**
   * @param now - Fuente de reloj en milisegundos (inyectable en pruebas).
   * @param lifetimeMs - Vigencia máxima de cada grant emitido en milisegundos.
   */
  constructor(
    private readonly now: () => number = Date.now,
    private readonly lifetimeMs = 5 * 60 * 1000,
  ) {}

  /**
   * Emite un identificador opaco para autorizar una ruta seleccionada por el usuario.
   *
   * @param ownerId - Identificador `webContents.id` de la ventana autorizada a reclamarlo.
   * @param purpose - Propósito específico al que queda restringido el grant.
   * @param nativePath - Ruta nativa validada en disco.
   * @returns Identificador opaco con prefijo `fg_`.
   */
  issue(ownerId: number, purpose: FileGrantPurpose, nativePath: string): string {
    const grantId = opaqueId("fg");
    this.#grants.set(grantId, {
      ownerId,
      purpose,
      nativePath,
      expiresAt: this.now() + this.lifetimeMs,
    });
    return grantId;
  }

  /**
   * Valida propiedad, propósito y vigencia del grant, consumiéndolo de un solo uso salvo `bulk-pdf`.
   *
   * @param ownerId - Identificador `webContents.id` del invocador.
   * @param grantId - Identificador opaco recibido desde el renderer.
   * @param purpose - Propósito esperado por la operación consumidora.
   * @returns Ruta nativa autorizada o `null` si el grant no existe, expiró o no coincide.
   */
  claim(ownerId: number, grantId: string, purpose: FileGrantPurpose): string | null {
    const grant = this.#grants.get(grantId);
    if (
      !grant ||
      grant.ownerId !== ownerId ||
      grant.purpose !== purpose ||
      grant.expiresAt <= this.now()
    ) {
      if (grant?.expiresAt !== undefined && grant.expiresAt <= this.now()) {
        this.#grants.delete(grantId);
      }
      return null;
    }
    // Las exportaciones masivas reclaman el directorio destino múltiples veces antes de liberar explícitamente.
    if (grant.purpose !== "bulk-pdf") {
      this.#grants.delete(grantId);
    }
    return grant.nativePath;
  }

  /**
   * Revoca manualmente un grant emitido para el `ownerId` indicado.
   *
   * @param ownerId - Identificador `webContents.id` propietario del grant.
   * @param grantId - Identificador opaco del grant a liberar.
   * @returns `true` si existía para ese propietario y fue eliminado.
   */
  release(ownerId: number, grantId: string): boolean {
    const grant = this.#grants.get(grantId);
    if (!grant || grant.ownerId !== ownerId) return false;
    this.#grants.delete(grantId);
    return true;
  }
}

/**
 * Registro de identificadores temporales de un solo uso para artefactos generados en disco
 * antes de permitir acciones como revelarlos en el explorador de archivos.
 */
export class ArtifactGrantRegistry {
  readonly #artifacts = new Map<string, ArtifactGrant>();

  /**
   * @param now - Fuente de reloj en milisegundos.
   * @param lifetimeMs - Vigencia máxima de cada identificador de artefacto.
   */
  constructor(
    private readonly now: () => number = Date.now,
    private readonly lifetimeMs = 30 * 60 * 1000,
  ) {}

  /**
   * Registra una ruta nativa generada y devuelve un identificador opaco de un solo uso.
   *
   * @param ownerId - Identificador `webContents.id` autorizado para reclamar el artefacto.
   * @param nativePath - Ruta nativa del archivo generado.
   * @returns Identificador opaco con prefijo `ar_`.
   */
  issue(ownerId: number, nativePath: string): string {
    const artifactId = opaqueId("ar");
    this.#artifacts.set(artifactId, {
      ownerId,
      nativePath,
      expiresAt: this.now() + this.lifetimeMs,
    });
    return artifactId;
  }

  /**
   * Valida propiedad y vigencia, y consume el identificador devolviendo su ruta nativa.
   *
   * @param ownerId - Identificador `webContents.id` del invocador.
   * @param artifactId - Identificador opaco recibido desde el renderer.
   * @returns Ruta nativa autorizada o `null` si expiró o no pertenece al invocador.
   */
  claim(ownerId: number, artifactId: string): string | null {
    const artifact = this.#artifacts.get(artifactId);
    if (!artifact || artifact.ownerId !== ownerId || artifact.expiresAt <= this.now()) {
      if (artifact?.expiresAt !== undefined && artifact.expiresAt <= this.now()) {
        this.#artifacts.delete(artifactId);
      }
      return null;
    }
    this.#artifacts.delete(artifactId);
    return artifact.nativePath;
  }
}
