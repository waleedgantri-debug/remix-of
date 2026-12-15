// Builds the web app for the desktop shell and stages everything the Windows app needs.
// Usage (from the project root): node desktop/scripts/build.mjs
// Output folder: $DESKTOP_STAGE or <tmp>/mutaaliq-desktop-stage
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const root = process.cwd();
const desktop = path.join(root, "desktop");
const stage = process.env.DESKTOP_STAGE ?? path.join(os.tmpdir(), "mutaaliq-desktop-stage");
const PORT = 47821;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const ANON_KEY = "sb_publishable_mutaaliq_desktop_local";

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, { stdio: "inherit", shell: process.platform === "win32", ...opts });
  if (res.status !== 0) throw new Error(`${cmd} ${args.join(" ")} failed (${res.status})`);
}

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

// 1. Build the same app, pointed at the local backend instead of the cloud.
const env = {
  ...process.env,
  VITE_SUPABASE_URL: ORIGIN,
  VITE_SUPABASE_PUBLISHABLE_KEY: ANON_KEY,
  VITE_SUPABASE_PROJECT_ID: "desktop-local",
  // Same build layout (dist/client + dist/server) on GitHub as in the Lovable sandbox.
  LOVABLE_SANDBOX: "1",
  SUPABASE_URL: ORIGIN,
  SUPABASE_PUBLISHABLE_KEY: ANON_KEY,
};
if (!process.env.SKIP_WEB_BUILD) {
  fs.rmSync(path.join(root, "dist"), { recursive: true, force: true });
  run(process.execPath, [path.join(root, "node_modules", "vite", "bin", "vite.js"), "build"], { env, cwd: root });
}

// 2. Stage the desktop app.
fs.rmSync(stage, { recursive: true, force: true });
fs.mkdirSync(stage, { recursive: true });
fs.cpSync(path.join(root, "dist"), path.join(stage, "dist"), { recursive: true });
// Intentionally stage a whitelist: seller tools and private license keys never ship.
for (const item of ["main.cjs", "startup.cjs", "startup.html", "preload.cjs", "printing.cjs", "app-server.mjs", "license.mjs", "onboarding.mjs", "license-public.mjs", "brand.mjs", "setup.mjs", "backup-service.mjs", "data-reset.mjs", "drive-config.mjs", "package.json", "backend", "schema", "mirror"]) {
  fs.cpSync(path.join(desktop, item), path.join(stage, item), { recursive: true });
}
fs.mkdirSync(path.join(stage, "build"), { recursive: true });
fs.copyFileSync(path.join(root, "public", "icon-512.png"), path.join(stage, "build", "icon.png"));
const faceModels = path.join(root, "node_modules", "@vladmandic", "face-api", "model");
const faceTarget = path.join(stage, "mirror", "face-api", "model");
fs.mkdirSync(faceTarget, { recursive: true });
for (const f of fs.readdirSync(faceModels)) {
  if (/^(tiny_face_detector|face_landmark_68|face_recognition)/.test(f)) fs.copyFileSync(path.join(faceModels, f), path.join(faceTarget, f));
}

// 3. Make every outside resource load from inside the app, so nothing needs the internet.
const replacements = [
  ["https://fonts.googleapis.com/css2?family=Cairo:wght@400;500;600;700;800&family=Libre+Baskerville:ital,wght@0,400;0,700;1,400&family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap", "/__mirror/fonts/fonts.css", 1],
  ["https://cdn.jsdelivr.net/npm/@vladmandic/face-api/model", "/__mirror/face-api/model", 0],
  ['import "cloudflare:workers";', "", 0],
];
const counts = new Map(replacements.map(([from]) => [from, 0]));
for (const file of walk(path.join(stage, "dist"))) {
  if (!/\.(m?js|html|css|json)$/.test(file)) continue;
  let text = fs.readFileSync(file, "utf8");
  let changed = false;
  for (const [from, to] of replacements) {
    if (text.includes(from)) {
      counts.set(from, counts.get(from) + text.split(from).length - 1);
      text = text.split(from).join(to);
      changed = true;
    }
  }
  // Any Google Fonts stylesheet link, however the bundler escaped it.
  const fontLinks = text.match(/https:\/\/fonts\.googleapis\.com\/css2\?[^"'`\s)]*/g);
  if (fontLinks) {
    counts.set(replacements[0][0], counts.get(replacements[0][0]) + fontLinks.length);
    text = text.replace(/https:\/\/fonts\.googleapis\.com\/css2\?[^"'`\s)]*/g, "/__mirror/fonts/fonts.css");
    changed = true;
  }
  if (changed) fs.writeFileSync(file, text);
}
for (const [from, , min] of replacements) {
  if (counts.get(from) < min) throw new Error(`Expected to replace ${from} in the build`);
}
for (const f of ["sw.js"]) fs.rmSync(path.join(stage, "dist", "client", f), { force: true });
for (const f of fs.readdirSync(path.join(stage, "dist", "client"))) {
  if (/^workbox-.*\.js$/.test(f)) fs.rmSync(path.join(stage, "dist", "client", f), { force: true });
}

// 4. Runtime dependencies of the local backend.
run("npm", ["install", "--omit=dev", "--no-audit", "--no-fund"], { cwd: stage });
console.log(`Desktop app staged in ${stage}`);
