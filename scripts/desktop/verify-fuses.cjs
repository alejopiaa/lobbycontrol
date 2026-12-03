const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

async function main() {
  const temporaryRoot = fs.mkdtempSync(
    path.join(fs.realpathSync(os.tmpdir()), "LobbyControl-fuses-"),
  );
  const resolvedRoot = path.resolve(temporaryRoot);
  const temporaryBase = `${fs.realpathSync(os.tmpdir())}${path.sep}`;
  if (!resolvedRoot.startsWith(temporaryBase)) {
    throw new Error(`Se rechazó una ruta fuera del temporal: ${resolvedRoot}`);
  }
  const executablePath = path.join(temporaryRoot, "LobbyControl.exe");
  try {
    fs.copyFileSync(require("electron"), executablePath);
    const { hardenElectronExecutable } = await import("./fuses.mjs");
    const state = await hardenElectronExecutable(executablePath);
    console.log(
      `DESKTOP_FUSES_OK runAsNode=${state[0]} cookieEncryption=${state[1]} nodeOptions=${state[2]} inspect=${state[3]} asarIntegrity=${state[4]} onlyAsar=${state[5]} filePrivileges=${state[7]}`,
    );
  } finally {
    fs.rmSync(resolvedRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "Falló la verificación de fuses.");
  process.exitCode = 1;
});
