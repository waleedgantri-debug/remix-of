import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import {
  tplReceived,
  tplReady,
  tplPartial,
  tplReminder30,
  tplDelivered,
} from "@/lib/messages";

// ---------------------------------------------------------------------------
// Manual SMS Intent system
// ---------------------------------------------------------------------------

async function assertStaff(userId: string) {
  const { data: roles } = await supabaseAdmin
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);
  const r = (roles ?? []) as { role: string }[];
  const isAdmin = r.some((x) => x.role === "admin");
  const isCashier = r.some((x) => x.role === "cashier");
  if (!isAdmin && !isCashier) throw new Error("Forbidden");
  return { isAdmin };
}

export type SmsFilter = "received_today" | "ready" | "partial" | "reminder_30" | "delivered";
export type SmsKind = "received" | "ready" | "partial" | "reminder" | "delivered";

type InvoiceRow = {
  id: string;
  invoice_number: number;
  total_amount: number;
  deposit_amount: number;
  status: string;
  payment_status: string;
  ready_at: string | null;
  created_at: string;
  delivered_at: string | null;
  is_legacy: boolean;
  customers: { name: string; phone: string } | null;
  carpets: { status: string }[] | null;
};

export type SmsInvoice = {
  invoice_id: string;
  invoice_number: number;
  customer_name: string;
  phone: string;
  body: string;
  kind: SmsKind;
  total_amount: number;
  remaining_amount: number;
  payment_status: string;
  remaining_items: number;
  sent: boolean;
  sent_at: string | null;
};

function sevenDaysAgoIso(): string {
  return new Date(Date.now() - 7 * 86400_000).toISOString();
}

function thirtyDaysAgoIso(): string {
  return new Date(Date.now() - 30 * 86400_000).toISOString();
}

export const getSmsInvoices = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        filter: z.enum(["received_today", "ready", "partial", "reminder_30", "delivered"]),
        page: z.number().int().min(0).default(0),
        pageSize: z.number().int().min(10).max(200).default(50),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context.userId);

    // Convert any newly-eligible invoices to "ready" immediately so they
    // show up in the "ready for delivery" filter without waiting on cron.
    await supabaseAdmin.rpc("auto_mark_ready_after_10_days" as never);



    const baseSelect =
      "id, invoice_number, total_amount, deposit_amount, status, payment_status, ready_at, created_at, delivered_at, is_legacy, customers(name, phone), carpets(status)";

    const from = data.page * data.pageSize;
    const to = from + data.pageSize - 1;
    // For 'partial' we JS-post-filter; fetch a wider window to still produce ~pageSize.
    const fetchMultiplier = data.filter === "partial" ? 4 : 1;
    const fetchTo = from + data.pageSize * fetchMultiplier - 1;

    let q = supabaseAdmin
      .from("invoices")
      .select(baseSelect, { count: "exact" })
      .neq("status", "cancelled")
      .order(data.filter === "delivered" ? "delivered_at" : "created_at", {
        ascending: false,
        nullsFirst: false,
      })
      .range(data.filter === "partial" ? from : from, data.filter === "partial" ? fetchTo : to);

    if (data.filter !== "delivered") {
      q = q.eq("is_legacy", false);
    }

    if (data.filter === "received_today") {
      q = q.gte("created_at", sevenDaysAgoIso());
    } else if (data.filter === "ready") {
      q = q.eq("status", "ready");
    } else if (data.filter === "reminder_30") {
      q = q.eq("status", "ready").lte("ready_at", thirtyDaysAgoIso());
    } else if (data.filter === "delivered") {
      q = q.eq("status", "delivered");
    }

    const { data: rows, count } = await q;
    const out: SmsInvoice[] = [];
    for (const inv of ((rows ?? []) as unknown as InvoiceRow[])) {
      const phone = inv.customers?.phone?.trim();
      const name = inv.customers?.name?.trim();
      if (!phone || !name) continue;
      if (data.filter === "delivered" && inv.is_legacy) {
        const created = new Date(inv.created_at).getTime();
        const delivered = inv.delivered_at ? new Date(inv.delivered_at).getTime() : 0;
        if (!delivered || delivered - created < 5 * 60_000) continue;
      }
      const total = Number(inv.total_amount ?? 0);
      const deposit = Number(inv.deposit_amount ?? 0);
      const remaining_amount = Math.max(0, total - deposit);
      const carpets = inv.carpets ?? [];
      const delivered_items = carpets.filter((c) => c.status === "delivered").length;
      const remaining_items = carpets.filter((c) => c.status !== "delivered").length;
      if (data.filter === "partial" && (delivered_items === 0 || remaining_items === 0)) {
        continue;
      }

      let body = "";
      let kind: SmsKind = "received";
      if (data.filter === "received_today") {
        body = tplReceived(inv.invoice_number);
        kind = "received";
      } else if (data.filter === "ready") {
        body = tplReady(inv.invoice_number);
        kind = "ready";
      } else if (data.filter === "partial") {
        body = tplPartial(inv.invoice_number, remaining_amount, remaining_items, delivered_items);
        kind = "partial";
      } else if (data.filter === "reminder_30") {
        body = tplReminder30(inv.invoice_number);
        kind = "reminder";
      } else if (data.filter === "delivered") {
        body = tplDelivered(inv.invoice_number);
        kind = "delivered";
      }

      out.push({
        invoice_id: inv.id,
        invoice_number: inv.invoice_number,
        customer_name: name,
        phone,
        body,
        kind,
        total_amount: total,
        remaining_amount,
        payment_status: inv.payment_status,
        remaining_items,
        sent: false,
        sent_at: null,
      });
    }

    // Trim partial filter output to pageSize after JS filtering
    const sliced = data.filter === "partial" ? out.slice(0, data.pageSize) : out;

    const ids = sliced.map((o) => o.invoice_id);
    if (ids.length) {
      const { data: sentLogs } = await supabaseAdmin
        .from("message_log")
        .select("invoice_id, kind, created_at")
        .eq("status", "sent")
        .in("invoice_id", ids);
      const map = new Map<string, string>();
      for (const r of ((sentLogs ?? []) as { invoice_id: string | null; kind: string; created_at: string }[])) {
        if (!r.invoice_id) continue;
        const key = `${r.invoice_id}:${r.kind}`;
        const prev = map.get(key);
        if (!prev || prev < r.created_at) map.set(key, r.created_at);
      }
      for (const o of sliced) {
        const at = map.get(`${o.invoice_id}:${o.kind}`);
        if (at) { o.sent = true; o.sent_at = at; }
      }
    }

    return {
      invoices: sliced,
      total: count ?? sliced.length,
      page: data.page,
      pageSize: data.pageSize,
    };
  });

