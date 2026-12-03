const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { spawn } = require("node:child_process");
const expectedElectronVersion = require("../../package.json").devDependencies.electron;

test(
  "node:sqlite instala una generación completa dentro del utilityProcess de Electron",
  { timeout: 30_000 },
  async () => {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(
      require("electron"),
      [path.resolve(__dirname, "electron-persistence.cjs")],
      {
        env,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let output = "";
    child.stdout.on("data", (bytes) => {
      output += bytes;
    });
    child.stderr.on("data", (bytes) => {
      output += bytes;
    });
    const timer = setTimeout(() => child.kill(), 25_000);
    try {
      const exitCode = await new Promise((resolve, reject) => {
        child.once("error", reject);
        child.once("exit", resolve);
      });
      const line = output.split(/\r?\n/).find((item) => item.startsWith("SMOKE_PERSISTENCE="));
      assert.ok(line, output);
      const result = JSON.parse(line.slice("SMOKE_PERSISTENCE=".length));
      assert.equal(exitCode, 0, output);
      assert.equal(result.driver, "node:sqlite");
      assert.equal(result.generationId, "electron-generation");
      assert.equal(result.electron, expectedElectronVersion);
      assert.equal(result.node, "24.22.2");
      assert.equal(result.sqlite, "3.53.4");
    } finally {
      clearTimeout(timer);
    }
  },
);
