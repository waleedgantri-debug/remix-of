// Local sign-in service compatible with the app's auth client (sessions, PIN one-time links, user admin).
import { ApiError, checkPassword, hashPassword, json, randomToken, signJwt } from "./util.mjs";
import { createOneTimeLink, LINK_TTL_MS, ONE_TIME_LINK_ROUTE } from "./auth-links.mjs";

const ACCESS_TTL = 60 * 60; // seconds
const REFRESH_REUSE_MS = 30_000;

export function userJson(row) {
  if (!row) return null;
  return {
    id: row.id,
    aud: row.aud ?? "authenticated",
    role: row.role ?? "authenticated",
    email: row.email,
    email_confirmed_at: row.email_confirmed_at,
    phone: row.phone ?? "",
    confirmed_at: row.email_confirmed_at,
    last_sign_in_at: row.last_sign_in_at,
    app_metadata: row.raw_app_meta_data ?? { provider: "email", providers: ["email"] },
    user_metadata: row.raw_user_meta_data ?? {},
    identities: [],
    created_at: row.created_at,
    updated_at: row.updated_at,
    banned_until: row.banned_until ?? null,
    is_anonymous: false,
  };
}

export class LocalAuth {
  constructor(db, { jwtSecret, issuer }) {
    this.db = db;
    this.secret = jwtSecret;
    this.issuer = issuer;
  }

  async getUser(id) {
    const res = await this.db.pg.query("SELECT * FROM auth.users WHERE id = $1", [id]);
    return res.rows[0] ?? null;
  }

  async getUserByEmail(email) {
    const res = await this.db.pg.query("SELECT * FROM auth.users WHERE lower(email) = lower($1)", [email]);
    return res.rows[0] ?? null;
  }

  async createUser({ email, password, user_metadata = {}, app_metadata }) {
    if (!email) throw new ApiError(400, "validation_failed", "Email is required");
    if (await this.getUserByEmail(email)) {
      throw new ApiError(422, "email_exists", "A user with this email address has already been registered");
    }
    const res = await this.db.system((tx) =>
      tx.query(
        `INSERT INTO auth.users (email, encrypted_password, raw_user_meta_data, raw_app_meta_data)
         VALUES ($1, $2, $3::jsonb, coalesce($4::jsonb, '{"provider":"email","providers":["email"]}'::jsonb)) RETURNING *`,
        [String(email).toLowerCase(), password ? hashPassword(String(password)) : null, JSON.stringify(user_metadata ?? {}), app_metadata ? JSON.stringify(app_metadata) : null],
      ),
    );
    return res.rows[0];
  }

  async issueSession(user, parentToken = null, sessionId = null) {
    const sid = sessionId ?? (await this.db.pg.query("INSERT INTO auth.sessions (user_id) VALUES ($1) RETURNING id", [user.id])).rows[0].id;
    const refresh = randomToken(24);
    await this.db.pg.query("INSERT INTO auth.refresh_tokens (token, user_id, session_id, parent) VALUES ($1, $2, $3, $4)", [refresh, user.id, sid, parentToken]);
    const now = Math.floor(Date.now() / 1000);
    const fresh = (await this.db.pg.query("UPDATE auth.users SET last_sign_in_at = now() WHERE id = $1 RETURNING *", [user.id])).rows[0] ?? user;
    const u = userJson(fresh);
    const claims = {
      aud: "authenticated",
      exp: now + ACCESS_TTL,
      iat: now,
      iss: this.issuer,
      sub: user.id,
      email: user.email,
      phone: "",
      app_metadata: u.app_metadata,
      user_metadata: u.user_metadata,
      role: "authenticated",
      aal: "aal1",
      amr: [{ method: "password", timestamp: now }],
      session_id: sid,
      is_anonymous: false,
    };
    return {
      access_token: signJwt(claims, this.secret),
      token_type: "bearer",
      expires_in: ACCESS_TTL,
      expires_at: now + ACCESS_TTL,
      refresh_token: refresh,
      user: u,
    };
  }

