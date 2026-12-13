// Local implementation of the REST data API the app's database client talks to.
import { ApiError, json, rawJson, pgError } from "./util.mjs";

const RESERVED = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);
const ident = (name) => `"${String(name).replace(/"/g, '""')}"`;

// ---------- parsing ----------

function splitTopLevel(input, sep = ",") {
  const out = [];
  let depth = 0;
  let quote = false;
  let cur = "";
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '"' && input[i - 1] !== "\\") quote = !quote;
    if (!quote) {
      if (ch === "(") depth++;
      else if (ch === ")") depth--;
      else if (ch === sep && depth === 0) {
        out.push(cur);
        cur = "";
        continue;
      }
    }
    cur += ch;
  }
  if (cur.length) out.push(cur);
  return out;
}

export function parseSelect(input) {
  const items = [];
  for (const raw of splitTopLevel(input ?? "*")) {
    let part = raw.trim();
    if (!part) continue;
    if (part.startsWith("...")) part = part.slice(3);
    const embed = /^(?:([\w$]+):)?([\w$]+)((?:![\w$]+)*)\(([\s\S]*)\)$/.exec(part);
    if (embed) {
      const hints = embed[3].split("!").filter(Boolean);
      items.push({
        type: "embed",
        alias: embed[1] ?? embed[2],
        name: embed[2],
        inner: hints.includes("inner"),
        hint: hints.find((h) => h !== "inner" && h !== "left") ?? null,
        children: parseSelect(embed[4] || "*"),
      });
      continue;
    }
    if (part === "*") {
      items.push({ type: "star" });
      continue;
    }
    const m = /^(?:([\w$]+):)?([\w$]+)((?:->>?[\w$-]+)*)(?:::([\w\s[\]]+))?$/.exec(part);
    if (!m) throw new ApiError(400, "PGRST100", `failed to parse select parameter (${part})`);
    const path = m[3] ? [...m[3].matchAll(/(->>?)([\w$-]+)/g)].map((x) => ({ op: x[1], key: x[2] })) : [];
    items.push({
      type: "col",
      name: m[2],
      alias: m[1] ?? (path.length ? path[path.length - 1].key : m[2]),
      path,
      cast: m[4]?.trim() ?? null,
    });
  }
  return items;
}

function columnExpr(alias, name, path = []) {
  let expr = `${alias}.${ident(name)}`;
  for (const p of path) expr += `${p.op}'${p.key.replace(/'/g, "''")}'`;
  return expr;
}

function parseColumnRef(ref) {
  const m = /^([\w$]+)((?:->>?[\w$-]+)*)$/.exec(ref);
  if (!m) throw new ApiError(400, "PGRST100", `failed to parse filter (${ref})`);
  const path = m[2] ? [...m[2].matchAll(/(->>?)([\w$-]+)/g)].map((x) => ({ op: x[1], key: x[2] })) : [];
  return { name: m[1], path };
}

function unquote(v) {
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) return v.slice(1, -1).replace(/\\"/g, '"');
  return v;
}

function parseList(value) {
  const m = /^\(([\s\S]*)\)$/.exec(value);
  if (!m) throw new ApiError(400, "PGRST100", `failed to parse list (${value})`);
  if (m[1] === "") return [];
  return splitTopLevel(m[1]).map((v) => unquote(v.trim()));
}

class Params {
  constructor() {
    this.values = [];
  }
  add(v) {
    this.values.push(v);
    return `$${this.values.length}`;
  }
}

