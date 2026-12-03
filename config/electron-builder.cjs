const path = require("node:path");

const projectRoot = path.resolve(__dirname, "..");

const outputDirectory = process.env.LOBBY_BUILD_OUTPUT
  ? path.resolve(process.env.LOBBY_BUILD_OUTPUT)
  : path.join(projectRoot, "dist/release");

async function applyElectronFuses(context) {
  const { hardenElectronExecutable } = await import("../scripts/desktop/fuses.mjs");
  const executablePath = path.join(
    context.appOutDir,
    `${context.packager.appInfo.productFilename}.exe`,
  );
  await hardenElectronExecutable(executablePath);
}

module.exports = {
  appId: "cl.maipu.lobbycontrol",
  productName: "LobbyControl v4",
  forceCodeSigning: false,
  electronVersion: "45.2.3",
  electronDist: path.join(projectRoot, "node_modules/electron/dist"),
  npmRebuild: false,
  afterPack: applyElectronFuses,
  directories: {
    app: path.join(projectRoot, "out/desktop"),
    output: outputDirectory,
  },
  artifactName: "LobbyControl-v4-Setup-${version}-${arch}.${ext}",
  files: [
    "main/**/*",
    "persistence/**/*",
    "preload/**/*",
    "renderer/**/*",
    "lobby-v4.ico",
    "package.json",
  ],
  extraMetadata: {
    main: "main/index.js",
    lobbyControlBuild: {
      channel: "v4-production",
    },
  },
  asar: true,
  win: {
    target: [{ target: "nsis", arch: ["x64"] }],
    icon: path.join(projectRoot, "apps/desktop/assets/lobby-v4.ico"),
    requestedExecutionLevel: "asInvoker",
    signExecutable: false,
    verifyUpdateCodeSignature: false,
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowElevation: false,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    runAfterFinish: true,
    deleteAppDataOnUninstall: false,
  },
};
