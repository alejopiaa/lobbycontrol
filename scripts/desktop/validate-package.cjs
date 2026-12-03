const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const asar = require("@electron/asar");

function validatePackage(archive) {
  const files = asar.listPackage(archive);
  const archiveSize = fs.statSync(archive).size;
  const javascriptBundles = files.filter((file) => /\\renderer\\assets\\[^\\]+\.js$/.test(file));
  const cssBundles = files.filter((file) => /\\renderer\\assets\\[^\\]+\.css$/.test(file));
  const allowedRoots = ["\\main", "\\persistence", "\\preload", "\\renderer", "\\package.json"];

  for (const required of [
    "\\main\\index.js",
    "\\persistence\\index.js",
    "\\preload\\index.js",
    "\\renderer\\index.html",
    "\\package.json",
  ]) {
    assert.ok(files.includes(required), `Falta ${required} en app.asar`);
  }

  assert.ok(
    files.every((file) =>
      allowedRoots.some((root) => file === root || file.startsWith(`${root}\\`)),
    ),
    "app.asar contiene una raíz ajena al shell mínimo.",
  );
  assert.equal(
    files.some((file) => file.startsWith("\\node_modules")),
    false,
  );
  assert.equal(javascriptBundles.length, 1, "El ASAR debe contener un solo bundle JavaScript.");
  assert.equal(cssBundles.length, 1, "El ASAR debe contener un solo bundle CSS.");
  assert.ok(archiveSize < 5 * 1024 * 1024, `app.asar no es mínimo: ${archiveSize} bytes.`);

  const manifest = JSON.parse(asar.extractFile(archive, "package.json").toString("utf8"));
  assert.equal(manifest.main, "main/index.js");
  assert.equal(manifest.dependencies, undefined);
  assert.equal(manifest.devDependencies, undefined);

  const result = {
    files: files.length,
    bytes: archiveSize,
    javascriptBundles: javascriptBundles.length,
    cssBundles: cssBundles.length,
  };
  console.log(
    `DESKTOP_PACKAGE_OK files=${result.files} bytes=${result.bytes} js=${result.javascriptBundles} css=${result.cssBundles} nodeModules=0`,
  );
  return result;
}

if (require.main === module) {
  const archiveArgument = process.argv[2];
  assert.ok(archiveArgument, "Uso: node scripts/desktop/validate-package.cjs <app.asar>");
  validatePackage(path.resolve(archiveArgument));
}

module.exports = { validatePackage };