/** Builds a SQL condition from one PostgREST filter: column, "op.value". */
function buildCondition(alias, column, expression, params) {
  let negate = false;
  let rest = expression;
  if (rest.startsWith("not.")) {
    negate = true;
    rest = rest.slice(4);
  }
  const dot = rest.indexOf(".");
  const op = dot === -1 ? rest : rest.slice(0, dot);
  const value = dot === -1 ? "" : rest.slice(dot + 1);
  const { name, path } = parseColumnRef(column);
  const col = columnExpr(alias, name, path);
  let sql;
  const cmp = { eq: "=", neq: "<>", gt: ">", gte: ">=", lt: "<", lte: "<=" };
  if (op in cmp) sql = `${col} ${cmp[op]} ${params.add(unquote(value))}`;
  else if (op === "like" || op === "ilike") sql = `${col}::text ${op.toUpperCase()} ${params.add(unquote(value).replace(/\*/g, "%"))}`;
  else if (op === "match") sql = `${col}::text ~ ${params.add(unquote(value))}`;
  else if (op === "imatch") sql = `${col}::text ~* ${params.add(unquote(value))}`;
  else if (op === "is") {
    const v = value.toLowerCase();
    if (!["null", "true", "false", "unknown", "not_null"].includes(v)) throw new ApiError(400, "PGRST100", `invalid is value (${value})`);
    sql = v === "not_null" ? `${col} IS NOT NULL` : `${col} IS ${v.toUpperCase()}`;
  } else if (op === "isdistinct") sql = `${col} IS DISTINCT FROM ${params.add(unquote(value))}`;
  else if (op === "in") {
    const list = parseList(value);
    sql = list.length ? `${col} IN (${list.map((v) => params.add(v)).join(", ")})` : "false";
  } else if (op === "cs" || op === "cd" || op === "ov") {
    const sym = { cs: "@>", cd: "<@", ov: "&&" }[op];
    const v = value.startsWith("(") ? `{${parseList(value).map((x) => `"${x.replace(/"/g, '\\"')}"`).join(",")}}` : value;
    sql = `${col} ${sym} ${params.add(v)}`;
  } else if (["fts", "plfts", "phfts", "wfts"].includes(op)) {
    const fn = { fts: "to_tsquery", plfts: "plainto_tsquery", phfts: "phraseto_tsquery", wfts: "websearch_to_tsquery" }[op];
    sql = `${col} @@ ${fn}(${params.add(unquote(value))})`;
  } else {
    // A bare value after a known column, e.g. order modifiers, is rejected like the hosted API does.
    throw new ApiError(400, "PGRST100", `unknown operator (${op})`);
  }
  return negate ? `NOT (${sql})` : sql;
}

/** Parses or=(...) / and=(...) logic trees. */
function buildLogic(alias, kind, value, params, negate = false) {
  const parts = parseList(value);
  const conds = parts.map((p) => {
    const nested = /^(not\.)?(and|or)(\([\s\S]*\))$/.exec(p);
    if (nested) return buildLogic(alias, nested[2], nested[3], params, Boolean(nested[1]));
    const dot = p.indexOf(".");
    if (dot === -1) throw new ApiError(400, "PGRST100", `failed to parse logic tree (${p})`);
    return buildCondition(alias, p.slice(0, dot), p.slice(dot + 1), params);
  });
  if (!conds.length) return "true";
  const sql = `(${conds.join(kind === "or" ? " OR " : " AND ")})`;
  return negate ? `NOT ${sql}` : sql;
}

/** Splits query parameters into filters, order, limits for the root and each embedded path. */
function collectQuery(searchParams) {
  const scopes = new Map();
  const scope = (key) => {
    if (!scopes.has(key)) scopes.set(key, { filters: [], order: null, limit: null, offset: null });
    return scopes.get(key);
  };
  scope("");
  for (const [key, value] of searchParams) {
    let base = key;
    let prefix = "";
    const lastDot = key.lastIndexOf(".");
    const tail = lastDot === -1 ? key : key.slice(lastDot + 1);
    if (lastDot !== -1 && !key.includes("->")) {
      prefix = key.slice(0, lastDot);
      base = tail;
    }
    if (prefix === "" && (key === "select" || key === "on_conflict" || key === "columns")) continue;
    const s = scope(prefix);
    if (base === "order") s.order = value;
    else if (base === "limit") s.limit = Number(value);
    else if (base === "offset") s.offset = Number(value);
    else if (base === "or" || base === "and" || base === "not.or" || base === "not.and") s.filters.push({ logic: base, value });
    else if (!RESERVED.has(base)) s.filters.push({ column: base, value });
  }
  return scopes;
}

