import { net, protocol } from "electron";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const scheme = "app";
const host = "lobbycontrol";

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
  if (candidate !== root && !candidate.startsWith(rootPrefix)) return null;
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) return candidate;

  const fallback = path.join(root, "index.html");
  return path.extname(relativePath) === "" && fs.existsSync(fallback) ? fallback : null;
}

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

export const applicationUrl = `${scheme}://${host}/index.html`;
