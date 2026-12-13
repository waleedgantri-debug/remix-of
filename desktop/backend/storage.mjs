// Local file storage compatible with the app's storage client; files live on disk, records in storage.objects.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ApiError, json, signJwt, verifyJwt } from "./util.mjs";

const MIME = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
  ".svg": "image/svg+xml", ".json": "application/json", ".pdf": "application/pdf", ".txt": "text/plain",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ".csv": "text/csv",
};

export class LocalStorage {
  constructor(db, { root, secret, publicUrl }) {
    this.db = db;
    this.root = root;
    this.secret = secret;
    this.publicUrl = publicUrl;
    fs.mkdirSync(root, { recursive: true });
  }

  filePath(bucket, name) {
    const base = path.resolve(this.root, bucket);
    const full = path.resolve(base, name);
    if (!full.startsWith(base + path.sep)) throw new ApiError(400, "InvalidKey", "Invalid key");
    return full;
  }

  async bucket(id) {
    const res = await this.db.pg.query("SELECT * FROM storage.buckets WHERE id = $1", [id]);
    if (!res.rows[0]) throw new ApiError(404, "NoSuchBucket", "Bucket not found");
    return res.rows[0];
  }

  serveFile(bucket, name, meta) {
    const file = this.filePath(bucket, name);
    if (!fs.existsSync(file)) throw new ApiError(404, "not_found", "Object not found");
    const type = meta?.mimetype ?? MIME[path.extname(name).toLowerCase()] ?? "application/octet-stream";
    return new Response(fs.readFileSync(file), {
      status: 200,
      headers: { "content-type": type, "cache-control": meta?.cacheControl ? `max-age=${meta.cacheControl}` : "no-cache" },
    });
  }

  async readBody(request) {
    const type = request.headers.get("content-type") ?? "";
    if (type.startsWith("multipart/form-data")) {
      const form = await request.formData();
      let file = null;
      let cacheControl = null;
      for (const [key, value] of form) {
        if (typeof value === "object" && value !== null && "arrayBuffer" in value) file = value;
        else if (key === "cacheControl") cacheControl = String(value);
      }
      if (!file) throw new ApiError(400, "InvalidRequest", "No file");
      return { bytes: Buffer.from(await file.arrayBuffer()), mimetype: file.type || "application/octet-stream", cacheControl };
    }
    return {
      bytes: Buffer.from(await request.arrayBuffer()),
      mimetype: type || "application/octet-stream",
      cacheControl: request.headers.get("cache-control")?.replace("max-age=", "") ?? null,
    };
  }

  async handle(request, url, claims) {
    const route = url.pathname.replace(/^\/storage\/v1/, "");
    try {
      return await this.route(request, url, route, claims);
    } catch (error) {
      if (error instanceof ApiError) return json(error.status, { statusCode: String(error.status), error: error.code, message: error.message });
      const status = error?.code === "42501" ? 403 : error?.code === "23505" ? 409 : 400;
      return json(status, { statusCode: String(status), error: status === 403 ? "Unauthorized" : "Error", message: error?.message ?? String(error) });
    }
  }