function buildWhere(alias, scopeInfo, params) {
  if (!scopeInfo) return [];
  return scopeInfo.filters.map((f) => {
    if (f.logic) {
      const negate = f.logic.startsWith("not.");
      return buildLogic(alias, negate ? f.logic.slice(4) : f.logic, f.value, params, negate);
    }
    return buildCondition(alias, f.column, f.value, params);
  });
}

function buildOrder(alias, order) {
  if (!order) return "";
  const parts = splitTopLevel(order).map((p) => {
    const bits = p.trim().split(".");
    let dir = "";
    let nulls = "";
    const colBits = [];
    for (const b of bits) {
      if (b === "asc" || b === "desc") dir = b.toUpperCase();
      else if (b === "nullsfirst") nulls = "NULLS FIRST";
      else if (b === "nullslast") nulls = "NULLS LAST";
      else colBits.push(b);
    }
    const { name, path } = parseColumnRef(colBits.join("."));
    return [columnExpr(alias, name, path), dir, nulls].filter(Boolean).join(" ");
  });
  return parts.length ? ` ORDER BY ${parts.join(", ")}` : "";
}

// ---------- SQL generation ----------

class QueryBuilder {
  constructor(db) {
    this.db = db;
    this.aliasCount = 0;
  }
  nextAlias() {
    return `t${this.aliasCount++}`;
  }

  relation(parent, embed) {
    const child = embed.name;
    const candidates = [];
    for (const fk of this.db.fks) {
      if (embed.hint && fk.conname !== embed.hint && !fk.from_cols.includes(embed.hint)) continue;
      if (fk.from_table === parent && fk.to_table === child) candidates.push({ kind: "one", fk });
      else if (fk.from_table === child && fk.to_table === parent) candidates.push({ kind: "many", fk });
    }
    if (!candidates.length) {
      // Embedding by foreign-key column name, e.g. customer_id(name).
      const byCol = this.db.fks.find((fk) => fk.from_table === parent && fk.from_cols.includes(child));
      if (byCol) return { kind: "one", fk: byCol, table: byCol.to_table };
      throw new ApiError(400, "PGRST200", `Could not find a relationship between '${parent}' and '${child}' in the schema cache`);
    }
    const chosen = candidates[0];
    return { ...chosen, table: child };
  }

