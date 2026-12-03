import { app, safeStorage } from "electron";
import {
  PublisherCredentialVault,
  TrustedPublisherRegistry,
  type TrustedPublisherRecord,
} from "@lobbycontrol/publication";

/** Claves públicas Ed25519 embebidas por defecto para verificar snapshots firmados de `data` y `users`. */
export const DEFAULT_TRUSTED_PUBLISHERS: readonly TrustedPublisherRecord[] = Object.freeze([
  {
    keyId: "principal-2026",
    publicKeyPem: `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAWM+TuXp/v9u5IzuhEP2LiyIECGDPQym8QScMSV6BgaM=
-----END PUBLIC KEY-----
`,
    scopes: ["data", "users"],
    status: "active",
  },
]);

/** Dependencias de confianza criptográfica y bóveda de firma para publicación. */
export interface PublisherSecurityRuntime {
  /** Registro de claves públicas de publicadores confiables para verificar firmas. */
  readonly trust: TrustedPublisherRegistry;
  /** Bóveda cifrada que resguarda la clave privada del publicador en disco local. */
  readonly vault: PublisherCredentialVault;
}

/**
 * Construye el registro de confianza y la bóveda de credenciales cifradas usando `userData` de Electron.
 *
 * @param records - Conjunto de publicadores confiables a registrar; usa `DEFAULT_TRUSTED_PUBLISHERS` por defecto.
 * @returns Runtime congelado con el registro de confianza y la bóveda inicializada.
 */
export function createDefaultPublisherSecurity(
  records: readonly TrustedPublisherRecord[] = DEFAULT_TRUSTED_PUBLISHERS,
): PublisherSecurityRuntime {
  const trust = new TrustedPublisherRegistry(records);
  const vault = new PublisherCredentialVault(app.getPath("userData"), safeStorage, trust);
  return Object.freeze({ trust, vault });
}
