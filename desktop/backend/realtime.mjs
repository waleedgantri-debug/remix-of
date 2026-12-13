// Local live-update channel speaking the realtime client's protocol, fed by database change notifications.
import { WebSocketServer } from "ws";

export class LocalRealtime {
  constructor() {
    this.wss = new WebSocketServer({ noServer: true });
    this.clients = new Set();
    this.nextId = 1;
    this.wss.on("connection", (ws, req) => this.onConnection(ws, req));
  }

  handleUpgrade(req, socket, head) {
    this.wss.handleUpgrade(req, socket, head, (ws) => this.wss.emit("connection", ws, req));
  }

  onConnection(ws, req) {
    const vsn = new URL(req.url, "http://local").searchParams.get("vsn") ?? "1.0.0";
    const client = { ws, vsn, channels: new Map() };
    this.clients.add(client);
    ws.on("close", () => this.clients.delete(client));
    ws.on("error", () => this.clients.delete(client));
    ws.on("message", (raw, isBinary) => {
      if (isBinary) return;
      let msg;
      try {
        const data = JSON.parse(raw.toString());
        msg = Array.isArray(data)
          ? { join_ref: data[0], ref: data[1], topic: data[2], event: data[3], payload: data[4] }
          : data;
      } catch {
        return;
      }
      this.onMessage(client, msg);
    });
  }

  send(client, msg) {
    if (client.ws.readyState !== 1) return;
    const out = client.vsn.startsWith("2")
      ? JSON.stringify([msg.join_ref ?? null, msg.ref ?? null, msg.topic, msg.event, msg.payload])
      : JSON.stringify(msg);
    client.ws.send(out);
  }

  reply(client, msg, response = {}, status = "ok") {
    this.send(client, { join_ref: msg.join_ref, ref: msg.ref, topic: msg.topic, event: "phx_reply", payload: { status, response } });
  }

  onMessage(client, msg) {
    if (msg.topic === "phoenix" && msg.event === "heartbeat") return this.reply(client, msg);
    if (msg.event === "phx_join") {
      const bindings = msg.payload?.config?.postgres_changes ?? [];
      const server = bindings.map((b) => ({ id: this.nextId++, event: b.event, schema: b.schema, table: b.table, filter: b.filter }));
      client.channels.set(msg.topic, { joinRef: msg.join_ref ?? msg.ref, bindings: server });
      this.reply(client, msg, { postgres_changes: server });
      this.send(client, { topic: msg.topic, event: "system", payload: { status: "ok", message: "Subscribed to PostgreSQL", extension: "postgres_changes", channel: msg.topic.replace(/^realtime:/, "") } });
      return;
    }
    if (msg.event === "phx_leave") {
      client.channels.delete(msg.topic);
      return this.reply(client, msg);
    }
    if (msg.event === "access_token") return;
    if (msg.event === "broadcast") {
      for (const other of this.clients) {
        const ch = other.channels.get(msg.topic);
        if (ch && other !== client) this.send(other, { join_ref: ch.joinRef, ref: null, topic: msg.topic, event: "broadcast", payload: msg.payload });
      }
      if (msg.ref) this.reply(client, msg);
      return;
    }
    if (msg.ref) this.reply(client, msg);
  }

  /** Called with a database change notification. */
  publish(change) {
    for (const client of this.clients) {
      for (const [topic, ch] of client.channels) {
        const ids = ch.bindings
          .filter((b) => (b.schema === "*" || b.schema === change.schema) && (!b.table || b.table === "*" || b.table === change.table) && (b.event === "*" || b.event === change.type) && matchesFilter(b.filter, change))
          .map((b) => b.id);
        if (!ids.length) continue;
        this.send(client, {
          join_ref: ch.joinRef,
          ref: null,
          topic,
          event: "postgres_changes",
          payload: {
            ids,
            data: {
              schema: change.schema,
              table: change.table,
              commit_timestamp: change.commit_timestamp,
              type: change.type,
              record: change.record ?? null,
              old_record: change.old_record ?? null,
              columns: [],
              errors: null,
            },
          },
        });
      }
    }
  }

  close() {
    for (const c of this.clients) c.ws.terminate();
    this.wss.close();
  }
}

function matchesFilter(filter, change) {
  if (!filter) return true;
  const m = /^([\w]+)=(eq|neq|lt|lte|gt|gte|in)\.(.*)$/.exec(filter);
  if (!m) return true;
  const row = change.record ?? change.old_record ?? {};
  const actual = row[m[1]];
  const v = m[3];
  switch (m[2]) {
    case "eq": return String(actual) === v;
    case "neq": return String(actual) !== v;
    case "in": return v.replace(/^\(|\)$/g, "").split(",").includes(String(actual));
    case "lt": return Number(actual) < Number(v);
    case "lte": return Number(actual) <= Number(v);
    case "gt": return Number(actual) > Number(v);
    case "gte": return Number(actual) >= Number(v);
    default: return true;
  }
}
