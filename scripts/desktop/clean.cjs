const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const targets = [
  path.join(root, "out", "desktop"),
  path.join(root, "packages", "contracts", "dist"),
  path.join(root, "packages", "identity", "dist"),
  path.join(root, "packages", "persistence", "dist"),
];

for (const target of targets) {
  const relative = path.relative(root, target);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Se rechazó limpiar una ruta fuera del proyecto: ${target}`);
  }
  fs.rmSync(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
