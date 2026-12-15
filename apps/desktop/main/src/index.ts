import { app, BrowserWindow, dialog, session } from "electron";
import path from "node:path";
import { registerIpcDispatcher } from "./ipc/dispatcher.js";
import { applicationUrl, registerAppProtocol } from "./protocol.js";
import {
  configureSessionSecurity,
  configureWindowSecurity,
  resolveWindowIcon,
} from "./security-policy.js";
import { initializeServices, shutdownServices } from "./services.js";

let mainWindow: BrowserWindow | null = null;

function attachDevReloadShortcuts(window: BrowserWindow): void {
  if (app.isPackaged) return;
  window.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const key = input.key.toLowerCase();
    const isReloadCombo = ((input.control || input.meta) && key === "r") || input.key === "F5";
    if (!isReloadCombo) return;
    event.preventDefault();
    if (input.shift || input.alt) {
      window.webContents.reloadIgnoringCache();
    } else {
      window.webContents.reload();
    }
  });
}

function attachRendererCrashGuard(window: BrowserWindow): void {
  window.webContents.on("render-process-gone", (_event, details) => {
    console.error("[desktop] Renderer process gone:", details.reason, details.exitCode);
    if (!window.isVisible() && details.reason !== "clean-exit") {
      dialog.showErrorBox(
        "LobbyControl v4 — Error al iniciar la interfaz",
        `El proceso visual se cerró inesperadamente (${details.reason}, código ${details.exitCode}).`,
      );
      app.exit(1);
    }
  });
}

/**
 * Retorna la ventana principal actualmente activa del shell si no fue cerrada.
 *
 * @returns Instancia de `BrowserWindow` principal o `null` si no existe.
 */
export function getMainWindow(): BrowserWindow | null {
  return mainWindow;
}

function configureManagedWindow(window: BrowserWindow): void {
  window.removeMenu();
  configureWindowSecurity(window);
  attachRendererCrashGuard(window);
  attachDevReloadShortcuts(window);
  window.once("ready-to-show", () => window.show());
}

function createMainWindow(): BrowserWindow {
  const windowIcon = resolveWindowIcon();
  const window = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 760,
    minHeight: 520,
    show: false,
    backgroundColor: "#f8fafc",
    ...(windowIcon ? { icon: windowIcon } : {}),
    webPreferences: {
      preload: path.join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      // Compatibilidad con Kaspersky Endpoint Security sobre ejecutables sin firma Authenticode.
      sandbox: false,
    },
  });

  configureManagedWindow(window);
  window.on("closed", () => {
    if (mainWindow === window) mainWindow = null;
  });
  void window.loadURL(applicationUrl).catch((error: unknown) => {
    console.error("[desktop] No se pudo cargar la interfaz principal.", error);
    if (!window.isDestroyed()) {
      dialog.showErrorBox(
        "LobbyControl",
        "No fue posible cargar la interfaz principal de la aplicación.",
      );
      window.destroy();
    }
    app.exit(1);
  });
  return window;
}

async function startDesktop(): Promise<void> {
  const rendererRoot = path.join(__dirname, "../renderer");
  // Orden obligatorio: inicializa servicios y protocolo personalizado antes de crear la ventana.
  await initializeServices();
  registerAppProtocol(rendererRoot);
  registerIpcDispatcher();
  configureSessionSecurity(session.defaultSession);
  mainWindow = createMainWindow();
}

// Permite aislar perfiles y datos locales en ejecuciones de prueba o multi-perfil mediante variable de entorno.
const customUserDataDir = process.env.LOBBY_USER_DATA_DIR?.trim();
if (customUserDataDir) {
  app.setPath("userData", path.resolve(customUserDataDir));
}

app
  .whenReady()
  .then(startDesktop)
  .catch((error: unknown) => {
    console.error("[desktop] No se pudo iniciar el shell.", error);
    app.exit(1);
  });

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) mainWindow = createMainWindow();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

let isQuitting = false;

app.on("before-quit", (event) => {
  if (isQuitting) return;
  event.preventDefault();
  isQuitting = true;
  void shutdownServices().finally(() => {
    app.quit();
  });
});
