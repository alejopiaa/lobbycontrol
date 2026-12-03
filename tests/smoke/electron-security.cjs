const { app, BrowserWindow } = require("electron");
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

async function inspectSecurity() {
  const window = await waitForMainWindow();
  if (window.webContents.isLoading()) {
    await new Promise((resolve, reject) => {
      window.webContents.once("did-finish-load", resolve);
      window.webContents.once("did-fail-load", (_event, code, description) => {
        reject(new Error(`Carga fallida ${code}: ${description}`));
      });
    });
  }

  const rendererResult = await window.webContents.executeJavaScript(`(async () => {
    const permission = await navigator.permissions.query({ name: 'geolocation' });
    const popup = window.open('https://example.invalid/', '_blank');
    window.location.assign('https://example.invalid/');
    return {
      permission: permission.state,
      popupBlocked: popup === null,
      csp: document.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content
    };
  })()`);
  await new Promise((resolve) => setTimeout(resolve, 150));
  const result = {
    ...rendererResult,
    currentUrl: window.webContents.getURL(),
    windowCount: BrowserWindow.getAllWindows().length,
  };
  console.log(`SMOKE_SECURITY=${JSON.stringify(result)}`);
  app.quit();
}

app
  .whenReady()
  .then(inspectSecurity)
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
