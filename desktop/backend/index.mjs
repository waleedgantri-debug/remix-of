// Local backend for the desktop app: database, sign-in, files and live updates on this computer only.
import fs from "node:fs";
import path from "node:path";
import { LocalDatabase, openPglite } from "./db.mjs";
import { handleRest } from "./rest.mjs";
import { LocalAuth } from "./auth.mjs";
import { LocalStorage } from "./storage.mjs";
import { LocalRealtime } from "./realtime.mjs";
import { json, randomToken, verifyJwt } from "./util.mjs";

export const ANON_KEY = "sb_publishable_mutaaliq_desktop_local";

const SEED_ACCOUNTS = [
  { email: "admin@pin.local", fullName: "المدير", pin: "111111", label: "المدير" },
  { email: "cashier@pin.local", fullName: "الكاشير", pin: "222222", label: "الكاشير" },
];

function loadSecrets(dir) {
  const file = path.join(dir, "secrets.json");
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));
  const secrets = { jwtSecret: randomToken(48), serviceKey: `sb_secret_${randomToken(32)}` };
  fs.writeFileSync(file, JSON.stringify(secrets), { mode: 0o600 });
  return secrets;
}

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

class Backups {
  constructor(dir, log) {
    this.dir = dir;
    this.log = log;
    fs.mkdirSync(dir, { recursive: true });
  }
  list() {
    return fs.readdirSync(this.dir).filter((f) => f.endsWith(".tar.gz")).sort();
  }
  latest() {
    const files = this.list();
    return files.length ? path.join(this.dir, files[files.length - 1]) : null;
  }
  async write(pg, reason) {
    const blob = await pg.dumpDataDir("gzip");
    const bytes = Buffer.from(await blob.arrayBuffer());
    const target = path.join(this.dir, `${stamp()}-${reason}.tar.gz`);
    const tmp = `${target}.partial`;
    const fd = fs.openSync(tmp, "w");
    fs.writeSync(fd, bytes);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fs.renameSync(tmp, target);
    this.prune();
    return target;
  }
  prune() {
    const files = this.list();
    const keep = new Set(files.slice(-48));
    const perDay = new Map();
    for (const f of files) perDay.set(f.slice(0, 10), f);
    [...perDay.values()].slice(-90).forEach((f) => keep.add(f));
    for (const f of files) if (!keep.has(f)) fs.rmSync(path.join(this.dir, f), { force: true });
  }
}

