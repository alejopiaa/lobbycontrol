import { describe, expect, it } from "vitest";
import { isTrustedApplicationUrl } from "../../apps/desktop/main/src/security-policy.js";

describe("política de navegación", () => {
  it("acepta únicamente el origen local canónico", () => {
    expect(isTrustedApplicationUrl("app://lobbycontrol/index.html")).toBe(true);
    expect(isTrustedApplicationUrl("app://lobbycontrol/assets/index.js")).toBe(true);
  });

  it("rechaza protocolos, hosts, credenciales y URL inválidas", () => {
    for (const target of [
      "https://lobbycontrol/index.html",
      "app://otro/index.html",
      "app://usuario@lobbycontrol/index.html",
      "app://lobbycontrol:4312/index.html",
      "app://usuario:clave@lobbycontrol/index.html",
      "file:///C:/privado.txt",
      "javascript:alert(1)",
      "no-es-url",
    ]) {
      expect(isTrustedApplicationUrl(target)).toBe(false);
    }
  });
});
