// Desktop licensing: 7-day free trial, one master activation code, then the business logo step.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const TRIAL_DAYS = 7;
const DAY = 24 * 60 * 60 * 1000;
// SHA-256 of the master activation code (normalized: uppercase, no spaces or dashes).
const MASTER_HASH = "9e498f63c9d01f9d2f97dcb61139d5981da102668aa25ad94e89222828bb88d7";

export function normalizeCode(code) {
  return String(code ?? "").toUpperCase().replace(/[\s-]/g, "");
}
export function codeHash(code) {
  return crypto.createHash("sha256").update(normalizeCode(code)).digest("hex");
}

export class License {
  constructor(dataDir) {
    this.file = path.join(dataDir, "license.json");
    this.brandDir = path.join(dataDir, "brand");
    let state = {};
    try { state = JSON.parse(fs.readFileSync(this.file, "utf8")); } catch {}
    if (!state.trialStart) state.trialStart = Date.now();
    this.state = state;
    this.save();
  }
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.state, null, 2));
  }
  status(now = Date.now()) {
    // A clock moved backwards cannot extend the trial.
    const last = Math.max(this.state.lastSeen ?? 0, now);
    if (last !== this.state.lastSeen) { this.state.lastSeen = last; this.save(); }
    const used = Math.max(0, last - this.state.trialStart);
    const daysLeft = Math.max(0, Math.ceil((TRIAL_DAYS * DAY - used) / DAY));
    return {
      activated: Boolean(this.state.activated),
      daysLeft,
      expired: !this.state.activated && used >= TRIAL_DAYS * DAY,
      trialChosen: Boolean(this.state.trialChosen),
      logoDone: Boolean(this.state.logoDone),
    };
  }
  activate(code) {
    if (codeHash(code) !== MASTER_HASH) return false;
    this.state.activated = true;
    this.state.activatedAt = Date.now();
    this.save();
    return true;
  }
  startTrial() { this.state.trialChosen = true; this.save(); }
  logoSaved() { this.state.logoDone = true; this.save(); }
  // Which onboarding screen blocks the app, or null when the app may open.
  gate() {
    const s = this.status();
    if (s.expired) return "license";
    if (!s.activated && !s.trialChosen) return "license";
    if (!s.logoDone) return "logo";
    return null;
  }
}
