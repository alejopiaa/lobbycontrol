const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { loadReleaseInputs } = require("./release-inputs.cjs");

const root = path.resolve(__dirname, "../..");
const pkg = require("../../package.json");
const stamp = new Date()
  .toISOString()
  .replace(/[-:.TZ]/g, "")
  .slice(0, 14);
const outputRelative =
  process.env.LOBBY_RELEASE_OUTPUT_DIR ||
  `${pkg.version}-${stamp}-${crypto.randomBytes(4).toString("hex")}`;
const inputs = loadReleaseInputs({
  root,
  env: { ...process.env, LOBBY_RELEASE_OUTPUT_DIR: outputRelative },
});
const outputDir = inputs.outputDir;
fs.mkdirSync(outputDir, { recursive: false });

const env = {
  ...process.env,
  NODE_TLS_REJECT_UNAUTHORIZED: "1",
  LOBBY_RELEASE_OUTPUT_DIR: outputRelative,
  LOBBY_BUILD_OUTPUT: outputDir,
};

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    env,
    encoding: "utf8",
    stdio: options.capture ? "pipe" : "inherit",
    shell: process.platform === "win32" && command.endsWith(".cmd"),
  });
  if (result.error) throw new Error(`${command} no pudo iniciarse: ${result.error.message}`);
  if (result.status !== 0)
    throw new Error(
      `${command} ${args.join(" ")} falló (${result.status}).\n${result.stdout || ""}\n${result.stderr || ""}`,
    );
  return result.stdout || "";
}

const dirty = run("git", ["status", "--porcelain", "--untracked-files=all"], {
  capture: true,
}).trim();
if (dirty) throw new Error(`El release exige un checkout limpio. Cambios detectados:\n${dirty}`);
const sourceCommit = run("git", ["rev-parse", "HEAD"], { capture: true }).trim();
const npmCli = process.env.npm_execpath;
if (!npmCli || !fs.existsSync(npmCli))
  throw new Error("npm_execpath no identifica un CLI de npm disponible.");

run(process.execPath, [npmCli, "run", "desktop:build"]);
run(process.execPath, [
  path.join(root, "node_modules/electron-builder/out/cli/cli.js"),
  "--config",
  "config/electron-builder.cjs",
  "--win",
  "nsis",
  "--x64",
  "--publish",
  "never",
]);

const installer = fs
  .readdirSync(outputDir)
  .map((name) => path.join(outputDir, name))
  .find((file) => /LobbyControl-v4-Setup-.*\.exe$/i.test(path.basename(file)));
const executable = path.join(outputDir, "win-unpacked", "LobbyControl v4.exe");
if (!installer || !fs.existsSync(executable))
  throw new Error("El build no produjo instalador y ejecutable v4 verificables.");

fs.copyFileSync(inputs.receiptPath, path.join(outputDir, "publication-receipt.json"));
const sbom = run(process.execPath, [npmCli, "sbom", "--omit=dev", "--sbom-format=cyclonedx"], {
  capture: true,
});
fs.writeFileSync(path.join(outputDir, "sbom.cdx.json"), sbom, { flag: "wx" });

function artifact(file, relativePath) {
  const bytes = fs.readFileSync(file);
  return {
    file,
    relativePath,
    sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
    bytes: bytes.length,
  };
}

const releaseArtifacts = [
  artifact(installer, path.basename(installer)),
  artifact(executable, "win-unpacked/LobbyControl v4.exe"),
  artifact(path.join(outputDir, "publication-receipt.json"), "publication-receipt.json"),
  artifact(path.join(outputDir, "sbom.cdx.json"), "sbom.cdx.json"),
];
const manifestPath = path.join(outputDir, "release-manifest.json");
fs.writeFileSync(
  manifestPath,
  `${JSON.stringify(
    {
      schemaVersion: 1,
      product: pkg.name,
      version: pkg.version,
      sourceCommit,
      distribution: "internal-controlled",
      integrityPolicy: "sha256-controlled-channel",
      rendererSandboxException: "disabled-for-kes-12-12-with-compensating-controls",
      receiptSha256: inputs.receiptHash,
      receiptConfirmedAt: inputs.receipt.confirmed_at,
      artifacts: releaseArtifacts.map(({ relativePath, sha256, bytes }) => ({
        relativePath,
        sha256,
        bytes,
      })),
    },
    null,
    2,
  )}\n`,
  { flag: "wx" },
);

const published = [...releaseArtifacts, artifact(manifestPath, "release-manifest.json")];
const sums =
  published.map(({ sha256, relativePath }) => `${sha256} *${relativePath}`).join("\n") + "\n";
fs.writeFileSync(path.join(outputDir, "SHA256SUMS.txt"), sums, { flag: "wx" });

for (const line of sums.trim().split(/\r?\n/)) {
  const match = line.match(/^([a-f0-9]{64}) \*(.+)$/);
  const file = path.resolve(outputDir, match[2]);
  const relative = path.relative(outputDir, file);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative))
    throw new Error(`Ruta de checksum inválida: ${match[2]}.`);
  const actual = crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
  if (actual !== match[1]) throw new Error(`Checksum inválido para ${match[2]}.`);
}

run("powershell.exe", [
  "-NoProfile",
  "-ExecutionPolicy",
  "Bypass",
  "-File",
  path.join(root, "scripts/release/verify-windows-release.ps1"),
  "-Installer",
  installer,
  "-Executable",
  executable,
  "-Checksums",
  path.join(outputDir, "SHA256SUMS.txt"),
]);
console.log(`[release-interno] Artefactos v4 verificados en ${outputDir}`);
