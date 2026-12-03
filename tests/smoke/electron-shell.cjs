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

async function inspectWindow() {
  const window = await waitForMainWindow();

  if (window.webContents.isLoading()) {
    await new Promise((resolve, reject) => {
      window.webContents.once("did-finish-load", resolve);
      window.webContents.once("did-fail-load", (_event, code, description) => {
        reject(new Error(`Carga fallida ${code}: ${description}`));
      });
    });
  }

  const deadline = Date.now() + 10000;
  let result;
  do {
    result = await window.webContents.executeJavaScript(`({
      heading: document.querySelector('h1, h2, h3')?.textContent,
      navigation: document.querySelector('nav')?.getAttribute('aria-label'),
      signInAvailable: Boolean(Array.from(document.querySelectorAll('button')).find((button) => button.textContent?.trim() === 'Continuar con Microsoft')),
      platform: window.desktopShell?.platform,
      electron: window.desktopShell?.versions?.electron,
      nodeExposed: typeof window.require !== 'undefined' || typeof window.process !== 'undefined'
    })`);
    if (result.heading !== "Iniciando LobbyControl") break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  } while (Date.now() < deadline);

  if (result.heading === "Iniciando LobbyControl") {
    throw new Error("El gate de sesión no terminó el bootstrap en 10 segundos.");
  }
  console.log(`SMOKE_SHELL=${JSON.stringify(result)}`);
  app.quit();
}

app
  .whenReady()
  .then(inspectWindow)
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
