import crypto, { type KeyObject } from "node:crypto";
import { PublicationError } from "./types.js";

/** Tamaño máximo permitido para un archivo de credencial portable cifrada (16 KB). */
export const MAX_PUBLISHER_CREDENTIAL_BYTES = 16 * 1024;
const KDF = Object.freeze({ N: 32_768, r: 8, p: 1 });
const headerFields = [
  "schema_version",
  "key_id",
  "public_key_sha256",
  "kdf",
  "cipher",
  "salt",
  "nonce",
] as const;

interface PortableCredential {
  readonly schema_version: 1;
  readonly key_id: string;
  readonly public_key_sha256: string;
  readonly kdf: "scrypt";
  readonly kdf_params: { readonly N: number; readonly r: number; readonly p: number };
  readonly cipher: "aes-256-gcm";
  readonly salt: string;
  readonly nonce: string;
  readonly ciphertext: string;
  readonly tag: string;
}

function invalid(): PublicationError {
  return new PublicationError(
    "CREDENTIAL_INVALID",
    "La credencial o su contraseña no son válidas.",
  );
}

function base64(value: unknown, bytes: number): Buffer {
  if (typeof value !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw invalid();
  const decoded = Buffer.from(value, "base64");
  // Exige codificación Base64 canónica y longitud exacta para evitar representaciones no normalizadas.
  if (decoded.length !== bytes || decoded.toString("base64") !== value) throw invalid();
  return decoded;
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw invalid();
  return value as Record<string, unknown>;
}

function keyId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/.test(value);
}

/**
 * Calcula la huella digital SHA-256 en formato hex sobre la exportación DER SPKI de una llave Ed25519.
 *
 * @param input - Llave pública o privada Ed25519 de Node `crypto`.
 * @returns Digest hexadecimal de 64 caracteres de la llave pública SPKI.
 */
export function publicKeyFingerprint(input: KeyObject): string {
  const publicKey = input.type === "public" ? input : crypto.createPublicKey(input);
  if (publicKey.asymmetricKeyType !== "ed25519") throw invalid();
  return crypto
    .createHash("sha256")
    .update(publicKey.export({ type: "spki", format: "der" }))
    .digest("hex");
}

/**
 * Valida estrictamente la estructura, algoritmos (`scrypt` + `aes-256-gcm`) y longitudes de una credencial portable JSON.
 *
 * @param input - Contenido JSON crudo de la credencial exportada.
 * @returns Objeto validado listo para derivar clave y descifrar.
 */
export function parsePortableCredential(input: Buffer | string): PortableCredential {
  try {
    if (Buffer.byteLength(input) > MAX_PUBLISHER_CREDENTIAL_BYTES) throw invalid();
    const value = record(JSON.parse(input.toString()));
    const params = record(value.kdf_params);
    const expected = new Set([...headerFields, "kdf_params", "ciphertext", "tag"] as string[]);
    if (
      Object.keys(value).length !== expected.size ||
      Object.keys(value).some((name) => !expected.has(name)) ||
      value.schema_version !== 1 ||
      !keyId(value.key_id) ||
      typeof value.public_key_sha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(value.public_key_sha256) ||
      value.kdf !== "scrypt" ||
      value.cipher !== "aes-256-gcm" ||
      params.N !== KDF.N ||
      params.r !== KDF.r ||
      params.p !== KDF.p
    ) {
      throw invalid();
    }
    base64(value.salt, 16);
    base64(value.nonce, 12);
    base64(value.tag, 16);
    base64(value.ciphertext, 48);
    return value as unknown as PortableCredential;
  } catch {
    throw invalid();
  }
}

// Vincula cabecera, parámetros KDF, salt y nonce como AAD autenticado en GCM para impedir alteración silenciosa.
function aad(value: PortableCredential): Buffer {
  return Buffer.from(
    `LobbyControl/publisher-credential/v1\n${headerFields
      .map((field) => `${field}=${value[field]}\n`)
      .join("")}N=${KDF.N}\nr=${KDF.r}\np=${KDF.p}\n`,
    "utf8",
  );
}

