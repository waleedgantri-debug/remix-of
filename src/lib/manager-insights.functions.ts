import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type OutstandingDebt = {
  invoice_id: string;
  invoice_number: number;
  customer_name: string | null;
  phone: string | null;
  total_amount: number;
  paid: number;
  remaining: number;
  created_at: string;
};

export type ReadyPending = {
  invoice_id: string;
  invoice_number: number;
  customer_name: string | null;
  phone: string | null;
  ready_at: string | null;
  days_waiting: number;
};

export type InactiveCustomer = {
  id: string;
  name: string;
  phone: string | null;
  last_invoice_at: string;
  days_since: number;
  past_total: number;
};

export type StaffActivity = {
  user_name: string;
  cancellations: number;
  amount_changes: number;
  deletions: number;
  total: number;
};

export type ManagerInsights = {
  outstanding: { total: number; count: number; list: OutstandingDebt[] };
  ready_pending: { count: number; list: ReadyPending[] };
  inactive_customers: InactiveCustomer[];
  staff_activity: StaffActivity[];
};

export const getManagerInsights = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ range: z.enum(["today", "month", "year"]) }).parse(d))
  .handler(async ({ data, context }): Promise<ManagerInsights> => {
    const { data: roleRow } = await (supabaseAdmin as any)
      .from("user_roles").select("role")
      .eq("user_id", context.userId).eq("role", "admin").maybeSingle();
    if (!roleRow) throw new Error("Admin only");

    const now = new Date();
    let start: Date;
    if (data.range === "today") start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    else if (data.range === "month") start = new Date(now.getFullYear(), now.getMonth(), 1);
    else start = new Date(now.getFullYear(), 0, 1);

    // 1. Outstanding debts — unpaid/partial invoices
    const { data: unpaidInvs } = await (supabaseAdmin as any)
      .from("invoices")
      .select("id, invoice_number, total_amount, customer_id, created_at")
      .neq("status", "cancelled")
      .neq("payment_status", "paid")
      .gt("total_amount", 0)
      .order("created_at", { ascending: false })
      .limit(200);

    const unpaidList = (unpaidInvs ?? []) as any[];
    const unpaidIds = unpaidList.map((i) => i.id);
    const customerIds = Array.from(new Set(unpaidList.map((i) => i.customer_id).filter(Boolean)));

    const [{ data: payments }, { data: customers }] = await Promise.all([
      unpaidIds.length
        ? (supabaseAdmin as any).from("cash_transactions").select("invoice_id, amount").in("invoice_id", unpaidIds)
        : Promise.resolve({ data: [] }),
      customerIds.length
        ? (supabaseAdmin as any).from("customers").select("id, name, phone").in("id", customerIds)
        : Promise.resolve({ data: [] }),
    ]);

    const paidMap = new Map<string, number>();
    for (const p of (payments ?? []) as any[]) {
      paidMap.set(p.invoice_id, (paidMap.get(p.invoice_id) ?? 0) + Number(p.amount || 0));
    }
    const custMap = new Map<string, any>((customers ?? []).map((c: any) => [c.id, c]));

    const debts: OutstandingDebt[] = unpaidList
      .map((i) => {
        const paid = paidMap.get(i.id) ?? 0;
        const total = Number(i.total_amount || 0);
        const remaining = total - paid;
        const c = custMap.get(i.customer_id);
        return {
          invoice_id: i.id,
          invoice_number: i.invoice_number,
          customer_name: c?.name ?? null,
          phone: c?.phone ?? null,
          total_amount: total,
          paid,
          remaining,
          created_at: i.created_at,
        };
      })
      .filter((d) => d.remaining > 0.01)
      .sort((a, b) => b.remaining - a.remaining);

    const debtsTotal = debts.reduce((s, d) => s + d.remaining, 0);
    const debtsTop = debts.slice(0, 15);

    // 2. Ready but not picked up — invoices status='ready' for >3 days
    const threeDaysAgo = new Date(now.getTime() - 3 * 86400000).toISOString();
    const { data: readyInvs } = await (supabaseAdmin as any)
      .from("invoices")
      .select("id, invoice_number, ready_at, customer_id, created_at")
      .eq("status", "ready")
      .or(`ready_at.lt.${threeDaysAgo},ready_at.is.null`)
      .order("ready_at", { ascending: true, nullsFirst: true })
      .limit(100);

    const readyList = (readyInvs ?? []) as any[];
    const readyCustIds = Array.from(new Set(readyList.map((i) => i.customer_id).filter(Boolean)));
    const { data: readyCusts } = readyCustIds.length
      ? await (supabaseAdmin as any).from("customers").select("id, name, phone").in("id", readyCustIds)
      : { data: [] };
    const readyCustMap = new Map<string, any>((readyCusts ?? []).map((c: any) => [c.id, c]));

    const readyPending: ReadyPending[] = readyList
      .map((i) => {
        const ref = i.ready_at ? new Date(i.ready_at) : new Date(i.created_at);
        const days = Math.floor((now.getTime() - ref.getTime()) / 86400000);
        const c = readyCustMap.get(i.customer_id);
        return {
          invoice_id: i.id,
          invoice_number: i.invoice_number,
          customer_name: c?.name ?? null,
          phone: c?.phone ?? null,
          ready_at: i.ready_at,
          days_waiting: days,
        };
      })
      .filter((r) => r.days_waiting >= 3)
      .sort((a, b) => b.days_waiting - a.days_waiting);

    // 3. Inactive customers — last invoice 90+ days ago, sorted by past spend
    const ninetyDaysAgo = new Date(now.getTime() - 90 * 86400000).toISOString();
    // get all invoices to compute last_invoice_at per customer + historical total
    const { data: allInvs } = await (supabaseAdmin as any)
      .from("invoices")
      .select("customer_id, total_amount, created_at")
      .neq("status", "cancelled")
      .limit(5000);
    const custAgg = new Map<string, { last: string; total: number }>();
    for (const i of (allInvs ?? []) as any[]) {
      if (!i.customer_id) continue;
      const e = custAgg.get(i.customer_id) ?? { last: i.created_at, total: 0 };
      if (i.created_at > e.last) e.last = i.created_at;
      e.total += Number(i.total_amount || 0);
      custAgg.set(i.customer_id, e);
    }
    const inactiveIds = Array.from(custAgg.entries())
      .filter(([, v]) => v.last < ninetyDaysAgo && v.total > 0)
      .sort((a, b) => b[1].total - a[1].total)
      .slice(0, 10)
      .map(([id]) => id);
    const { data: inactCusts } = inactiveIds.length
      ? await (supabaseAdmin as any).from("customers").select("id, name, phone").in("id", inactiveIds)
      : { data: [] };
    const inactMap = new Map<string, any>((inactCusts ?? []).map((c: any) => [c.id, c]));
    const inactive_customers: InactiveCustomer[] = inactiveIds.map((id) => {
      const a = custAgg.get(id)!;
      const c = inactMap.get(id);
      const days = Math.floor((now.getTime() - new Date(a.last).getTime()) / 86400000);
      return {
        id,
        name: c?.name ?? "—",
        phone: c?.phone ?? null,
        last_invoice_at: a.last,
        days_since: days,
        past_total: a.total,
      };
    });

    // 4. Staff activity from activity_log in selected range
    const { data: acts } = await (supabaseAdmin as any)
      .from("activity_log")
      .select("action, user_name")
      .gte("created_at", start.toISOString());
    const staffMap = new Map<string, StaffActivity>();
    for (const a of (acts ?? []) as any[]) {
      const name = a.user_name || "—";
      const e = staffMap.get(name) ?? { user_name: name, cancellations: 0, amount_changes: 0, deletions: 0, total: 0 };
      if (a.action === "invoice_cancelled") e.cancellations += 1;
      else if (a.action === "invoice_amount_changed") e.amount_changes += 1;
      else if (a.action === "invoice_deleted" || a.action === "carpet_deleted") e.deletions += 1;
      e.total += 1;
      staffMap.set(name, e);
    }
    const staff_activity = Array.from(staffMap.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 10);

    return {
      outstanding: { total: debtsTotal, count: debts.length, list: debtsTop },
      ready_pending: { count: readyPending.length, list: readyPending.slice(0, 15) },
      inactive_customers,
      staff_activity,
    };
  });
