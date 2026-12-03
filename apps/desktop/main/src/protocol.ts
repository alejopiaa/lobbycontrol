import { net, protocol } from "electron";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { isTrustedApplicationUrl } from "./security-policy.js";

const scheme = "app";
const host = "lobbycontrol";

// Debe ejecutarse antes de app.whenReady() para que Chromium trate app:// como origen estándar y seguro.
protocol.registerSchemesAsPrivileged([
  {
    scheme,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: false,
    },
  },
]);

function resolveRendererAsset(rendererRoot: string, requestUrl: string): string | null {
  if (!isTrustedApplicationUrl(requestUrl)) return null;
  const url = new URL(requestUrl);
  if (url.protocol !== `${scheme}:` || url.hostname !== host) return null;

  let relativePath: string;
  try {
    relativePath = decodeURIComponent(url.pathname).replace(/^\/+/, "") || "index.html";
  } catch {
    return null;
  }

  const root = path.resolve(rendererRoot);
  const candidate = path.resolve(root, relativePath);
  const rootPrefix = `${root}${path.sep}`;
  // Impide path traversal fuera del directorio compilado del renderer.
  if (candidate !== root && !candidate.startsWith(rootPrefix)) return null;
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;

  // Las rutas sin extensión hacen fallback a index.html para soportar BrowserRouter/enrutamiento SPA.
  const fallback = path.join(root, "index.html");
  return path.extname(relativePath) === "" && fs.existsSync(fallback) ? fallback : null;
}

/**
 * Registra el manejador de protocolo `app://` de solo lectura sobre los artefactos compilados del renderer.
 *
 * @param rendererRoot - Ruta absoluta al directorio compilado del renderer.
 */
export function registerAppProtocol(rendererRoot: string): void {
  protocol.handle(scheme, (request) => {
    if (request.method !== "GET") {
      return new Response("Method Not Allowed", { status: 405 });
    }
    const asset = resolveRendererAsset(rendererRoot, request.url);
    if (!asset) return new Response("Not Found", { status: 404 });
    return net.fetch(pathToFileURL(asset).toString());
  });
}

/** URL de entrada de la interfaz servida bajo el protocolo seguro interno `app://`. */
export const applicationUrl = `${scheme}://${host}/index.html`;
