import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  AccountInfo,
  AuthenticationResult,
  IPublicClientApplication,
  InteractiveRequest,
  TokenCacheContext,
} from "@azure/msal-node";
import { afterEach, describe, expect, test } from "vitest";
import { sessionViewSchema } from "@lobbycontrol/contracts";
import {
  CanonicalSessionService,
  EncryptedMsalCachePlugin,
  IdentityError,
  MsalNodeIdentityProvider,
  SharePointTokenAdapter,
  parseIdentityConfiguration,
  type AuthenticatedAccount,
  type IdentityAuthorizer,
  type IdentityProvider,
  type InternalAuthorization,
  type PublicationAuthorizer,
  type SafeStoragePort,
} from "@lobbycontrol/identity";

const temporaryDirectories: string[] = [];

function temporary(): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "lobby-identity-"));
  temporaryDirectories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

const account: AccountInfo = Object.freeze({
  homeAccountId: "home-id",
  environment: "login.microsoftonline.com",
  tenantId: "22222222-2222-4222-8222-222222222222",
  username: "user@maipu.cl",
  localAccountId: "local-id",
  name: "Usuario Prueba",
});

function authenticated(expiresAt = "2030-01-01T00:00:00.000Z"): AuthenticatedAccount {
  return Object.freeze({
    account,
    email: "user@maipu.cl",
    displayName: "Usuario Prueba",
    tenantId: account.tenantId,
    expiresAt,
  });
}

const authorization: InternalAuthorization = Object.freeze({
  userId: "7",
  role: "Analista",
  representation: null,
});

class FakeProvider implements IdentityProvider {
  public authenticateResult: Promise<AuthenticatedAccount> = Promise.resolve(authenticated());
  public refreshResult: Promise<AuthenticatedAccount> = Promise.resolve(
    authenticated("2031-01-01T00:00:00.000Z"),
  );
  public accessTokenResult: Promise<string> = Promise.resolve("secret-access-token");
  public signOuts = 0;
  public cacheClears = 0;

  public authenticate(_signal: AbortSignal): Promise<AuthenticatedAccount> {
    return this.authenticateResult;
  }

  public refresh(_account: AccountInfo, _signal: AbortSignal): Promise<AuthenticatedAccount> {
    return this.refreshResult;
  }

  public accessToken(_account: AccountInfo, _signal: AbortSignal): Promise<string> {
    return this.accessTokenResult;
  }

  public async signOut(_account: AccountInfo): Promise<void> {
    this.signOuts += 1;
  }

  public async clearCache(): Promise<void> {
    this.cacheClears += 1;
  }
}

function service(
  provider: FakeProvider,
  authorizer: IdentityAuthorizer = {
    authorize: async () => authorization,
    listRepresentations: async () => [
      { rut: "11-1", name: "Persona Uno" },
      { rut: "22-2", name: "Persona Dos" },
    ],
    switchRepresentation: async (_account, current, target) => ({
      ...current,
      representation: target,
    }),
  },
  publication: PublicationAuthorizer = { canPublish: async () => false },
): CanonicalSessionService {
  return new CanonicalSessionService(provider, authorizer, publication);
}

class FakeSafeStorage implements SafeStoragePort {
  public available = true;
  public backend = "unknown";

  public async isAsyncEncryptionAvailable(): Promise<boolean> {
    return this.available;
  }

  public getSelectedStorageBackend(): string {
    return this.backend;
  }

  public async encryptStringAsync(plaintext: string): Promise<Buffer> {
    return Buffer.from(`encrypted:${Buffer.from(plaintext).toString("base64")}`);
  }

  public async decryptStringAsync(
    encrypted: Buffer,
  ): Promise<{ result: string; shouldReEncrypt: boolean }> {
    const encoded = encrypted.toString().replace(/^encrypted:/, "");
    return { result: Buffer.from(encoded, "base64").toString(), shouldReEncrypt: false };
  }
}