  async handle(request, url, claims) {
    const route = url.pathname.replace(/^\/auth\/v1/, "") || "/";
    const method = request.method;
    try {
      if (route === "/token" && method === "POST") return await this.token(request, url);
      if (route === "/verify" && method === "POST") return await this.verify(request);
      if (route === "/user" && method === "GET") return await this.currentUser(claims);
      if (route === "/user" && method === "PUT") return await this.updateCurrentUser(request, claims);
      if (route === "/logout" && method === "POST") return await this.logout(url, claims);
      if (route === "/settings") return json(200, { external: { email: true }, disable_signup: true, mailer_autoconfirm: true });
      if (route === "/health") return json(200, { name: "local-auth", description: "Local desktop auth" });
      if (route === "/.well-known/jwks.json") return json(200, { keys: [] });
      if (route.startsWith("/admin/")) {
        if (claims.role !== "service_role") throw new ApiError(403, "not_admin", "User not allowed");
        return await this.admin(request, url, route.slice("/admin".length));
      }
      if (route === "/signup" || route === "/otp" || route === "/recover") {
        throw new ApiError(422, "signup_disabled", "Signups not allowed for this instance");
      }
      throw new ApiError(404, "not_found", "Not found");
    } catch (error) {
      if (error instanceof ApiError) {
        return json(error.status, { code: error.status, error_code: error.code, msg: error.message, error: error.code, error_description: error.message, message: error.message });
      }
      console.error("[auth]", error);
      return json(500, { code: 500, error_code: "unexpected_failure", msg: "Unexpected failure", message: "Unexpected failure" });
    }
  }

  async token(request, url) {
    const grant = url.searchParams.get("grant_type");
    const body = (await request.json().catch(() => ({}))) ?? {};
    if (grant === "password") {
      const user = body.email ? await this.getUserByEmail(body.email) : null;
      if (!user || !checkPassword(String(body.password ?? ""), user.encrypted_password)) {
        throw new ApiError(400, "invalid_credentials", "Invalid login credentials");
      }
      return json(200, await this.issueSession(user));
    }
    if (grant === "refresh_token") {
      const token = String(body.refresh_token ?? "");
      const row = (await this.db.pg.query("SELECT * FROM auth.refresh_tokens WHERE token = $1", [token])).rows[0];
      if (!row) throw new ApiError(400, "refresh_token_not_found", "Invalid Refresh Token: Refresh Token Not Found");
      if (row.revoked && Date.now() - new Date(row.updated_at).getTime() > REFRESH_REUSE_MS) {
        throw new ApiError(400, "refresh_token_already_used", "Invalid Refresh Token: Already Used");
      }
      const user = await this.getUser(row.user_id);
      if (!user) throw new ApiError(400, "user_not_found", "User not found");
      await this.db.pg.query("UPDATE auth.refresh_tokens SET revoked = true, updated_at = CASE WHEN revoked THEN updated_at ELSE now() END WHERE token = $1", [token]);
      return json(200, await this.issueSession(user, token, row.session_id));
    }
    throw new ApiError(400, "unsupported_grant_type", "Unsupported grant type");
  }

  async verify(request) {
    const body = (await request.json().catch(() => ({}))) ?? {};
    const hash = String(body.token_hash ?? "");
    const row = (await this.db.pg.query("DELETE FROM auth.one_time_tokens WHERE token_hash = $1 RETURNING *", [hash])).rows[0];
    if (!row || Date.now() - new Date(row.created_at).getTime() > LINK_TTL_MS) {
      throw new ApiError(403, "otp_expired", "Email link is invalid or has expired");
    }
    const user = await this.getUser(row.user_id);
    if (!user) throw new ApiError(403, "otp_expired", "Email link is invalid or has expired");
    return json(200, await this.issueSession(user));
  }

  async currentUser(claims) {
    if (claims.role !== "authenticated" || !claims.sub) throw new ApiError(401, "no_authorization", "This endpoint requires a valid Bearer token");
    const user = await this.getUser(claims.sub);
    if (!user) throw new ApiError(403, "user_not_found", "User from sub claim in JWT does not exist");
    if (claims.session_id) {
      const s = await this.db.pg.query("SELECT 1 FROM auth.sessions WHERE id = $1", [claims.session_id]);
      if (!s.rows.length) throw new ApiError(403, "session_not_found", "Session from session_id claim in JWT does not exist");
    }
    return json(200, userJson(user));
  }

