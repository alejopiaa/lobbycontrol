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

export class FileGrantRegistry {
  readonly #grants = new Map<string, FileGrant>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly lifetimeMs = 5 * 60 * 1000,
  ) {}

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
    if (grant.purpose !== "bulk-pdf") {
      this.#grants.delete(grantId);
    }
    return grant.nativePath;
  }

  release(ownerId: number, grantId: string): boolean {
    const grant = this.#grants.get(grantId);
    if (!grant || grant.ownerId !== ownerId) return false;
    this.#grants.delete(grantId);
    return true;
  }
}

export class ArtifactGrantRegistry {
  readonly #artifacts = new Map<string, ArtifactGrant>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly lifetimeMs = 30 * 60 * 1000,
  ) {}

  issue(ownerId: number, nativePath: string): string {
    const artifactId = opaqueId("ar");
    this.#artifacts.set(artifactId, {
      ownerId,
      nativePath,
      expiresAt: this.now() + this.lifetimeMs,
    });
    return artifactId;
  }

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
