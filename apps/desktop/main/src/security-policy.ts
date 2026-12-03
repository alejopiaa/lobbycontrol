import type { BrowserWindow, Session } from "electron";
import fs from "node:fs";
import path from "node:path";

/** Resuelve la ruta del icono de ventana empaquetado si está disponible. */
export function resolveWindowIcon(): string | undefined {
  const candidates = [
    path.join(__dirname, "../lobby-v4.ico"),
    path.join(__dirname, "../../assets/lobby-v4.ico"),
  ];
  return candidates.find((candidate) => fs.existsSync(candidate));
}

export function isTrustedApplicationUrl(targetUrl: string): boolean {
  try {
    const target = new URL(targetUrl);
    return (
      target.protocol === "app:" &&
      target.hostname === "lobbycontrol" &&
      target.username === "" &&
      target.password === "" &&
      target.port === ""
    );
  } catch {
    return false;
  }
}

export function configureSessionSecurity(targetSession: Session): void {
  targetSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    return permission === "clipboard-sanitized-write" && isTrustedApplicationUrl(requestingOrigin);
  });
  targetSession.setPermissionRequestHandler((webContents, permission, callback) => {
    const allowed =
      permission === "clipboard-sanitized-write" && isTrustedApplicationUrl(webContents.getURL());
    callback(allowed);
  });
  targetSession.on("will-download", (event) => event.preventDefault());
}

export function configureWindowSecurity(window: BrowserWindow): void {
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (details) => {
    if (!isTrustedApplicationUrl(details.url)) details.preventDefault();
  });
  window.webContents.on("will-redirect", (details) => {
    if (!isTrustedApplicationUrl(details.url)) details.preventDefault();
  });
  window.webContents.on("will-frame-navigate", (details) => {
    if (!isTrustedApplicationUrl(details.url)) details.preventDefault();
  });
  window.webContents.on("will-attach-webview", (event) => event.preventDefault());
}