describe("configuración y caché segura", () => {
  test("valida una aplicación pública de tenant único sin secretos", () => {
    const config = parseIdentityConfiguration({
      LOBBY_ENTRA_CLIENT_ID: "11111111-1111-4111-8111-111111111111",
      LOBBY_ENTRA_TENANT_ID: "22222222-2222-4222-8222-222222222222",
      LOBBY_SHAREPOINT_ORIGIN: "https://immaipu.sharepoint.com",
    });
    expect(config).toMatchObject({
      authority: "https://login.microsoftonline.com/22222222-2222-4222-8222-222222222222",
      scopes: ["https://immaipu.sharepoint.com/.default"],
    });
    expect(config).not.toHaveProperty("clientSecret");
  });

  test("rechaza configuración incompleta u orígenes no HTTPS", () => {
    expect(() => parseIdentityConfiguration({})).toThrowError(IdentityError);
    expect(() =>
      parseIdentityConfiguration({
        LOBBY_ENTRA_CLIENT_ID: "11111111-1111-4111-8111-111111111111",
        LOBBY_ENTRA_TENANT_ID: "22222222-2222-4222-8222-222222222222",
        LOBBY_SHAREPOINT_ORIGIN: "http://example.invalid/path",
      }),
    ).toThrowError(IdentityError);
  });

  test("cifra, restaura y limpia exclusivamente la caché MSAL", async () => {
    const directory = temporary();
    const file = path.join(directory, "identity", "cache.bin");
    const safeStorage = new FakeSafeStorage();
    const plugin = new EncryptedMsalCachePlugin(file, safeStorage);
    let restored = "";
    const context = {
      cacheHasChanged: true,
      tokenCache: {
        serialize: () => "token-cache-secret",
        deserialize: (value: string) => {
          restored = value;
        },
      },
    } as unknown as TokenCacheContext;

    await plugin.afterCacheAccess(context);
    expect(fs.readFileSync(file, "utf8")).not.toContain("token-cache-secret");
    await plugin.beforeCacheAccess(context);
    expect(restored).toBe("token-cache-secret");
    plugin.clear();
    expect(fs.existsSync(file)).toBe(false);
  });

  test("falla cerrado cuando safeStorage no ofrece cifrado real", async () => {
    const safeStorage = new FakeSafeStorage();
    safeStorage.available = false;
    await expect(
      new EncryptedMsalCachePlugin(
        path.join(temporary(), "cache.bin"),
        safeStorage,
      ).assertAvailable(),
    ).rejects.toMatchObject({ code: "AUTH_SECURE_STORAGE_UNAVAILABLE" });
    safeStorage.available = true;
    safeStorage.backend = "basic_text";
    await expect(
      new EncryptedMsalCachePlugin(
        path.join(temporary(), "cache.bin"),
        safeStorage,
      ).assertAvailable(),
    ).rejects.toMatchObject({ code: "AUTH_SECURE_STORAGE_UNAVAILABLE" });
  });
});

