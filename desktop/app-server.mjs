// Serves the built app, its server code and the local backend from 127.0.0.1 inside the desktop app.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { pathToFileURL } from "node:url";
import { startBackend } from "./backend/index.mjs";
import { License } from "./license.mjs";
import { licensePage, logoPage, setupSuccessPage } from "./onboarding.mjs";
import { saveSetup } from "./setup.mjs";
import { DesktopBackups, applyPendingRestore } from "./backup-service.mjs";
import { applyPendingReset } from "./data-reset.mjs";

// The desktop database is on this computer, so the app must never wait for an internet connection.
const ALWAYS_ONLINE = "<script>try{Object.defineProperty(Navigator.prototype,\"onLine\",{configurable:true,get:function(){return true}})}catch(e){}</script>";
const html = (body, status = 200) => new Response(body, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
const go = (to) => new Response(null, { status: 303, headers: { location: to } });

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".ico": "image/x-icon",
  ".webp": "image/webp", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".txt": "text/plain",
  ".bin": "application/octet-stream", ".wasm": "application/wasm", ".map": "application/json",
};

function staticFile(root, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const file = path.resolve(root, `.${rel}`);
  if (!file.startsWith(root + path.sep)) return null;
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return null;
  return file;
}

function fileResponse(file, immutable) {
  const type = MIME[path.extname(file).toLowerCase()] ?? "application/octet-stream";
  return new Response(fs.readFileSync(file), {
    status: 200,
    headers: { "content-type": type, "cache-control": immutable ? "public, max-age=31536000, immutable" : "no-cache" },
  });
}

