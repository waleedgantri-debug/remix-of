import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { startBackend } from "../backend/index.mjs";
const { launchDesktop } = createRequire(import.meta.url)("../startup.cjs");

test("new startup preserves an existing local invoice, numbering, accounts and settings", async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "mazaya-startup-"));
  const options = {
    dataDir,
    schemaDir: fileURLToPath(new URL("../schema", import.meta.url)),
    publicUrl: "http://127.0.0.1:47821",
    log: { info() {}, error(...errors) { console.error(...errors); } },
  };
  let invoice;
  let users;
  try {
    const first = await startBackend(options);
    try {
      await first.db.system(async tx => {
        const customer = (await tx.query("INSERT INTO public.customers (name,phone) VALUES ('اختبار بقاء البيانات','0910000000') RETURNING id")).rows[0];
        invoice = (await tx.query("INSERT INTO public.invoices (customer_id,total_amount,notes) VALUES ($1,25,$2) RETURNING id,invoice_number", [customer.id, "saved before startup upgrade"])).rows[0];
        await tx.query("INSERT INTO public.business_settings (business_name) VALUES ('مزايا — بيانات محفوظة')");
        users = (await tx.query("SELECT id FROM auth.users ORDER BY id")).rows;
      });
    } finally { await first.close(); }
    const credentials = fs.readFileSync(path.join(dataDir, "secrets.json"), "utf8");
    await launchDesktop({
      createWindow: () => ({ win: { isDestroyed: () => false }, visible: Promise.resolve() }),
      isClosing: () => false,
      startServer: () => startBackend(options),
      connect: async (_win, backend) => {
        try {
          await backend.db.system(async tx => {
            const saved = (await tx.query("SELECT id,invoice_number,total_amount,notes FROM public.invoices WHERE id=$1", [invoice.id])).rows[0];
            assert.equal(saved.invoice_number, invoice.invoice_number);
            assert.equal(Number(saved.total_amount), 25);
            assert.equal(saved.notes, "saved before startup upgrade");
            assert.deepEqual((await tx.query("SELECT id FROM auth.users ORDER BY id")).rows, users);
            assert.equal((await tx.query("SELECT business_name FROM public.business_settings")).rows[0].business_name, "مزايا — بيانات محفوظة");
          });
          assert.equal(fs.readFileSync(path.join(dataDir, "secrets.json"), "utf8"), credentials);
        } finally { await backend.close(); }
      },
    });
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});