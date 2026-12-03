import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

function sourceTree(directory: string): string {
  return fs
    .readdirSync(directory, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".ts") || file.endsWith(".tsx"))
    .map((file) => fs.readFileSync(path.join(directory, file), "utf8"))
    .join("\n");
}

describe("frontera de autenticación", () => {
  test("packages/identity y renderer/preload no crean BrowserWindow ni manipulan cookies", () => {
    const coreIdentity = sourceTree(path.resolve("packages/identity/src"));
    expect(coreIdentity).not.toMatch(
      /BrowserWindow|FedAuth|rtFa|\.cookies\b|session\.defaultSession/,
    );
    expect(coreIdentity).toMatch(/acquireTokenInteractive/);
    expect(coreIdentity).toMatch(/openExternal/);
    expect(coreIdentity).toMatch(/safeStorage/);
  });

  test("main/identity endurece el modo SSO sin TI y jamás toca defaultSession", () => {
    const mainIdentity = sourceTree(path.resolve("apps/desktop/main/src/identity"));
    expect(mainIdentity).not.toMatch(
      /session\.defaultSession|includes\(["']login\.microsoftonline\.com["']\)/,
    );
    expect(mainIdentity).toMatch(/sandbox:\s*(?:true|false)/);
    expect(mainIdentity).toMatch(/contextIsolation:\s*true/);
    expect(mainIdentity).toMatch(/nodeIntegration:\s*false/);
    expect(mainIdentity).toMatch(/will-navigate/);
    expect(mainIdentity).toMatch(/will-redirect/);
    expect(mainIdentity).toMatch(/will-frame-navigate/);
    expect(mainIdentity).toMatch(/setWindowOpenHandler/);
    expect(mainIdentity).toMatch(/webviewTag:\s*false/);
    expect(mainIdentity).toMatch(/will-attach-webview/);
    expect(mainIdentity).toMatch(/setPermissionRequestHandler/);
    expect(mainIdentity).toMatch(/safeStorage/);
  });

  test("renderer y preload no contienen campos de token, digest ni cookies", () => {
    const publicSources = [
      sourceTree(path.resolve("apps/desktop/preload/src")),
      sourceTree(path.resolve("apps/desktop/renderer/src")),
    ].join("\n");
    expect(publicSources).not.toMatch(
      /accessToken|refreshToken|idToken|FedAuth|rtFa|cookieHeader|X-RequestDigest/,
    );
  });

  test("el build de arquitectura excluye todo el runtime heredado src", () => {
    const builder = fs.readFileSync(path.resolve("config/electron-builder.cjs"), "utf8");
    expect(builder).toMatch(
      /files:\s*\[\s*"main\/\*\*\/\*",\s*"persistence\/\*\*\/\*",\s*"preload\/\*\*\/\*",\s*"renderer\/\*\*\/\*",\s*"lobby-v4\.ico",\s*"package\.json",?\s*\]/,
    );
    expect(builder).not.toMatch(/["']src\/\*\*/);
  });
});
