import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

async function assertAdmin(userId: string) {
  const { data } = await supabaseAdmin
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "admin")
    .maybeSingle();
  if (!data) throw new Error("Forbidden: admin only");
}

export const getSystemHealth = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await assertAdmin(context.userId);

    const startedAt = Date.now();

    // 1. DB ping
    let dbOk = true;
    let dbLatency = 0;
    try {
      const t0 = Date.now();
      const { error } = await (supabaseAdmin as any).from("business_settings").select("id").limit(1);
      dbLatency = Date.now() - t0;
      if (error) dbOk = false;
    } catch {
      dbOk = false;
    }

    // 2. Last backup
    const { data: lastBackup } = await (supabaseAdmin as any)
      .from("backup_logs")
      .select("created_at,status,file_size_bytes,record_counts,kind")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    // backup settings
    const { data: backupSet } = await (supabaseAdmin as any)
      .from("backup_settings")
      .select("auto_daily_enabled")
      .limit(1)
      .maybeSingle();

    // 3. Storage totals (sum of backup file sizes + photos count)
    const { data: backupSizes } = await (supabaseAdmin as any)
      .from("backup_logs")
      .select("file_size_bytes");
    const totalBackupBytes = (backupSizes ?? []).reduce(
      (s: number, r: any) => s + Number(r.file_size_bytes || 0),
      0,
    );

    const photosCount = 0;

    // 4. Today's activity
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const { count: invoicesToday } = await (supabaseAdmin as any)
      .from("invoices")
      .select("id", { count: "exact", head: true })
      .gte("created_at", todayStart.toISOString());

    const { count: invoicesTotal } = await (supabaseAdmin as any)
      .from("invoices")
      .select("id", { count: "exact", head: true });

    const { count: customersTotal } = await (supabaseAdmin as any)
      .from("customers")
      .select("id", { count: "exact", head: true });

    const { count: carpetsTotal } = await (supabaseAdmin as any)
      .from("carpets")
      .select("id", { count: "exact", head: true });

    // 5. Open invoices needing attention
    const { count: processingCount } = await (supabaseAdmin as any)
      .from("invoices")
      .select("id", { count: "exact", head: true })
      .eq("status", "processing");

    const { count: readyCount } = await (supabaseAdmin as any)
      .from("invoices")
      .select("id", { count: "exact", head: true })
      .eq("status", "ready");

    return {
      checkedAt: new Date().toISOString(),
      responseTimeMs: Date.now() - startedAt,
      database: { ok: dbOk, latencyMs: dbLatency },
      backup: {
        last: lastBackup
          ? {
              created_at: lastBackup.created_at,
              status: lastBackup.status,
              kind: lastBackup.kind,
              size_bytes: Number(lastBackup.file_size_bytes || 0),
            }
          : null,
        autoDailyEnabled: backupSet?.auto_daily_enabled ?? true,
      },
      storage: {
        totalBackupBytes,
        photosCount: photosCount ?? 0,
      },
      activity: {
        invoicesToday: invoicesToday ?? 0,
        invoicesTotal: invoicesTotal ?? 0,
        customersTotal: customersTotal ?? 0,
        carpetsTotal: carpetsTotal ?? 0,
        processingCount: processingCount ?? 0,
        readyCount: readyCount ?? 0,
      },
    };
  });
