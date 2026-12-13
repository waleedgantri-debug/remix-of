import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, TrendingUp, TrendingDown, ReceiptText, Square, BarChart3, AlertCircle, Users, Crown, PieChart as PieIcon, Clock, UserX, ShieldAlert, Phone, Truck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { fmtJOD, fmtNum } from "@/lib/format";
import { getStats } from "@/lib/stats.functions";
import { getStatsExtras } from "@/lib/stats-extras.functions";
import { getManagerInsights } from "@/lib/manager-insights.functions";
import { getFinancialDetailsByRange, type FinancialDetails } from "@/lib/daily-report.functions";
import { LineChart, Line, XAxis, YAxis, Tooltip as RTooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { DailyReportBanner } from "@/components/DailyReportBanner";

export const Route = createFileRoute("/stats")({
  component: StatsPage,
  head: () => ({ meta: [{"title": "الإحصائيات — المتألق الأولى لغسيل السجاد"}, {"name": "description", "content": "الإحصائيات في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:title", "content": "الإحصائيات — المتألق الأولى لغسيل السجاد"}, {"property": "og:description", "content": "الإحصائيات في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),
});

type Range = "today" | "month" | "year";

function StatsPage() {
  const { t, lang } = useI18n();
  const { role, loading } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const fn = useServerFn(getStats);
  const extrasFn = useServerFn(getStatsExtras);
  const insightsFn = useServerFn(getManagerInsights);
  const [range, setRange] = useState<Range>("today");
  const [incomeOpen, setIncomeOpen] = useState(false);
  const [metersOpen, setMetersOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [expOpen, setExpOpen] = useState(false);

  useEffect(() => {
    if (!loading && role !== "admin") navigate({ to: "/" });
  }, [loading, role, navigate]);

  // Live updates: invalidate stats whenever invoices or cash transactions change
  useEffect(() => {
    if (role !== "admin") return;
    const channel = supabase
      .channel("stats-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "cash_transactions" }, () => {
        queryClient.invalidateQueries({ queryKey: ["stats"] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "invoices" }, () => {
        queryClient.invalidateQueries({ queryKey: ["stats"] });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "expenses" }, () => {
        queryClient.invalidateQueries({ queryKey: ["stats"] });
      })
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [queryClient, role]);

  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: ["stats", range],
    queryFn: () => fn({ data: { range } }),
    enabled: role === "admin",
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
    refetchInterval: 10000,
  });

  const extras = useQuery({
    queryKey: ["stats-extras", range],
    queryFn: () => extrasFn({ data: { range } }),
    enabled: role === "admin",
    staleTime: 30_000,
    refetchInterval: 30_000,
  });

  const insights = useQuery({
    queryKey: ["manager-insights", range],
    queryFn: () => insightsFn({ data: { range } }),
    enabled: role === "admin",
    staleTime: 30_000,
    refetchInterval: 30_000,
  });

  const detailsFn = useServerFn(getFinancialDetailsByRange);
  const details = useQuery({
    queryKey: ["financial-details", range],
    queryFn: () => detailsFn({ data: { range } }),
    enabled: role === "admin",
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  if (role !== "admin") return null;

  const ranges: { v: Range; label: string }[] = [
    { v: "today", label: t("today") },
    { v: "month", label: t("this_month") },
    { v: "year", label: t("this_year") },
  ];

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold">{t("nav_stats")}</h1>
          {isFetching && !isLoading && (
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setAddOpen(true)}
            className="rounded-md border-2 border-primary bg-primary px-4 py-1.5 text-sm font-bold text-primary-foreground hover:opacity-90"
          >
            + إضافة مبلغ يدوي
          </button>
          <button
            onClick={() => setExpOpen(true)}
            className="rounded-md border-2 border-rose-600 px-4 py-1.5 text-sm font-bold text-rose-700 hover:bg-rose-600/10 dark:text-rose-300"
          >
            − مصروف تشغيلي
          </button>
          <div className="flex rounded-md border bg-card p-1">
            {ranges.map((r) => (
              <button
                key={r.v}
                onClick={() => setRange(r.v)}
                className={`rounded-md px-4 py-1.5 text-sm font-medium transition ${
                  range === r.v ? "bg-primary text-primary-foreground" : "hover:bg-accent"
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {isLoading || !data ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : error ? (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-5 text-destructive">
          {(error as Error).message}
        </div>
      ) : (
        <>
          {range === "today" && <DailyReportBanner />}

          {/* Top KPI cards */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card
              icon={TrendingUp}
              label={lang === "fr" ? "Total revenu encaissé" : "إجمالي الدخل المحصّل"}
              value={`${fmtJOD(data.revenue, lang)} د.ل`}
              tone="success"
              onClick={() => setIncomeOpen(true)}
            />
            <Card
              icon={Truck}
              label={lang === "fr" ? "Revenu de livraison" : "دخل التوصيل"}
              value={`${fmtJOD(data.delivery_income, lang)} د.ل`}
              tone="primary"
            />
            <Card
              icon={Square}
              label={lang === "fr" ? "Total m²" : "إجمالي الأمتار"}
              value={`${fmtNum(data.total_meters, lang)} m²`}
              tone="primary"
              onClick={() => setMetersOpen(true)}
            />
            <Card
              icon={BarChart3}
              label={t("invoices_count")}
              value={String(data.invoices_count)}
              tone="primary"
            />
            <Card
              icon={AlertCircle}
              label={lang === "fr" ? "Impayés" : "غير محصّل"}
              value={`${fmtJOD(data.outstanding, lang)} د.ل`}
              tone="amber"
            />
            <Card
              icon={ReceiptText}
              label={lang === "fr" ? "Dépenses opérationnelles" : "المصروفات التشغيلية"}
              value={`${fmtJOD(data.expenses_total, lang)} د.ل`}
              tone="destructive"
            />
            <Card
              icon={TrendingDown}
              label={lang === "fr" ? "Net après dépenses" : "الصافي بعد المصروفات والسلف"}
              value={`${fmtJOD(data.revenue - data.expenses_total - data.advances_total, lang)} د.ل`}
              tone={data.revenue - data.expenses_total - data.advances_total >= 0 ? "success" : "destructive"}
            />

          </div>

          <p className="text-center text-xs text-muted-foreground">
            {lang === "fr"
              ? "Les chiffres se mettent à jour automatiquement à chaque encaissement."
              : "تتحدث الأرقام تلقائياً عند أي حركة دخل أو تسليم فاتورة."}
          </p>

          <FinancialDetailsSection details={details.data} loading={details.isLoading} lang={lang} />

          <ExtrasSection extras={extras.data} loading={extras.isLoading} range={range} lang={lang} />

          <InsightsSection insights={insights.data} loading={insights.isLoading} lang={lang} />

        </>
      )}

      <IncomeBreakdownDialog
        open={incomeOpen}
        onOpenChange={setIncomeOpen}
        byKind={data?.by_kind ?? {}}
        byChannel={data?.by_channel ?? {}}
        entries={data?.entries ?? []}
        total={data?.revenue ?? 0}
        lang={lang}
      />
      <MetersBreakdownDialog
        open={metersOpen}
        onOpenChange={setMetersOpen}
        range={range}
        total={data?.total_meters ?? 0}
        lang={lang}
      />
      <AddManualIncomeDialog open={addOpen} onOpenChange={setAddOpen} onSaved={() => queryClient.invalidateQueries({ queryKey: ["stats"] })} />
      <AddExpenseDialog
        open={expOpen}
        onOpenChange={setExpOpen}
        onSaved={() => {
          queryClient.invalidateQueries({ queryKey: ["stats"] });
          queryClient.invalidateQueries({ queryKey: ["stats-extras"] });
          queryClient.invalidateQueries({ queryKey: ["financial-details"] });
          queryClient.invalidateQueries({ queryKey: ["daily-report"] });
        }}
      />
    </div>
  );
}

function MetersBreakdownDialog({
  open,
  onOpenChange,
  range,
  total,
  lang,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  range: Range;
  total: number;
  lang: any;
}) {
  const navigate = useNavigate();
  const [rows, setRows] = useState<Array<{ id: string; invoice_number: number; total_meters: number; created_at: string; status: string; customer_name: string | null }>>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const now = new Date();
        let start: Date;
        if (range === "today") start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        else if (range === "month") start = new Date(now.getFullYear(), now.getMonth(), 1);
        else start = new Date(now.getFullYear(), 0, 1);

        const { data, error } = await supabase
          .from("invoices")
          .select("id, invoice_number, total_meters, created_at, status, customers(name)")
          .neq("status", "cancelled")
          .eq("is_legacy", false)
          .gte("created_at", start.toISOString())
          .gt("total_meters", 0)
          .order("total_meters", { ascending: false })
          .limit(500);
        if (error) throw error;
        if (cancelled) return;
        setRows(((data ?? []) as any[]).map((r) => ({
          id: r.id,
          invoice_number: r.invoice_number,
          total_meters: Number(r.total_meters ?? 0),
          created_at: r.created_at,
          status: r.status,
          customer_name: r.customers?.name ?? null,
        })));
      } catch (e: any) {
        toast.error(e?.message || "فشل تحميل التفاصيل");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [open, range]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" dir="rtl">
        <DialogHeader>
          <DialogTitle>
            {lang === "fr" ? "Détails des m²" : "تفاصيل إجمالي الأمتار"}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="rounded-lg bg-primary/10 px-4 py-3 text-center">
            <div className="text-xs text-muted-foreground">
              {lang === "fr" ? "Total" : "الإجمالي"}
            </div>
            <div className="text-2xl font-bold text-primary tabular-nums">
              {fmtNum(total, lang)} m²
            </div>
          </div>
          {loading ? (
            <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin" /></div>
          ) : rows.length === 0 ? (
            <p className="text-center text-sm text-muted-foreground">لا توجد فواتير في هذه الفترة.</p>
          ) : (
            <div className="max-h-80 overflow-y-auto rounded-md border">
              <ul className="divide-y text-sm">
                {rows.map((r) => (
                  <li key={r.id}>
                    <button
                      onClick={() => { onOpenChange(false); navigate({ to: "/invoice/$id", params: { id: r.id } }); }}
                      className="flex w-full items-center justify-between gap-3 px-3 py-2 text-right hover:bg-accent"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold tabular-nums">
                          #{r.invoice_number}
                          {r.customer_name && (
                            <span className="mr-2 text-xs font-normal text-muted-foreground"> · {r.customer_name}</span>
                          )}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {new Date(r.created_at).toLocaleString(lang === "fr" ? "fr-FR" : "ar-LY")}
                        </div>
                      </div>
                      <span className="shrink-0 tabular-nums font-bold text-primary">
                        {fmtNum(r.total_meters, lang)} m²
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function AddManualIncomeDialog({ open, onOpenChange, onSaved }: { open: boolean; onOpenChange: (v: boolean) => void; onSaved: () => void }) {
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const reset = () => { setInvoiceNumber(""); setAmount(""); setReason(""); };

  const submit = async () => {
    const num = parseInt(invoiceNumber.trim(), 10);
    const amt = parseFloat(amount);
    const r = reason.trim();
    if (!Number.isFinite(num) || num <= 0) return toast.error("رقم الفاتورة غير صالح");
    if (!Number.isFinite(amt) || amt === 0) return toast.error("المبلغ غير صالح");
    if (r.length < 3) return toast.error("اكتب سبب الإضافة (3 أحرف على الأقل)");
    setBusy(true);
    try {
      const { error: e2 } = await supabase.from("cash_transactions").insert({
        invoice_id: null,
        amount: amt,
        kind: "manual_addition",
        idempotency_key: `manual:${crypto.randomUUID()}`,
        note: `فاتورة #${num} — ${r}`,
        payment_channel: "cash",
      });
      if (e2) throw e2;
      toast.success("تمت إضافة المبلغ");
      reset();
      onSaved();
      onOpenChange(false);
    } catch (err: any) {
      toast.error(err?.message || "فشل الحفظ");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!busy) { onOpenChange(v); if (!v) reset(); } }}>
      <DialogContent className="max-w-md" dir="rtl">
        <DialogHeader>
          <DialogTitle>إضافة مبلغ يدوي</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-muted-foreground">رقم الفاتورة</span>
            <input type="number" inputMode="numeric" value={invoiceNumber} onChange={(e) => setInvoiceNumber(e.target.value)} className="w-full rounded-md border bg-background px-3 py-2 text-sm tabular-nums" placeholder="مثال: 1234" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-muted-foreground">المبلغ (د.ل)</span>
            <input type="number" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full rounded-md border bg-background px-3 py-2 text-sm tabular-nums" placeholder="0.00" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-muted-foreground">سبب الإضافة</span>
            <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} className="w-full rounded-md border bg-background px-3 py-2 text-sm" placeholder="اكتب سبب إضافة المبلغ..." />
          </label>
          <div className="flex gap-2 pt-2">
            <button onClick={() => onOpenChange(false)} disabled={busy} className="flex-1 rounded-md border px-4 py-2.5 text-sm">إلغاء</button>
            <button onClick={submit} disabled={busy} className="flex-1 rounded-md bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-60">
              {busy ? "جارٍ الحفظ..." : "حفظ"}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function IncomeBreakdownDialog({
  open,
  onOpenChange,
  byKind,
  byChannel,
  entries,
  total,
  lang,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  byKind: Record<string, number>;
  byChannel: Record<string, number>;
  entries: Array<{ id: string; invoice_id: string | null; invoice_number: number | null; customer_name: string | null; amount: number; kind: string; payment_channel: string; occurred_at: string }>;
  total: number;
  lang: any;
}) {
  const kindLabels: Record<string, string> = lang === "fr"
    ? {
        invoice_full_payment: "Paiement complet (nouvelles factures)",
        invoice_deposit: "Acomptes (factures en cours)",
        delivery_payment: "Paiements à la livraison",
        legacy_delivery_payment: "Paiements factures archivées",
        cancellation_reversal: "Annulations (déduits)",
      }
    : {
        invoice_full_payment: "كاش نقدي من فواتير جديدة",
        invoice_deposit: "عربون من فواتير قيد التجهيز",
        delivery_payment: "دفعات عند التسليم",
        legacy_delivery_payment: "دفعات فواتير قديمة (أرشيف)",
        cancellation_reversal: "خصم فواتير ملغاة",
      };

  const channelLabels: Record<string, string> = lang === "fr"
    ? { cash: "Espèces", link: "Link", sadad: "Sadad" }
    : { cash: "كاش", link: "تطبيق Link", sadad: "سداد" };

  const kindEntries = Object.entries(byKind).filter(([, v]) => v !== 0);
  const channelEntries = Object.entries(byChannel).filter(([, v]) => v !== 0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {lang === "fr" ? "Détails du revenu" : "تفاصيل إجمالي الدخل"}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-5">
          <div className="rounded-lg bg-success/10 px-4 py-3 text-center">
            <div className="text-xs text-muted-foreground">
              {lang === "fr" ? "Total encaissé" : "إجمالي المحصّل"}
            </div>
            <div className="text-2xl font-bold text-success tabular-nums">
              {fmtJOD(total, lang)} د.ل
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-sm font-semibold text-muted-foreground">
              {lang === "fr" ? "Par source" : "حسب المصدر"}
            </h3>
            {kindEntries.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {lang === "fr" ? "Aucun encaissement." : "لا توجد مدفوعات."}
              </p>
            ) : (
              <ul className="space-y-1.5 text-sm">
                {kindEntries.map(([k, v]) => (
                  <li key={k} className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground">{kindLabels[k] ?? k}</span>
                    <span className={`tabular-nums font-medium ${v < 0 ? "text-destructive" : ""}`}>
                      {v >= 0 ? "+" : ""}{fmtJOD(v, lang)} د.ل
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3 className="mb-2 text-sm font-semibold text-muted-foreground">
              {lang === "fr" ? "Par mode de paiement" : "حسب وسيلة الدفع"}
            </h3>
            {channelEntries.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {lang === "fr" ? "Aucun encaissement." : "لا توجد مدفوعات."}
              </p>
            ) : (
              <ul className="space-y-1.5 text-sm">
                {channelEntries.map(([c, v]) => (
                  <li key={c} className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground">{channelLabels[c] ?? c}</span>
                    <span className={`tabular-nums font-medium ${v < 0 ? "text-destructive" : ""}`}>
                      {v >= 0 ? "+" : ""}{fmtJOD(v, lang)} د.ل
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <InvoiceEntriesSection entries={entries} lang={lang} kindLabels={kindLabels} channelLabels={channelLabels} />

        </div>
      </DialogContent>
    </Dialog>
  );
}

function InvoiceEntriesSection({
  entries,
  lang,
  kindLabels,
  channelLabels,
}: {
  entries: Array<{ id: string; invoice_id: string | null; invoice_number: number | null; customer_name: string | null; amount: number; kind: string; payment_channel: string; occurred_at: string }>;
  lang: any;
  kindLabels: Record<string, string>;
  channelLabels: Record<string, string>;
}) {
  const [q, setQ] = useState("");
  const query = q.trim().replace(/^#/, "");
  const filtered = query
    ? entries.filter((e) => {
        const num = e.invoice_number != null ? String(e.invoice_number) : "";
        const name = (e.customer_name || "").toLowerCase();
        return num.includes(query) || name.includes(query.toLowerCase());
      })
    : entries;
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold text-muted-foreground">
        {lang === "fr" ? "Détails par facture" : "تفاصيل حسب الفاتورة"}
      </h3>
      <Input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={lang === "fr" ? "Rechercher par n° de facture..." : "بحث برقم الفاتورة..."}
        inputMode="numeric"
        className="mb-2 h-9 text-sm"
      />
      {filtered.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {query
            ? (lang === "fr" ? "Aucun résultat." : "لا توجد نتائج.")
            : (lang === "fr" ? "Aucune transaction." : "لا توجد حركات.")}
        </p>
      ) : (
        <div className="max-h-72 overflow-y-auto rounded-md border">
          <ul className="divide-y text-sm">
            {filtered.map((e) => (
              <li key={e.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <div className="min-w-0">
                  <div className="font-semibold tabular-nums">
                    {e.invoice_number != null ? `#${e.invoice_number}` : "—"}
                    {e.customer_name && (
                      <span className="mr-2 text-xs font-normal text-muted-foreground"> · {e.customer_name}</span>
                    )}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {kindLabels[e.kind] ?? e.kind} · {channelLabels[e.payment_channel] ?? e.payment_channel}
                  </div>
                </div>
                <span className={`shrink-0 tabular-nums font-medium ${e.amount < 0 ? "text-destructive" : "text-success"}`}>
                  {e.amount >= 0 ? "+" : ""}{fmtJOD(e.amount, lang)} د.ل
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function Card({
  icon: Icon,
  label,
  value,
  tone,
  onClick,
}: {
  icon: any;
  label: string;
  value: string;
  tone: "primary" | "success" | "destructive" | "amber";
  onClick?: () => void;
}) {
  const toneCls =
    tone === "success"
      ? "bg-success/10 text-success"
      : tone === "destructive"
      ? "bg-destructive/10 text-destructive"
      : tone === "amber"
      ? "bg-amber-500/10 text-amber-600"
      : "bg-primary/10 text-primary";
  const interactive = onClick ? "cursor-pointer hover:shadow-md hover:border-primary/40 transition" : "";
  return (
    <div
      className={`rounded-xl border bg-card p-5 shadow-sm text-start ${interactive}`}
      onClick={onClick}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => { if (e.key === "Enter" || e.key === " ") onClick(); } : undefined}
    >
      <div className={`mb-2 inline-flex h-10 w-10 items-center justify-center rounded-lg ${toneCls}`}>
        <Icon className="h-5 w-5" />
      </div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-2xl font-bold tabular-nums">{value}</div>
      {onClick && (
        <div className="mt-1 text-[10px] text-muted-foreground">
          {/* hint */}
          ▸ تفاصيل
        </div>
      )}
    </div>
  );
}


function FinancialDetailsSection({ details, loading, lang }: { details: FinancialDetails | undefined; loading: boolean; lang: any }) {
  if (loading && !details) {
    return <div className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">…</div>;
  }
  if (!details) return null;
  const hasExp = details.expenses.length > 0;
  const hasAdv = details.advances.length > 0;
  if (!hasExp && !hasAdv) return null;

  return (
    <div className="grid gap-4 md:grid-cols-2">
      {hasExp && (
        <div className="rounded-xl border bg-card p-5 shadow-sm">
          <h3 className="mb-3 flex items-center gap-2 text-base font-semibold text-rose-700 dark:text-rose-300">
            <ReceiptText className="h-5 w-5" />
            {lang === "fr" ? "Détails des dépenses" : "تفاصيل المصروفات"}
          </h3>
          <ul className="space-y-1.5 text-sm">
            {details.expenses.map((e, i) => (
              <li key={i} className="flex items-start justify-between gap-2 border-b border-border/40 pb-1.5 last:border-0">
                <div className="min-w-0">
                  <div className="font-semibold">{e.category}</div>
                  {e.description ? <div className="truncate text-xs text-muted-foreground">{e.description}</div> : null}
                  <div className="text-[10px] text-muted-foreground">{e.spent_at}</div>
                </div>
                <div className="shrink-0 font-bold tabular-nums text-rose-700 dark:text-rose-300">
                  {fmtJOD(e.amount, lang)} د.ل
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {hasAdv && (
        <div className="rounded-xl border bg-card p-5 shadow-sm">
          <h3 className="mb-3 flex items-center gap-2 text-base font-semibold text-orange-700 dark:text-orange-300">
            <Users className="h-5 w-5" />
            {lang === "fr" ? "Avances par employé" : "سلف الرواتب — من المسحوبة لهم"}
          </h3>
          {details.advances_by_employee.length > 0 && (
            <div className="mb-3 flex flex-wrap gap-2">
              {details.advances_by_employee.map((e) => (
                <span key={e.employee_id} className="inline-flex items-center gap-1.5 rounded-full bg-orange-500/10 px-3 py-1 text-xs font-semibold text-orange-700 dark:text-orange-300">
                  {e.employee_name}
                  <span className="tabular-nums">{fmtJOD(e.total, lang)} د.ل</span>
                </span>
              ))}
            </div>
          )}
          <ul className="space-y-1.5 text-sm">
            {details.advances.map((a, i) => (
              <li key={i} className="flex items-start justify-between gap-2 border-b border-border/40 pb-1.5 last:border-0">
                <div className="min-w-0">
                  <div className="font-semibold">{a.employee_name}</div>
                  {a.note ? <div className="truncate text-xs text-muted-foreground">{a.note}</div> : null}
                  <div className="text-[10px] text-muted-foreground">{new Date(a.taken_at).toLocaleDateString("ar")}</div>
                </div>
                <div className="shrink-0 font-bold tabular-nums text-orange-700 dark:text-orange-300">
                  {fmtJOD(a.amount, lang)} د.ل
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function ExtrasSection({
  extras,
  loading,
  range,
  lang,
}: {
  extras: import("@/lib/stats-extras.functions").StatsExtras | undefined;
  loading: boolean;
  range: "today" | "month" | "year";
  lang: any;
}) {
  if (loading && !extras) {
    return (
      <div className="flex justify-center py-6">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (!extras) return null;

  const { comparison, series, top_customers, expenses_by_category, avg_invoice_value, avg_meters_per_invoice, new_customers } = extras;
  const delta = comparison.delta_pct;
  const up = delta !== null && delta >= 0;
  const chartTitle = range === "today" ? "آخر 14 يوم" : range === "month" ? "آخر 30 يوم" : "آخر 12 شهر";

  return (
    <div className="space-y-5">
      {/* Comparison card */}
      <div className="rounded-xl border bg-card p-5 shadow-sm">
        <h2 className="mb-3 text-lg font-semibold">
          {lang === "fr" ? `Comparaison vs ${comparison.label}` : `مقارنة مع ${comparison.label}`}
        </h2>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-xs text-muted-foreground">
              {lang === "fr" ? "Période actuelle" : "الفترة الحالية"}
            </div>
            <div className="text-2xl font-bold tabular-nums">{fmtJOD(comparison.current, lang)} د.ل</div>
            <div className="mt-1 text-xs text-muted-foreground">
              {lang === "fr" ? "Précédent" : "السابق"}:{" "}
              <span className="tabular-nums">{fmtJOD(comparison.previous, lang)} د.ل</span>
            </div>
          </div>
          {delta !== null ? (
            <div
              className={`flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-bold ${
                up ? "bg-success/15 text-success" : "bg-destructive/15 text-destructive"
              }`}
            >
              {up ? <TrendingUp className="h-4 w-4" /> : <TrendingDown className="h-4 w-4" />}
              {up ? "+" : ""}{delta.toFixed(1)}%
            </div>
          ) : (
            <div className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
              {lang === "fr" ? "Pas de données précédentes" : "لا توجد بيانات سابقة"}
            </div>
          )}
        </div>
      </div>

      {/* Revenue trend chart */}
      <div className="rounded-xl border bg-card p-5 shadow-sm">
        <h2 className="mb-3 text-lg font-semibold">
          {lang === "fr" ? `Évolution du revenu — ${chartTitle}` : `تطوّر الإيراد — ${chartTitle}`}
        </h2>
        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={series} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
              <YAxis tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" width={50} />
              <RTooltip
                contentStyle={{
                  background: "hsl(var(--card))",
                  border: "1px solid hsl(var(--border))",
                  borderRadius: "8px",
                  fontSize: "12px",
                }}
                formatter={(v: any) => [`${fmtJOD(Number(v), lang)} د.ل`, "إيراد"]}
              />
              <Line
                type="monotone"
                dataKey="revenue"
                stroke="hsl(var(--primary))"
                strokeWidth={2}
                dot={{ r: 3 }}
                activeDot={{ r: 5 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Averages + new customers */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <div className="text-xs text-muted-foreground">
            {lang === "fr" ? "Valeur moy. / facture" : "متوسط قيمة الفاتورة"}
          </div>
          <div className="mt-1 text-xl font-bold tabular-nums">
            {fmtJOD(avg_invoice_value, lang)} د.ل
          </div>
        </div>
        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <div className="text-xs text-muted-foreground">
            {lang === "fr" ? "m² moy. / facture" : "متوسط الأمتار / فاتورة"}
          </div>
          <div className="mt-1 text-xl font-bold tabular-nums">
            {fmtNum(avg_meters_per_invoice, lang)} m²
          </div>
        </div>
        <div className="rounded-xl border bg-card p-4 shadow-sm">
          <div className="text-xs text-muted-foreground">
            {lang === "fr" ? "Nouveaux clients" : "عملاء جدد"}
          </div>
          <div className="mt-1 text-xl font-bold tabular-nums">{new_customers}</div>
        </div>
      </div>

      {/* Top customers + Expenses by category */}
      <div className="grid gap-5 lg:grid-cols-2">
        {/* Top customers */}
        <div className="rounded-xl border bg-card p-5 shadow-sm">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
            <Crown className="h-5 w-5 text-amber-500" />
            {lang === "fr" ? "Top 5 clients" : "أفضل 5 عملاء"}
          </h2>
          {top_customers.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {lang === "fr" ? "Aucun client." : "لا توجد بيانات."}
            </p>
          ) : (
            <ul className="space-y-2">
              {top_customers.map((c, i) => (
                <li key={c.id} className="flex items-center gap-3 rounded-lg border bg-background/50 p-2.5">
                  <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                    i === 0 ? "bg-amber-500/20 text-amber-700 dark:text-amber-300"
                    : i === 1 ? "bg-zinc-400/20 text-zinc-700 dark:text-zinc-300"
                    : i === 2 ? "bg-orange-700/20 text-orange-800 dark:text-orange-300"
                    : "bg-muted text-muted-foreground"
                  }`}>{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{c.name}</div>
                    {c.phone && (
                      <div className="font-mono text-xs text-muted-foreground" dir="ltr">{c.phone}</div>
                    )}
                  </div>
                  <div className="text-left">
                    <div className="font-bold tabular-nums text-success">{fmtJOD(c.total, lang)} د.ل</div>
                    <div className="text-xs text-muted-foreground">{c.invoices} فاتورة</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Expenses by category */}
        <div className="rounded-xl border bg-card p-5 shadow-sm">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
            <PieIcon className="h-5 w-5 text-primary" />
            {lang === "fr" ? "Dépenses par catégorie" : "المصاريف حسب الفئة"}
          </h2>
          {expenses_by_category.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {lang === "fr" ? "Aucune dépense." : "لا توجد مصاريف."}
            </p>
          ) : (
            <ul className="space-y-2">
              {expenses_by_category.map((e) => {
                const max = expenses_by_category[0].total || 1;
                const pct = (e.total / max) * 100;
                return (
                  <li key={e.category}>
                    <div className="mb-1 flex items-center justify-between text-sm">
                      <span className="font-medium">{e.category}</span>
                      <span className="tabular-nums text-destructive">{fmtJOD(e.total, lang)} د.ل</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full bg-destructive/70 transition-all"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function InsightsSection({
  insights,
  loading,
  lang,
}: {
  insights: import("@/lib/manager-insights.functions").ManagerInsights | undefined;
  loading: boolean;
  lang: any;
}) {
  const navigate = useNavigate();
  if (loading && !insights) {
    return (
      <div className="flex justify-center py-6">
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (!insights) return null;

  const { outstanding, inactive_customers, staff_activity } = insights;

  return (
    <div className="space-y-5">
      {/* Outstanding debts */}
      <div className="rounded-xl border bg-card p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-semibold">
            <AlertCircle className="h-5 w-5 text-amber-600" />
            {lang === "fr" ? "Créances à recouvrer" : "ديون مستحقّة على العملاء"}
          </h2>
          <div className="rounded-lg bg-amber-500/15 px-3 py-1.5 text-sm font-bold text-amber-700 dark:text-amber-300">
            {fmtJOD(outstanding.total, lang)} د.ل · {outstanding.count} {lang === "fr" ? "factures" : "فاتورة"}
          </div>
        </div>
        {outstanding.list.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {lang === "fr" ? "Aucune créance." : "لا توجد ديون."}
          </p>
        ) : (
          <ul className="space-y-2">
            {outstanding.list.map((d) => (
              <li
                key={d.invoice_id}
                onClick={() => navigate({ to: "/invoice/$id", params: { id: d.invoice_id } })}
                className="flex cursor-pointer items-center gap-3 rounded-lg border bg-background/50 p-2.5 hover:bg-accent"
              >
                <span className="rounded-md bg-muted px-2 py-1 text-xs font-mono">#{d.invoice_number}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{d.customer_name ?? "—"}</div>
                  {d.phone && (
                    <a href={`tel:${d.phone}`} onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline" dir="ltr">
                      <Phone className="h-3 w-3" /> {d.phone}
                    </a>
                  )}
                </div>
                <div className="text-left">
                  <div className="font-bold tabular-nums text-amber-700 dark:text-amber-300">{fmtJOD(d.remaining, lang)} د.ل</div>
                  <div className="text-xs text-muted-foreground tabular-nums">
                    {fmtJOD(d.paid, lang)} / {fmtJOD(d.total_amount, lang)}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>


      {/* Inactive customers + Staff activity */}
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="rounded-xl border bg-card p-5 shadow-sm">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
            <UserX className="h-5 w-5 text-muted-foreground" />
            {lang === "fr" ? "Clients inactifs (90j+)" : "عملاء لم يعودوا (٩٠ يوم+)"}
          </h2>
          {inactive_customers.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {lang === "fr" ? "Aucun." : "لا يوجد."}
            </p>
          ) : (
            <ul className="space-y-2">
              {inactive_customers.map((c) => (
                <li key={c.id} className="flex items-center gap-3 rounded-lg border bg-background/50 p-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{c.name}</div>
                    {c.phone && (
                      <a href={`tel:${c.phone}`} className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline" dir="ltr">
                        <Phone className="h-3 w-3" /> {c.phone}
                      </a>
                    )}
                  </div>
                  <div className="text-left">
                    <div className="font-bold tabular-nums text-success">{fmtJOD(c.past_total, lang)} د.ل</div>
                    <div className="text-xs text-muted-foreground">{c.days_since} {lang === "fr" ? "j" : "يوم"}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border bg-card p-5 shadow-sm">
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
            <ShieldAlert className="h-5 w-5 text-destructive" />
            {lang === "fr" ? "Activité sensible — staff" : "نشاط حسّاس للموظفين"}
          </h2>
          {staff_activity.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {lang === "fr" ? "Aucune action." : "لا يوجد نشاط."}
            </p>
          ) : (
            <ul className="space-y-2">
              {staff_activity.map((s) => (
                <li key={s.user_name} className="rounded-lg border bg-background/50 p-2.5">
                  <div className="mb-1 flex items-center justify-between">
                    <span className="font-medium">{s.user_name}</span>
                    <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-bold tabular-nums">{s.total}</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    {s.cancellations > 0 && (
                      <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-destructive">
                        {lang === "fr" ? "Annulations" : "إلغاء"}: {s.cancellations}
                      </span>
                    )}
                    {s.amount_changes > 0 && (
                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-700 dark:text-amber-300">
                        {lang === "fr" ? "Modif. montant" : "تعديل مبلغ"}: {s.amount_changes}
                      </span>
                    )}
                    {s.deletions > 0 && (
                      <span className="rounded bg-destructive/15 px-1.5 py-0.5 text-destructive">
                        {lang === "fr" ? "Suppressions" : "حذف"}: {s.deletions}
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

const EXPENSE_PRESETS = ["وقود", "صيانة", "كهرباء", "ماء", "مواد تنظيف", "نقل وتوصيل", "إيجار", "أخرى"];

function AddExpenseDialog({ open, onOpenChange, onSaved }: { open: boolean; onOpenChange: (v: boolean) => void; onSaved: () => void }) {
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [spentAt, setSpentAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);

  const reset = () => {
    setCategory("");
    setDescription("");
    setAmount("");
    setSpentAt(new Date().toISOString().slice(0, 10));
  };

  const submit = async () => {
    const cat = category.trim();
    const amt = parseFloat(amount);
    if (cat.length < 2) return toast.error("اكتب نوع المصروف");
    if (!Number.isFinite(amt) || amt <= 0) return toast.error("المبلغ غير صالح");
    setBusy(true);
    try {
      const { error } = await supabase.from("expenses" as any).insert({
        category: cat,
        description: description.trim() || null,
        amount: amt,
        spent_at: spentAt,
      } as any);
      if (error) throw error;
      toast.success("تم تسجيل المصروف وخُصم من الصافي");
      reset();
      onSaved();
      onOpenChange(false);
    } catch (err: any) {
      toast.error(err?.message || "فشل الحفظ");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!busy) { onOpenChange(v); if (!v) reset(); } }}>
      <DialogContent className="max-w-md" dir="rtl">
        <DialogHeader>
          <DialogTitle>إضافة مصروف تشغيلي</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {EXPENSE_PRESETS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setCategory(p)}
                className={`rounded-full border px-3 py-1 text-xs ${category === p ? "border-rose-600 bg-rose-600/10 font-bold text-rose-700 dark:text-rose-300" : "hover:bg-accent"}`}
              >
                {p}
              </button>
            ))}
          </div>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-muted-foreground">نوع المصروف</span>
            <input value={category} onChange={(e) => setCategory(e.target.value)} className="w-full rounded-md border bg-background px-3 py-2 text-sm" placeholder="مثال: وقود" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-semibold text-muted-foreground">الوصف (اختياري)</span>
            <input value={description} onChange={(e) => setDescription(e.target.value)} className="w-full rounded-md border bg-background px-3 py-2 text-sm" placeholder="تفاصيل إضافية..." />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-muted-foreground">المبلغ (د.ل)</span>
              <input type="number" inputMode="decimal" step="0.01" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full rounded-md border bg-background px-3 py-2 text-sm tabular-nums" placeholder="0.00" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-semibold text-muted-foreground">التاريخ</span>
              <input type="date" value={spentAt} onChange={(e) => setSpentAt(e.target.value)} className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
            </label>
          </div>
          <p className="rounded-md bg-muted/60 px-3 py-2 text-[11px] text-muted-foreground">
            يظهر المصروف مباشرة في الإحصائيات وتفاصيل المصروفات، ويُخصم من صافي التقرير اليومي.
          </p>
          <div className="flex gap-2 pt-1">
            <button onClick={() => onOpenChange(false)} disabled={busy} className="flex-1 rounded-md border px-4 py-2.5 text-sm">إلغاء</button>
            <button onClick={submit} disabled={busy} className="flex-1 rounded-md bg-rose-600 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60">
              {busy ? "جارٍ الحفظ..." : "حفظ المصروف"}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