  async route(request, url, route, claims) {
    const method = request.method;
    let m;
    if ((m = /^\/object\/public\/([^/]+)\/(.+)$/.exec(route)) && (method === "GET" || method === "HEAD")) {
      const bucket = await this.bucket(m[1]);
      if (!bucket.public) throw new ApiError(400, "not_found", "Object not found");
      const name = decodeURIComponent(m[2]);
      const meta = (await this.db.pg.query("SELECT metadata FROM storage.objects WHERE bucket_id = $1 AND name = $2", [m[1], name])).rows[0]?.metadata;
      return this.serveFile(m[1], name, meta);
    }
    if ((m = /^\/object\/sign\/([^/]+)\/(.+)$/.exec(route))) {
      const bucket = m[1];
      const name = decodeURIComponent(m[2]);
      if (method === "GET") {
        const claimsTok = verifyJwt(url.searchParams.get("token"), this.secret);
        if (!claimsTok || claimsTok === "expired" || claimsTok.url !== `${bucket}/${name}`) throw new ApiError(400, "InvalidJWT", "Invalid signature");
        const meta = (await this.db.pg.query("SELECT metadata FROM storage.objects WHERE bucket_id = $1 AND name = $2", [bucket, name])).rows[0]?.metadata;
        const res = this.serveFile(bucket, name, meta);
        const download = url.searchParams.get("download");
        if (download !== null) res.headers.set("content-disposition", `attachment; filename="${encodeURIComponent(download || path.basename(name))}"`);
        return res;
      }
      if (method === "POST") {
        const body = (await request.json().catch(() => ({}))) ?? {};
        await this.assertVisible(claims, bucket, name);
        const exp = Math.floor(Date.now() / 1000) + Number(body.expiresIn ?? 60);
        const token = signJwt({ url: `${bucket}/${name}`, exp }, this.secret);
        return json(200, { signedURL: `/object/sign/${bucket}/${encodeURI(name)}?token=${token}` });
      }
    }
    if ((m = /^\/object\/list\/([^/]+)$/.exec(route)) && method === "POST") {
      const body = (await request.json().catch(() => ({}))) ?? {};
      const prefix = String(body.prefix ?? "").replace(/\/?$/, body.prefix ? "/" : "");
      const rows = await this.db.asRole(claims, (tx) =>
        tx.query(
          "SELECT id, name, metadata, created_at, updated_at FROM storage.objects WHERE bucket_id = $1 AND name LIKE $2 ORDER BY name LIMIT $3 OFFSET $4",
          [m[1], `${prefix}%`, Number(body.limit ?? 100), Number(body.offset ?? 0)],
        ),
      );
      const seen = new Set();
      const out = [];
      for (const r of rows.rows) {
        const rest = r.name.slice(prefix.length);
        const slash = rest.indexOf("/");
        if (slash !== -1) {
          const folder = rest.slice(0, slash);
          if (!seen.has(folder)) {
            seen.add(folder);
            out.push({ name: folder, id: null, updated_at: null, created_at: null, last_accessed_at: null, metadata: null });
          }
        } else if (!body.search || rest.includes(body.search)) {
          out.push({ name: rest, id: r.id, updated_at: r.updated_at, created_at: r.created_at, last_accessed_at: r.updated_at, metadata: r.metadata });
        }
      }
      return json(200, out);
    }
    if ((m = /^\/object\/([^/]+)$/.exec(route)) && method === "DELETE") {
      const body = (await request.json().catch(() => ({}))) ?? {};
      const prefixes = Array.isArray(body.prefixes) ? body.prefixes : [];
      const deleted = await this.db.asRole(claims, (tx) =>
        tx.query("DELETE FROM storage.objects WHERE bucket_id = $1 AND name = ANY($2::text[]) RETURNING *", [m[1], prefixes]),
      );
      for (const r of deleted.rows) fs.rmSync(this.filePath(m[1], r.name), { force: true });
      return json(200, deleted.rows.map((r) => ({ ...r, bucket_id: m[1] })));
    }
    if ((m = /^\/object\/(?:authenticated\/)?([^/]+)\/(.+)$/.exec(route))) {
      const bucket = m[1];
      const name = decodeURIComponent(m[2]);
      if (method === "GET" || method === "HEAD") {
        const row = await this.assertVisible(claims, bucket, name);
        return this.serveFile(bucket, name, row.metadata);
      }
      if (method === "POST" || method === "PUT") {
        await this.bucket(bucket);
        const upsert = method === "PUT" || request.headers.get("x-upsert") === "true";
        const { bytes, mimetype, cacheControl } = await this.readBody(request);
        const metadata = { size: bytes.length, mimetype, cacheControl: cacheControl ?? "3600", lastModified: new Date().toISOString() };
        // No RETURNING: like the hosted storage, writing a file needs only the insert/update rules.
        const id = crypto.randomUUID();
        const existing = (await this.db.pg.query("SELECT id FROM storage.objects WHERE bucket_id = $1 AND name = $2", [bucket, name])).rows[0];
        if (existing && !upsert) throw new ApiError(409, "Duplicate", "The resource already exists");
        await this.db.asRole(claims, async (tx) => {
          if (existing) {
            const res = await tx.query("UPDATE storage.objects SET metadata = $3::jsonb, updated_at = now() WHERE bucket_id = $1 AND name = $2", [bucket, name, JSON.stringify(metadata)]);
            if (!res.affectedRows) throw Object.assign(new Error("new row violates row-level security policy for table \"objects\""), { code: "42501" });
          } else {
            await tx.query("INSERT INTO storage.objects (id, bucket_id, name, owner, metadata) VALUES ($1, $2, $3, $4, $5::jsonb)", [id, bucket, name, claims.sub ?? null, JSON.stringify(metadata)]);
          }
        });
        const row = { id };
        const file = this.filePath(bucket, name);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const tmp = `${file}.tmp-${process.pid}`;
        fs.writeFileSync(tmp, bytes);
        fs.renameSync(tmp, file);
        return json(200, { Id: row?.id ?? null, Key: `${bucket}/${name}`, id: row?.id ?? null, path: name, fullPath: `${bucket}/${name}` });
      }
    }
    if (route === "/bucket" && method === "GET") {
      return json(200, (await this.db.pg.query("SELECT * FROM storage.buckets ORDER BY id")).rows);
    }
    throw new ApiError(404, "not_found", "Not found");
  }

  async assertVisible(claims, bucket, name) {
    const res = await this.db.asRole(claims, (tx) =>
      tx.query("SELECT id, metadata FROM storage.objects WHERE bucket_id = $1 AND name = $2", [bucket, name]),
    );
    if (!res.rows[0]) throw new ApiError(400, "not_found", "Object not found");
    return res.rows[0];
  }
}
