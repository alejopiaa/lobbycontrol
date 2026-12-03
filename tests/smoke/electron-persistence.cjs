const { app, utilityProcess } = require("electron");
const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "lobby-smoke-persistence-"));
let child;

function request(operation) {
  const id = crypto.randomUUID();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timeout del utilityProcess.")), 15_000);
    const accept = (message) => {
      if (message?.id !== id) return;
      clearTimeout(timer);
      child.off("message", accept);
      if (message.ok) resolve(message.value);
      else reject(new Error(`${message.error?.code}: ${message.error?.message}`));
    };
    child.on("message", accept);
    child.postMessage({ id, ...operation });
  });
}

function createSources() {
  const sources = {};
  for (const name of ["data", "users", "app", "local"]) {
    const file = path.join(root, `source-${name}.db`);
    const database = new DatabaseSync(file);
    database.exec("CREATE TABLE evidence(id INTEGER PRIMARY KEY, value TEXT NOT NULL)");
    database.prepare("INSERT INTO evidence(value) VALUES(?)").run(`electron-${name}`);
    database.close();
    sources[name] = file;
  }
  return sources;
}

app.whenReady().then(async () => {
  let exitCode = 0;
  try {
    child = utilityProcess.fork(path.resolve("out/desktop/persistence/index.js"), [], {
      serviceName: "LobbyControl Persistence Test",
      execArgv: ["--max-old-space-size=256"],
    });
    const ping = await request({ operation: "ping" });
    const installed = await request({
      operation: "install",
      rootDirectory: path.join(root, "profile"),
      generationId: "electron-generation",
      sources: createSources(),
    });
    process.stdout.write(
      `SMOKE_PERSISTENCE=${JSON.stringify({
        driver: ping.driver,
        generationId: installed.generationId,
        electron: process.versions.electron,
        node: process.versions.node,
        sqlite: process.versions.sqlite,
      })}\n`,
    );
  } catch (error) {
    console.error(error);
    exitCode = 1;
  } finally {
    child?.kill();
    fs.rmSync(root, { recursive: true, force: true });
    app.exit(exitCode);
  }
});
