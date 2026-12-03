const { app } = require("electron");
const path = require("node:path");

const desktopMain = require(path.resolve(__dirname, "../../out/desktop/main/index.js"));

async function waitForMainWindow(timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const window = desktopMain.getMainWindow();
    if (window && !window.isDestroyed()) return window;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`El main nuevo no creó su ventana en ${timeoutMs} ms.`);
}

async function inspectIpc() {
  const window = await waitForMainWindow();
  if (window.webContents.isLoading()) {
    await new Promise((resolve, reject) => {
      window.webContents.once("did-finish-load", resolve);
      window.webContents.once("did-fail-load", (_event, code, description) => {
        reject(new Error(`Carga fallida ${code}: ${description}`));
      });
    });
  }

  const result = await window.webContents.executeJavaScript(`(async () => {
    const valid = await window.lobbyControl.telemetry.log({
      code: 'SMOKE_IPC',
      message: 'Contrato IPC activo.',
      severity: 'info'
    });
    const releasedMissingGrant = await window.lobbyControl.desktop.releaseFileGrant(
      'fg_0123456789abcdefghijklmn'
    );
    const missingArtifact = await window.lobbyControl.desktop.revealArtifact(
      'ar_0123456789abcdefghijklmn'
    );
    const emptySession = await window.lobbyControl.auth.session();
    const adminWithoutSession = await window.lobbyControl.admin.read({
      userSearch: '',
      role: '',
      auditPage: 1,
      auditLimit: 10,
      inspectorDatabase: 'data',
      inspectorTable: 'solicitudes_sh',
      inspectorSearch: '',
      inspectorPage: 1,
      inspectorLimit: 10,
      logSeverity: 'all',
      logSearch: '',
      logPage: 1,
      logLimit: 10
    });
    const directoryStatus = await window.lobbyControl.auth.directoryStatus();
    const representationsWithoutSession = await window.lobbyControl.auth.representations();
    const extendWithoutSession = await window.lobbyControl.auth.extend();
    const switchWithoutSession = await window.lobbyControl.auth.switchRepresentation({
      targetRut: null,
      targetName: null
    });
    const dashboardWithoutSession = await window.lobbyControl.dashboard.summary();
    const helpdeskWithoutSession = await window.lobbyControl.helpdesk.read({
      page: 1,
      limit: 10,
      ticketSearch: '',
      channel: '',
      category: '',
      status: '',
      dateFrom: '',
      dateTo: '',
      contactSearch: ''
    });
    const donativosWithoutSession = await window.lobbyControl.donativos.list({
      page: 1,
      limit: 10,
      sujetoPasivo: '',
      position: '',
      source: '',
      type: '',
      occasion: '',
      validity: 'all',
      dateFrom: '',
      dateTo: ''
    });
    const calendarWithoutSession = await window.lobbyControl.calendar.list({
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      search: '',
      validity: 'all'
    });
    const solicitudesWithoutSession = await window.lobbyControl.solicitudes.list({
      page: 1,
      limit: 10,
      folio: '',
      sujetoPasivo: '',
      sujetoActivo: '',
      materia: '',
      status: '',
      validity: 'all',
      dateFrom: '',
      dateTo: ''
    });
    const publicadasWithoutSession = await window.lobbyControl.publicadas.list({
      page: 1,
      limit: 10,
      folio: '',
      sujetoPasivo: '',
      sujetoActivo: '',
      materia: '',
      status: '',
      validity: 'all',
      dateFrom: '',
      dateTo: ''
    });
    const sujetosPasivosWithoutSession = await window.lobbyControl.sujetosPasivos.list({
      page: 1,
      limit: 10,
      search: '',
      validity: 'all',
      dateType: 'incorporation',
      dateFrom: '',
      dateTo: ''
    });
    const viajesWithoutSession = await window.lobbyControl.viajes.list({
      page: 1,
      limit: 10,
      sujetoPasivo: '',
      position: '',
      funder: '',
      destination: '',
      validity: 'all',
      dateFrom: '',
      dateTo: ''
    });
    const synchronizationStatus = await window.lobbyControl.publication.status();
    const synchronizationHistory = await window.lobbyControl.publication.history({ limit: 10, offset: 0 });
    const usersSyncWithoutSession = await window.lobbyControl.publication.syncUsers(
      '77777777-7777-4777-8777-777777777777'
    );
    const dataSyncWithoutSession = await window.lobbyControl.publication.syncData(
      '66666666-6666-4666-8666-666666666666'
    );
    const credentialStatusWithoutSession = await window.lobbyControl.publisher.credentialStatus();
    const alertsWithoutSession = await window.lobbyControl.alerts.list();
    const reportSequenceWithoutSession = await window.lobbyControl.reports.getSequence();
    const helpdeskMutationWithoutSession = await window.lobbyControl.helpdesk.createEntry({
      occurredAt: '2026-11-11 10:00',
      channel: 'teams',
      requesterName: 'Prueba IPC',
      department: null,
      email: null,
      phone: null,
      category: 'Audiencias',
      lobbyFolio: null,
      reason: 'Consulta de prueba',
      solution: null,
      status: 'pendiente',
      represented: null,
      contactId: null
    });
    const auditMutationWithoutSession = await window.lobbyControl.admin.createAudit({
      occurredAt: '2026-11-11 10:00',
      entered: 1,
      accepted: 1,
      rejected: 0,
      suspended: 0,
      cancelled: 0,
      delegated: 0,
      published: 1,
      status: 'Cerrado'
    });
    const createUserWithoutSession = await window.lobbyControl.admin.createUser({
      email: 'prueba@maipu.cl',
      firstNames: 'Prueba',
      lastNames: null,
      role: 'Analista',
      rut: null,
      assistedRuts: null
    });
    const updateUserWithoutSession = await window.lobbyControl.admin.updateUser({
      id: '1',
      email: 'prueba@maipu.cl',
      firstNames: 'Prueba',
      lastNames: null,
      role: 'Analista',
      rut: null,
      assistedRuts: null
    });
    const deleteUserWithoutSession = await window.lobbyControl.admin.deleteUser({ id: '1' });
    const sujetoPasivoSearchWithoutSession = await window.lobbyControl.sujetosPasivos.search({
      q: 'persona',
      limit: 10
    });
    const databaseBackupWithoutSession = await window.lobbyControl.desktop.backupDatabase({
      grantId: 'fg_0123456789abcdefghijklmn',
      database: 'data'
    });
    const importWithoutSession = await window.lobbyControl.admin.importData({
      grantId: 'fg_0123456789abcdefghijklmn'
    });
    const openFileWithoutSession = await window.lobbyControl.desktop.selectOpenFile({
      purpose: 'excel-import'
    });
    const logout = await window.lobbyControl.auth.logout();
    let invalidRejected = false;
    try {
      await window.lobbyControl.telemetry.log({
        code: 'SMOKE_IPC',
        message: 'No debe cruzar IPC.',
        severity: 'fatal'
      });
    } catch {
      invalidRejected = true;
    }
    return {
      surface: Object.keys(window.lobbyControl).sort(),
      adminSurface: Object.keys(window.lobbyControl.admin).sort(),
      alertsSurface: Object.keys(window.lobbyControl.alerts).sort(),
      authSurface: Object.keys(window.lobbyControl.auth).sort(),
      calendarSurface: Object.keys(window.lobbyControl.calendar).sort(),
      dashboardSurface: Object.keys(window.lobbyControl.dashboard).sort(),
      donativosSurface: Object.keys(window.lobbyControl.donativos).sort(),
      helpdeskSurface: Object.keys(window.lobbyControl.helpdesk).sort(),
      desktopSurface: Object.keys(window.lobbyControl.desktop).sort(),
      operationSurface: Object.keys(window.lobbyControl.operation).sort(),
      sujetosPasivosSurface: Object.keys(window.lobbyControl.sujetosPasivos).sort(),
      publicationSurface: Object.keys(window.lobbyControl.publication).sort(),
      publicadasSurface: Object.keys(window.lobbyControl.publicadas).sort(),
      publisherSurface: Object.keys(window.lobbyControl.publisher).sort(),
      reportsSurface: Object.keys(window.lobbyControl.reports).sort(),
      solicitudesSurface: Object.keys(window.lobbyControl.solicitudes).sort(),
      telemetrySurface: Object.keys(window.lobbyControl.telemetry).sort(),
      viajesSurface: Object.keys(window.lobbyControl.viajes).sort(),
      valid,
      releasedMissingGrant,
      missingArtifact,
      emptySession,
      adminWithoutSession,
      alertsWithoutSession,
      directoryStatus,
      representationsWithoutSession,
      extendWithoutSession,
      switchWithoutSession,
      calendarWithoutSession,
      donativosWithoutSession,
      dashboardWithoutSession,
      helpdeskWithoutSession,
      solicitudesWithoutSession,
      publicadasWithoutSession,
      sujetosPasivosWithoutSession,
      viajesWithoutSession,
      synchronizationStatus,
      synchronizationHistory,
      usersSyncWithoutSession,
      dataSyncWithoutSession,
      credentialStatusWithoutSession,
      reportSequenceWithoutSession,
      helpdeskMutationWithoutSession,
      auditMutationWithoutSession,
      createUserWithoutSession,
      updateUserWithoutSession,
      deleteUserWithoutSession,
      sujetoPasivoSearchWithoutSession,
      databaseBackupWithoutSession,
      importWithoutSession,
      openFileWithoutSession,
      logout,
      invalidRejected,
      ipcRendererExposed: typeof window.ipcRenderer !== 'undefined'
    };
  })()`);
  console.log(`SMOKE_IPC=${JSON.stringify(result)}`);
  app.quit();
}

app
  .whenReady()
  .then(inspectIpc)
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