  /** Select list for one level, with embedded resources as correlated subqueries. */
  selectList(table, alias, items, scopes, path, params, whereOut) {
    const cols = [];
    for (const item of items) {
      if (item.type === "star") cols.push(`${alias}.*`);
      else if (item.type === "col") {
        let expr = columnExpr(alias, item.name, item.path);
        if (item.cast) expr = `(${expr})::${item.cast}`;
        cols.push(`${expr} AS ${ident(item.alias)}`);
      } else {
        const rel = this.relation(table, item);
        const childAlias = this.nextAlias();
        const childPath = path ? `${path}.${item.alias}` : item.alias;
        const altPath = path ? `${path}.${item.name}` : item.name;
        const scopeInfo = scopes.get(childPath) ?? scopes.get(altPath);
        const join = rel.kind === "one"
          ? rel.fk.from_cols.map((c, i) => `${childAlias}.${ident(rel.fk.to_cols[i])} = ${alias}.${ident(c)}`)
          : rel.fk.from_cols.map((c, i) => `${childAlias}.${ident(c)} = ${alias}.${ident(rel.fk.to_cols[i])}`);
        const conds = [...join, ...buildWhere(childAlias, scopeInfo, params)];
        const innerWhere = [];
        const list = this.selectList(rel.table, childAlias, item.children, scopes, childPath, params, innerWhere);
        conds.push(...innerWhere);
        const from = `public.${ident(rel.table)} ${childAlias}`;
        const where = ` WHERE ${conds.join(" AND ")}`;
        if (rel.kind === "one") {
          cols.push(`(SELECT row_to_json(_e) FROM (SELECT ${list} FROM ${from}${where} LIMIT 1) _e) AS ${ident(item.alias)}`);
        } else {
          const order = buildOrder(childAlias, scopeInfo?.order);
          const limit = scopeInfo?.limit != null ? ` LIMIT ${Number(scopeInfo.limit)}` : "";
          const offset = scopeInfo?.offset != null ? ` OFFSET ${Number(scopeInfo.offset)}` : "";
          cols.push(`coalesce((SELECT json_agg(_e) FROM (SELECT ${list} FROM ${from}${where}${order}${limit}${offset}) _e), '[]'::json) AS ${ident(item.alias)}`);
        }
        const hasFilters = Boolean(scopeInfo?.filters.length) || innerWhere.length > 0;
        if (item.inner || (rel.kind === "one" && hasFilters && item.inner)) {
          whereOut.push(`EXISTS (SELECT 1 FROM ${from}${where})`);
        } else if (hasFilters && rel.kind === "one" && false) {
          whereOut.push(`EXISTS (SELECT 1 FROM ${from}${where})`);
        }
      }
    }
    return cols.length ? cols.join(", ") : `${alias}.*`;
  }
}

// ---------- request handling ----------

function preferences(request) {
  const prefer = request.headers.get("prefer") ?? "";
  const map = {};
  for (const part of prefer.split(",")) {
    const [k, v] = part.trim().split("=");
    if (k) map[k] = v ?? true;
  }
  return map;
}

function wantsObject(request) {
  return (request.headers.get("accept") ?? "").includes("application/vnd.pgrst.object+json");
}

function singleOrError(rows) {
  if (rows.length !== 1) {
    throw new ApiError(406, "PGRST116", "JSON object requested, multiple (or no) rows returned", `The result contains ${rows.length} rows`);
  }
  return rows[0];
}

function respondRows(request, status, rows, headers = {}) {
  if (wantsObject(request)) return json(status, singleOrError(rows), headers);
  return json(status, rows, headers);
}

function assertTable(db, table) {
  if (!db.tables.has(table)) {
    throw new ApiError(404, "PGRST205", `Could not find the table 'public.${table}' in the schema cache`);
  }
}

async function handleRead(db, tx, request, url, table, role) {
  const qb = new QueryBuilder(db);
  const params = new Params();
  const scopes = collectQuery(url.searchParams);
  const root = scopes.get("");
  const alias = qb.nextAlias();
  const where = buildWhere(alias, root, params);
  const extraWhere = [];
  const list = qb.selectList(table, alias, parseSelect(url.searchParams.get("select") ?? "*"), scopes, "", params, extraWhere);
  const allWhere = [...where, ...extraWhere];
  const whereSql = allWhere.length ? ` WHERE ${allWhere.join(" AND ")}` : "";
  const order = buildOrder(alias, root.order);
  const limit = root.limit != null && Number.isFinite(root.limit) ? ` LIMIT ${root.limit}` : "";
  const offsetN = root.offset != null && Number.isFinite(root.offset) ? root.offset : 0;
  const offset = offsetN ? ` OFFSET ${offsetN}` : "";
  const prefer = preferences(request);
  const headers = {};
  let count = null;
  if (prefer.count) {
    const countParams = new Params();
    const qb2 = new QueryBuilder(db);
    const a2 = qb2.nextAlias();
    const w2 = buildWhere(a2, root, countParams);
    const ew2 = [];
    qb2.selectList(table, a2, parseSelect(url.searchParams.get("select") ?? "*"), scopes, "", countParams, ew2);
    const all2 = [...w2, ...ew2];
    const res = await tx.query(`SELECT count(*)::bigint AS n FROM public.${ident(table)} ${a2}${all2.length ? ` WHERE ${all2.join(" AND ")}` : ""}`, countParams.values);
    count = Number(res.rows[0].n);
  }
  if (request.method === "HEAD") {
    headers["content-range"] = `*/${count ?? "*"}`;
    return new Response(null, { status: 200, headers });
  }
  const sql = `SELECT coalesce(json_agg(_r), '[]'::json)::text AS body FROM (SELECT ${list} FROM public.${ident(table)} ${alias}${whereSql}${order}${limit}${offset}) _r`;
  const res = await tx.query(sql, params.values);
  const rows = JSON.parse(res.rows[0].body);
  const end = offsetN + rows.length - 1;
  headers["content-range"] = `${rows.length ? `${offsetN}-${end}` : "*"}/${count ?? "*"}`;
  return respondRows(request, 200, rows, headers);
}

