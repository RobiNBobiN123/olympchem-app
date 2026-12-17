import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(__dirname, "..");

function loadDotEnv() {
  const envFile = process.env.ENV_FILE
    ? path.resolve(process.env.ENV_FILE)
    : path.join(WEB_DIR, ".env");
  if (!fs.existsSync(envFile)) return;
  try {
    const lines = fs.readFileSync(envFile, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx === -1) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      let val = trimmed.slice(eqIdx + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (key && !(key in process.env)) {
        process.env[key] = val;
      }
    }
  } catch {
    // ignore malformed .env
  }
}

loadDotEnv();

const { createApiMiddleware, flushPresenceSync, getServerStatsSummary } = await import("./apiCore.mjs");

const DIST_DIR = process.env.DIST_DIR
  ? path.resolve(process.env.DIST_DIR)
  : path.join(WEB_DIR, "dist");
const HOST = (process.env.HOST || "0.0.0.0").trim();
const PORT = Math.max(1, Number(process.env.PORT || 3000));

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".ico": "image/x-icon",
};

const COMPRESSIBLE_EXTS = new Set([".html", ".js", ".mjs", ".css", ".json", ".webmanifest", ".svg"]);
const FORBIDDEN_PREFIXES = ["/server_data", "/data_store", "/data/real_problems.json", "/real_media"];
const MAX_STATIC_CACHE_ENTRIES = 64;
const staticCache = new Map();

function getCachedStaticAsset(targetFile, ext) {
  const stat = fs.statSync(targetFile);
  const key = `${targetFile}:${stat.mtimeMs}:${stat.size}`;
  const cached = staticCache.get(key);
  if (cached) return cached;

  const raw = fs.readFileSync(targetFile);
  const gz = COMPRESSIBLE_EXTS.has(ext) && raw.length > 1024 ? zlib.gzipSync(raw) : null;
  const entry = { raw, gz };

  if (staticCache.size >= MAX_STATIC_CACHE_ENTRIES) {
    const oldestKey = staticCache.keys().next().value;
    if (oldestKey !== undefined) staticCache.delete(oldestKey);
  }
  staticCache.set(key, entry);
  return entry;
}

const apiMiddleware = createApiMiddleware();

function serveStatic(req, res) {
  const method = (req.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    res.statusCode = 405;
    res.end("Method Not Allowed");
    return;
  }

  const url = new URL(req.url || "/", "http://localhost");
  const reqPath = decodeURIComponent(url.pathname);

  if (FORBIDDEN_PREFIXES.some((prefix) => reqPath === prefix || reqPath.startsWith(`${prefix}/`))) {
    res.statusCode = 404;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end("Not Found");
    return;
  }

  if (!fs.existsSync(DIST_DIR)) {
    res.statusCode = 503;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end("Frontend dist/ not built yet. Run: npm run build");
    return;
  }

  const safeRel = reqPath === "/" ? "index.html" : reqPath.replace(/^\/+/, "");
  const distRoot = path.resolve(DIST_DIR);
  let targetFile = path.resolve(distRoot, safeRel);

  const isInsideDist =
    targetFile === distRoot || targetFile.startsWith(distRoot + path.sep);
  if (!isInsideDist) {
    res.statusCode = 403;
    res.end("Forbidden");
    return;
  }

  if (!fs.existsSync(targetFile) || fs.statSync(targetFile).isDirectory()) {
    // SPA fallback for extensionless routes; missing .json/.webp/.js assets return 404
    if (path.extname(safeRel)) {
      res.statusCode = 404;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end("Not Found");
      return;
    }
    targetFile = path.join(distRoot, "index.html");
    if (!fs.existsSync(targetFile)) {
      res.statusCode = 404;
      res.end("Not Found");
      return;
    }
  }

  const ext = path.extname(targetFile).toLowerCase();
  const mime = MIME_TYPES[ext] || "application/octet-stream";
  const isImmutableAsset = reqPath.startsWith("/assets/");
  const entry = getCachedStaticAsset(targetFile, ext);
  const acceptEnc = String(req.headers["accept-encoding"] || "");
  const useGzip = entry.gz !== null && acceptEnc.includes("gzip");
  const payload = useGzip ? entry.gz : entry.raw;

  res.statusCode = 200;
  res.setHeader("Content-Type", mime);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader(
    "Cache-Control",
    isImmutableAsset ? "public, max-age=31536000, immutable" : "no-cache"
  );
  if (useGzip) {
    res.setHeader("Content-Encoding", "gzip");
    res.setHeader("Vary", "Accept-Encoding");
  }
  res.setHeader("Content-Length", String(payload.length));

  if (method === "HEAD") {
    res.end();
    return;
  }

  res.end(payload);
}

const server = http.createServer((req, res) => {
  const reqUrl = req.url || "/";
  if (reqUrl.startsWith("/api/")) {
    void apiMiddleware(req, res, () => serveStatic(req, res));
    return;
  }
  serveStatic(req, res);
});

server.listen(PORT, HOST, () => {
  const stats = getServerStatsSummary();
  console.log(
    `[OlympChem Server] Listening on http://${HOST}:${PORT} | ` +
      `lessons=${stats.lessonsCount} (v:${stats.curriculumVersion}) | ` +
      `quick=${stats.quickCount} | real=${stats.realCount} (v:${stats.realVersion})`
  );
});

function shutdown(signal) {
  console.log(`[OlympChem Server] ${signal} received, flushing state...`);
  flushPresenceSync();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
