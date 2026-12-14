import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { CHANNEL, isInvoiceUrl, registerInvoicePrinting } = require("../printing.cjs");

function fixture(print = (_options, callback) => callback(true)) {
  let handler;
  const errors = [];
  const calls = [];
  registerInvoicePrinting({ handle: (channel, fn) => { assert.equal(channel, CHANNEL); handler = fn; } }, { showErrorBox: (...args) => errors.push(args) });
  const mainFrame = { url: "http://127.0.0.1:47821/invoice/saved-invoice?print=1" };
  const sender = { id: 1, mainFrame, isDestroyed: () => false, print: (options, callback) => { calls.push(options); print(options, callback); } };
  return { event: { sender, senderFrame: mainFrame }, run: (event) => handler(event), calls, errors };
}

test("saved invoices print silently in A5 to the default printer once", async () => {
  const f = fixture();
  assert.equal(await f.run(f.event), true);
  assert.equal(f.calls.length, 1);
  assert.deepEqual(f.calls[0], { silent: true, printBackground: true, pageSize: "A5", landscape: false, copies: 1, margins: { marginType: "none" } });
  assert.equal(Object.hasOwn(f.calls[0], "deviceName"), false);
  assert.equal(f.errors.length, 0);
});

test("printer failure is reported without automatic retries and permits a manual retry", async () => {
  const f = fixture((_options, callback) => callback(false, "No default printer"));
  assert.equal(await f.run(f.event), false);
  assert.equal(f.calls.length, 1);
  assert.equal(f.errors.length, 1);
  assert.equal(await f.run(f.event), false); // a deliberate later retry is still allowed
  assert.equal(f.calls.length, 2);
});

test("concurrent clicks do not submit duplicate print jobs", async () => {
  let finish;
  const f = fixture((_options, callback) => { finish = callback; });
  const first = f.run(f.event);
  assert.equal(await f.run(f.event), false);
  assert.equal(f.calls.length, 1);
  finish(true);
  assert.equal(await first, true);
});

test("remote pages, non-invoice pages and child frames cannot invoke invoice printing", async () => {
  for (const url of ["https://example.com/invoice/1", "http://127.0.0.1:47821/orders", "http://127.0.0.1:47821.evil.test/invoice/1", "not a url"]) {
    assert.equal(isInvoiceUrl(url), false);
    const f = fixture();
    f.event.senderFrame.url = url;
    await assert.rejects(f.run(f.event));
    assert.equal(f.calls.length, 0);
  }
  const f = fixture();
  await assert.rejects(f.run({ sender: f.event.sender, senderFrame: { url: f.event.senderFrame.url } }));
  assert.equal(f.calls.length, 0);
});

test("a synchronous printer exception unlocks the next manual attempt", async () => {
  const f = fixture(() => { throw new Error("Printer unavailable"); });
  assert.equal(await f.run(f.event), false);
  assert.equal(await f.run(f.event), false);
  assert.equal(f.calls.length, 2);
});

test("the production preload bridges both automatic and manual window.print without a browser dialog", async () => {
  const f = fixture();
  let browserDialogs = 0;
  const window = { location: new URL(f.event.senderFrame.url), print: () => { browserDialogs++; }, alert: () => assert.fail("Unexpected bridge error") };
  const context = vm.createContext({ window, require: () => ({
    contextBridge: {
      exposeInMainWorld: (name, api) => { window[name] = api; },
      executeInMainWorld: ({ func }) => vm.runInContext(`(${func.toString()})()`, context),
    },
    ipcRenderer: { invoke: (channel) => { assert.equal(channel, CHANNEL); return f.run(f.event); } },
  }) });
  vm.runInContext(fs.readFileSync(new URL("../preload.cjs", import.meta.url), "utf8"), context);
  window.print(); // automatic printing on the saved invoice
  await new Promise(resolve => setImmediate(resolve));
  window.location = new URL("http://127.0.0.1:47821/invoice/saved-invoice");
  window.print(); // manual printing of the same saved invoice
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.calls.length, 2);
  assert.equal(browserDialogs, 0);
  window.location = new URL("http://127.0.0.1:47821/labels/saved-invoice");
  window.print();
  assert.equal(browserDialogs, 1); // unrelated printing is unchanged
});