  async updateCurrentUser(request, claims) {
    if (claims.role !== "authenticated" || !claims.sub) throw new ApiError(401, "no_authorization", "This endpoint requires a valid Bearer token");
    const body = (await request.json().catch(() => ({}))) ?? {};
    return json(200, userJson(await this.applyUserUpdate(claims.sub, body)));
  }

  async applyUserUpdate(id, body) {
    const current = await this.getUser(id);
    if (!current) throw new ApiError(404, "user_not_found", "User not found");
    const email = body.email ? String(body.email).toLowerCase() : current.email;
    const password = body.password ? hashPassword(String(body.password)) : current.encrypted_password;
    const meta = body.user_metadata ?? body.data;
    const userMeta = meta ? { ...(current.raw_user_meta_data ?? {}), ...meta } : current.raw_user_meta_data;
    const appMeta = body.app_metadata ? { ...(current.raw_app_meta_data ?? {}), ...body.app_metadata } : current.raw_app_meta_data;
    let banned = current.banned_until;
    if (body.ban_duration === "none") banned = null;
    else if (typeof body.ban_duration === "string") {
      const m = /^(\d+)h$/.exec(body.ban_duration);
      banned = m ? new Date(Date.now() + Number(m[1]) * 3600_000).toISOString() : current.banned_until;
    }
    const res = await this.db.pg.query(
      `UPDATE auth.users SET email = $2, encrypted_password = $3, raw_user_meta_data = $4::jsonb, raw_app_meta_data = $5::jsonb,
         banned_until = $6, updated_at = now() WHERE id = $1 RETURNING *`,
      [id, email, password, JSON.stringify(userMeta ?? {}), JSON.stringify(appMeta ?? {}), banned],
    );
    return res.rows[0];
  }

  async logout(url, claims) {
    if (claims.session_id) {
      const scope = url.searchParams.get("scope") ?? "global";
      if (scope === "global") await this.db.pg.query("DELETE FROM auth.sessions WHERE user_id = $1", [claims.sub]);
      else await this.db.pg.query("DELETE FROM auth.sessions WHERE id = $1", [claims.session_id]);
    }
    return new Response(null, { status: 204 });
  }

  async admin(request, url, route) {
    const method = request.method;
    if (route === "/users" && method === "GET") {
      const page = Math.max(1, Number(url.searchParams.get("page") ?? 1));
      const perPage = Math.max(1, Number(url.searchParams.get("per_page") ?? 50));
      const total = Number((await this.db.pg.query("SELECT count(*)::int AS n FROM auth.users")).rows[0].n);
      const rows = (await this.db.pg.query("SELECT * FROM auth.users ORDER BY created_at LIMIT $1 OFFSET $2", [perPage, (page - 1) * perPage])).rows;
      const last = Math.max(1, Math.ceil(total / perPage));
      const links = [];
      if (page < last) links.push(`</admin/users?page=${page + 1}&per_page=${perPage}>; rel="next"`);
      links.push(`</admin/users?page=${last}&per_page=${perPage}>; rel="last"`);
      return json(200, { users: rows.map(userJson), aud: "authenticated" }, { "x-total-count": String(total), link: links.join(", ") });
    }
    if (route === "/users" && method === "POST") {
      const body = (await request.json().catch(() => ({}))) ?? {};
      return json(200, userJson(await this.createUser(body)));
    }
    const m = /^\/users\/([0-9a-f-]{36})$/i.exec(route);
    if (m) {
      const id = m[1];
      if (method === "GET") {
        const user = await this.getUser(id);
        if (!user) throw new ApiError(404, "user_not_found", "User not found");
        return json(200, userJson(user));
      }
      if (method === "PUT") {
        const body = (await request.json().catch(() => ({}))) ?? {};
        return json(200, userJson(await this.applyUserUpdate(id, body)));
      }
      if (method === "DELETE") {
        const user = await this.getUser(id);
        if (!user) throw new ApiError(404, "user_not_found", "User not found");
        await this.db.system((tx) => tx.query("DELETE FROM auth.users WHERE id = $1", [id]));
        return json(200, userJson(user));
      }
    }
    if (route === ONE_TIME_LINK_ROUTE && method === "POST") {
      const body = (await request.json().catch(() => ({}))) ?? {};
      return json(200, await createOneTimeLink(this, body));
    }
    throw new ApiError(404, "not_found", "Not found");
  }
}
