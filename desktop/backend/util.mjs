// Shared helpers for the local backend: JWT signing, JSON responses, request reading.
import crypto from "node:crypto";

const b64url = (buf) => Buffer.from(buf).toString("base64url");

export function signJwt(payload, secret) {
  const header = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = b64url(JSON.stringify(payload));
  const sig = crypto.createHmac("sha256", secret).update(`${header}.${body}`).digest("base64url");
  return `${header}.${body}.${sig}`;
}

/** Returns the claims of a valid, unexpired token, "expired" for an expired one, or null. */
export function verifyJwt(token, secret) {
  if (typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = crypto.createHmac("sha256", secret).update(`${header}.${body}`).digest();
  let given;
  try {
    given = Buffer.from(sig, "base64url");
  } catch {
    return null;
  }
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  let claims;
  try {
    claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (typeof claims.exp === "number" && claims.exp * 1000 < Date.now()) return "expired";
  return claims;
}

export function json(status, data, headers = {}) {
  return new Response(data === undefined ? "" : JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

export function rawJson(status, text, headers = {}) {
  return new Response(text, { status, headers: { "content-type": "application/json; charset=utf-8", ...headers } });
}

export async function readJson(request) {
  const text = await request.text();
  if (!text) return undefined;
  return JSON.parse(text);
}

export function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function checkPassword(password, stored) {
  if (typeof stored !== "string" || !stored.startsWith("scrypt$")) return false;
  const [, saltB64, hashB64] = stored.split("$");
  const expected = Buffer.from(hashB64, "base64");
  const actual = crypto.scryptSync(password, Buffer.from(saltB64, "base64"), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

export function sha256Hex(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

/** Maps a Postgres error to the PostgREST-style error body and HTTP status. */
export function pgError(error, role) {
  const code = error?.code ?? "XX000";
  const body = {
    code,
    message: error?.message ?? String(error),
    details: error?.detail ?? null,
    hint: error?.hint ?? null,
  };
  let status = 400;
  if (code === "23505" || code === "23503") status = 409;
  else if (code === "42501" && /row-level security/.test(body.message)) status = role === "anon" ? 401 : 403;
  else if (code === "42501") status = role === "anon" ? 401 : 403;
  else if (code === "42883" || code === "42P01" || code === "PGRST202") status = 404;
  else if (code === "PGRST116") status = 406;
  else if (code === "P0001" || code.startsWith("22") || code.startsWith("23")) status = 400;
  return json(status, body);
}

export class ApiError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}