function representation(db, table, cteSql, request, url, params, prefer) {
  if (prefer.return !== "representation") return { sql: `${cteSql} SELECT count(*)::bigint AS n FROM _w`, minimal: true };
  const qb = new QueryBuilder(db);
  const alias = qb.nextAlias();
  const scopes = collectQuery(new URLSearchParams([...url.searchParams].filter(([k]) => k.includes("."))));
  const extra = [];
  const list = qb.selectList(table, alias, parseSelect(url.searchParams.get("select") ?? "*"), scopes, "", params, extra);
  return {
    sql: `${cteSql} SELECT coalesce(json_agg(_r), '[]'::json)::text AS body FROM (SELECT ${list} FROM _w ${alias}${extra.length ? ` WHERE ${extra.join(" AND ")}` : ""}) _r`,
    minimal: false,
  };
}

async function runWrite(tx, request, built, params, status, prefer) {
  const res = await tx.query(built.sql, params.values);
  if (built.minimal) {
    const n = Number(res.rows[0]?.n ?? 0);
    const headers = prefer.count ? { "content-range": `*/${n}` } : {};
    return new Response(null, { status: status === 201 ? 201 : 204, headers });
  }
  const rows = JSON.parse(res.rows[0].body);
  return respondRows(request, status, rows);
}

async function handleInsert(db, tx, request, url, table) {
  const body = await request.json().catch(() => {
    throw new ApiError(400, "PGRST102", "Empty or invalid json");
  });
  const rows = Array.isArray(body) ? body : [body];
  const prefer = preferences(request);
  const params = new Params();
  const meta = db.tables.get(table);
  let keys;
  const columnsParam = url.searchParams.get("columns");
  if (columnsParam) keys = columnsParam.split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
  else keys = [...new Set(rows.flatMap((r) => Object.keys(r ?? {})))];
  keys = keys.filter((k) => meta.columns.includes(k) || (() => { throw new ApiError(400, "PGRST204", `Could not find the '${k}' column of '${table}' in the schema cache`); })());
  if (!rows.length) return respondRows(request, 201, []);
  const target = `public.${ident(table)}`;
  let insert;
  if (!keys.length) {
    insert = rows.length === 1
      ? `INSERT INTO ${target} DEFAULT VALUES`
      : `INSERT INTO ${target} SELECT FROM generate_series(1, ${rows.length})`;
    if (rows.length > 1) insert = `INSERT INTO ${target} (${ident(meta.columns[0])}) SELECT DEFAULT`;
  } else {
    const cols = keys.map(ident).join(", ");
    const missingDefault = prefer.missing === "default";
    if (missingDefault) {
      // Rows that omit a key take the column default: insert each row shape separately.
      insert = null;
    }
    insert = `INSERT INTO ${target} (${cols}) SELECT ${cols} FROM json_populate_recordset(null::${target}, ${params.add(JSON.stringify(rows))}::json)`;
  }
  const resolution = prefer.resolution;
  if (resolution) {
    const conflict = (url.searchParams.get("on_conflict") ?? meta.pk.join(",")).split(",").map((c) => c.trim()).filter(Boolean);
    const updates = keys.filter((k) => !conflict.includes(k));
    if (resolution === "ignore-duplicates" || !updates.length) insert += ` ON CONFLICT (${conflict.map(ident).join(", ")}) DO NOTHING`;
    else insert += ` ON CONFLICT (${conflict.map(ident).join(", ")}) DO UPDATE SET ${updates.map((k) => `${ident(k)} = EXCLUDED.${ident(k)}`).join(", ")}`;
  }
  const built = representation(db, table, `WITH _w AS (${insert} RETURNING *)`, request, url, params, prefer);
  if (built.minimal) built.sql = `WITH _w AS (${insert} RETURNING 1) SELECT count(*)::bigint AS n FROM _w`;
  return runWrite(tx, request, built, params, 201, prefer);
}

