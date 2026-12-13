import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type IncomeEntry = {
  id: string;
  invoice_id: string | null;
  invoice_number: number | null;
  customer_name: string | null;
  amount: number;
  kind: string;
  payment_channel: string;
  occurred_at: string;
};

export type DashboardStats = {
  range: "today" | "month" | "year";
  total_meters: number;
  revenue: number;
  delivery_income: number;
  outstanding: number;
  invoices_count: number;
  expenses_total: number;
  salaries_gross: number;
  salaries_net: number;
  advances_total: number;
  profit: number;
  by_kind: Record<string, number>;
  by_channel: Record<string, number>;
  entries: IncomeEntry[];
};

export const getStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ range: z.enum(["today", "month", "year"]) }).parse(d))
  .handler(async ({ data }): Promise<DashboardStats> => {
    const { data: stats, error } = await (supabaseAdmin as any).rpc("get_dashboard_stats", {
      p_range: data.range,
    });
    if (error) throw new Error(error.message);
    const s = stats ?? {};
    const toNumMap = (obj: any): Record<string, number> => {
      const out: Record<string, number> = {};
      if (obj && typeof obj === "object") for (const k of Object.keys(obj)) out[k] = Number(obj[k] ?? 0);
      return out;
    };

    // Compute range window in JS (matches the RPC's logic)
    const now = new Date();
    let start: Date;
    if (data.range === "today") {
      start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    } else if (data.range === "month") {
      start = new Date(now.getFullYear(), now.getMonth(), 1);
    } else {
      start = new Date(now.getFullYear(), 0, 1);
    }

    const { data: txs, error: txErr } = await (supabaseAdmin as any)
      .from("cash_transactions")
      .select("id, invoice_id, amount, kind, payment_channel, occurred_at")
      .gte("occurred_at", start.toISOString())
      .order("occurred_at", { ascending: false })
      .limit(500);
    if (txErr) throw new Error(txErr.message);

    const { data: deliveryInvoices, error: deliveryErr } = await (supabaseAdmin as any)
      .from("invoices")
      .select("delivery_fee")
      .gte("created_at", start.toISOString())
      .neq("status", "cancelled")
      .gt("delivery_fee", 0);
    if (deliveryErr) throw new Error(deliveryErr.message);
    const deliveryIncome = (deliveryInvoices ?? []).reduce(
      (sum: number, invoice: any) => sum + Number(invoice.delivery_fee ?? 0),
      0,
    );

    const invoiceIds = Array.from(
      new Set((txs ?? []).map((t: any) => t.invoice_id).filter(Boolean)),
    );

    const { data: invoices, error: invoiceErr } = invoiceIds.length
      ? await (supabaseAdmin as any)
          .from("invoices")
          .select("id, invoice_number, customer_id")
          .in("id", invoiceIds)
      : { data: [], error: null };
    if (invoiceErr) throw new Error(invoiceErr.message);

    const customerIds = Array.from(
      new Set((invoices ?? []).map((invoice: any) => invoice.customer_id).filter(Boolean)),
    );

    const { data: customers, error: customerErr } = customerIds.length
      ? await (supabaseAdmin as any)
          .from("customers")
          .select("id, name")
          .in("id", customerIds)
      : { data: [], error: null };
    if (customerErr) throw new Error(customerErr.message);

    const customerById = new Map<string, any>((customers ?? []).map((customer: any) => [customer.id, customer]));
    const invoiceById = new Map<string, any>((invoices ?? []).map((invoice: any) => [invoice.id, invoice]));

    const entries: IncomeEntry[] = (txs ?? []).map((t: any) => {
      const invoice = t.invoice_id ? invoiceById.get(t.invoice_id) : null;
      const customer = invoice?.customer_id ? customerById.get(invoice.customer_id) : null;
      return {
        id: t.id,
        invoice_id: t.invoice_id,
        invoice_number: invoice?.invoice_number ?? null,
        customer_name: customer?.name ?? null,
        amount: Number(t.amount ?? 0),
        kind: t.kind,
        payment_channel: t.payment_channel ?? "cash",
        occurred_at: t.occurred_at,
      };
    });

    return {
      range: data.range,
      total_meters: Number(s.total_meters ?? 0),
      revenue: Number(s.revenue ?? 0),
      delivery_income: deliveryIncome,
      outstanding: Number(s.outstanding ?? 0),
      invoices_count: Number(s.invoices_count ?? 0),
      expenses_total: Number(s.expenses_total ?? 0),
      salaries_gross: Number(s.salaries_gross ?? 0),
      salaries_net: Number(s.salaries_net ?? 0),
      advances_total: Number(s.advances_total ?? 0),
      profit: Number(s.profit ?? 0),
      by_kind: toNumMap(s.by_kind),
      by_channel: toNumMap(s.by_channel),
      entries,
    };
  });
