import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const projectRoot = path.resolve(import.meta.dirname, "../..");
const preloadSource = fs.readFileSync(
  path.join(projectRoot, "apps/desktop/preload/src/index.ts"),
  "utf8",
);

describe("superficie preload", () => {
  it("no expone ipcRenderer ni canales heredados", () => {
    expect(preloadSource).not.toMatch(/exposeInMainWorld\([^,]+,\s*ipcRenderer/);
    expect(preloadSource).not.toMatch(/["']api-route["']|["']cancel-operation["']/);
  });

  it("expone solo APIs nombradas", () => {
    const globals = [...preloadSource.matchAll(/exposeInMainWorld\("([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(globals).toEqual(["desktopShell", "lobbyControl"]);
    expect(preloadSource).toContain('"desktop.directory.select"');
    expect(preloadSource).toContain('"desktop.fileGrant.release"');
    expect(preloadSource).toContain('"desktop.saveTarget.select"');
    expect(preloadSource).toContain('"operation.cancel"');
    expect(preloadSource).toContain('"telemetry.log"');
  });
});
