const fs = require("node:fs");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "../..");
const rootPackage = require(path.join(projectRoot, "package.json"));
const outputDirectory = path.join(projectRoot, "out/desktop");
const outputManifest = path.join(outputDirectory, "package.json");
const manifest = {
  name: "lobbycontrol-v4",
  version: rootPackage.version,
  private: true,
  main: "main/index.js",
};

fs.mkdirSync(outputDirectory, { recursive: true });
fs.writeFileSync(outputManifest, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
const sourceIcon = path.join(projectRoot, "apps/desktop/assets/lobby-v4.ico");
if (fs.existsSync(sourceIcon)) {
  fs.copyFileSync(sourceIcon, path.join(outputDirectory, "lobby-v4.ico"));
}
console.log(`DESKTOP_MANIFEST_OK path=${path.relative(projectRoot, outputManifest)}`);