describe("sesión canónica", () => {
  test("separa identidad, autorización y permiso de publicación", async () => {
    const provider = new FakeProvider();
    const current = service(provider, undefined, { canPublish: async () => true });
    const view = await current.login();
    expect(view).toEqual({
      email: "user@maipu.cl",
      displayName: "Usuario Prueba",
      role: "Analista",
      representation: null,
      canPublish: true,
      expiresAt: "2030-01-01T00:00:00.000Z",
    });
    expect(JSON.stringify(view)).not.toMatch(/token|cookie|secret|homeAccountId/i);
  });

  test("rechaza una identidad no autorizada y elimina su cuenta MSAL", async () => {
    const provider = new FakeProvider();
    const current = service(provider, {
      authorize: async () => null,
      listRepresentations: async () => [],
      switchRepresentation: async () => null,
    });
    await expect(current.login()).rejects.toMatchObject({ code: "AUTH_IDENTITY_NOT_AUTHORIZED" });
    expect(current.getSession()).toBeNull();
    expect(provider.signOuts).toBe(1);
  });

  test("logout invalida primero y descarta un resultado tardío", async () => {
    const provider = new FakeProvider();
    let resolveLogin: ((value: AuthenticatedAccount) => void) | undefined;
    provider.authenticateResult = new Promise((resolve) => {
      resolveLogin = resolve;
    });
    const current = service(provider);
    const login = current.login();
    const logout = current.logout();
    expect(current.getSession()).toBeNull();
    resolveLogin?.(authenticated());
    await expect(login).rejects.toMatchObject({ code: "AUTH_CANCELLED" });
    await logout;
    expect(provider.signOuts).toBe(1);
  });

  test("renueva expiración y exige login cuando MSAL no puede renovar", async () => {
    const provider = new FakeProvider();
    const current = service(provider);
    await current.login();
    await expect(current.listRepresentations()).resolves.toEqual([
      { rut: "11-1", name: "Persona Uno" },
      { rut: "22-2", name: "Persona Dos" },
    ]);
    await expect(current.refresh()).resolves.toEqual({ expiresAt: "2031-01-01T00:00:00.000Z" });
    provider.refreshResult = Promise.reject(
      new IdentityError("AUTH_REAUTH_REQUIRED", "Debes volver a iniciar sesión.", true),
    );
    await expect(current.refresh()).rejects.toMatchObject({ code: "AUTH_REAUTH_REQUIRED" });
    expect(current.getSession()).toBeNull();
  });

  test("ausencia de red no crea sesión y permite reintentar", async () => {
    const provider = new FakeProvider();
    provider.authenticateResult = Promise.reject(
      new IdentityError("AUTH_NETWORK_UNAVAILABLE", "Sin red.", true),
    );
    const current = service(provider);
    await expect(current.login()).rejects.toMatchObject({ code: "AUTH_NETWORK_UNAVAILABLE" });
    expect(current.getSession()).toBeNull();
    provider.authenticateResult = Promise.resolve(authenticated());
    await expect(current.login()).resolves.toMatchObject({ email: "user@maipu.cl" });
  });

  test("cambia solo a una representación autorizada y actualiza la sesión canónica", async () => {
    const provider = new FakeProvider();
    const current = service(provider);
    await current.login();
    await expect(
      current.switchRepresentation({ rut: "11-1", name: "Persona Uno" }),
    ).resolves.toMatchObject({
      role: "Analista",
      representation: { rut: "11-1", name: "Persona Uno" },
    });
    expect(current.getSession()?.representation).toEqual({
      rut: "11-1",
      name: "Persona Uno",
    });

    const forbidden = service(provider, {
      authorize: async () => authorization,
      listRepresentations: async () => [],
      switchRepresentation: async () => null,
    });
    await current.logout();
    await forbidden.login();
    await expect(
      forbidden.switchRepresentation({ rut: "99-9", name: "No autorizada" }),
    ).rejects.toMatchObject({ code: "AUTH_REPRESENTATION_FORBIDDEN" });
  });
});

