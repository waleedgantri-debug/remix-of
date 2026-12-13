import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type StatsExtras = {
  range: "today" | "month" | "year";
  comparison: {
    label: string;
    current: number;
    previous: number;
    delta_pct: number | null;
  };
  series: { bucket: string; label: string; revenue: number }[];
  top_customers: { id: string; name: string; phone: string | null; total: number; invoices: number }[];
  expenses_by_category: { category: string; total: number }[];
  avg_invoice_value: number;
  avg_meters_per_invoice: number;
  new_customers: number;
};

function pad(n: number) { return String(n).padStart(2, "0"); }

function rangeBounds(range: "today" | "month" | "year") {
  const now = new Date();
  let start: Date, end: Date, prevStart: Date, prevEnd: Date;
  if (range === "today") {
    start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    end = new Date(start); end.setDate(end.getDate() + 1);
    prevStart = new Date(start); prevStart.setDate(prevStart.getDate() - 1);
    prevEnd = new Date(start);
  } else if (range === "month") {
    start = new Date(now.getFullYear(), now.getMonth(), 1);
    end = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    prevStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    prevEnd = new Date(now.getFullYear(), now.getMonth(), 1);
  } else {
    start = new Date(now.getFullYear(), 0, 1);
    end = new Date(now.getFullYear() + 1, 0, 1);
    prevStart = new Date(now.getFullYear() - 1, 0, 1);
    prevEnd = new Date(now.getFullYear(), 0, 1);
  }
  return { start, end, prevStart, prevEnd };
}