async function derive(password: string, salt: Buffer): Promise<Buffer> {
  if (!password || Buffer.byteLength(password) > 1_024) throw invalid();
  const passwordBytes = Buffer.from(password, "utf8");
  try {
    return await new Promise<Buffer>((resolve, reject) => {
      crypto.scrypt(passwordBytes, salt, 32, { ...KDF, maxmem: 64 * 1024 ** 2 }, (error, key) => {
        if (error) reject(error);
        else resolve(key as Buffer);
      });
    });
  } finally {
    passwordBytes.fill(0);
  }
}

/**
 * Descifra una credencial portable verificando AAD, tag AES-GCM y correspondencia exacta con `public_key_sha256`.
 *
 * @param input - Archivo JSON de la credencial portable.
 * @param password - Contraseña de desbloqueo ingresada por el usuario.
 * @returns Identificador de llave, huella SPKI y llave privada Ed25519 lista para firmar.
 */
export async function decryptPortableCredential(
  input: Buffer | string,
  password: string,
): Promise<{
  readonly keyId: string;
  readonly fingerprint: string;
  readonly privateKey: KeyObject;
}> {
  const value = parsePortableCredential(input);
  let derived: Buffer | undefined;
  let partial: Buffer | undefined;
  let plaintext: Buffer | undefined;
  try {
    derived = await derive(password, base64(value.salt, 16));
    const decipher = crypto.createDecipheriv("aes-256-gcm", derived, base64(value.nonce, 12), {
      authTagLength: 16,
    });
    decipher.setAAD(aad(value));
    decipher.setAuthTag(base64(value.tag, 16));
    partial = decipher.update(base64(value.ciphertext, 48));
    plaintext = Buffer.concat([partial, decipher.final()]);
    const privateKey = crypto.createPrivateKey({ key: plaintext, type: "pkcs8", format: "der" });
    if (
      privateKey.asymmetricKeyType !== "ed25519" ||
      publicKeyFingerprint(privateKey) !== value.public_key_sha256
    ) {
      throw invalid();
    }
    return Object.freeze({
      keyId: value.key_id,
      fingerprint: value.public_key_sha256,
      privateKey,
    });
  } catch {
    throw invalid();
  } finally {
    // Limpia en memoria los buffers intermedios con clave derivada y material PKCS#8 tras usar o fallar.
    derived?.fill(0);
    partial?.fill(0);
    plaintext?.fill(0);
  }
}

/**
 * Empaqueta y cifra una llave privada Ed25519 en formato portable usando `scrypt` y `aes-256-gcm`.
 *
 * @param privateKey - Llave privada Ed25519 en memoria.
 * @param password - Contraseña de protección (mínimo 12 caracteres).
 * @param credentialKeyId - Identificador lógico asignado a la llave en el registro de confianza.
 * @returns Cadena JSON serializada y auto-verificada de la credencial portable.
 */
export async function createPortableCredential(
  privateKey: KeyObject,
  password: string,
  credentialKeyId: string,
): Promise<string> {
  if (!keyId(credentialKeyId) || password.length < 12) {
    throw new PublicationError(
      "CREDENTIAL_PASSWORD_WEAK",
      "La contraseña debe tener al menos 12 caracteres.",
    );
  }
  const privateBytes = privateKey.export({ type: "pkcs8", format: "der" });
  if (!Buffer.isBuffer(privateBytes) || privateBytes.length !== 48) throw invalid();
  const value = {
    schema_version: 1,
    key_id: credentialKeyId,
    public_key_sha256: publicKeyFingerprint(privateKey),
    kdf: "scrypt",
    kdf_params: { ...KDF },
    cipher: "aes-256-gcm",
    salt: crypto.randomBytes(16).toString("base64"),
    nonce: crypto.randomBytes(12).toString("base64"),
  } as const;
  let derived: Buffer | undefined;
  try {
    derived = await derive(password, Buffer.from(value.salt, "base64"));
    const cipher = crypto.createCipheriv(
      "aes-256-gcm",
      derived,
      Buffer.from(value.nonce, "base64"),
      {
        authTagLength: 16,
      },
    );
    const complete = { ...value, ciphertext: "", tag: "" };
    cipher.setAAD(aad(complete));
    const ciphertext = Buffer.concat([cipher.update(privateBytes), cipher.final()]);
    const serialized = `${JSON.stringify({
      ...value,
      ciphertext: ciphertext.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"),
    })}\n`;
    parsePortableCredential(serialized);
    return serialized;
  } finally {
    privateBytes.fill(0);
    derived?.fill(0);
  }
}
