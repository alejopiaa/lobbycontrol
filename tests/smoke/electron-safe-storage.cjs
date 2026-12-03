const { app, safeStorage } = require("electron");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { EncryptedMsalCachePlugin } = require("@lobbycontrol/identity");

const directory = fs.mkdtempSync(path.join(os.tmpdir(), "lobby-smoke-safe-storage-"));
const file = path.join(directory, "msal-cache.bin");

app.whenReady().then(async () => {
  let exitCode = 0;
  try {
    const plugin = new EncryptedMsalCachePlugin(file, safeStorage);
    await plugin.assertAvailable();
    let restored = "";
    const context = {
      cacheHasChanged: true,
      tokenCache: {
        serialize: () => "smoke-sensitive-cache",
        deserialize: (value) => {
          restored = value;
        },
      },
    };
    await plugin.afterCacheAccess(context);
    const ciphertext = fs.readFileSync(file);
    await plugin.beforeCacheAccess(context);
    const result = {
      available: await safeStorage.isAsyncEncryptionAvailable(),
      backend:
        typeof safeStorage.getSelectedStorageBackend === "function"
          ? safeStorage.getSelectedStorageBackend()
          : "not-applicable",
      encrypted: !ciphertext.toString("utf8").includes("smoke-sensitive-cache"),
      restored: restored === "smoke-sensitive-cache",
    };
    plugin.clear();
    console.log(`SMOKE_SAFE_STORAGE=${JSON.stringify(result)}`);
  } catch (error) {
    console.error(error);
    exitCode = 1;
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
    app.exit(exitCode);
  }
});