describe("MSAL y SharePoint internos", () => {
  test("abre MSAL en el navegador del sistema y no devuelve el access token", async () => {
    const safeStorage = new FakeSafeStorage();
    const cache = new EncryptedMsalCachePlugin(path.join(temporary(), "cache.bin"), safeStorage);
    let interactiveRequest: InteractiveRequest | undefined;
    let opened = "";
    const result: AuthenticationResult = {
      authority: "https://login.microsoftonline.com/22222222-2222-4222-8222-222222222222",
      uniqueId: "unique",
      tenantId: account.tenantId,
      scopes: ["scope"],
      account,
      idToken: "id-token-secret",
      idTokenClaims: {},
      accessToken: "access-token-secret",
      fromCache: false,
      expiresOn: new Date("2030-01-01T00:00:00.000Z"),
      tokenType: "Bearer",
      correlationId: "correlation",
    };
    const client = {
      acquireTokenInteractive: async (request: InteractiveRequest) => {
        interactiveRequest = request;
        await request.openBrowser(
          "https://login.microsoftonline.com/22222222-2222-4222-8222-222222222222/oauth2/v2.0/authorize",
        );
        return result;
      },
      signOut: async () => undefined,
    } as unknown as IPublicClientApplication;
    const provider = new MsalNodeIdentityProvider(
      {
        clientId: "11111111-1111-4111-8111-111111111111",
        tenantId: account.tenantId,
        authority: "https://login.microsoftonline.com/22222222-2222-4222-8222-222222222222",
        scopes: ["https://immaipu.sharepoint.com/.default"],
        sharePointOrigin: "https://immaipu.sharepoint.com",
      },
      cache,
      {
        openExternal: async (url) => {
          opened = url;
        },
      },
      client,
    );
    const identity = await provider.authenticate(new AbortController().signal);
    expect(opened).toContain("login.microsoftonline.com");
    expect(interactiveRequest?.openBrowser).toBeTypeOf("function");
    expect(interactiveRequest?.scopes).toEqual(["https://immaipu.sharepoint.com/.default"]);
    expect(JSON.stringify(identity)).not.toContain("access-token-secret");
  });

  test("cancelar MSAL descarta y desconecta una respuesta tardía", async () => {
    const safeStorage = new FakeSafeStorage();
    const cache = new EncryptedMsalCachePlugin(path.join(temporary(), "cache.bin"), safeStorage);
    let resolveResult: ((value: AuthenticationResult) => void) | undefined;
    let signOuts = 0;
    let markInteractiveStarted: (() => void) | undefined;
    const interactiveStarted = new Promise<void>((resolve) => {
      markInteractiveStarted = resolve;
    });
    const pending = new Promise<AuthenticationResult>((resolve) => {
      resolveResult = resolve;
    });
    const client = {
      acquireTokenInteractive: async () => {
        markInteractiveStarted?.();
        return pending;
      },
      signOut: async () => {
        signOuts += 1;
      },
    } as unknown as IPublicClientApplication;
    const provider = new MsalNodeIdentityProvider(
      {
        clientId: "11111111-1111-4111-8111-111111111111",
        tenantId: account.tenantId,
        authority: "https://login.microsoftonline.com/22222222-2222-4222-8222-222222222222",
        scopes: ["https://immaipu.sharepoint.com/.default"],
        sharePointOrigin: "https://immaipu.sharepoint.com",
      },
      cache,
      { openExternal: async () => undefined },
      client,
    );
    const controller = new AbortController();
    const login = provider.authenticate(controller.signal);
    await interactiveStarted;
    controller.abort();
    await expect(login).rejects.toMatchObject({ code: "AUTH_CANCELLED" });
    resolveResult?.({
      authority: "https://login.microsoftonline.com/22222222-2222-4222-8222-222222222222",
      uniqueId: "unique",
      tenantId: account.tenantId,
      scopes: ["scope"],
      account,
      idToken: "late-id-token",
      idTokenClaims: {},
      accessToken: "late-access-token",
      fromCache: false,
      expiresOn: new Date("2030-01-01T00:00:00.000Z"),
      tokenType: "Bearer",
      correlationId: "late",
    });
    await expect.poll(() => signOuts).toBe(1);
  });

  test("el adaptador agrega bearer internamente y bloquea otros destinos", async () => {
    const provider = new FakeProvider();
    const current = service(provider);
    await current.login();
    let receivedAuthorization = "";
    const adapter = new SharePointTokenAdapter(
      "https://immaipu.sharepoint.com",
      current,
      async (_input, init) => {
        receivedAuthorization = new Headers(init?.headers).get("Authorization") ?? "";
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      },
    );
    const response = await adapter.request("https://immaipu.sharepoint.com/sites/SECMU/file", {});
    expect(receivedAuthorization).toBe("Bearer secret-access-token");
    expect(await response.json()).toEqual({ ok: true });
    expect(() => adapter.request("https://example.invalid/file")).toThrowError(IdentityError);
  });

  test("SessionView rechaza tokens, cookies y campos desconocidos", () => {
    const base = {
      email: "user@maipu.cl",
      displayName: "Usuario Prueba",
      role: "Analista",
      representation: null,
      canPublish: false,
      expiresAt: "2030-01-01T00:00:00.000Z",
    };
    expect(sessionViewSchema.safeParse(base).success).toBe(true);
    expect(sessionViewSchema.safeParse({ ...base, accessToken: "secret" }).success).toBe(false);
    expect(sessionViewSchema.safeParse({ ...base, cookie: "secret" }).success).toBe(false);
  });

  test("reevaluatePublication actualiza canPublish en caliente tras importar la credencial", async () => {
    let imported = false;
    const current = service(new FakeProvider(), undefined, {
      canPublish: async () => imported,
    });
    const initial = await current.login();
    expect(initial.canPublish).toBe(false);
    imported = true;
    const updated = await current.reevaluatePublication();
    expect(updated.canPublish).toBe(true);
    expect(current.getSession()?.canPublish).toBe(true);
  });
});
