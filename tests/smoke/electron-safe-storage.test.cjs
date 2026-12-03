const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const path = require("node:path");
const { test } = require("node:test");

test("safeStorage real cifra y restaura la caché MSAL", { timeout: 30000 }, async () => {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(require("electron"), [path.resolve(__dirname, "electron-safe-storage.cjs")], {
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
  const timer = setTimeout(() => child.kill(), 25000);
  try {
    const exitCode = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", resolve);
    });
    const line = output.split(/\r?\n/).find((item) => item.startsWith("SMOKE_SAFE_STORAGE="));
    assert.ok(line, output);
    const result = JSON.parse(line.slice("SMOKE_SAFE_STORAGE=".length));
    assert.equal(exitCode, 0, output);
    assert.equal(result.available, true);
    assert.notEqual(result.backend, "basic_text");
    assert.equal(result.encrypted, true);
    assert.equal(result.restored, true);
  } finally {
    clearTimeout(timer);
  }
});
