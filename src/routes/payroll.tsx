import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Loader2, Plus, Trash2, Wallet, ReceiptText, Minus, CheckCircle2, AlertTriangle, Pencil, UserCheck, UserX, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { fmtJOD, fmtDate } from "@/lib/format";

export const Route = createFileRoute("/payroll")({
  component: PayrollPage,
  head: () => ({ meta: [{"title": "المصروفات والموظفون — المتألق الأولى لغسيل السجاد"}, {"name": "description", "content": "المصروفات والموظفون في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:title", "content": "المصروفات والموظفون — المتألق الأولى لغسيل السجاد"}, {"property": "og:description", "content": "المصروفات والموظفون في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),
});

type Employee = {
  id: string;
  full_name: string;
  base_salary: number;
  phone: string | null;
  active: boolean;
  created_at: string;
  start_date: string;
  cycle_anchor_date: string;
};
type Advance = { id: string; employee_id: string; amount: number; note: string | null; taken_at: string };
type Expense = { id: string; category: string; description: string | null; amount: number; spent_at: string };

// Add 1 month to YYYY-MM-DD date (clamp end of month)
function addOneMonth(dateStr: string): Date {
  const d = new Date(dateStr + "T00:00:00");
  const day = d.getDate();
  const next = new Date(d.getFullYear(), d.getMonth() + 1, day);
  // Clamp if overflowed (e.g. Jan 31 -> Mar 3)
  if (next.getDate() !== day) next.setDate(0);
  return next;
}

function diffDays(a: Date, b: Date) {
  return Math.floor((a.getTime() - b.getTime()) / (1000 * 60 * 60 * 24));
}

function PayrollPage() {
  const { t, lang } = useI18n();
  const { role, loading } = useAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useState<"employees" | "expenses">("employees");

  useEffect(() => { if (!loading && role !== "admin") navigate({ to: "/" }); }, [loading, role, navigate]);
  if (role !== "admin") return null;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <h1 className="text-2xl font-bold">{t("nav_payroll")}</h1>
      <div className="flex gap-2 border-b">
        {([
          { v: "employees", label: t("employees"), icon: Wallet },
          { v: "expenses", label: t("operational_expenses"), icon: ReceiptText },
        ] as const).map((x) => (
          <button key={x.v} onClick={() => setTab(x.v)} className={`flex items-center gap-1.5 border-b-2 px-4 py-2 text-sm ${tab === x.v ? "border-primary font-semibold text-primary" : "border-transparent text-muted-foreground"}`}>
            <x.icon className="h-4 w-4" /> {x.label}
          </button>
        ))}
      </div>
      {tab === "employees" ? <EmployeesSection lang={lang} t={t} /> : <ExpensesSection lang={lang} t={t} />}
    </div>
  );
}

function EmployeesSection({ lang, t }: { lang: any; t: (k: any) => string }) {
  const [emps, setEmps] = useState<Employee[]>([]);
  const [advances, setAdvances] = useState<Advance[]>([]);
  const [form, setForm] = useState({ full_name: "", base_salary: "", phone: "", start_date: new Date().toISOString().slice(0, 10) });
  const [selected, setSelected] = useState<string | null>(null);
  const [adv, setAdv] = useState({ amount: "", note: "" });
  const [loading, setLoading] = useState(false);
  const [paying, setPaying] = useState<string | null>(null);
  const [payoutModal, setPayoutModal] = useState<Employee | null>(null);
  const [payoutMode, setPayoutMode] = useState<"net" | "advance">("net");
  const [advanceInput, setAdvanceInput] = useState("");
  const [editingEmp, setEditingEmp] = useState<Employee | null>(null);
  const [editForm, setEditForm] = useState({ full_name: "", base_salary: "" });
  const [savingEdit, setSavingEdit] = useState(false);

  const load = async () => {
    const { data: e } = await supabase.from("employees" as any).select("*").order("created_at", { ascending: false });
    setEmps(((e as unknown) as Employee[]) ?? []);
    const { data: a } = await supabase.from("salary_advances" as any).select("*").order("taken_at", { ascending: false });
    setAdvances(((a as unknown) as Advance[]) ?? []);
  };
  useEffect(() => { load(); }, []);

  const addEmp = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const { error } = await supabase.from("employees" as any).insert({
      full_name: form.full_name.trim(),
      base_salary: parseFloat(form.base_salary) || 0,
      phone: form.phone || null,
      start_date: form.start_date,
      cycle_anchor_date: form.start_date,
    } as any);
    setLoading(false);
    if (error) return toast.error(error.message);
    setForm({ full_name: "", base_salary: "", phone: "", start_date: new Date().toISOString().slice(0, 10) });
    load();
  };

  const openEdit = (emp: Employee) => {
    setEditingEmp(emp);
    setEditForm({ full_name: emp.full_name, base_salary: String(emp.base_salary) });
  };

  const saveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEmp || !editForm.full_name.trim()) return;
    const salary = Number(editForm.base_salary);
    if (!Number.isFinite(salary) || salary < 0) {
      toast.error(lang === "fr" ? "Salaire invalide" : "المرتب غير صحيح");
      return;
    }
    setSavingEdit(true);
    const { error } = await supabase
      .from("employees" as any)
      .update({ full_name: editForm.full_name.trim(), base_salary: salary } as any)
      .eq("id", editingEmp.id);
    setSavingEdit(false);
    if (error) return toast.error(error.message);
    toast.success(lang === "fr" ? "Employé modifié" : "تم تعديل بيانات الموظف");
    setEditingEmp(null);
    await load();
  };

  const toggleEmployee = async (emp: Employee) => {
    const nextActive = !emp.active;
    const message = nextActive
      ? (lang === "fr" ? "Réactiver cet employé ?" : "هل تريد إعادة الموظف إلى الخدمة؟")
      : (lang === "fr" ? "Mettre fin au service de cet employé ?" : "هل تريد إيقاف خدمة هذا الموظف؟");
    if (!confirm(message)) return;
    const { error } = await supabase
      .from("employees" as any)
      .update({ active: nextActive } as any)
      .eq("id", emp.id);
    if (error) return toast.error(error.message);
    if (!nextActive && selected === emp.id) setSelected(null);
    toast.success(nextActive ? "تمت إعادة الموظف للخدمة" : "تم إيقاف خدمة الموظف");
    await load();
  };

  const addAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    await supabase.from("salary_advances" as any).insert({
      employee_id: selected,
      amount: parseFloat(adv.amount) || 0,
      note: adv.note || null,
    } as any);
    setAdv({ amount: "", note: "" });
    load();
  };

  const removeAdvance = async (id: string) => {
    await supabase.from("salary_advances" as any).delete().eq("id", id);
    load();
  };

  // Advances within current cycle (cycle_anchor_date .. cycle_end)
  const cycleAdvances = (emp: Employee) => {
    const start = new Date(emp.cycle_anchor_date + "T00:00:00");
    const end = addOneMonth(emp.cycle_anchor_date);
    return advances.filter((a) => {
      if (a.employee_id !== emp.id) return false;
      const t = new Date(a.taken_at);
      return t >= start && t < end;
    });
  };

  const payoutNet = async (emp: Employee) => {
    const cycleEnd = addOneMonth(emp.cycle_anchor_date);
    const cycleEndStr = cycleEnd.toISOString().slice(0, 10);
    const advs = cycleAdvances(emp);
    const advTotal = advs.reduce((s, a) => s + Number(a.amount), 0);
    const net = Math.max(0, Number(emp.base_salary) - advTotal);
    const now = new Date();
    const ts = `${String(now.getDate()).padStart(2, "0")}/${String(now.getMonth() + 1).padStart(2, "0")}/${now.getFullYear()} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    setPaying(emp.id);
    try {
      if (net > 0) {
        const { error: expErr } = await supabase.from("expenses" as any).insert({
          category: "رواتب",
          description: `صرف صافي راتب ${emp.full_name} عن دورة ${emp.cycle_anchor_date} → ${cycleEndStr} (الأساسي ${emp.base_salary} - السلف ${advTotal}). تم التسليم في ${ts}`,
          amount: net,
          spent_at: now.toISOString().slice(0, 10),
        } as any);
        if (expErr) throw expErr;
      }
      if (advs.length > 0) {
        await supabase.from("salary_advances" as any).delete().in("id", advs.map((a) => a.id));
      }
      const { error: updErr } = await supabase
        .from("employees" as any)
        .update({ cycle_anchor_date: cycleEndStr } as any)
        .eq("id", emp.id);
      if (updErr) throw updErr;
      toast.success(lang === "fr" ? "Salaire payé et cycle clôturé" : "تم تسليم المرتب وقفل الدورة");
      setPayoutModal(null);
      load();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setPaying(null);
    }
  };

  const payoutAdvance = async (emp: Employee, amount: number) => {
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error(lang === "fr" ? "Montant invalide" : "المبلغ غير صحيح");
      return;
    }
    const now = new Date();
    const ts = `${String(now.getDate()).padStart(2, "0")}/${String(now.getMonth() + 1).padStart(2, "0")}/${now.getFullYear()} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    setPaying(emp.id);
    try {
      const { error: advErr } = await supabase.from("salary_advances" as any).insert({
        employee_id: emp.id,
        amount,
        note: `سلفية مصروفة في ${ts}`,
      } as any);
      if (advErr) throw advErr;
      const { error: expErr } = await supabase.from("expenses" as any).insert({
        category: "سلف رواتب",
        description: `صرف سلفية للموظف ${emp.full_name} بقيمة ${amount}. تم في ${ts}`,
        amount,
        spent_at: now.toISOString().slice(0, 10),
      } as any);
      if (expErr) throw expErr;
      toast.success(lang === "fr" ? "Avance enregistrée" : "تم صرف السلفية");
      setPayoutModal(null);
      setAdvanceInput("");
      load();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setPaying(null);
    }
  };

  const openPayout = (emp: Employee) => {
    setPayoutMode("net");
    setAdvanceInput("");
    setPayoutModal(emp);
  };

  const empAdvances = useMemo(() => {
    const emp = emps.find((e) => e.id === selected);
    return emp ? cycleAdvances(emp) : [];
  }, [advances, selected, emps]);
  const empAdvTotal = empAdvances.reduce((s, a) => s + Number(a.amount), 0);
  const selectedEmp = emps.find((e) => e.id === selected);

  const now = new Date();

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <div className="space-y-4">
        <form onSubmit={addEmp} className="grid gap-2 rounded-xl border bg-card p-4 shadow-sm sm:grid-cols-4">
          <input required placeholder={t("full_name")} value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className="rounded-md border bg-background px-3 py-2 sm:col-span-2" />
          <input required type="number" step="0.01" min="0" placeholder={t("base_salary")} value={form.base_salary} onChange={(e) => setForm({ ...form, base_salary: e.target.value })} className="rounded-md border bg-background px-3 py-2" />
          <input placeholder={t("phone")} dir="ltr" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="rounded-md border bg-background px-3 py-2" />
          <label className="text-xs text-muted-foreground sm:col-span-4">
            {lang === "fr" ? "Date de début de travail" : "تاريخ مباشرة العمل"}
          </label>
          <input required type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} className="rounded-md border bg-background px-3 py-2 sm:col-span-4" />
          <button disabled={loading} className="sm:col-span-4 flex items-center justify-center gap-2 rounded-md bg-primary py-2 font-semibold text-primary-foreground disabled:opacity-60">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} {t("add")}
          </button>
        </form>

        <div className="rounded-xl border bg-card p-4 shadow-sm overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-start text-muted-foreground">
                <th className="py-2 text-start">{t("name")}</th>
                <th className="py-2 text-start">{t("base_salary")}</th>
                <th className="py-2 text-start">{lang === "fr" ? "Avances cycle" : "سلف الدورة"}</th>
                <th className="py-2 text-start">{lang === "fr" ? "Fin cycle" : "نهاية الدورة"}</th>
                <th className="py-2 text-start">{lang === "fr" ? "Action" : "الإجراء"}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {emps.map((e) => {
                const advs = cycleAdvances(e);
                const advTotal = advs.reduce((s, x) => s + Number(x.amount), 0);
                const cycleEnd = addOneMonth(e.cycle_anchor_date);
                const cycleEndStr = cycleEnd.toISOString().slice(0, 10);
                const daysSinceEnd = diffDays(now, cycleEnd);
                const cycleClosed = daysSinceEnd >= 0;
                const overdue = daysSinceEnd > 5;
                const net = Math.max(0, Number(e.base_salary) - advTotal);
                return (
                  <tr key={e.id} className={`cursor-pointer border-b last:border-0 hover:bg-accent/40 ${selected === e.id ? "bg-accent/60" : ""} ${!e.active ? "opacity-60" : ""}`} onClick={() => e.active && setSelected(e.id)}>
                    <td className="py-2 font-medium">
                      <div className="flex items-center gap-2">
                        {e.full_name}
                        {!e.active && (
                          <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                            {lang === "fr" ? "Service arrêté" : "متوقف عن الخدمة"}
                          </span>
                        )}
                        {overdue && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-destructive/10 px-1.5 py-0.5 text-[10px] font-semibold text-destructive">
                            <AlertTriangle className="h-3 w-3" /> {lang === "fr" ? "En retard" : "متأخر عن الصرف"}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-muted-foreground">
                        {lang === "fr" ? "Début" : "مباشرة"}: {e.start_date}
                      </div>
                    </td>
                    <td className="py-2 tabular-nums">{fmtJOD(e.base_salary, lang)}</td>
                    <td className="py-2 tabular-nums text-amber-600">- {fmtJOD(advTotal, lang)}</td>
                    <td className="py-2 text-xs">
                      <div className={overdue ? "font-bold text-destructive" : ""}>{cycleEndStr}</div>
                      {cycleClosed ? (
                        <span className={`text-[10px] ${overdue ? "text-destructive" : "text-success"}`}>
                          {lang === "fr" ? `Clos depuis ${daysSinceEnd}j` : `مقفل منذ ${daysSinceEnd} يوم`}
                        </span>
                      ) : (
                        <span className="text-[10px] text-muted-foreground">
                          {lang === "fr" ? `Dans ${-daysSinceEnd}j` : `بعد ${-daysSinceEnd} يوم`}
                        </span>
                      )}
                    </td>
                    <td className="py-2">
                      <button
                        onClick={(ev) => { ev.stopPropagation(); openPayout(e); }}
                        disabled={paying === e.id || !e.active}
                        className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-60 ${overdue ? "bg-destructive" : cycleClosed ? "bg-success" : "bg-primary"}`}
                      >
                        {paying === e.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                        {lang === "fr" ? `Payer ${fmtJOD(net, lang)}` : `تسليم المتبقي ${fmtJOD(net, lang)}`}
                      </button>
                    </td>
                    <td className="py-2 text-end">
                      <div className="flex items-center justify-end gap-1">
                        <button title={lang === "fr" ? "Modifier" : "تعديل الاسم والمرتب"} onClick={(ev) => { ev.stopPropagation(); openEdit(e); }} className="rounded-md p-1.5 text-primary hover:bg-primary/10">
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button title={e.active ? "إيقاف الخدمة" : "إعادة للخدمة"} onClick={(ev) => { ev.stopPropagation(); void toggleEmployee(e); }} className={`rounded-md p-1.5 ${e.active ? "text-destructive hover:bg-destructive/10" : "text-success hover:bg-success/10"}`}>
                          {e.active ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="space-y-4">
        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <h3 className="mb-3 font-semibold">
            {selectedEmp ? `${t("salary_advances")} — ${selectedEmp.full_name}` : (lang === "fr" ? "Sélectionnez un employé" : "اختر موظفاً")}
          </h3>
          {selectedEmp && (
            <>
              <div className="mb-3 rounded-md bg-muted/50 px-3 py-2 text-xs">
                {lang === "fr" ? "Cycle actuel" : "الدورة الحالية"}:{" "}
                <span className="font-semibold">
                  {selectedEmp.cycle_anchor_date} → {addOneMonth(selectedEmp.cycle_anchor_date).toISOString().slice(0, 10)}
                </span>
              </div>
              <form onSubmit={addAdvance} className="grid gap-2 sm:grid-cols-3">
                <input required type="number" step="0.01" min="0" placeholder={t("advance_amount")} value={adv.amount} onChange={(e) => setAdv({ ...adv, amount: e.target.value })} className="rounded-md border bg-background px-3 py-2" />
                <input placeholder={t("note")} value={adv.note} onChange={(e) => setAdv({ ...adv, note: e.target.value })} className="rounded-md border bg-background px-3 py-2 sm:col-span-2" />
                <button className="sm:col-span-3 flex items-center justify-center gap-2 rounded-md bg-primary py-2 text-sm font-semibold text-primary-foreground">
                  <Minus className="h-4 w-4" /> {t("add")} {t("salary_advances")}
                </button>
              </form>
              <div className="mt-3 max-h-80 overflow-auto">
                <table className="w-full text-xs">
                  <thead><tr className="border-b text-start text-muted-foreground"><th className="py-1 text-start">{t("date")}</th><th className="py-1 text-start">{t("amount")}</th><th className="py-1 text-start">{t("note")}</th><th></th></tr></thead>
                  <tbody>
                    {empAdvances.map((a) => (
                      <tr key={a.id} className="border-b last:border-0">
                        <td className="py-1.5">{fmtDate(a.taken_at, lang)}</td>
                        <td className="py-1.5 tabular-nums">{fmtJOD(a.amount, lang)}</td>
                        <td className="py-1.5">{a.note || "—"}</td>
                        <td className="py-1.5"><button onClick={() => removeAdvance(a.id)} className="rounded-md p-1 text-destructive hover:bg-destructive/10"><Trash2 className="h-3.5 w-3.5" /></button></td>
                      </tr>
                    ))}
                    {empAdvances.length === 0 && (
                      <tr><td colSpan={4} className="py-3 text-center text-muted-foreground">
                        {lang === "fr" ? "Aucune avance dans ce cycle" : "لا توجد سلف في هذه الدورة"}
                      </td></tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 flex justify-between rounded-md bg-muted px-3 py-2 text-sm">
                <span>{lang === "fr" ? "Total avances cycle" : "إجمالي سلف الدورة"}</span>
                <span className="font-bold tabular-nums">{fmtJOD(empAdvTotal, lang)}</span>
              </div>
              <div className="mt-1 flex justify-between rounded-md bg-success/10 px-3 py-2 text-sm">
                <span>{lang === "fr" ? "Net à payer" : "الصافي المستحق"}</span>
                <span className="font-bold tabular-nums text-success">{fmtJOD(Math.max(0, Number(selectedEmp.base_salary) - empAdvTotal), lang)}</span>
              </div>
            </>
          )}
        </div>
      </div>

      {payoutModal && (() => {
        const advs = cycleAdvances(payoutModal);
        const advTotal = advs.reduce((s, x) => s + Number(x.amount), 0);
        const net = Math.max(0, Number(payoutModal.base_salary) - advTotal);
        const advNum = parseFloat(advanceInput) || 0;
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setPayoutModal(null)}>
            <div className="w-full max-w-md rounded-xl bg-card p-5 shadow-xl space-y-4" onClick={(e) => e.stopPropagation()}>
              <h3 className="text-lg font-bold">{lang === "fr" ? "Paiement" : "تسليم المرتب"} — {payoutModal.full_name}</h3>
              <div className="rounded-md bg-muted/50 p-3 text-xs space-y-1">
                <div className="flex justify-between"><span>{lang === "fr" ? "Salaire de base" : "الراتب الأساسي"}</span><span className="tabular-nums">{fmtJOD(payoutModal.base_salary, lang)}</span></div>
                <div className="flex justify-between"><span>{lang === "fr" ? "Avances cycle" : "السلفيات الحالية"}</span><span className="tabular-nums text-amber-600">- {fmtJOD(advTotal, lang)}</span></div>
                <div className="flex justify-between border-t pt-1 font-bold"><span>{lang === "fr" ? "Net" : "المتبقي"}</span><span className="tabular-nums text-success">{fmtJOD(net, lang)}</span></div>
              </div>

              <div className="flex gap-2">
                <button onClick={() => setPayoutMode("net")} className={`flex-1 rounded-md border px-3 py-2 text-xs font-semibold ${payoutMode === "net" ? "border-primary bg-primary/10 text-primary" : ""}`}>
                  {lang === "fr" ? "Solder & clôturer" : "تسليم الصافي وقفل الدورة"}
                </button>
                <button onClick={() => setPayoutMode("advance")} className={`flex-1 rounded-md border px-3 py-2 text-xs font-semibold ${payoutMode === "advance" ? "border-primary bg-primary/10 text-primary" : ""}`}>
                  {lang === "fr" ? "Avance" : "صرف سلفية"}
                </button>
              </div>

              {payoutMode === "net" ? (
                <div className="space-y-3">
                  <p className="text-xs text-muted-foreground">
                    {lang === "fr"
                      ? `Confirmer le paiement de ${fmtJOD(net, lang)} د.ل, remettre les avances à 0 et démarrer un nouveau cycle.`
                      : `سيتم تسليم ${fmtJOD(net, lang)} د.ل، تصفير السلفيات، وبدء دورة شهرية جديدة.`}
                  </p>
                  <button
                    disabled={paying === payoutModal.id}
                    onClick={() => payoutNet(payoutModal)}
                    className="w-full rounded-md bg-success py-2 font-bold text-white disabled:opacity-60"
                  >
                    {paying === payoutModal.id ? "..." : (lang === "fr" ? "Confirmer le paiement" : "تأكيد تسليم الصافي وقفل الدورة")}
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <label className="text-xs font-semibold">{lang === "fr" ? "Montant de l'avance" : "مبلغ السلفية"}</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={advanceInput}
                    onChange={(e) => setAdvanceInput(e.target.value)}
                    className="w-full rounded-md border bg-background px-3 py-2"
                    placeholder="0.00"
                  />
                  <p className="text-xs text-muted-foreground">
                    {lang === "fr"
                      ? `Après cette avance, le net restant sera ${fmtJOD(Math.max(0, net - advNum), lang)} د.ل.`
                      : `بعد صرف السلفية سيصبح المتبقي ${fmtJOD(Math.max(0, net - advNum), lang)} د.ل. تاريخ الدورة لن يتغير.`}
                  </p>
                  <button
                    disabled={paying === payoutModal.id || advNum <= 0}
                    onClick={() => payoutAdvance(payoutModal, advNum)}
                    className="w-full rounded-md bg-primary py-2 font-bold text-primary-foreground disabled:opacity-60"
                  >
                    {paying === payoutModal.id ? "..." : (lang === "fr" ? "Confirmer l'avance" : "تأكيد صرف السلفية")}
                  </button>
                </div>
              )}

              <button onClick={() => setPayoutModal(null)} className="w-full rounded-md border py-2 text-xs">
                {lang === "fr" ? "Annuler" : "إلغاء"}
              </button>
            </div>
          </div>
        );
      })()}

      {editingEmp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/60 p-4" onClick={() => setEditingEmp(null)}>
          <form onSubmit={saveEmployee} className="w-full max-w-md space-y-4 rounded-xl bg-card p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-lg font-bold">{lang === "fr" ? "Modifier l’employé" : "تعديل بيانات الموظف"}</h3>
              <button type="button" title="إغلاق" onClick={() => setEditingEmp(null)} className="rounded-md p-1.5 text-muted-foreground hover:bg-accent">
                <X className="h-4 w-4" />
              </button>
            </div>
            <label className="block space-y-1.5 text-sm font-semibold">
              <span>{lang === "fr" ? "Nom" : "اسم الموظف"}</span>
              <input required value={editForm.full_name} onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })} className="w-full rounded-md border bg-background px-3 py-2 font-normal" />
            </label>
            <label className="block space-y-1.5 text-sm font-semibold">
              <span>{lang === "fr" ? "Salaire" : "المرتب الأساسي"}</span>
              <input required type="number" min="0" step="0.01" inputMode="decimal" value={editForm.base_salary} onChange={(e) => setEditForm({ ...editForm, base_salary: e.target.value })} className="w-full rounded-md border bg-background px-3 py-2 font-normal" />
            </label>
            <button disabled={savingEdit} className="flex w-full items-center justify-center gap-2 rounded-md bg-primary py-2.5 font-bold text-primary-foreground disabled:opacity-60">
              {savingEdit && <Loader2 className="h-4 w-4 animate-spin" />}
              {lang === "fr" ? "Enregistrer" : "حفظ التعديل"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

type Preset = { id: string; name: string; default_amount: number; sort_order: number; active: boolean };

function FixedExpenseBoxes({ lang, onAdded }: { lang: any; onAdded: () => void }) {
  const [presets, setPresets] = useState<Preset[]>([]);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const { data } = await supabase
      .from("expense_presets" as any)
      .select("*")
      .eq("active", true)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    const list = ((data as unknown) as Preset[]) ?? [];
    setPresets(list);
  };
  useEffect(() => { load(); }, []);

  const addPreset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    const { error } = await supabase.from("expense_presets" as any).insert({
      name: newName.trim(),
      default_amount: 0,
      sort_order: presets.length,
    } as any);
    if (error) return toast.error(error.message);
    setNewName("");
    load();
  };

  const removePreset = async (id: string) => {
    await supabase.from("expense_presets" as any).delete().eq("id", id);
    load();
  };

  const record = async (p: Preset) => {
    const amt = parseFloat(amounts[p.id] ?? "");
    if (!amt || amt <= 0) return toast.error(lang === "fr" ? "Montant invalide" : "أدخل مبلغاً صحيحاً");
    const { error } = await supabase.from("expenses" as any).insert({
      category: p.name,
      description: lang === "fr" ? "Dépense fixe" : "مصروف ثابت",
      amount: amt,
      spent_at: date,
    } as any);
    if (error) return toast.error(error.message);
    toast.success(lang === "fr" ? "Enregistré" : "تم التسجيل");
    setAmounts((prev) => ({ ...prev, [p.id]: "" }));
    onAdded();
  };

  const recordAll = async () => {
    const items = presets
      .map((p) => ({ p, amt: parseFloat(amounts[p.id] ?? "") }))
      .filter((x) => x.amt > 0);
    if (!items.length) return toast.error(lang === "fr" ? "Aucun montant" : "لا توجد مبالغ");
    setBusy(true);
    const { error } = await supabase.from("expenses" as any).insert(
      items.map(({ p, amt }) => ({
        category: p.name,
        description: lang === "fr" ? "Dépense fixe" : "مصروف ثابت",
        amount: amt,
        spent_at: date,
      })) as any,
    );
    setBusy(false);
    if (error) return toast.error(error.message);
    toast.success(lang === "fr" ? "Enregistré" : "تم تسجيل كل البنود");
    setAmounts({});
    onAdded();
  };

  const totalTyped = presets.reduce((s, p) => s + (parseFloat(amounts[p.id] ?? "") || 0), 0);

  return (
    <div className="rounded-xl border bg-card p-4 shadow-sm space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold">{lang === "fr" ? "Dépenses fixes" : "بنود المصروفات الثابتة"}</h3>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="rounded-md border bg-background px-2 py-1 text-xs" />
      </div>

      {presets.length === 0 && (
        <p className="text-xs text-muted-foreground">
          {lang === "fr" ? "Ajoutez vos propres postes ci-dessous." : "أضف بنودك الثابتة بالأسفل (إيجار، كهرباء، ماء...)"}
        </p>
      )}

      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {presets.map((p) => (
          <div key={p.id} className="rounded-lg border bg-background p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-sm font-semibold">{p.name}</span>
              <button onClick={() => removePreset(p.id)} className="rounded-md p-1 text-destructive hover:bg-destructive/10"><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
            <input
              type="number" step="0.01" min="0" inputMode="decimal"
              value={amounts[p.id] ?? ""}
              onChange={(e) => setAmounts({ ...amounts, [p.id]: e.target.value })}
              placeholder="0.00"
              className="w-full rounded-md border bg-card px-2 py-1.5 text-sm tabular-nums"
            />
            <button onClick={() => record(p)} className="w-full rounded-md bg-primary py-1.5 text-xs font-semibold text-primary-foreground">
              {lang === "fr" ? "Enregistrer" : "تسجيل"}
            </button>
          </div>
        ))}
      </div>

      {presets.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2">
          <span className="text-sm font-bold tabular-nums">
            {lang === "fr" ? "Total saisi" : "إجمالي المُدخل"}: {fmtJOD(totalTyped, lang)} د.ل
          </span>
          <button disabled={busy} onClick={recordAll} className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50">
            {lang === "fr" ? "Tout enregistrer" : "تسجيل الكل"}
          </button>
        </div>
      )}

      <form onSubmit={addPreset} className="grid gap-2 border-t pt-3 sm:grid-cols-2">
        <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={lang === "fr" ? "Nom du poste" : "اسم البند (إيجار...)"} className="rounded-md border bg-background px-3 py-2 text-sm" />
        <button className="flex items-center justify-center gap-2 rounded-md border py-2 text-sm font-semibold">
          <Plus className="h-4 w-4" /> {lang === "fr" ? "Ajouter un poste" : "إضافة بند ثابت"}
        </button>
      </form>
    </div>
  );
}

function ExpensesSection({ lang, t }: { lang: any; t: (k: any) => string }) {
  const [rows, setRows] = useState<Expense[]>([]);
  const [form, setForm] = useState({ category: "", description: "", amount: "", spent_at: new Date().toISOString().slice(0, 10) });

  const load = async () => {
    const { data } = await supabase.from("expenses" as any).select("*").order("spent_at", { ascending: false });
    setRows(((data as unknown) as Expense[]) ?? []);
  };
  useEffect(() => { load(); }, []);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const { error } = await supabase.from("expenses" as any).insert({
      category: form.category.trim(),
      description: form.description || null,
      amount: parseFloat(form.amount) || 0,
      spent_at: form.spent_at,
    } as any);
    if (error) return toast.error(error.message);
    setForm({ category: "", description: "", amount: "", spent_at: new Date().toISOString().slice(0, 10) });
    load();
  };

  const remove = async (id: string) => {
    await supabase.from("expenses" as any).delete().eq("id", id);
    load();
  };

  const total = rows.reduce((s, r) => s + Number(r.amount), 0);

  return (
    <div className="space-y-4">
      <FixedExpenseBoxes lang={lang} onAdded={load} />

      <form onSubmit={add} className="grid gap-2 rounded-xl border bg-card p-4 shadow-sm sm:grid-cols-5">
        <input required placeholder={t("category")} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="rounded-md border bg-background px-3 py-2" />
        <input placeholder={t("description")} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="rounded-md border bg-background px-3 py-2 sm:col-span-2" />
        <input required type="number" step="0.01" min="0" placeholder={t("amount")} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className="rounded-md border bg-background px-3 py-2" />
        <input required type="date" value={form.spent_at} onChange={(e) => setForm({ ...form, spent_at: e.target.value })} className="rounded-md border bg-background px-3 py-2" />
        <button className="sm:col-span-5 flex items-center justify-center gap-2 rounded-md bg-primary py-2 font-semibold text-primary-foreground">
          <Plus className="h-4 w-4" /> {t("add")}
        </button>
      </form>

      <div className="rounded-xl border bg-card p-4 shadow-sm">
        <table className="w-full text-sm">
          <thead><tr className="border-b text-start text-muted-foreground"><th className="py-2 text-start">{t("date")}</th><th className="py-2 text-start">{t("category")}</th><th className="py-2 text-start">{t("description")}</th><th className="py-2 text-start">{t("amount")}</th><th></th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b last:border-0">
                <td className="py-2">{r.spent_at}</td>
                <td className="py-2">{r.category}</td>
                <td className="py-2 text-muted-foreground">{r.description || "—"}</td>
                <td className="py-2 tabular-nums">{fmtJOD(r.amount, lang)}</td>
                <td className="py-2 text-end"><button onClick={() => remove(r.id)} className="rounded-md p-1.5 text-destructive hover:bg-destructive/10"><Trash2 className="h-4 w-4" /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-2 flex justify-between border-t pt-2 text-sm font-bold">
          <span>{lang === "fr" ? "Total" : "الإجمالي"}</span>
          <span className="tabular-nums">{fmtJOD(total, lang)} د.ل</span>
        </div>
      </div>
    </div>
  );
}
