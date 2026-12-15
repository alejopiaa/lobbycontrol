const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

test("preload y main aplican el contrato IPC explícito", { timeout: 60000 }, async () => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "lobby-smoke-ipc-"));
  const env = { ...process.env, LOBBY_USER_DATA_DIR: userDataDir };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(require("electron"), [path.resolve(__dirname, "electron-ipc.cjs")], {
    env,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (bytes) => {
    output += bytes;
  });
  child.stderr.on("data", (bytes) => {
    output += bytes;
  });
  const timer = setTimeout(() => child.kill(), 55000);
  try {
    const exitCode = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", resolve);
    });
    const line = output.split(/\r?\n/).find((item) => item.startsWith("SMOKE_IPC="));
    assert.ok(line, output);
    const result = JSON.parse(line.slice("SMOKE_IPC=".length));
    assert.equal(exitCode, 0, output);
    assert.deepEqual(result.surface, [
      "admin",
      "alerts",
      "auth",
      "calendar",
      "dashboard",
      "desktop",
      "donativos",
      "helpdesk",
      "operation",
      "publicadas",
      "publication",
      "publisher",
      "reports",
      "solicitudes",
      "sujetosPasivos",
      "telemetry",
      "viajes",
    ]);
    assert.deepEqual(result.adminSurface, [
      "createAudit",
      "createUser",
      "deleteAudit",
      "deleteUser",
      "importData",
      "read",
      "updateAudit",
      "updateUser",
    ]);
    assert.deepEqual(result.alertsSurface, ["list", "manage"]);
    assert.deepEqual(result.authSurface, [
      "directoryStatus",
      "extend",
      "login",
      "logout",
      "representations",
      "session",
      "switchRepresentation",
    ]);
    assert.deepEqual(result.calendarSurface, ["list"]);
    assert.deepEqual(result.dashboardSurface, ["analytics", "catalog", "summary"]);
    assert.deepEqual(result.donativosSurface, ["list"]);
    assert.deepEqual(result.helpdeskSurface, [
      "createCategory",
      "createContact",
      "createDepartment",
      "createEntry",
      "deleteCategory",
      "deleteContact",
      "deleteDepartment",
      "deleteEntry",
      "mergeContacts",
      "read",
      "reorderCategories",
      "reorderDepartments",
      "updateCategory",
      "updateContact",
      "updateDepartment",
      "updateEntry",
    ]);
    assert.deepEqual(result.desktopSurface, [
      "backupDatabase",
      "generateExcel",
      "generatePdf",
      "openEmailDraft",
      "openExternalLink",
      "releaseFileGrant",
      "revealArtifact",
      "selectDirectory",
      "selectOpenFile",
      "selectSaveTarget",
    ]);
    assert.deepEqual(result.operationSurface, ["cancel"]);
    assert.deepEqual(result.sujetosPasivosSurface, ["list", "listIncorporaciones", "search"]);
    assert.deepEqual(result.publicationSurface, [
      "history",
      "publishData",
      "publishUsers",
      "status",
      "syncData",
      "syncUsers",
    ]);
    assert.deepEqual(result.publicadasSurface, ["list"]);
    assert.deepEqual(result.publisherSurface, ["credentialStatus", "importCredential"]);
    assert.deepEqual(result.reportsSurface, ["consumeSequence", "getSequence", "setSequence"]);
    assert.deepEqual(result.solicitudesSurface, ["list", "tabCounts"]);
    assert.deepEqual(result.telemetrySurface, ["log"]);
    assert.deepEqual(result.viajesSurface, ["list"]);
    assert.equal(result.valid.ok, true);
    assert.equal(result.valid.data.committed, true);
    assert.equal(result.releasedMissingGrant.ok, true);
    assert.equal(result.releasedMissingGrant.data.released, false);
    assert.equal(result.missingArtifact.ok, false);
    assert.equal(result.missingArtifact.error.code, "FILE_ARTIFACT_INVALID");
    assert.equal("stack" in result.missingArtifact.error, false);
    assert.equal(result.invalidRejected, true);
    assert.deepEqual(result.emptySession.data, null);
    assert.equal(result.adminWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.alertsWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.deepEqual(result.directoryStatus.data, { initialized: false, state: "missing" });
    assert.equal(result.extendWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.representationsWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.switchWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.calendarWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.donativosWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.dashboardWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.helpdeskWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.solicitudesWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.publicadasWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.sujetosPasivosWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.viajesWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.synchronizationStatus.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.synchronizationHistory.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.credentialStatusWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.usersSyncWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.dataSyncWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.reportSequenceWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.helpdeskMutationWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.auditMutationWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.createUserWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.updateUserWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.deleteUserWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.sujetoPasivoSearchWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.databaseBackupWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.importWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(result.openFileWithoutSession.error.code, "AUTH_SESSION_EXPIRED");
    assert.equal(JSON.stringify(result).includes("accessToken"), false);
    assert.equal(JSON.stringify(result).includes("cookie"), false);
    assert.equal(result.logout.ok, true);
    assert.equal(result.ipcRendererExposed, false);
  } finally {
    clearTimeout(timer);
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});
