import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { launchDesktop } = require("../startup.cjs");

function fixture() {
  const events = [];
  let show;
  let finish;
  let closing = false;
  const visible = new Promise(resolve => { show = resolve; });
  const ready = new Promise(resolve => { finish = resolve; });
  const server = { url: "http://127.0.0.1:47821/", close: async () => events.push("close") };
  const win = { isDestroyed: () => closing };
  const run = () => launchDesktop({
    createWindow: () => { events.push("window"); return { win, visible }; },
    startServer: () => { events.push("server"); return ready; },
    connect: async (actualWindow, actualServer) => {
      assert.equal(actualWindow, win);
      assert.equal(actualServer, server);
      assert.equal(actualServer.url, "http://127.0.0.1:47821/");
      events.push("connect");
    },
    isClosing: () => closing,
  });
  return { events, run, show, finish: () => finish(server), close: () => { closing = true; } };
}

test("window becomes visible before database starts; business page waits for the same local server", async () => {
  const f = fixture();
  const job = f.run();
  assert.deepEqual(f.events, ["window"]);
  f.show();
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(f.events, ["window", "server"]);
  f.finish();
  await job;
  assert.deepEqual(f.events, ["window", "server", "connect"]);
});

test("closing the loading window before startup does not open a database", async () => {
  const f = fixture();
  const job = f.run();
  f.close();
  f.show();
  await job;
  assert.deepEqual(f.events, ["window"]);
});

test("closing during database startup closes it cleanly without reopening a window", async () => {
  const f = fixture();
  const job = f.run();
  f.show();
  await new Promise(resolve => setImmediate(resolve));
  await new Promise(resolve => setImmediate(resolve));
  f.close();
  f.finish();
  await job;
  assert.deepEqual(f.events, ["window", "server", "close"]);
});

test("startup errors propagate without attempting to open a business page", async () => {
  let connected = false;
  await assert.rejects(launchDesktop({
    createWindow: () => ({ win: { isDestroyed: () => false }, visible: Promise.resolve() }),
    isClosing: () => false,
    startServer: async () => { throw new Error("local database unavailable"); },
    connect: async () => { connected = true; },
  }), /local database unavailable/);
  assert.equal(connected, false);
});