async function handleUpdate(db, tx, request, url, table) {
  const body = (await request.json().catch(() => ({}))) ?? {};
  const prefer = preferences(request);
  const params = new Params();
  const meta = db.tables.get(table);
  const keys = Object.keys(body).filter((k) => {
    if (!meta.columns.includes(k)) throw new ApiError(400, "PGRST204", `Could not find the '${k}' column of '${table}' in the schema cache`);
    return true;
  });
  const alias = "t_upd";
  const scopes = collectQuery(url.searchParams);
  const where = buildWhere(alias, scopes.get(""), params);
  if (!keys.length) {
    return prefer.return === "representation" ? respondRows(request, 200, []) : new Response(null, { status: 204 });
  }
  const target = `public.${ident(table)}`;
  const cols = keys.map(ident).join(", ");
  const set = keys.length === 1
    ? `${ident(keys[0])} = (SELECT ${ident(keys[0])} FROM json_populate_record(null::${target}, ${params.add(JSON.stringify(body))}::json))`
    : `(${cols}) = (SELECT ${cols} FROM json_populate_record(null::${target}, ${params.add(JSON.stringify(body))}::json))`;
  const update = `UPDATE ${target} AS ${alias} SET ${set}${where.length ? ` WHERE ${where.join(" AND ")}` : ""}`;
  const built = representation(db, table, `WITH _w AS (${update} RETURNING ${alias}.*)`, request, url, params, prefer);
  if (built.minimal) built.sql = `WITH _w AS (${update} RETURNING 1) SELECT count(*)::bigint AS n FROM _w`;
  return runWrite(tx, request, built, params, 200, prefer);
}

async function handleDelete(db, tx, request, url, table) {
  const prefer = preferences(request);
  const params = new Params();
  const alias = "t_del";
  const where = buildWhere(alias, collectQuery(url.searchParams).get(""), params);
  const del = `DELETE FROM public.${ident(table)} AS ${alias}${where.length ? ` WHERE ${where.join(" AND ")}` : ""}`;
  const built = representation(db, table, `WITH _w AS (${del} RETURNING ${alias}.*)`, request, url, params, prefer);
  if (built.minimal) built.sql = `WITH _w AS (${del} RETURNING 1) SELECT count(*)::bigint AS n FROM _w`;
  return runWrite(tx, request, built, params, 200, prefer);
}

function argExpression(arg, param) {
  const key = `'${arg.name.replace(/'/g, "''")}'`;
  const type = arg.type;
  if (type === "json" || type === "jsonb") return `(${param}::json -> ${key})::${type}`;
  if (type.endsWith("[]")) {
    return `(CASE WHEN json_typeof(${param}::json -> ${key}) = 'array' THEN coalesce((SELECT array_agg(x) FROM json_array_elements_text(${param}::json -> ${key}) x), '{}') ELSE NULL END)::${type}`;
  }
  return `(${param}::json ->> ${key})::${type}`;
}

