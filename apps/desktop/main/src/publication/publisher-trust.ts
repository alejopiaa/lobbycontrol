import { app, safeStorage } from "electron";
import {
  PublisherCredentialVault,
  TrustedPublisherRegistry,
  type TrustedPublisherRecord,
} from "@lobbycontrol/publication";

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

export interface PublisherSecurityRuntime {
  readonly trust: TrustedPublisherRegistry;
  readonly vault: PublisherCredentialVault;
}

export function createDefaultPublisherSecurity(
  records: readonly TrustedPublisherRecord[] = DEFAULT_TRUSTED_PUBLISHERS,
): PublisherSecurityRuntime {
  const trust = new TrustedPublisherRegistry(records);
  const vault = new PublisherCredentialVault(app.getPath("userData"), safeStorage, trust);
  return Object.freeze({ trust, vault });
}
