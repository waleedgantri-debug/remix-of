// Local database: Postgres (PGlite) stored on disk, with the same schema as the cloud app.
import fs from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import { uuid_ossp } from "@electric-sql/pglite/contrib/uuid_ossp";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const ROLES = new Set(["anon", "authenticated", "service_role"]);

// Request filters arrive as text (e.g. active=eq.true); let Postgres parse them like the hosted API does.
const BOOL_OID = 16;
const SERIALIZERS = {
  [BOOL_OID]: (v) => (typeof v === "boolean" ? (v ? "t" : "f") : String(v)),
};

/** Opens the on-disk database with the extensions the schema uses. */
export function openPglite(dataDir, extra = {}) {
  return PGlite.create({ dataDir, extensions: { pg_trgm, uuid_ossp, pgcrypto }, serializers: SERIALIZERS, ...extra });
}

export class LocalDatabase {
  constructor(pg) {
    this.pg = pg;
    this.fks = [];
    this.tables = new Map();
    this.functions = new Map();
  }

  static async open({ dataDir, schemaDir, log = console, onOpen }) {
    fs.mkdirSync(dataDir, { recursive: true });
    const pg = await openPglite(dataDir);
    onOpen?.(pg);
    const db = new LocalDatabase(pg);
    await db.migrate(schemaDir, log);
    await db.loadMetadata();
    return db;
  }

  async migrate(schemaDir, log) {
    await this.pg.exec(
      "CREATE SCHEMA IF NOT EXISTS _desktop; CREATE TABLE IF NOT EXISTS _desktop.migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now());",
    );
    const done = new Set((await this.pg.query("SELECT name FROM _desktop.migrations")).rows.map((r) => r.name));
    const files = fs.readdirSync(schemaDir).filter((f) => f.endsWith(".sql")).sort();
    for (const file of files) {
      if (done.has(file)) continue;
      const sql = fs.readFileSync(path.join(schemaDir, file), "utf8");
      await this.pg.transaction(async (tx) => {
        await tx.exec(sql);
        await tx.query("INSERT INTO _desktop.migrations (name) VALUES ($1)", [file]);
      });
      await this.pg.exec("RESET search_path");
      log.info?.(`[db] applied ${file}`);
    }
  }

  async loadMetadata() {
    const fk = await this.pg.query(`
      SELECT c.conname, src.relname AS from_table, dst.relname AS to_table,
        (SELECT array_agg(a.attname ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY k(attnum, ord)
           JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum) AS from_cols,
        (SELECT array_agg(a.attname ORDER BY k.ord) FROM unnest(c.confkey) WITH ORDINALITY k(attnum, ord)
           JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.attnum) AS to_cols
      FROM pg_constraint c
      JOIN pg_class src ON src.oid = c.conrelid JOIN pg_namespace sn ON sn.oid = src.relnamespace
      JOIN pg_class dst ON dst.oid = c.confrelid JOIN pg_namespace dn ON dn.oid = dst.relnamespace
      WHERE c.contype = 'f' AND sn.nspname = 'public' AND dn.nspname = 'public'`);
    this.fks = fk.rows;
    const cols = await this.pg.query(`
      SELECT c.relname AS table_name,
        array_agg(a.attname ORDER BY a.attnum) AS columns,
        (SELECT array_agg(a2.attname ORDER BY k.ord) FROM pg_index i CROSS JOIN LATERAL unnest(i.indkey::int2[]) WITH ORDINALITY k(attnum, ord)
           JOIN pg_attribute a2 ON a2.attrelid = i.indrelid AND a2.attnum = k.attnum
           WHERE i.indrelid = c.oid AND i.indisprimary) AS pk
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
      WHERE n.nspname = 'public' AND c.relkind IN ('r', 'v', 'm')
      GROUP BY c.oid, c.relname`);
    this.tables = new Map(cols.rows.map((r) => [r.table_name, { columns: r.columns, pk: r.pk ?? [] }]));
    const fns = await this.pg.query(`
      SELECT p.proname, p.proretset, p.prorettype::regtype::text AS rettype, t.typtype, t.typtype = 'c' OR p.prorettype = 'record'::regtype AS composite,
        coalesce(p.proargnames, '{}') AS argnames, coalesce(p.proargmodes::text[], '{}') AS argmodes,
        (SELECT coalesce(array_agg(format_type(x, NULL) ORDER BY o), '{}') FROM unnest(coalesce(p.proallargtypes, p.proargtypes::oid[])) WITH ORDINALITY u(x, o)) AS argtypes,
        p.pronargdefaults
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace JOIN pg_type t ON t.oid = p.prorettype
      WHERE n.nspname = 'public' AND p.prokind = 'f'`);
    this.functions = new Map();
    for (const f of fns.rows) {
      const list = this.functions.get(f.proname) ?? [];
      const args = [];
      f.argtypes.forEach((type, i) => {
        const mode = f.argmodes[i] ?? "i";
        if (mode === "i" || mode === "b" || mode === "v") args.push({ name: f.argnames[i] ?? "", type });
      });
      list.push({
        name: f.proname,
        retset: f.proretset,
        rettype: f.rettype,
        composite: f.composite || f.argmodes.includes("t") || f.argmodes.includes("o"),
        args,
        defaults: f.pronargdefaults,
      });
      this.functions.set(f.proname, list);
    }
  }

  /** Runs fn inside one transaction as the request's database role, like the hosted API does. */
  async asRole(claims, fn) {
    const role = ROLES.has(claims?.role) ? claims.role : "anon";
    return this.pg.transaction(async (tx) => {
      await tx.exec(`SET LOCAL ROLE ${role}; SET LOCAL search_path TO public, extensions;`);
      await tx.query(
        "SELECT set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true), set_config('request.jwt.claim.role', $3, true)",
        [JSON.stringify(claims ?? { role }), claims?.sub ?? "", role],
      );
      return fn(tx, role);
    });
  }

  /** Privileged work done by the local platform itself (auth, storage bookkeeping). */
  async system(fn) {
    return this.pg.transaction(async (tx) => {
      await tx.exec("SET LOCAL search_path TO public, extensions;");
      return fn(tx);
    });
  }

  async close() {
    await this.pg.close();
  }
}