export const logSmsSent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        invoiceId: z.string().uuid().nullable(),
        phone: z.string().trim().min(3).max(30),
        body: z.string().trim().min(1).max(500),
        kind: z.enum(["received", "ready", "partial", "reminder", "delivered", "manual"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context.userId);
    await supabaseAdmin.from("message_log").insert({
      invoice_id: data.invoiceId,
      phone: data.phone,
      kind: data.kind,
      body: data.body,
      status: "sent",
    });
    return { ok: true };
  });

export const getSmsStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { isAdmin } = await assertStaff(context.userId);
    if (!isAdmin) throw new Error("Forbidden");

    const now = new Date();
    const startDay = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    const startMonth = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const startYear = new Date(now.getFullYear(), 0, 1).toISOString();

    const q = (since: string) =>
      supabaseAdmin
        .from("message_log")
        .select("id", { count: "exact", head: true })
        .eq("status", "sent")
        .gte("created_at", since);

    const [t, m, y] = await Promise.all([q(startDay), q(startMonth), q(startYear)]);
    return {
      today: t.count ?? 0,
      month: m.count ?? 0,
      year: y.count ?? 0,
    };
  });

export type SmsLogEntry = {
  id: string;
  created_at: string;
  invoice_id: string | null;
  invoice_number: number | null;
  customer_name: string | null;
  phone: string;
  kind: string;
  body: string;
};

export const getSmsLog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        page: z.number().int().min(0).default(0),
        pageSize: z.number().int().min(10).max(200).default(50),
        search: z.string().trim().max(50).optional().default(""),
        kind: z.enum(["all", "received", "ready", "partial", "reminder", "delivered", "manual"]).default("all"),
      })
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    await assertStaff(context.userId);

    const from = data.page * data.pageSize;
    const to = from + data.pageSize - 1;
    const search = data.search.trim();

    let q = supabaseAdmin
      .from("message_log")
      .select("id, created_at, invoice_id, phone, kind, body, status", { count: "exact" })
      .eq("status", "sent")
      .order("created_at", { ascending: false });

    if (data.kind !== "all") {
      q = q.eq("kind", data.kind);
    }

    if (search) {
      // If pure digits and short → search as invoice_number; otherwise as phone.
      const digits = /^\d+$/.test(search);
      let invoiceIds: string[] = [];
      if (digits && search.length <= 8) {
        const { data: invs } = await supabaseAdmin
          .from("invoices")
          .select("id")
          .eq("invoice_number", Number(search))
          .limit(50);
        invoiceIds = ((invs ?? []) as { id: string }[]).map((r) => r.id);
      }
      if (invoiceIds.length > 0) {
        // Match invoice id OR phone substring
        const orClauses = [
          `invoice_id.in.(${invoiceIds.join(",")})`,
          `phone.ilike.%${search}%`,
        ].join(",");
        q = q.or(orClauses);
      } else {
        q = q.ilike("phone", `%${search}%`);
      }
    }

    q = q.range(from, to);

    const { data: logs, count } = await q;

    const ids = Array.from(
      new Set(((logs ?? []) as { invoice_id: string | null }[]).map((l) => l.invoice_id).filter((x): x is string => !!x)),
    );
    let invMap: Record<string, { invoice_number: number; customer_name: string | null }> = {};
    if (ids.length) {
      const { data: invs } = await supabaseAdmin
        .from("invoices")
        .select("id, invoice_number, customers(name)")
        .in("id", ids);
      for (const r of ((invs ?? []) as unknown as { id: string; invoice_number: number; customers: { name: string } | null }[])) {
        invMap[r.id] = { invoice_number: r.invoice_number, customer_name: r.customers?.name ?? null };
      }
    }

    const out: SmsLogEntry[] = ((logs ?? []) as unknown as { id: string; created_at: string; invoice_id: string | null; phone: string; kind: string; body: string }[]).map((l) => ({
      id: l.id,
      created_at: l.created_at,
      invoice_id: l.invoice_id,
      invoice_number: l.invoice_id ? invMap[l.invoice_id]?.invoice_number ?? null : null,
      customer_name: l.invoice_id ? invMap[l.invoice_id]?.customer_name ?? null : null,
      phone: l.phone,
      kind: l.kind,
      body: l.body,
    }));
    return {
      entries: out,
      total: count ?? out.length,
      page: data.page,
      pageSize: data.pageSize,
    };
  });
