import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type ExpenseItem = {
  category: string;
  description: string | null;
  amount: number;
  spent_at: string;
};

export type AdvanceItem = {
  employee_id: string;
  employee_name: string;
  amount: number;
  note: string | null;
  taken_at: string;
};

export type FinancialDetails = {
  expenses: ExpenseItem[];
  expenses_by_category: { category: string; total: number }[];
  advances: AdvanceItem[];
  advances_by_employee: { employee_id: string; employee_name: string; total: number }[];
};

function pad(n: number) { return String(n).padStart(2, "0"); }
function todayDateStr() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

async function loadDetails(fromDate: string, toDate: string): Promise<FinancialDetails> {
  const startISO = new Date(`${fromDate}T00:00:00`).toISOString();
  const endISO = new Date(`${toDate}T23:59:59.999`).toISOString();

  const [{ data: exp, error: expErr }, { data: adv, error: advErr }] = await Promise.all([
    (supabaseAdmin as any)
      .from("expenses")
      .select("category, description, amount, spent_at")
      .gte("spent_at", fromDate)
      .lte("spent_at", toDate)
      .order("spent_at", { ascending: false }),
    (supabaseAdmin as any)
      .from("salary_advances")
      .select("employee_id, amount, note, taken_at")
      .gte("taken_at", startISO)
      .lte("taken_at", endISO)
      .order("taken_at", { ascending: false }),
  ]);
  if (expErr) throw new Error(expErr.message);
  if (advErr) throw new Error(advErr.message);

  const empIds = Array.from(new Set((adv ?? []).map((a: any) => a.employee_id).filter(Boolean)));
  const empMap = new Map<string, string>();
  if (empIds.length) {
    const { data: emps } = await (supabaseAdmin as any)
      .from("employees")
      .select("id, full_name")
      .in("id", empIds);
    for (const e of emps ?? []) empMap.set(e.id, e.full_name);
  }

  const expenses: ExpenseItem[] = (exp ?? []).map((r: any) => ({
    category: r.category ?? "غير محدد",
    description: r.description ?? null,
    amount: Number(r.amount ?? 0),
    spent_at: r.spent_at,
  }));
  const catMap = new Map<string, number>();
  for (const e of expenses) catMap.set(e.category, (catMap.get(e.category) ?? 0) + e.amount);
  const expenses_by_category = Array.from(catMap.entries())
    .map(([category, total]) => ({ category, total }))
    .sort((a, b) => b.total - a.total);

  const advances: AdvanceItem[] = (adv ?? []).map((r: any) => ({
    employee_id: r.employee_id,
    employee_name: empMap.get(r.employee_id) ?? "موظف غير معروف",
    amount: Number(r.amount ?? 0),
    note: r.note ?? null,
    taken_at: r.taken_at,
  }));
  const advMap = new Map<string, { name: string; total: number }>();
  for (const a of advances) {
    const cur = advMap.get(a.employee_id) ?? { name: a.employee_name, total: 0 };
    cur.total += a.amount;
    advMap.set(a.employee_id, cur);
  }
  const advances_by_employee = Array.from(advMap.entries())
    .map(([employee_id, v]) => ({ employee_id, employee_name: v.name, total: v.total }))
    .sort((a, b) => b.total - a.total);

  return { expenses, expenses_by_category, advances, advances_by_employee };
}

export const getDailyReportExtras = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async (): Promise<FinancialDetails> => {
    const d = todayDateStr();
    return await loadDetails(d, d);
  });

export const getFinancialDetailsRange = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }).parse(d),
  )
  .handler(async ({ data }): Promise<FinancialDetails> => {
    return await loadDetails(data.from, data.to);
  });

export const getFinancialDetailsByRange = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ range: z.enum(["today", "month", "year"]) }).parse(d))
  .handler(async ({ data }): Promise<FinancialDetails> => {
    const now = new Date();
    let start: Date;
    if (data.range === "today") start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    else if (data.range === "month") start = new Date(now.getFullYear(), now.getMonth(), 1);
    else start = new Date(now.getFullYear(), 0, 1);
    const fromStr = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`;
    return await loadDetails(fromStr, todayDateStr());
  });
