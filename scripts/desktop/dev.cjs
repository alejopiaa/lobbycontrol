const { spawn, spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "../..");
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const requiredBackendArtifacts = [
  "packages/contracts/dist/index.js",
  "packages/contracts/dist/index.d.ts",
  "packages/identity/dist/index.js",
  "packages/identity/dist/index.d.ts",
  "packages/publication/dist/index.js",
  "packages/publication/dist/index.d.ts",
  "packages/persistence/dist/index.js",
  "packages/persistence/dist/index.d.ts",
  "out/desktop/main/index.js",
  "out/desktop/persistence/index.js",
  "out/desktop/preload/index.js",
  "out/desktop/package.json",
];
const backendSourceRoots = [
  "packages/contracts/src",
  "packages/identity/src",
  "packages/publication/src",
  "packages/persistence/src",
  "apps/desktop/main/src",
  "apps/desktop/persistence/src",
  "apps/desktop/preload/src",
];
const backendConfigFiles = [
  "config/vite.main.config.mts",
  "config/vite.persistence.config.mts",
  "config/vite.preload.config.mts",
  "scripts/desktop/write-package-manifest.cjs",
];

function collectNewestInDirectory(directoryPath, newest) {
  if (!fs.existsSync(directoryPath)) return newest;
  let current = newest;
  const entries = fs.readdirSync(directoryPath, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name === "dist") continue;
    const fullPath = path.join(directoryPath, entry.name);
    if (entry.isDirectory()) {
      current = collectNewestInDirectory(fullPath, current);
      continue;
    }
    if (!entry.isFile()) continue;
    const stats = fs.statSync(fullPath);
    if (stats.mtimeMs > current.mtimeMs) {
      current = {
        mtimeMs: stats.mtimeMs,
        relativePath: path.relative(projectRoot, fullPath).replace(/\\/g, "/"),
      };
    }
  }
  return current;
}

function findNewestBackendSource() {
  let newest = { mtimeMs: 0, relativePath: "" };
  for (const relativeRoot of backendSourceRoots) {
    newest = collectNewestInDirectory(path.join(projectRoot, relativeRoot), newest);
  }
  for (const relativeFile of backendConfigFiles) {
    const fullPath = path.join(projectRoot, relativeFile);
    if (!fs.existsSync(fullPath)) continue;
    const stats = fs.statSync(fullPath);
    if (stats.mtimeMs > newest.mtimeMs) {
      newest = { mtimeMs: stats.mtimeMs, relativePath: relativeFile };
    }
  }
  return newest;
}

function detectBackendRebuildReason(forceRebuild) {
  if (forceRebuild) return "flag --rebuild-backend";

  let oldestArtifactMtime = Number.POSITIVE_INFINITY;
  for (const relativePath of requiredBackendArtifacts) {
    const fullPath = path.join(projectRoot, relativePath);
    if (!fs.existsSync(fullPath)) {
      return `artefacto faltante: ${relativePath}`;
    }
    const { mtimeMs } = fs.statSync(fullPath);
    if (mtimeMs < oldestArtifactMtime) {
      oldestArtifactMtime = mtimeMs;
    }
  }

  const newestSource = findNewestBackendSource();
  if (newestSource.mtimeMs > oldestArtifactMtime) {
    return `cambios recientes en ${newestSource.relativePath}`;
  }
  return null;
}

function ensureBackendBuilt(forceRebuild) {
  const reason = detectBackendRebuildReason(forceRebuild);
  if (!reason) {
    console.log("[dev] Backend al día; omitiendo compilación previa.");
    return;
  }

  console.log(`[dev] Compilando artefactos base (${reason})...`);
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
