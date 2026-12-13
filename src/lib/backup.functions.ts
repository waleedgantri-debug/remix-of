import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const BACKUP_TABLES = [
  "business_settings",
  "products",
  "carpet_types",
  "customers",
  "invoices",
  "carpets",
  "cash_transactions",
  "expenses",
  "employees",
  "salary_advances",
  "ratings",
  "legacy_imports",
  "message_log",
  "backup_logs",
  "backup_settings",
  "activity_log",
  "user_roles",
] as const;

const RESTORABLE_TABLES = new Set([
  "business_settings", "products", "carpet_types", "customers", "employees",
  "invoices", "carpets", "cash_transactions", "expenses",
  "salary_advances", "ratings", "legacy_imports", "message_log",
  "backup_settings",
]);

export const restoreBackup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({
      payload: z.object({
        tables: z.record(z.string(), z.array(z.record(z.string(), z.any()))),
      }),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);

    // Build a sanitized payload: only tables we know about
    const cleanTables: Record<string, any[]> = {};
    for (const [t, rows] of Object.entries(data.payload.tables)) {
      if (RESTORABLE_TABLES.has(t) && Array.isArray(rows)) {
        cleanTables[t] = rows;
      }
    }
    if (Object.keys(cleanTables).length === 0) {
      throw new Error("ملف النسخة لا يحتوي على أي جدول معروف");
    }

    // Safety snapshot before restoring
    const snapshotDump: Record<string, any[]> = {};
    for (const t of BACKUP_TABLES) {
      const { data: rows } = await (supabaseAdmin as any).from(t).select("*");
      snapshotDump[t] = rows ?? [];
    }
    const snapshotBody = JSON.stringify({
      generated_at: new Date().toISOString(),
      project: "murooj-carpet-care",
      kind: "pre-restore",
      tables: snapshotDump,
    });
    const snapshotBytes = new TextEncoder().encode(snapshotBody);
    const snapshotPath = `${new Date().toISOString().replace(/[:.]/g, "-")}-pre-restore.json`;
    await supabaseAdmin.storage
      .from("backups")
      .upload(snapshotPath, snapshotBytes, { contentType: "application/json", upsert: false });
    await (supabaseAdmin as any).from("backup_logs").insert({
      kind: "auto",
      storage_path: snapshotPath,
      file_size_bytes: snapshotBytes.byteLength,
      record_counts: Object.fromEntries(Object.entries(snapshotDump).map(([k, v]) => [k, v.length])),
      created_by: context.userId,
      status: "success",
      note: "Snapshot avant restauration",
    });

    const { data: result, error } = await (supabaseAdmin as any).rpc("restore_from_backup", {
      payload: { tables: cleanTables },
    });
    if (error) throw new Error(error.message);

    return { ok: true, restored: result?.restored ?? {} };
  });


async function assertAdmin(userId: string) {
  const { data, error } = await supabaseAdmin
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "admin")
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new Error("Forbidden: admin only");
}

export const createBackup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ kind: z.enum(["manual", "auto"]).default("manual") }).parse(d ?? {}))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);

    const dump: Record<string, any[]> = {};
    const counts: Record<string, number> = {};
    for (const t of BACKUP_TABLES) {
      const { data: rows, error } = await (supabaseAdmin as any).from(t).select("*");
      if (error) throw new Error(`${t}: ${error.message}`);
      dump[t] = rows ?? [];
      counts[t] = (rows ?? []).length;
    }

    const payload = {
      generated_at: new Date().toISOString(),
      project: "murooj-carpet-care",
      kind: data.kind,
      tables: dump,
    };
    const body = JSON.stringify(payload);
    const bytes = new TextEncoder().encode(body);
    const ts = new Date().toISOString().replace(/[:.]/g, "-");
    const path = `${ts}-${data.kind}.json`;

    const { error: upErr } = await supabaseAdmin.storage
      .from("backups")
      .upload(path, bytes, { contentType: "application/json", upsert: false });
    if (upErr) throw new Error(upErr.message);

    const { data: log, error: logErr } = await (supabaseAdmin as any)
      .from("backup_logs")
      .insert({
        kind: data.kind,
        storage_path: path,
        file_size_bytes: bytes.byteLength,
        record_counts: counts,
        created_by: context.userId,
        status: "success",
      })
      .select()
      .single();
    if (logErr) throw new Error(logErr.message);

    const { data: signed, error: sErr } = await supabaseAdmin.storage
      .from("backups")
      .createSignedUrl(path, 60 * 10);
    if (sErr) throw new Error(sErr.message);

    return { id: log.id, path, size: bytes.byteLength, counts, url: signed.signedUrl };
  });

export const listBackups = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.userId);
    const { data, error } = await (supabaseAdmin as any)
      .from("backup_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const getBackupDownloadUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    const { data: log, error } = await (supabaseAdmin as any)
      .from("backup_logs")
      .select("storage_path")
      .eq("id", data.id)
      .single();
    if (error) throw new Error(error.message);
    if (!log?.storage_path) throw new Error("Missing storage path");
    const { data: signed, error: sErr } = await supabaseAdmin.storage
      .from("backups")
      .createSignedUrl(log.storage_path, 60 * 10);
    if (sErr) throw new Error(sErr.message);
    return { url: signed.signedUrl };
  });

export const getBackupSettings = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.userId);
    const { data, error } = await (supabaseAdmin as any)
      .from("backup_settings")
      .select("*")
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data ?? { auto_daily_enabled: true };
  });

export const setBackupSettings = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ auto_daily_enabled: z.boolean() }).parse(d))
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);
    const { data: existing } = await (supabaseAdmin as any)
      .from("backup_settings")
      .select("id")
      .limit(1)
      .maybeSingle();
    if (existing?.id) {
      const { error } = await (supabaseAdmin as any)
        .from("backup_settings")
        .update({ auto_daily_enabled: data.auto_daily_enabled, updated_at: new Date().toISOString() })
        .eq("id", existing.id);
      if (error) throw new Error(error.message);
    } else {
      const { error } = await (supabaseAdmin as any)
        .from("backup_settings")
        .insert({ auto_daily_enabled: data.auto_daily_enabled });
      if (error) throw new Error(error.message);
    }
    return { ok: true };
  });
