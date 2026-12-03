const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "../..");
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const requiredBackendArtifacts = [
  "out/desktop/main/index.js",
  "out/desktop/persistence/index.js",
  "out/desktop/preload/index.js",
  "out/desktop/package.json",
];

function ensureBackendBuilt(forceRebuild) {
  const missing = requiredBackendArtifacts.some(
    (relativePath) => !fs.existsSync(path.join(projectRoot, relativePath)),
  );
  if (!forceRebuild && !missing) return;

  console.log("[dev] Compilando artefactos base (main/persistence/preload)...");
  const result = spawnSync(npmCommand, ["run", "dev:backend"], {
    cwd: projectRoot,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function startRendererWatch() {
  return new Promise((resolve, reject) => {
    const viteCli = path.join(projectRoot, "node_modules/vite/bin/vite.js");
    const watchProcess = spawn(
      process.execPath,
      [viteCli, "build", "--config", "config/vite.renderer.config.mts", "--watch"],
      {
        cwd: projectRoot,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );

    let initialReady = false;
    const onOutput = (chunk, stream) => {
      const text = chunk.toString();
      stream.write(text);
      if (!initialReady && /built in \d+/i.test(text)) {
        initialReady = true;
        resolve(watchProcess);
      }
    };

    watchProcess.stdout.on("data", (chunk) => onOutput(chunk, process.stdout));
    watchProcess.stderr.on("data", (chunk) => onOutput(chunk, process.stderr));
    watchProcess.once("error", reject);
    watchProcess.once("exit", (code) => {
      if (!initialReady) {
        reject(new Error(`vite build --watch terminó prematuramente (${code ?? 1}).`));
      }
    });
  });
}

async function main() {
  const forceRebuild = process.argv.includes("--rebuild-backend");
  ensureBackendBuilt(forceRebuild);

  const watchProcess = await startRendererWatch();
  console.log("[dev] Watch del renderer activo. Guarda tus cambios y presiona Ctrl+R en la app.");

  const shutdownChildren = () => {
    if (!watchProcess.killed) watchProcess.kill();
  };

  process.once("SIGINT", () => {
    shutdownChildren();
    process.exit(0);
  });
  process.once("SIGTERM", () => {
    shutdownChildren();
    process.exit(0);
  });

  const electronEnv = { ...process.env };
  delete electronEnv.ELECTRON_RUN_AS_NODE;

  const electronProcess = spawn(require("electron"), ["out/desktop"], {
    cwd: projectRoot,
    env: electronEnv,
    stdio: "inherit",
  });

  electronProcess.once("exit", (code) => {
    shutdownChildren();
    process.exit(code ?? 0);
  });
}

main().catch((error) => {
  console.error("[dev] No se pudo iniciar el entorno de desarrollo:", error);
  process.exit(1);
});
