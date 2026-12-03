const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const expectedElectronVersion = require("../../package.json").devDependencies.electron;

test(
  "el main TypeScript carga el renderer React con preload aislado",
  { timeout: 60000 },
  async () => {
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "lobby-smoke-shell-"));
    const env = { ...process.env, LOBBY_USER_DATA_DIR: userDataDir };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(require("electron"), [path.resolve(__dirname, "electron-shell.cjs")], {
      env,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (bytes) => {
      output += bytes;
    });
    child.stderr.on("data", (bytes) => {
      output += bytes;
    });
    const timer = setTimeout(() => child.kill(), 55000);
    try {
      const exitCode = await new Promise((resolve, reject) => {
        child.once("error", reject);
        child.once("exit", resolve);
      });
      const line = output.split(/\r?\n/).find((item) => item.startsWith("SMOKE_SHELL="));
      assert.ok(line, output);
      const result = JSON.parse(line.slice("SMOKE_SHELL=".length));
      assert.equal(exitCode, 0, output);
      assert.equal(result.heading, "Iniciar sesión");
      assert.equal(result.navigation, undefined);
      assert.equal(result.signInAvailable, true);
      assert.equal(result.platform, "win32");
      assert.equal(result.electron, expectedElectronVersion);
      assert.equal(result.nodeExposed, false);
    } finally {
      clearTimeout(timer);
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  },
);
