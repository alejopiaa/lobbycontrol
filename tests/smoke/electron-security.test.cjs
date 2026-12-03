const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const path = require("node:path");
const { test } = require("node:test");

test("Electron bloquea navegación, ventanas y permisos", { timeout: 60000 }, async () => {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(require("electron"), [path.resolve(__dirname, "electron-security.cjs")], {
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
    const line = output.split(/\r?\n/).find((item) => item.startsWith("SMOKE_SECURITY="));
    assert.ok(line, output);
    const result = JSON.parse(line.slice("SMOKE_SECURITY=".length));
    assert.equal(exitCode, 0, output);
    assert.equal(result.permission, "denied");
    assert.equal(result.popupBlocked, true);
    assert.equal(result.currentUrl, "app://lobbycontrol/index.html");
    assert.equal(result.windowCount, 1);
    assert.equal(result.csp.includes("'unsafe-inline'"), false);
    assert.equal(result.csp.includes("'unsafe-eval'"), false);
  } finally {
    clearTimeout(timer);
  }
});
