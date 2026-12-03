const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "../..");
const requiredDirectories = [
  "apps/desktop/main",
  "apps/desktop/preload",
  "apps/desktop/renderer",
  "packages/contracts",
  "packages/application",
  "packages/persistence",
  "packages/ui",
];

function read(relativePath) {
  return fs.readFileSync(path.join(projectRoot, relativePath), "utf8");
}

function readJson(relativePath) {
  return JSON.parse(read(relativePath));
}

function sourceFiles(relativeDirectory) {
  const directory = path.join(projectRoot, relativeDirectory);
  return fs
    .readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((file) => /\.(?:css|html|ts|tsx)$/.test(file));
}

for (const directory of requiredDirectories) {
  assert.ok(fs.statSync(path.join(projectRoot, directory)).isDirectory(), `Falta ${directory}`);
}

const packageJson = readJson("package.json");
assert.equal(packageJson.devDependencies.typescript, "7.0.2");
assert.equal(packageJson.devDependencies.tailwindcss, "4.3.5");
assert.equal(packageJson.devDependencies["@tailwindcss/vite"], "4.3.5");

const compilerOptions = readJson("tsconfig.base.json").compilerOptions;
for (const option of [
  "strict",
  "noUncheckedIndexedAccess",
  "exactOptionalPropertyTypes",
  "noUnusedLocals",
  "noUnusedParameters",
]) {
  assert.equal(compilerOptions[option], true, `TypeScript debe activar ${option}`);
}

const preloadSource = read("apps/desktop/preload/src/index.ts");
assert.doesNotMatch(preloadSource, /exposeInMainWorld\([^,]+,\s*ipcRenderer/);
assert.doesNotMatch(preloadSource, /["']api-route["']|["']cancel-operation["']/);
assert.match(preloadSource, /exposeInMainWorld\("lobbyControl", lobbyControl\)/);

const mainSource = read("apps/desktop/main/src/index.ts");
assert.match(mainSource, /sandbox:\s*(?:true|false)/);
assert.match(mainSource, /contextIsolation:\s*true/);
assert.match(mainSource, /nodeIntegration:\s*false/);

const newSources = [...sourceFiles("apps/desktop"), ...sourceFiles("packages")];
for (const file of newSources) {
  const relativePath = path.relative(projectRoot, file);
  const content = fs.readFileSync(file, "utf8");
  assert.doesNotMatch(content, /\bany\b/, `${relativePath} contiene any`);
  assert.doesNotMatch(
    content,
    /\binnerHTML\b|insertAdjacentHTML|document\.createElement|document\.querySelector/,
    `${relativePath} contiene manipulación manual de DOM`,
  );
  assert.doesNotMatch(
    content,
    /window\.[A-Za-z_$][\w$]*\s*=/,
    `${relativePath} contiene una asignación global`,
  );
  assert.doesNotMatch(
    content,
    /(?:from\s*|import\s*)["'](?:[^"']*\/)?(?:public|src\/ipc|src\/config)(?:\/|["'])/,
    `${relativePath} importa implementación heredada`,
  );
  if (file.endsWith(".css")) {
    assert.doesNotMatch(content, /!important/, `${relativePath} contiene CSS de compatibilidad`);
  }
  const normalizedRel = relativePath.replace(/\\/g, "/");
  if (
    normalizedRel.startsWith("apps/desktop/renderer/src/") &&
    normalizedRel.endsWith(".tsx") &&
    !normalizedRel.endsWith(".test.tsx")
  ) {
    assert.doesNotMatch(
      content,
      /#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\b/,
      `${relativePath} contiene color hexadecimal hardcodeado`,
    );
    assert.doesNotMatch(
      content,
      /\[[^\]]*\d+px[^\]]*\]/,
      `${relativePath} contiene medida arbitraria en px`,
    );
    assert.doesNotMatch(content, /\bstyle=\{\{/, `${relativePath} contiene style={{...}} inline`);
    assert.doesNotMatch(content, /!important/, `${relativePath} contiene !important`);
    if (normalizedRel.endsWith("Page.tsx")) {
      assert.match(
        content,
        /<UniversalPageLayout\b/,
        `${relativePath} debe usar UniversalPageLayout`,
      );
    }
  }
}

const builderConfig = require(path.join(projectRoot, "config/electron-builder.cjs"));
assert.equal(builderConfig.directories.app, path.join(projectRoot, "out/desktop"));
assert.equal(builderConfig.directories.output, path.join(projectRoot, "dist/release"));
assert.equal(builderConfig.nsis.perMachine, false);
assert.equal(builderConfig.nsis.allowElevation, false);
assert.equal(builderConfig.forceCodeSigning, false);

console.log(
  `DESKTOP_FOUNDATION_OK directories=${requiredDirectories.length} sources=${newSources.length} typescript=${packageJson.devDependencies.typescript}`,
);
