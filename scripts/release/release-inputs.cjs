const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const V4_RELEASE_DEFAULTS = Object.freeze({
  SHAREPOINT_SITE_URL:
    process.env.LOBBY_SHAREPOINT_SITE_URL?.trim() || "https://immaipu.sharepoint.com/sites/SECMU",
  SHAREPOINT_FOLDER_PATH:
    process.env.LOBBY_SHAREPOINT_FOLDER_PATH?.trim() || "/sites/SECMU/Lobby/LobbyControlV4",
});

function fail(message) {
  throw new Error(`[release] ${message}`);
}
function sha256(bytes) {
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

function resolveInside(root, candidate, label) {
  const resolved = path.resolve(root, candidate);
  const relative = path.relative(root, resolved);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative))
    fail(`${label} debe quedar dentro de ${root}.`);
  return resolved;
}

function loadReleaseInputs({ root = path.resolve(__dirname, "../.."), env = process.env } = {}) {
  const receiptInput = env.LOBBY_RELEASE_RECEIPT;
  const expectedHash = String(env.LOBBY_RELEASE_RECEIPT_SHA256 || "").toLowerCase();
  const outputInput = env.LOBBY_RELEASE_OUTPUT_DIR;
  if (!receiptInput) fail("LOBBY_RELEASE_RECEIPT es obligatorio.");
  if (!/^[a-f0-9]{64}$/.test(expectedHash))
    fail("LOBBY_RELEASE_RECEIPT_SHA256 debe ser un SHA-256 hexadecimal.");
  if (!outputInput) fail("LOBBY_RELEASE_OUTPUT_DIR es obligatorio.");

  const receiptPath = path.resolve(root, receiptInput);
  const receiptBytes = fs.readFileSync(receiptPath);
  const actualHash = sha256(receiptBytes);
  if (actualHash !== expectedHash)
    fail(`El recibo no coincide con el hash declarado (actual ${actualHash}).`);

  let receipt;
  try {
    receipt = JSON.parse(receiptBytes.toString("utf8"));
  } catch {
    fail("El recibo de publicación no contiene JSON válido.");
  }
  const expectedSiteUrl =
    env.LOBBY_SHAREPOINT_SITE_URL?.trim() || V4_RELEASE_DEFAULTS.SHAREPOINT_SITE_URL;
  const expectedFolder =
    env.LOBBY_SHAREPOINT_FOLDER_PATH?.trim() || V4_RELEASE_DEFAULTS.SHAREPOINT_FOLDER_PATH;
  if (
    !receipt.published ||
    !receipt.confirmed_at ||
    receipt.siteUrl !== expectedSiteUrl ||
    receipt.targetFolder !== expectedFolder ||
    !["data", "users"].every((type) =>
      Number.isSafeInteger(receipt.databases?.[type]?.generation),
    )
  ) {
    fail("El recibo no confirma las publicaciones del destino definitivo.");
  }

  const outputDir = resolveInside(
    path.join(root, "dist"),
    outputInput,
    "LOBBY_RELEASE_OUTPUT_DIR",
  );
  if (fs.existsSync(outputDir) && fs.readdirSync(outputDir).length > 0)
    fail("La carpeta de salida ya contiene artefactos.");

  return {
    root,
    receipt,
    receiptPath,
    receiptHash: actualHash,
    outputDir,
    distribution: "internal-controlled",
  };
}

module.exports = { V4_RELEASE_DEFAULTS, loadReleaseInputs, sha256 };
