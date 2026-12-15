import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, test } from "vitest";
import {
  Ed25519SnapshotSigner,
  PublisherCredentialVault,
  TrustedPublisherRegistry,
  createPortableCredential,
  publicKeyFingerprint,
  type CredentialStoragePort,
  type PublisherTrustPort,
} from "@lobbycontrol/publication";

const temporaryDirectories: string[] = [];

function temporary(): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "lobby-publication-vault-"));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

class MemorySafeStorage implements CredentialStoragePort {
  public available = true;
  public backend = "dpapi";
  public decryptCalls = 0;

  public async isAsyncEncryptionAvailable(): Promise<boolean> {
    return this.available;
  }

  public getSelectedStorageBackend(): string {
    return this.backend;
  }

  public async encryptStringAsync(value: string): Promise<Buffer> {
    return Buffer.from(`protected:${Buffer.from(value).toString("base64")}`);
  }

  public async decryptStringAsync(encrypted: Buffer): Promise<{
    result: string;
    shouldReEncrypt: boolean;
  }> {
    this.decryptCalls += 1;
    return {
      result: Buffer.from(encrypted.toString().slice("protected:".length), "base64").toString(),
      shouldReEncrypt: false,
    };
  }
}

describe("credencial de publicación", () => {
  test("importa el formato portátil existente y guarda solo el valor protegido", async () => {
    const { privateKey } = crypto.generateKeyPairSync("ed25519");
    const fingerprint = publicKeyFingerprint(privateKey);
    const portable = await createPortableCredential(
      privateKey,
      "contraseña-segura-2026",
      "principal-2026",
    );
    const trust: PublisherTrustPort = {
      authorize: async (email, keyId, candidate, scope) =>
        email === "publisher@maipu.cl" &&
        keyId === "principal-2026" &&
        candidate === fingerprint &&
        (scope === undefined || scope === "data"),
    };
    const root = temporary();
    const vault = new PublisherCredentialVault(root, new MemorySafeStorage(), trust);
    await expect(
      vault.import(Buffer.from(portable), "contraseña-segura-2026", "publisher@maipu.cl"),
    ).resolves.toEqual({ keyId: "principal-2026", fingerprint });
    const persisted = fs.readFileSync(
      path.join(root, "security", "publisher-credential.bin"),
      "utf8",
    );
    expect(persisted.startsWith("protected:")).toBe(true);
    expect(persisted).not.toContain("PRIVATE KEY");
    await expect(
      vault.withSigner("publisher@maipu.cl", "data", async (signer) =>
        signer.sign({
          schemaVersion: 1,
          kind: "data",
          operationId: "11111111-1111-4111-8111-111111111111",
          generation: 1,
          fileName: "data_1_aaaaaaaaaaaaaaaa.db.gz",
          sha256: "a".repeat(64),
          sourceBytes: 1,
          compressedBytes: 1,
          compression: "gzip",
          publishedAt: "2030-01-01T00:00:00.000Z",
          publishedBy: "publisher@maipu.cl",
          signingKeyId: "principal-2026",
          signatureAlgorithm: "ed25519",
        }),
      ),
    ).resolves.toMatchObject({ signatureAlgorithm: "ed25519" });
  });

  test("falla cerrado cuando safeStorage no ofrece cifrado seguro", async () => {
    const storage = new MemorySafeStorage();
    storage.backend = "basic_text";
    const vault = new PublisherCredentialVault(temporary(), storage, {
      authorize: async () => true,
    });
    const { privateKey } = crypto.generateKeyPairSync("ed25519");
    const portable = await createPortableCredential(
      privateKey,
      "contraseña-segura-2026",
      "principal-2026",
    );
    await expect(
      vault.import(Buffer.from(portable), "contraseña-segura-2026", "publisher@maipu.cl"),
    ).rejects.toMatchObject({ code: "KEY_STORAGE_UNAVAILABLE" });
  });

  test("rechaza contraseña incorrecta y clave no autorizada", async () => {
    const { privateKey } = crypto.generateKeyPairSync("ed25519");
    const portable = await createPortableCredential(
      privateKey,
      "contraseña-segura-2026",
      "principal-2026",
    );
    const vault = new PublisherCredentialVault(temporary(), new MemorySafeStorage(), {
      authorize: async () => false,
    });
    await expect(
      vault.import(Buffer.from(portable), "incorrecta-2026", "publisher@maipu.cl"),
    ).rejects.toMatchObject({ code: "CREDENTIAL_INVALID" });
    await expect(
      vault.import(Buffer.from(portable), "contraseña-segura-2026", "publisher@maipu.cl"),
    ).rejects.toMatchObject({ code: "PUBLISHER_NOT_TRUSTED" });
  });

  test("vincula bóveda DPAPI v2 por cuenta y expone metadatos sin requerir correo en la llave", async () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
    const fingerprint = publicKeyFingerprint(privateKey);
    const registry = new TrustedPublisherRegistry([
      {
        keyId: "principal-2026",
        publicKeyPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
        scopes: ["data", "users"],
        status: "active",
      },
    ]);
    const portable = await createPortableCredential(
      privateKey,
      "contraseña-segura-2026",
      "principal-2026",
    );
    const root = temporary();
    const vault = new PublisherCredentialVault(root, new MemorySafeStorage(), registry);

    await expect(
      vault.import(Buffer.from(portable), "contraseña-segura-2026", "abarrazaj@maipu.cl"),
    ).resolves.toEqual({ keyId: "principal-2026", fingerprint });

    await expect(vault.status("abarrazaj@maipu.cl", "users")).resolves.toEqual({
      encryptionAvailable: true,
      credentialReady: true,
      credentialBusy: false,
      keyId: "principal-2026",
      fingerprint,
    });

    await expect(
      vault.withSigner("otro-admin@maipu.cl", "users", async () => "ok"),
    ).rejects.toMatchObject({ code: "PUBLISHER_KEY_INVALID" });

    // Cualquier otro administrador que posea la credencial portátil puede importarla en su propio perfil.
    const rootSecondAdmin = temporary();
    const secondVault = new PublisherCredentialVault(
      rootSecondAdmin,
      new MemorySafeStorage(),
      registry,
    );
    await expect(
      secondVault.import(Buffer.from(portable), "contraseña-segura-2026", "otro-admin@maipu.cl"),
    ).resolves.toEqual({ keyId: "principal-2026", fingerprint });
    await expect(secondVault.status("otro-admin@maipu.cl", "data")).resolves.toMatchObject({
      credentialReady: true,
      keyId: "principal-2026",
      fingerprint,
    });
  });

  test("migra bóveda heredada v1 a v2 vinculada y valida revocación/alcances PKI", async () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
    const pem = publicKey.export({ type: "spki", format: "pem" }).toString();
    const fingerprint = publicKeyFingerprint(privateKey);
    const root = temporary();
    const storage = new MemorySafeStorage();
    const legacyV1 = {
      schemaVersion: 1,
      keyId: "principal-2026",
      fingerprint,
      privateKeyPkcs8: (privateKey.export({ type: "pkcs8", format: "der" }) as Buffer).toString(
        "base64",
      ),
    };
    fs.mkdirSync(path.join(root, "security"), { recursive: true });
    fs.writeFileSync(
      path.join(root, "security", "publisher-credential.bin"),
      await storage.encryptStringAsync(JSON.stringify(legacyV1)),
    );

    const activeRegistry = new TrustedPublisherRegistry([
      {
        keyId: "principal-2026",
        publicKeyPem: pem,
        scopes: ["users", "data"],
        status: "active",
      },
    ]);
    const vault = new PublisherCredentialVault(root, storage, activeRegistry);
    // Cuando falta el archivo de metadatos públicos, status() completa la migración v1 -> v2 una sola vez.
    await expect(vault.status("admin@maipu.cl", "users")).resolves.toMatchObject({
      credentialReady: true,
      keyId: "principal-2026",
      fingerprint,
    });
    expect(storage.decryptCalls).toBe(1);
    expect(fs.existsSync(path.join(root, "security", "publisher-credential.meta.json"))).toBe(true);
    // Consultas posteriores usan solo los metadatos públicos sin volver a descifrar la clave privada.
    await expect(vault.status("admin@maipu.cl", "users")).resolves.toMatchObject({
      credentialReady: true,
      keyId: "principal-2026",
      fingerprint,
    });
    expect(storage.decryptCalls).toBe(1);
    await expect(vault.status("intruso@maipu.cl", "users")).resolves.toMatchObject({
      credentialReady: false,
    });
    await expect(
      vault.withSigner("intruso@maipu.cl", "users", async () => "no"),
    ).rejects.toMatchObject({ code: "PUBLISHER_KEY_INVALID" });

    const manifest = await new Ed25519SnapshotSigner(privateKey, publicKey).sign({
      schemaVersion: 1,
      kind: "users",
      operationId: "11111111-1111-4111-8111-111111111111",
      generation: 1,
      fileName: "users_1_aaaaaaaaaaaaaaaa.db.gz",
      sha256: "a".repeat(64),
      sourceBytes: 1,
      compressedBytes: 1,
      compression: "gzip",
      publishedAt: "2030-01-01T00:00:00.000Z",
      publishedBy: "admin@maipu.cl",
      signingKeyId: "principal-2026",
      signatureAlgorithm: "ed25519",
    });
    expect(await activeRegistry.verify(manifest)).toBe(true);

    const revokedRegistry = new TrustedPublisherRegistry([
      { keyId: "principal-2026", publicKeyPem: pem, scopes: ["users", "data"], status: "revoked" },
    ]);
    expect(await revokedRegistry.verify(manifest)).toBe(false);

    const wrongScopeRegistry = new TrustedPublisherRegistry([
      { keyId: "principal-2026", publicKeyPem: pem, scopes: ["data"], status: "active" },
    ]);
    expect(await wrongScopeRegistry.verify(manifest)).toBe(false);
  });
});