async function handleRpc(db, tx, request, url, name) {
  const overloads = db.functions.get(name);
  if (!overloads) throw new ApiError(404, "PGRST202", `Could not find the function public.${name} in the schema cache`);
  let args = {};
  if (request.method === "GET" || request.method === "HEAD") {
    for (const [k, v] of url.searchParams) if (!RESERVED.has(k)) args[k] = v;
  } else {
    args = (await request.json().catch(() => ({}))) ?? {};
  }
  const given = Object.keys(args);
  const fn = overloads.find((f) => {
    const names = f.args.map((a) => a.name);
    const required = f.args.slice(0, f.args.length - f.defaults).map((a) => a.name);
    return given.every((g) => names.includes(g)) && required.every((r) => given.includes(r));
  }) ?? (overloads.length === 1 && overloads[0].args.length === 1 && !given.includes(overloads[0].args[0].name) ? overloads[0] : null);
  if (!fn) throw new ApiError(404, "PGRST202", `Could not find the function public.${name}(${given.join(", ")}) in the schema cache`);
  const params = new Params();
  // A single unnamed json argument receives the whole body.
  let call;
  if (fn.args.length === 1 && !given.includes(fn.args[0].name) && ["json", "jsonb"].includes(fn.args[0].type)) {
    call = `public.${ident(name)}(${params.add(JSON.stringify(args))}::${fn.args[0].type})`;
  } else {
    const p = params.add(JSON.stringify(args));
    const parts = fn.args.filter((a) => given.includes(a.name)).map((a) => `${ident(a.name)} => ${argExpression(a, p)}`);
    call = `public.${ident(name)}(${parts.join(", ")})`;
  }
  let sql;
  if (fn.retset && fn.composite) sql = `SELECT coalesce(json_agg(_r), '[]'::json)::text AS body FROM ${call} _r`;
  else if (fn.retset) sql = `SELECT coalesce(json_agg(_r.v), '[]'::json)::text AS body FROM ${call} AS _r(v)`;
  else if (fn.rettype === "void") sql = `SELECT ${call}, 'null' AS body`;
  else if (fn.composite) sql = `SELECT CASE WHEN _r IS NULL THEN 'null' ELSE row_to_json(_r)::text END AS body FROM ${call} _r`;
  else sql = `SELECT to_json(${call})::text AS body`;
  const res = await tx.query(sql, params.values);
  if (fn.rettype === "void") return new Response(null, { status: 204 });
  const text = res.rows[0]?.body ?? "null";
  if (wantsObject(request)) {
    const value = JSON.parse(text);
    if (Array.isArray(value)) return json(200, singleOrError(value));
    return rawJson(200, text);
  }
  return rawJson(200, text);
}

export async function handleRest(db, request, url, claims, notify) {
  const rest = url.pathname.replace(/^\/rest\/v1\/?/, "");
  const role = claims.role;
  try {
    return await db.asRole(claims, async (tx) => {
      if (rest.startsWith("rpc/")) return handleRpc(db, tx, request, url, decodeURIComponent(rest.slice(4)));
      const table = decodeURIComponent(rest.split("/")[0]);
      if (!table) return json(200, { swagger: "2.0" });
      assertTable(db, table);
      switch (request.method) {
        case "GET":
        case "HEAD":
          return handleRead(db, tx, request, url, table, role);
        case "POST":
          return handleInsert(db, tx, request, url, table);
        case "PATCH":
          return handleUpdate(db, tx, request, url, table);
        case "DELETE":
          return handleDelete(db, tx, request, url, table);
        default:
          throw new ApiError(405, "PGRST117", `Unsupported HTTP method: ${request.method}`);
      }
    });
  } catch (error) {
    if (error instanceof ApiError) {
      return json(error.status, { code: error.code, message: error.message, details: error.details, hint: null });
    }
    return pgError(error, role);
  } finally {
    notify?.();
  }
}
