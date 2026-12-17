import http from "node:http";
import os from "node:os";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import worker from "./worker.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PUBLIC_DIR = path.join(__dirname, "public");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8"
};

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'self'; style-src 'self' 'sha256-XZ0DtAHhFGw96dU8rOuBITRR39XPw7lD9ijGTNn4xTw='; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
};

function createAssetsFetcher(publicDir) {
  const root = path.resolve(publicDir);
  return {
    async fetch(request) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return new Response("Method Not Allowed", { status: 405, headers: SECURITY_HEADERS });
      }
      const url = new URL(request.url);
      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        return new Response("Bad Request", { status: 400, headers: SECURITY_HEADERS });
      }
      if (pathname === "/") pathname = "/index.html";
      if (pathname === "/_headers" || pathname.includes("\0")) {
        return new Response("Not Found", { status: 404, headers: SECURITY_HEADERS });
      }
      const target = path.resolve(root, "." + pathname);
      if (target !== root && !target.startsWith(root + path.sep)) {
        return new Response("Forbidden", { status: 403, headers: SECURITY_HEADERS });
      }
      try {
        const info = await stat(target);
        if (!info.isFile()) {
          return new Response("Not Found", { status: 404, headers: SECURITY_HEADERS });
        }
        const ext = path.extname(target).toLowerCase();
        const contentType = MIME_TYPES[ext] || "application/octet-stream";
        const body = request.method === "HEAD" ? null : await readFile(target);
        return new Response(body, {
          status: 200,
          headers: {
            ...SECURITY_HEADERS,
            "Content-Type": contentType,
            "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=300"
          }
        });
      } catch {
        return new Response("Not Found", { status: 404, headers: SECURITY_HEADERS });
      }
    }
  };
}

const MAX_BODY_BYTES = 64 * 1024;

class PayloadTooLargeError extends Error {}

async function readRequestBody(req, maxBytes = MAX_BODY_BYTES) {
  const declared = Number(req.headers["content-length"]);
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new PayloadTooLargeError("Payload Too Large");
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new PayloadTooLargeError("Payload Too Large");
    }
    chunks.push(chunk);
  }
  return chunks.length > 0 ? Buffer.concat(chunks) : undefined;
}

export function createNodeServer(options = {}) {
  const publicDir = options.publicDir ?? DEFAULT_PUBLIC_DIR;
  const delayMs = Number(options.delayMs ?? process.env.DELAY_MS ?? 0);
  const maxBodyBytes = Number(options.maxBodyBytes ?? MAX_BODY_BYTES);
  const env = {
    DATA_MODE: options.dataMode ?? process.env.DATA_MODE ?? "auto",
    UPSTREAM_BASE: options.upstreamBase ?? process.env.UPSTREAM_BASE ?? "https://bus.avianjay.sbs",
    ASSETS: createAssetsFetcher(publicDir)
  };

  return http.createServer(async (req, res) => {
    try {
      if (delayMs > 0) {
        await new Promise(resolve => setTimeout(resolve, delayMs));
      }
      const host = req.headers.host || "localhost";
      const url = new URL(req.url || "/", `http://${host}`);
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(", ") : value);
      }
      let body;
      if (req.method !== "GET" && req.method !== "HEAD") {
        if (!url.pathname.startsWith("/api/")) {
          res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
          res.end("Method Not Allowed");
          return;
        }
        try {
          body = await readRequestBody(req, maxBodyBytes);
        } catch (err) {
          if (err instanceof PayloadTooLargeError) {
            res.writeHead(413, { "Content-Type": "text/plain; charset=utf-8" });
            res.end("Payload Too Large");
            req.destroy();
            return;
          }
          throw err;
        }
      }
      const request = new Request(url, { method: req.method, headers, body });
      const response = await worker.fetch(request, env);
      const resHeaders = Object.fromEntries(response.headers.entries());
      res.writeHead(response.status, resHeaders);
      if (req.method === "HEAD" || !response.body) {
        res.end();
        return;
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      res.end(buffer);
    } catch (err) {
      console.error("WatchBrowser server error:", err);
      res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Internal Server Error");
    }
  });
}

function lanAddresses() {
  const result = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const info of entries || []) {
      if (info.family === "IPv4" && !info.internal) {
        result.push(info.address);
      }
    }
  }
  return result;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const host = process.env.HOST || "0.0.0.0";
  const port = Number(process.env.PORT || 8787);
  const server = createNodeServer();
  server.listen(port, host, () => {
    if (host === "0.0.0.0" || host === "::") {
      console.log(`WatchBrowser server listening on:`);
      console.log(`  Local: http://127.0.0.1:${port}`);
      for (const ip of lanAddresses()) {
        console.log(`  LAN:   http://${ip}:${port}`);
      }
    } else {
      const displayHost = host.includes(":") ? `[${host}]` : host;
      console.log(`WatchBrowser server listening on http://${displayHost}:${port}`);
    }
    console.log(`DATA_MODE=${process.env.DATA_MODE || "auto"} UPSTREAM_BASE=${process.env.UPSTREAM_BASE || "https://bus.avianjay.sbs"}`);
  });
}
