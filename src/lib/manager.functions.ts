import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type ActivityEntry = {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  entity_label: string | null;
  user_name: string | null;
  amount: number | null;
  reason: string | null;
  details: Record<string, any>;
  created_at: string;
};

export type ManagerSummary = {
  today: {
    revenue: number;
    invoices: number;
    cancelled: number;
    deleted: number;
    amount_changed: number;
    carpets_deleted: number;
  };
  recent: ActivityEntry[];
  top_cashier: { name: string; count: number } | null;
};

export const getManagerSummary = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((data: { date?: string } | undefined) => data ?? {})
  .handler(async ({ data, context }): Promise<ManagerSummary> => {
    // verify admin
    const { data: roleRow } = await (supabaseAdmin as any)
      .from("user_roles")
      .select("role")
      .eq("user_id", context.userId)
      .eq("role", "admin")
      .maybeSingle();
    if (!roleRow) throw new Error("Admin only");

    // parse YYYY-MM-DD as local day; default to today
    const base = data?.date ? new Date(data.date + "T00:00:00") : new Date();
    const startOfDay = new Date(base);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(startOfDay);
    endOfDay.setDate(endOfDay.getDate() + 1);
    const startIso = startOfDay.toISOString();
    const endIso = endOfDay.toISOString();

    // revenue
    const { data: txs } = await (supabaseAdmin as any)
      .from("cash_transactions")
      .select("amount")
      .gte("occurred_at", startIso)
      .lt("occurred_at", endIso);
    const revenue = (txs ?? []).reduce((s: number, t: any) => s + Number(t.amount || 0), 0);

    // invoices
    const { count: invoicesCount } = await (supabaseAdmin as any)
      .from("invoices")
      .select("id", { count: "exact", head: true })
      .gte("created_at", startIso)
      .lt("created_at", endIso)
      .neq("status", "cancelled");

    // activity counts for the day
    const { data: dayActs } = await (supabaseAdmin as any)
      .from("activity_log")
      .select("action")
      .gte("created_at", startIso)
      .lt("created_at", endIso);
    const acts = (dayActs ?? []) as { action: string }[];
    const countOf = (a: string) => acts.filter((x) => x.action === a).length;

    // recent log for the selected day (up to 200)
    const { data: recent } = await (supabaseAdmin as any)
      .from("activity_log")
      .select("*")
      .gte("created_at", startIso)
      .lt("created_at", endIso)
      .order("created_at", { ascending: false })
      .limit(200);

    return {
      today: {
        revenue,
        invoices: Number(invoicesCount ?? 0),
        cancelled: countOf("invoice_cancelled"),
        deleted: countOf("invoice_deleted"),
        amount_changed: countOf("invoice_amount_changed"),
        carpets_deleted: countOf("carpet_deleted"),
      },
      recent: (recent ?? []) as ActivityEntry[],
      top_cashier: null,
    };
  });
