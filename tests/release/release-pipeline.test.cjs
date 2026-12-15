const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  V4_RELEASE_DEFAULTS,
  loadReleaseInputs,
  sha256,
} = require("../../scripts/release/release-inputs.cjs");

test("release interno exige recibo por hash y salida vacía, sin certificado ni administrador", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lobbycontrol-release-inputs-"));
  try {
    fs.mkdirSync(path.join(root, "dist"));
    const receipt = {
      published: true,
      confirmed_at: "2026-11-05T00:00:00.000Z",
      siteUrl: V4_RELEASE_DEFAULTS.SHAREPOINT_SITE_URL,
      targetFolder: V4_RELEASE_DEFAULTS.SHAREPOINT_FOLDER_PATH,
      databases: { data: { generation: 2 }, users: { generation: 3 } },
    };
    const receiptPath = path.join(root, "receipt.json");
    const bytes = Buffer.from(JSON.stringify(receipt));
    fs.writeFileSync(receiptPath, bytes);
    const env = {
      LOBBY_RELEASE_RECEIPT: receiptPath,
      LOBBY_RELEASE_RECEIPT_SHA256: sha256(bytes),
      LOBBY_RELEASE_OUTPUT_DIR: "run-1",
    };
    const loaded = loadReleaseInputs({ root, env });
    assert.equal(loaded.receipt.databases.users.generation, 3);
    assert.equal(loaded.outputDir, path.join(root, "dist", "run-1"));
    assert.equal(loaded.distribution, "internal-controlled");
    assert.throws(
      () =>
        loadReleaseInputs({ root, env: { ...env, LOBBY_RELEASE_RECEIPT_SHA256: "0".repeat(64) } }),
      /no coincide/,
    );
    fs.mkdirSync(path.join(root, "dist", "run-1"));
    fs.writeFileSync(path.join(root, "dist", "run-1", "stale.exe"), "stale");
    assert.throws(() => loadReleaseInputs({ root, env }), /ya contiene artefactos/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