function buildSeries(range: "today" | "month" | "year", txs: { amount: number; occurred_at: string }[]) {
  const now = new Date();
  const series: { bucket: string; label: string; revenue: number }[] = [];
  const map = new Map<string, number>();

  if (range === "today") {
    // last 14 days including today
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      const label = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
      series.push({ bucket: key, label, revenue: 0 });
      map.set(key, series.length - 1);
    }
  } else if (range === "month") {
    // last 30 days
    for (let i = 29; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      const label = `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
      series.push({ bucket: key, label, revenue: 0 });
      map.set(key, series.length - 1);
    }
  } else {
    // last 12 months
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
      const monthNames = ["جانفي","فيفري","مارس","أفريل","ماي","جوان","جويلية","أوت","سبتمبر","أكتوبر","نوفمبر","ديسمبر"];
      const label = monthNames[d.getMonth()];
      series.push({ bucket: key, label, revenue: 0 });
      map.set(key, series.length - 1);
    }
  }

  for (const t of txs) {
    const d = new Date(t.occurred_at);
    const key = range === "year"
      ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
      : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const idx = map.get(key);
    if (idx !== undefined) series[idx].revenue += Number(t.amount || 0);
  }
  return series;
}

export const getStatsExtras = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ range: z.enum(["today", "month", "year"]) }).parse(d))
  .handler(async ({ data, context }): Promise<StatsExtras> => {
    // verify admin
    const { data: roleRow } = await (supabaseAdmin as any)
      .from("user_roles").select("role")
      .eq("user_id", context.userId).eq("role", "admin").maybeSingle();
    if (!roleRow) throw new Error("Admin only");

    const { start, end, prevStart, prevEnd } = rangeBounds(data.range);
    const labels = { today: "أمس", month: "الشهر الماضي", year: "العام الماضي" } as const;

    // current + previous revenue
    const [curTxRes, prevTxRes] = await Promise.all([
      (supabaseAdmin as any).from("cash_transactions")
        .select("amount, occurred_at")
        .gte("occurred_at", start.toISOString())
        .lt("occurred_at", end.toISOString()),
      (supabaseAdmin as any).from("cash_transactions")
        .select("amount")
        .gte("occurred_at", prevStart.toISOString())
        .lt("occurred_at", prevEnd.toISOString()),
    ]);
    const curTxs = (curTxRes.data ?? []) as { amount: number; occurred_at: string }[];
    const prevTxs = (prevTxRes.data ?? []) as { amount: number }[];
    const current = curTxs.reduce((s, t) => s + Number(t.amount || 0), 0);
    const previous = prevTxs.reduce((s, t) => s + Number(t.amount || 0), 0);
    const delta_pct = previous > 0 ? ((current - previous) / previous) * 100 : (current > 0 ? null : 0);

    // longer series window: pull enough txs for chart
    const seriesStart = new Date();
    if (data.range === "today") seriesStart.setDate(seriesStart.getDate() - 14);
    else if (data.range === "month") seriesStart.setDate(seriesStart.getDate() - 30);
    else seriesStart.setMonth(seriesStart.getMonth() - 12);
    seriesStart.setHours(0, 0, 0, 0);

    const { data: seriesTxs } = await (supabaseAdmin as any)
      .from("cash_transactions")
      .select("amount, occurred_at")
      .gte("occurred_at", seriesStart.toISOString());
    const series = buildSeries(data.range, (seriesTxs ?? []) as any);

    // top customers (by paid amount in range) — re-fetch with invoice_id
    const { data: curTxsFull } = await (supabaseAdmin as any)
      .from("cash_transactions")
      .select("amount, invoice_id")
      .gte("occurred_at", start.toISOString())
      .lt("occurred_at", end.toISOString());
    const txList = (curTxsFull ?? []) as { amount: number; invoice_id: string | null }[];
    const invoiceIds = Array.from(new Set(txList.map((t) => t.invoice_id).filter(Boolean))) as string[];

    let topCustomers: StatsExtras["top_customers"] = [];
    let avgInvoice = 0, avgMeters = 0;
    if (invoiceIds.length) {
      const { data: invs } = await (supabaseAdmin as any)
        .from("invoices")
        .select("id, customer_id, total_amount, total_meters")
        .in("id", invoiceIds);
      const invList = (invs ?? []) as any[];
      const custIds = Array.from(new Set(invList.map((i) => i.customer_id).filter(Boolean)));
      const { data: cust } = custIds.length
        ? await (supabaseAdmin as any).from("customers").select("id, name, phone").in("id", custIds)
        : { data: [] };
      const custMap = new Map<string, any>((cust ?? []).map((c: any) => [c.id, c]));
      const invMap = new Map<string, any>(invList.map((i) => [i.id, i]));

      // aggregate per customer
      const agg = new Map<string, { total: number; invoices: Set<string> }>();
      for (const t of txList) {
        if (!t.invoice_id) continue;
        const inv = invMap.get(t.invoice_id);
        if (!inv?.customer_id) continue;
        const e = agg.get(inv.customer_id) ?? { total: 0, invoices: new Set() };
        e.total += Number(t.amount || 0);
        e.invoices.add(inv.id);
        agg.set(inv.customer_id, e);
      }
      topCustomers = Array.from(agg.entries())
        .map(([cid, v]) => {
          const c = custMap.get(cid);
          return { id: cid, name: c?.name ?? "—", phone: c?.phone ?? null, total: v.total, invoices: v.invoices.size };
        })
        .sort((a, b) => b.total - a.total)
        .slice(0, 5);

      // averages computed from invoices created in this range
      const { data: rangeInvs } = await (supabaseAdmin as any)
        .from("invoices")
        .select("total_amount, total_meters")
        .gte("created_at", start.toISOString())
        .lt("created_at", end.toISOString())
        .neq("status", "cancelled");
      const ri = (rangeInvs ?? []) as any[];
      if (ri.length) {
        avgInvoice = ri.reduce((s, i) => s + Number(i.total_amount || 0), 0) / ri.length;
        avgMeters = ri.reduce((s, i) => s + Number(i.total_meters || 0), 0) / ri.length;
      }
    }

    // expenses by category
    const { data: exps } = await (supabaseAdmin as any)
      .from("expenses")
      .select("category, amount")
      .gte("spent_at", start.toISOString().slice(0, 10))
      .lt("spent_at", end.toISOString().slice(0, 10));
    const catMap = new Map<string, number>();
    for (const e of (exps ?? []) as any[]) {
      catMap.set(e.category, (catMap.get(e.category) ?? 0) + Number(e.amount || 0));
    }
    const expenses_by_category = Array.from(catMap.entries())
      .map(([category, total]) => ({ category, total }))
      .sort((a, b) => b.total - a.total);

    // new customers in range
    const { count: newCustCount } = await (supabaseAdmin as any)
      .from("customers")
      .select("id", { count: "exact", head: true })
      .gte("created_at", start.toISOString())
      .lt("created_at", end.toISOString());

    return {
      range: data.range,
      comparison: {
        label: labels[data.range],
        current,
        previous,
        delta_pct,
      },
      series,
      top_customers: topCustomers,
      expenses_by_category,
      avg_invoice_value: avgInvoice,
      avg_meters_per_invoice: avgMeters,
      new_customers: Number(newCustCount ?? 0),
    };
  });
