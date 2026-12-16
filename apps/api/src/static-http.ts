import { readFile, realpath, stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { extname, resolve, sep } from "node:path";

const MIME_TYPES: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
};

const communityRoute = /^\/komunitas\/[a-z0-9]+(?:-[a-z0-9]+)*\/?$/;

const documentSecurity = {
  "Content-Security-Policy": [
    "default-src 'none'", "base-uri 'none'", "object-src 'none'", "frame-ancestors 'none'",
    "script-src 'self'", "style-src 'self' 'unsafe-inline'", "font-src 'self'",
    "connect-src 'self'", "worker-src 'self' blob:", "img-src 'self' data: blob: https:",
    "frame-src https://www.youtube-nocookie.com", "manifest-src 'self'", "form-action 'self'",
  ].join("; "),
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "geolocation=(self), camera=(self), microphone=()",
};

function cacheControlFor(pathname: string): string {
  if (pathname.startsWith("/assets/")) return "public, max-age=31536000, immutable";
  if (
    pathname === "/demo.html" ||
    pathname === "/play.html" ||
    pathname === "/index.html" ||
    pathname === "/sw.js" ||
    pathname === "/manifest.webmanifest"
  ) {
    return "no-cache";
  }
  return "public, max-age=3600";
}

export function staticHandler(staticDir: string) {
  const rootDir = resolve(staticDir);

  return async function handleStatic(
    request: IncomingMessage,
    response: ServerResponse,
    url: URL,
  ): Promise<boolean> {
    if (request.method !== "GET" && request.method !== "HEAD") return false;
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return false;

    let decodedPath: string;
    try {
      decodedPath = decodeURIComponent(url.pathname);
    } catch {
      return false;
    }
    if (decodedPath.includes("\0") || decodedPath.includes("\\")) return false;

    let relativePath = decodedPath;
    if (decodedPath === "/" || decodedPath === "/catalog" || decodedPath === "/catalog/" || communityRoute.test(decodedPath)) {
      relativePath = "/index.html";
    } else if (decodedPath === "/play" || decodedPath === "/play/") {
      relativePath = "/play.html";
    } else if (decodedPath === "/demo" || decodedPath === "/demo/") {
      relativePath = "/demo.html";
    }
    if (relativePath.split("/").some((segment) => segment.startsWith("."))) return false;

    const candidate = resolve(rootDir, `.${relativePath}`);
    if (candidate !== rootDir && !candidate.startsWith(rootDir + sep)) return false;

    try {
      const [resolvedRoot, resolvedFile] = await Promise.all([realpath(rootDir), realpath(candidate)]);
      if (!resolvedFile.startsWith(resolvedRoot + sep)) return false;
      if (resolvedFile.slice(resolvedRoot.length + 1).split(sep).some(segment => segment.startsWith("."))) return false;
      const info = await stat(resolvedFile);
      if (!info.isFile()) return false;
      const body = request.method === "HEAD" ? undefined : await readFile(resolvedFile);
      const mime = MIME_TYPES[extname(candidate).toLowerCase()] ?? "application/octet-stream";
      response.writeHead(200, {
        "Content-Type": mime,
        "Content-Length": info.size,
        "Cache-Control": cacheControlFor(relativePath),
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "strict-origin-when-cross-origin",
        ...(mime.startsWith("text/html") ? documentSecurity : {}),
      });
      response.end(body);
      return true;
    } catch {
      return false;
    }
  };
}
