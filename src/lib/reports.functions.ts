import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type RangeReport = {
  from: string;
  to: string;
  revenue: number;
  expenses_total: number;
  salaries_paid: number;
  advances_paid: number;
  other_expenses: number;
  salaries_advances_total: number;
  net: number;
  total_meters: number;
  invoices_count: number;
};

async function assertAdmin(userId: string) {
  const { data } = await supabaseAdmin.from("user_roles").select("role").eq("user_id", userId);
  const isAdmin = (data ?? []).some((r: any) => r.role === "admin");
  if (!isAdmin) throw new Error("Forbidden");
}

export const getReportRange = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({
      from: z.string(), // YYYY-MM-DD
      to: z.string(),
    }).parse(d),
  )
  .handler(async ({ data, context }): Promise<RangeReport> => {
    await assertAdmin(context.userId);
    const startISO = new Date(data.from + "T00:00:00").toISOString();
    const endISO = new Date(data.to + "T23:59:59.999").toISOString();
    const startDate = data.from;
    const endDate = data.to;

    const [{ data: cash }, { data: exp }, { data: adv }, { data: invs }] = await Promise.all([
      supabaseAdmin
        .from("cash_transactions")
        .select("amount")
        .gte("occurred_at", startISO)
        .lte("occurred_at", endISO),
      supabaseAdmin
        .from("expenses")
        .select("amount, category")
        .gte("spent_at", startDate)
        .lte("spent_at", endDate),
      supabaseAdmin
        .from("salary_advances")
        .select("amount")
        .gte("taken_at", startISO)
        .lte("taken_at", endISO),
      supabaseAdmin
        .from("invoices")
        .select("total_meters")
        .neq("status", "cancelled")
        .eq("is_legacy", false)
        .gte("created_at", startISO)
        .lte("created_at", endISO),
    ]);

    const revenue = (cash ?? []).reduce((s: number, r: any) => s + Number(r.amount ?? 0), 0);
    const expenses_total = (exp ?? []).reduce((s: number, r: any) => s + Number(r.amount ?? 0), 0);
    // Each expense row carries a category. Salaries and advances are logged into expenses
    // (categories "رواتب" / "سلف رواتب") at the moment they are paid, so they are already
    // included in expenses_total. We split them out here for display only — net stays
    // revenue - expenses_total to avoid any double-deduction.
    let salaries_paid = 0;
    let advances_paid = 0;
    let other_expenses = 0;
    for (const r of (exp ?? []) as any[]) {
      const cat = String(r.category ?? "");
      const amt = Number(r.amount ?? 0);
      if (cat === "رواتب") salaries_paid += amt;
      else if (cat === "سلف رواتب") advances_paid += amt;
      else other_expenses += amt;
    }
    const salaries_advances_total = (adv ?? []).reduce((s: number, r: any) => s + Number(r.amount ?? 0), 0);
    const total_meters = (invs ?? []).reduce((s: number, r: any) => s + Number(r.total_meters ?? 0), 0);
    const net = revenue - expenses_total;

    return {
      from: startDate,
      to: endDate,
      revenue,
      expenses_total,
      salaries_paid,
      advances_paid,
      other_expenses,
      salaries_advances_total,
      net,
      total_meters,
      invoices_count: (invs ?? []).length,
    };
  });

// Send daily report SMS to admin phone (business_settings.support_phone)
export const sendDailyReportSms = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({
      net: z.number(),
      total_meters: z.number(),
      to_phone: z.string().optional(),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertAdmin(context.userId);

    let phone = data.to_phone;
    if (!phone) {
      const { data: bs } = await supabaseAdmin
        .from("business_settings")
        .select("support_phone, phone")
        .maybeSingle();
      phone = (bs as any)?.support_phone || (bs as any)?.phone || undefined;
    }
    if (!phone) return { skipped: true, reason: "no_phone" as const };

    const body = `المتألق الأولى - جرد اليوم: الصافي المالي بعد خصم المصروفات: ${data.net.toFixed(2)} دينار | إجمالي إنتاج الأمتار: ${data.total_meters.toFixed(2)} متر`;

    // SMS is now fully manual via phone Intent; daily report is log-only.
    const ok = true;

    await supabaseAdmin.from("message_log").insert({
      phone,
      kind: "daily_report",
      body,
      status: ok ? "sent" : "failed",
    });

    return { ok, phone, body };
  });