async function setAside(from, to) {
  for (let i = 0; i < 20; i++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (error) {
      if (!["EPERM", "EBUSY", "EACCES"].includes(error?.code)) throw error;
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  // Still locked (antivirus/indexer): keep a full copy, then clear the original.
  fs.cpSync(from, to, { recursive: true });
  fs.rmSync(from, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}

async function openWithRecovery({ dataDir, schemaDir, backups, log }) {
  const pgDir = path.join(dataDir, "pgdata");
  const hadData = fs.existsSync(path.join(pgDir, "PG_VERSION"));
  const opened = [];
  try {
    if (hadData) {
      // Keep a copy before schema updates from a newer app version are applied.
      const pending = fs.readdirSync(schemaDir).filter((f) => f.endsWith(".sql"));
      const probe = await openPglite(pgDir);
      opened.push(probe);
      let applied = [];
      try {
        applied = (await probe.query("SELECT name FROM _desktop.migrations")).rows.map((r) => r.name);
      } catch {
        applied = [];
      }
      if (pending.some((f) => !applied.includes(f))) await backups.write(probe, "before-update");
      await probe.close();
    }
    return await LocalDatabase.open({ dataDir: pgDir, schemaDir, log, onOpen: (pg) => opened.push(pg) });
  } catch (error) {
    // Windows keeps files locked while a handle is open, so close everything before moving the folder.
    for (const pg of opened) await pg.close().catch(() => {});
    const latest = backups.latest();
    if (!hadData || !latest) throw error;
    log.error?.("[db] could not open database, restoring the latest backup", error);
    await setAside(pgDir, `${pgDir}-damaged-${stamp()}`);
    const blob = new Blob([fs.readFileSync(latest)]);
    const restored = await openPglite(pgDir, { loadDataDir: blob });
    await restored.close();
    return LocalDatabase.open({ dataDir: pgDir, schemaDir, log });
  }
}

async function seed(db, auth, log) {
  const count = Number((await db.pg.query("SELECT count(*)::int AS n FROM auth.users")).rows[0].n);
  if (count > 0) {
    // Upgrade only the original four-digit defaults; never overwrite customer-chosen codes.
    await db.system((tx) => tx.query(`UPDATE public.login_pins p SET pin = p.pin || left(p.pin, 2)
      FROM auth.users u WHERE p.user_id = u.id
      AND ((u.email = 'admin@pin.local' AND p.pin = '1111') OR (u.email = 'cashier@pin.local' AND p.pin = '2222'))
      AND NOT EXISTS (SELECT 1 FROM public.login_pins other WHERE other.pin = p.pin || left(p.pin, 2))`));
    return;
  }
  for (const acc of SEED_ACCOUNTS) {
    const user = await auth.createUser({ email: acc.email, password: randomToken(24), user_metadata: { full_name: acc.fullName } });
    await db.system((tx) => tx.query("INSERT INTO public.login_pins (pin, user_id, label) VALUES ($1, $2, $3) ON CONFLICT (pin) DO NOTHING", [acc.pin, user.id, acc.label]));
  }
  log.info?.("[db] created the first manager and cashier accounts");
}

export async function startBackend({ dataDir, schemaDir, publicUrl, log = console }) {
  fs.mkdirSync(dataDir, { recursive: true });
  const secrets = loadSecrets(dataDir);
  const backups = new Backups(path.join(dataDir, "backups"), log);
  const db = await openWithRecovery({ dataDir, schemaDir, backups, log });
  const auth = new LocalAuth(db, { jwtSecret: secrets.jwtSecret, issuer: `${publicUrl}/auth/v1` });
  const storage = new LocalStorage(db, { root: path.join(dataDir, "files"), secret: secrets.jwtSecret, publicUrl });
  const realtime = new LocalRealtime();
  await seed(db, auth, log);

  let dirty = false;
  await db.pg.listen("desktop_realtime", (payload) => {
    dirty = true;
    try {
      realtime.publish(JSON.parse(payload));
    } catch (error) {
      log.error?.("[realtime]", error);
    }
  });

  const serviceClaims = { role: "service_role" };
  const jobs = [];
  const runJob = async (name, sql) => {
    if (fs.existsSync(path.join(dataDir,"pending-delete.json"))) return;
    try {
      await db.asRole(serviceClaims, (tx) => tx.query(sql));
    } catch (error) {
      log.error?.(`[job] ${name}`, error?.message ?? error);
    }
  };
  // Scheduled work the hosted database ran on a timer.
  const hourly = () => runJob("auto_mark_ready_after_10_days", "SELECT public.auto_mark_ready_after_10_days()");
  void hourly();
  jobs.push(setInterval(hourly, 30 * 60 * 1000));

  let backupRunning = false;
  const backupNow = async (reason) => {
    if (backupRunning) return null;
    backupRunning = true;
    try {
      await db.pg.exec("CHECKPOINT");
      const file = await backups.write(db.pg, reason);
      dirty = false;
      return file;
    } catch (error) {
      log.error?.("[backup]", error);
      return null;
    } finally {
      backupRunning = false;
    }
  };
  if (!backups.latest()) await backupNow("first-start");
  jobs.push(setInterval(() => { if (dirty) void backupNow("auto"); }, 10 * 60 * 1000));
  jobs.push(setInterval(() => { if (dirty) void db.pg.exec("CHECKPOINT").catch(() => undefined); }, 60 * 1000));

  function resolveClaims(request) {
    const header = request.headers.get("authorization") ?? "";
    const apikey = request.headers.get("apikey") ?? "";
    const bearer = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    const token = bearer || "";
    if (token) {
      if (token === secrets.serviceKey) return serviceClaims;
      if (token === ANON_KEY) return { role: "anon" };
      const claims = verifyJwt(token, secrets.jwtSecret);
      if (claims === "expired") return { error: json(401, { code: "PGRST303", message: "JWT expired", details: null, hint: null }) };
      if (!claims) return { error: json(401, { code: "PGRST301", message: "Invalid JWT", details: null, hint: null }) };
      return claims;
    }
    if (apikey === secrets.serviceKey) return serviceClaims;
    if (apikey === ANON_KEY) return { role: "anon" };
    return { error: json(401, { message: "Invalid API key", hint: "Double check your API key." }) };
  }

  async function handle(request) {
    const url = new URL(request.url);
    const p = url.pathname;
    const service = p.startsWith("/rest/v1") ? "rest" : p.startsWith("/auth/v1") ? "auth" : p.startsWith("/storage/v1") ? "storage" : null;
    if (!service) return null;
    if (request.method === "OPTIONS") return new Response(null, { status: 204 });
    // Public files and signed links carry no key, like the hosted storage.
    const keyless = service === "storage" && (/^\/storage\/v1\/object\/(public|sign)\//.test(p) && request.method === "GET");
    let claims = keyless ? { role: "anon" } : resolveClaims(request);
    if (claims.error) {
      if (service === "auth" && (request.headers.get("apikey") ?? "") === ANON_KEY) claims = { role: "anon" };
      else if (service === "auth" && (request.headers.get("apikey") ?? "") === secrets.serviceKey) claims = serviceClaims;
      else return claims.error;
    }
    if (service === "rest") return handleRest(db, request, url, claims);
    if (service === "auth") return auth.handle(request, url, claims);
    return storage.handle(request, url, claims);
  }

  function handleUpgrade(req, socket, head) {
    if (!req.url?.startsWith("/realtime/v1/websocket")) return false;
    realtime.handleUpgrade(req, socket, head);
    return true;
  }

  async function close() {
    jobs.forEach(clearInterval);
    realtime.close();
    try {
      if (dirty) await backupNow("on-exit");
    } finally {
      await db.close();
    }
  }

  return {
    anonKey: ANON_KEY,
    serviceKey: secrets.serviceKey,
    handle,
    handleUpgrade,
    close,
    backupNow,
    backupsDir: backups.dir,
    db,
    resolveClaims,
  };
}