export async function startAppServer({ appDir, dataDir, port, log = console, desktopOptions = {} }) {
  const host = `127.0.0.1:${port}`;
  const publicUrl = `http://${host}`;
  const reset = applyPendingReset(dataDir);
  const restored = reset || await applyPendingRestore(dataDir);
  const backend = await startBackend({ dataDir, schemaDir: path.join(appDir, "schema"), publicUrl, log });

  if (reset && !await backend.backupNow("after-delete")) {
    await backend.close();
    throw new Error("تعذّر حفظ نسخة البداية الجديدة؛ أعد فتح المنظومة");
  }

  // The app's server code reads these, exactly as it does when hosted.
  process.env.SUPABASE_URL = publicUrl;
  process.env.SUPABASE_PUBLISHABLE_KEY = backend.anonKey;
  process.env.SUPABASE_SERVICE_ROLE_KEY = backend.serviceKey;
  process.env.VITE_SUPABASE_URL = publicUrl;
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY = backend.anonKey;
  process.env.NODE_ENV = "production";

  const dist = path.join(appDir, "dist");
  const client = path.join(dist, "client");
  const mirror = path.join(appDir, "mirror");
  const serverEntry = ["index.mjs", "index.js"].map((f) => path.join(dist, "server", f)).find((f) => fs.existsSync(f));
  let ssr;
  const license = new License(dataDir);
  const ctx = { waitUntil() {}, passThroughOnException() {} };

  const backups = new DesktopBackups({ backend, dataDir, ...desktopOptions });
  async function respond(request) {
    const url = new URL(request.url);
    const p = url.pathname;
    // The desktop app never installs the web service worker; the app is already local.
    if (p === "/sw.js") {
      // An empty worker: the app and its data are already on this computer, so nothing is cached.
      return new Response("self.addEventListener('install', () => self.skipWaiting());\nself.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));\n", {
        status: 200,
        headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" },
      });
    }
    if (p.startsWith("/__mirror/")) {
      const file = staticFile(mirror, p.slice("/__mirror".length));
      return file ? fileResponse(file, true) : new Response("Not found", { status: 404 });
    }
    if (p.startsWith("/__l5e/")) {
      const file = staticFile(path.join(mirror, "l5e"), p.slice("/__l5e".length));
      return file ? fileResponse(file, true) : new Response("Not found", { status: 404 });
    }
    if (p.startsWith("/__brand/")) {
      const file = staticFile(license.brandDir, p.slice("/__brand".length));
      return file ? fileResponse(file, true) : new Response("Not found", { status: 404 });
    }
    if (p.startsWith("/__license/") && request.method === "POST") {
      if (p === "/__license/activate") {
        const form = await request.formData();
        if (!license.activate(form.get("code"))) return html(licensePage(license.status(), "الكود غلط، تأكد منه وعاود."));
        return go("/");
      }
      if (p === "/__license/logo" && license.gate() === "logo") {
        try { await saveSetup(await request.formData(),backend,license,publicUrl);return html(setupSuccessPage()); }
        catch(error) {return html(logoPage(error.message));}
      }
      return go("/");
    }
    const isPage = request.method === "GET" && (request.headers.get("sec-fetch-dest") === "document" || (request.headers.get("accept") ?? "").includes("text/html"));
    const gate = license.gate();
    if (gate && isPage) return html(gate === "logo" ? logoPage() : licensePage(license.status()));
    if (gate && !p.startsWith("/assets/") && request.headers.get("apikey") !== backend.serviceKey) return new Response("License required", { status: 402 });
    if (fs.existsSync(path.join(dataDir,"pending-delete.json")) && request.method !== "GET" && !["/__desktop/restart"].includes(p)) return Response.json({error:"الحذف جاهز؛ أعد تشغيل المنظومة قبل أي تغيير"},{status:409});
    if (p.startsWith("/__desktop/")) return backups.handle(request);
    const backendResponse = await backend.handle(request);
    if (backendResponse) return backendResponse;
    if (request.method === "GET" || request.method === "HEAD") {
      const file = staticFile(client, p);
      if (file) return fileResponse(file, p.startsWith("/assets/"));
    }
    ssr ??= (await import(pathToFileURL(serverEntry).href)).default;
    const out = await ssr.fetch(request, {}, ctx);
    if (!(out.headers.get("content-type") ?? "").includes("text/html")) return out;
    const text = (await out.text()).replace(/<head([^>]*)>/i, (m) => m + ALWAYS_ONLINE);
    return new Response(text, { status: out.status, headers: out.headers });
  }

  const server = http.createServer(async (req, res) => {
    const site = req.headers["sec-fetch-site"];
    const navigation = req.method === "GET" && req.headers["sec-fetch-mode"] === "navigate";
    if (req.headers.host !== host || (site && site !== "same-origin" && site !== "none" && !navigation)) {
      res.writeHead(403).end();
      return;
    }
    try {
      const headers = new Headers();
      for (const [name, value] of Object.entries(req.headers)) {
        if (Array.isArray(value)) value.forEach((v) => headers.append(name, v));
        else if (value !== undefined) headers.set(name, String(value));
      }
      const chunks = [];
      if (req.method !== "GET" && req.method !== "HEAD") for await (const chunk of req) chunks.push(chunk);
      const request = new Request(`${publicUrl}${req.url}`, {
        method: req.method,
        headers,
        body: chunks.length ? Buffer.concat(chunks) : undefined,
      });
      const response = await respond(request);
      const out = {};
      response.headers.forEach((value, key) => {
        if (!["content-encoding", "content-length", "transfer-encoding", "set-cookie"].includes(key)) out[key] = value;
      });
      const cookies = response.headers.getSetCookie?.() ?? [];
      if (cookies.length) out["set-cookie"] = cookies;
      res.writeHead(response.status, out);
      if (response.body && req.method !== "HEAD") await pipeline(Readable.fromWeb(response.body), res);
      else res.end();
    } catch (error) {
      // The window navigated away before the page finished downloading; nothing to report.
      if (error?.code === "ERR_STREAM_PREMATURE_CLOSE") return;
      log.error?.("[server]", error);
      if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
      res.end("خطأ داخلي");
    }
  });
  server.on("upgrade", (req, socket, head) => {
    if (req.headers.host !== host || !backend.handleUpgrade(req, socket, head)) socket.destroy();
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });

  return {
    url: `${publicUrl}/`,
    backend,
    license,
    restored: restored || fs.existsSync(path.join(dataDir,"cache-reset-pending")),
    cacheCleared() { fs.rmSync(path.join(dataDir,"cache-reset-pending"),{force:true}); },
    async close() {
      backups.close();
      await new Promise((resolve) => server.close(() => resolve()));
      await backend.close();
    },
  };
}
