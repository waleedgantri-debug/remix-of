import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth";
import { Loader2, MessageSquare, Send, ChevronLeft, ChevronRight, CheckCircle2, History, Search } from "lucide-react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import {
  getSmsInvoices,
  logSmsSent,
  getSmsLog,
  type SmsFilter,
  type SmsInvoice,
  type SmsLogEntry,
} from "@/lib/sms.functions";
import { buildSmsHref } from "@/lib/messages";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/sms")({
  component: SmsPage,
  head: () => ({ meta: [{"title": "رسائل الزبائن — المتألق الأولى لغسيل السجاد"}, {"name": "description", "content": "رسائل الزبائن في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:title", "content": "رسائل الزبائن — المتألق الأولى لغسيل السجاد"}, {"property": "og:description", "content": "رسائل الزبائن في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),
  validateSearch: (s: Record<string, unknown>): { filter?: SmsFilter } => {
    const f = (["received_today", "ready", "partial", "reminder_30"] as const).includes(s.filter as any)
      ? (s.filter as SmsFilter)
      : undefined;
    return f ? { filter: f } : {};
  },
});

const FILTERS: { id: SmsFilter; label: string }[] = [
  { id: "received_today", label: "فواتير الاستلام (آخر أسبوع)" },
  { id: "ready", label: "فواتير جاهزة للاستلام" },
  { id: "partial", label: "فواتير تسليم جزئي" },
  { id: "reminder_30", label: "فواتير مرّ عليها 30 يوم" },
];

const KIND_LABEL: Record<string, string> = {
  received: "استلام",
  ready: "جاهز للاستلام",
  partial: "تسليم جزئي",
  reminder: "إنذار",
  delivered: "تم التسليم",
  manual: "يدوي",
};

const PAY_LABEL: Record<string, string> = {
  paid: "خالصة",
  partial: "دفع جزئي",
  unpaid: "غير خالصة",
};

const fmtMoney = (n: number) => {
  const v = Number(n || 0);
  return Number.isInteger(v) ? String(v) : v.toFixed(2);
};

const TPL_KEY = (f: string) => `sms_tpl_v1:${f}`;

function renderTemplate(tpl: string, inv: SmsInvoice): string {
  return tpl
    .replaceAll("{رقم}", String(inv.invoice_number))
    .replaceAll("{المبلغ}", fmtMoney(inv.total_amount))
    .replaceAll("{المتبقي}", fmtMoney(inv.remaining_amount))
    .replaceAll("{الحالة}", PAY_LABEL[inv.payment_status] ?? inv.payment_status);
}

const PAGE_SIZE = 50;
const LOG_PAGE_SIZE = 50;

function fmtDateTime(iso: string) {
  try {
    const d = new Date(iso);
    return d.toLocaleString("ar-LY", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function SmsPage() {
  const { role, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (!authLoading && role !== "admin") navigate({ to: "/" });
  }, [authLoading, role, navigate]);
  const search = Route.useSearch();
  const getList = useServerFn(getSmsInvoices);
  const logFn = useServerFn(logSmsSent);
  const getLog = useServerFn(getSmsLog);
  const [filter, setFilter] = useState<SmsFilter>(search.filter ?? "ready");
  const [items, setItems] = useState<SmsInvoice[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [queue, setQueue] = useState<SmsInvoice[] | null>(null);
  const [idx, setIdx] = useState(0);

  const [log, setLog] = useState<SmsLogEntry[]>([]);
  const [logTotal, setLogTotal] = useState(0);
  const [logPage, setLogPage] = useState(0);
  const [logLoading, setLogLoading] = useState(false);
  const [logSearch, setLogSearch] = useState("");
  const [logSearchInput, setLogSearchInput] = useState("");
  const [logKind, setLogKind] = useState<"all" | "received" | "ready" | "partial" | "reminder" | "delivered" | "manual">("all");

  const queueRef = useRef<SmsInvoice[] | null>(null);
  const idxRef = useRef(0);
  const armedRef = useRef(false);
  const advancingRef = useRef(false);
  const RESUME_KEY = "sms_bulk_resume_v1";
  const [resumeAvailable, setResumeAvailable] = useState<{ queue: SmsInvoice[]; idx: number } | null>(null);

  // Per-filter customizable template + per-row body overrides
  const [template, setTemplate] = useState<string>("");
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  useEffect(() => {
    try {
      const v = localStorage.getItem(TPL_KEY(filter));
      setTemplate(v ?? "");
    } catch { setTemplate(""); }
    setOverrides({});
    setEditingId(null);
  }, [filter]);
  const saveTemplate = (v: string) => {
    setTemplate(v);
    try {
      if (v.trim()) localStorage.setItem(TPL_KEY(filter), v);
      else localStorage.removeItem(TPL_KEY(filter));
    } catch { /* ignore */ }
  };
  const effectiveBody = (inv: SmsInvoice) => {
    if (overrides[inv.invoice_id] != null) return overrides[inv.invoice_id];
    if (template.trim()) return renderTemplate(template, inv);
    return inv.body;
  };
  const withBody = (inv: SmsInvoice): SmsInvoice => ({ ...inv, body: effectiveBody(inv) });
  useEffect(() => { queueRef.current = queue; }, [queue]);
  useEffect(() => { idxRef.current = idx; }, [idx]);

  // Persist queue + idx for resume
  useEffect(() => {
    try {
      if (queue) {
        localStorage.setItem(RESUME_KEY, JSON.stringify({ queue, idx, ts: Date.now() }));
      }
    } catch { /* ignore */ }
  }, [queue, idx]);

  // On mount: check for a resumable session (< 24h old)
  useEffect(() => {
    try {
      const raw = localStorage.getItem(RESUME_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { queue: SmsInvoice[]; idx: number; ts: number };
      if (!parsed?.queue?.length || parsed.idx >= parsed.queue.length) {
        localStorage.removeItem(RESUME_KEY);
        return;
      }
      if (Date.now() - (parsed.ts || 0) > 24 * 3600_000) {
        localStorage.removeItem(RESUME_KEY);
        return;
      }
      setResumeAvailable({ queue: parsed.queue, idx: parsed.idx });
    } catch { localStorage.removeItem(RESUME_KEY); }
  }, []);

  // External queue handoff from /orders (ready-reminder bulk)
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("sms_external_queue_v1");
      if (!raw) return;
      sessionStorage.removeItem("sms_external_queue_v1");
      const parsed = JSON.parse(raw) as { queue: SmsInvoice[]; ts: number };
      if (!parsed?.queue?.length) return;
      const list = parsed.queue;
      setQueue(list);
      setIdx(0);
      queueRef.current = list;
      idxRef.current = 0;
      armedRef.current = true;
      setTimeout(() => {
        window.location.href = buildSmsHref(list[0].phone, list[0].body);
      }, 50);
    } catch { /* ignore */ }
  }, []);

  const clearResume = () => {
    try { localStorage.removeItem(RESUME_KEY); } catch { /* ignore */ }
    setResumeAvailable(null);
  };

  const resumeBulk = () => {
    if (!resumeAvailable) return;
    setQueue(resumeAvailable.queue);
    setIdx(resumeAvailable.idx);
    queueRef.current = resumeAvailable.queue;
    idxRef.current = resumeAvailable.idx;
    armedRef.current = true;
    setResumeAvailable(null);
    setTimeout(() => {
      const cur = resumeAvailable.queue[resumeAvailable.idx];
      window.location.href = buildSmsHref(cur.phone, cur.body);
    }, 50);
  };

  const load = async (f: SmsFilter, p: number) => {
    setLoading(true);
    setSelected(new Set());
    try {
      const r = await getList({ data: { filter: f, page: p, pageSize: PAGE_SIZE } });
      setItems(r.invoices);
      setTotal(r.total);
    } catch (e: any) {
      toast.error(e?.message ?? "فشل التحميل");
    } finally {
      setLoading(false);
    }
  };

  const loadLog = async (p: number, search: string, kind: typeof logKind) => {
    setLogLoading(true);
    try {
      const r = await getLog({ data: { page: p, pageSize: LOG_PAGE_SIZE, search, kind } });
      setLog(r.entries);
      setLogTotal(r.total);
    } catch (e: any) {
      toast.error(e?.message ?? "فشل تحميل السجل");
    } finally {
      setLogLoading(false);
    }
  };

  useEffect(() => { setPage(0); }, [filter]);
  useEffect(() => { load(filter, page); /* eslint-disable-next-line */ }, [filter, page]);
  useEffect(() => { loadLog(logPage, logSearch, logKind); /* eslint-disable-next-line */ }, [logPage, logSearch, logKind]);
  useEffect(() => { setLogPage(0); }, [logKind]);

  // Debounce search input
  useEffect(() => {
    const t = setTimeout(() => {
      setLogSearch(logSearchInput.trim());
      setLogPage(0);
    }, 350);
    return () => clearTimeout(t);
  }, [logSearchInput]);

  // Auto-refresh list every 15s
  useEffect(() => {
    const tick = () => { if (!queueRef.current) load(filter, page); };
    const id = setInterval(tick, 15000);
    const onVis = () => { if (document.visibilityState === "visible") tick(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", onVis); };
    // eslint-disable-next-line
  }, [filter, page]);

  // Realtime refresh
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      if (queueRef.current) return;
      if (t) clearTimeout(t);
      t = setTimeout(() => { load(filter, page); loadLog(logPage, logSearch, logKind); }, 400);
    };
    const ch = supabase
      .channel("sms-invoices-rt")
      .on("postgres_changes", { event: "*", schema: "public", table: "invoices" }, schedule)
      .on("postgres_changes", { event: "*", schema: "public", table: "carpets" }, schedule)
      .subscribe();
    return () => { if (t) clearTimeout(t); supabase.removeChannel(ch); };
    // eslint-disable-next-line
  }, [filter, page, logPage, logSearch]);

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  const selectableItems = items.filter((i) => !i.sent);
  const allChecked = selectableItems.length > 0 && selectableItems.every((i) => selected.has(i.invoice_id));
  const toggleAll = () =>
    setSelected(allChecked ? new Set() : new Set(selectableItems.map((i) => i.invoice_id)));

  const advance = async () => {
    if (advancingRef.current) return;
    const q = queueRef.current;
    if (!q) return;
    advancingRef.current = true;
    const cur = q[idxRef.current];
    try {
      await logFn({
        data: { invoiceId: cur.invoice_id, phone: cur.phone, body: cur.body, kind: cur.kind },
      });
    } catch { /* ignore */ }
    const next = idxRef.current + 1;
    if (next >= q.length) {
      toast.success(`تم إرسال ${q.length} رسالة`);
      setQueue(null);
      setIdx(0);
      setSelected(new Set());
      armedRef.current = false;
      advancingRef.current = false;
      clearResume();
      load(filter, page);
      loadLog(logPage, logSearch, logKind);
      return;
    }
    setIdx(next);
    idxRef.current = next;
    advancingRef.current = false;
    const nxt = q[next];
    armedRef.current = true;
    setTimeout(() => { window.location.href = buildSmsHref(nxt.phone, nxt.body); }, 250);
  };

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "visible" && armedRef.current) {
        setTimeout(() => { advance(); }, 200);
      }
    };
    const onFocus = () => {
      if (armedRef.current) setTimeout(() => { advance(); }, 200);
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("focus", onFocus);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("focus", onFocus);
    };
    // eslint-disable-next-line
  }, []);

  const openCurrent = () => {
    const q = queueRef.current;
    if (!q) return;
    const cur = q[idxRef.current];
    armedRef.current = true;
    window.location.href = buildSmsHref(cur.phone, cur.body);
  };

  const startBulk = () => {
    const list = items.filter((i) => selected.has(i.invoice_id)).map(withBody);
    if (list.length === 0) { toast.error("اختر فاتورة واحدة على الأقل"); return; }
    setQueue(list);
    setIdx(0);
    queueRef.current = list;
    idxRef.current = 0;
    armedRef.current = true;
    setTimeout(() => {
      window.location.href = buildSmsHref(list[0].phone, list[0].body);
    }, 50);
  };

  const skipCurrent = () => {
    if (!queue) return;
    armedRef.current = false;
    const next = idx + 1;
    if (next >= queue.length) { setQueue(null); setIdx(0); clearResume(); return; }
    setIdx(next);
  };

  const stopBulk = () => {
    armedRef.current = false;
    setQueue(null);
    clearResume();
  };

  const cur = queue ? queue[idx] : null;

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const logTotalPages = Math.max(1, Math.ceil(logTotal / LOG_PAGE_SIZE));

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-3">
      <div className="flex items-center justify-between">
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <MessageSquare className="h-6 w-6 text-primary" /> إرسال SMS يدوي عبر الهاتف
        </h1>
        <Link to="/orders" className="text-sm text-primary hover:underline">الفواتير ←</Link>
      </div>

      <p className="rounded-md border bg-muted/40 p-3 text-xs text-muted-foreground">
        يفتح هذا النظام تطبيق الرسائل في هاتفك ويضع الرقم والنص جاهزة. اضغط (إرسال) في الهاتف،
        ثم ارجع للمتصفح وسينتقل النظام تلقائياً إلى الزبون التالي بدون أي ضغط إضافي.
      </p>

      {/* Resume banner */}
      {resumeAvailable && !queue && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border-2 border-primary bg-primary/10 p-3">
          <div className="text-sm">
            <div className="font-bold">يوجد جلسة إرسال غير مكتملة</div>
            <div className="text-xs text-muted-foreground">
              متبقي <b className="text-foreground">{resumeAvailable.queue.length - resumeAvailable.idx}</b> من
              {" "}<b className="text-foreground">{resumeAvailable.queue.length}</b> رسالة
            </div>
          </div>
          <div className="flex gap-2">
            <button
              onClick={resumeBulk}
              className="rounded-md bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground"
            >
              متابعة الإرسال
            </button>
            <button
              onClick={clearResume}
              className="rounded-md border px-3 py-1.5 text-xs"
            >
              إلغاء
            </button>
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            onClick={() => setFilter(f.id)}
            className={`rounded-full border px-3 py-1.5 text-xs font-medium transition ${
              filter === f.id ? "bg-primary text-primary-foreground border-primary" : "bg-card hover:bg-accent"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Template editor for this filter */}
      <details className="rounded-lg border bg-card p-3 text-xs" open={!!template}>
        <summary className="cursor-pointer font-bold">
          ✏️ تخصيص نص الرسالة لهذا الفلتر {template ? "(مخصّص)" : "(افتراضي)"}
        </summary>
        <div className="mt-2 space-y-2">
          <textarea
            value={template}
            onChange={(e) => saveTemplate(e.target.value)}
            placeholder={"مثال: المتألق — فاتورة {رقم}، المبلغ {المبلغ}، المتبقي {المتبقي}، الحالة: {الحالة}"}
            className="min-h-[80px] w-full rounded-md border bg-background p-2 text-sm outline-none focus:ring-2 focus:ring-primary/40"
            dir="rtl"
          />
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
            <span className="font-bold text-foreground">المتغيّرات:</span>
            {["{رقم}", "{المبلغ}", "{المتبقي}", "{الحالة}"].map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => saveTemplate(template + (template.endsWith(" ") || !template ? "" : " ") + p)}
                className="rounded-md border bg-muted/40 px-2 py-0.5 font-mono hover:bg-accent"
              >
                {p}
              </button>
            ))}
            {template && (
              <button
                type="button"
                onClick={() => saveTemplate("")}
                className="ms-auto rounded-md border px-2 py-0.5 text-destructive hover:bg-destructive/10"
              >
                استعادة الافتراضي
              </button>
            )}
          </div>
          <p className="text-[10px] text-muted-foreground">
            اتركها فارغة لاستخدام الصيغة الافتراضية. التعديل يُحفظ في هذا الجهاز فقط.
          </p>
        </div>
      </details>


      {/* Selection bar */}
      {items.length > 0 && (
        <div className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card/95 px-3 py-2 shadow-sm backdrop-blur">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={allChecked} onChange={toggleAll} className="h-4 w-4 accent-primary" />
            تحديد الكل
          </label>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">
              عدد المحدد: <span className="font-bold text-foreground">{selected.size}</span>
            </span>
            <button
              disabled={selected.size === 0}
              onClick={startBulk}
              className="flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground disabled:opacity-40"
            >
              <Send className="h-4 w-4" /> إرسال جماعي عبر الهاتف
            </button>
          </div>
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="py-10 text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border bg-card py-10 text-center text-muted-foreground">
          لا توجد فواتير لهذا الفلتر
        </div>
      ) : (
        <div className="space-y-2">
          {items.map((i) => {
            const checked = selected.has(i.invoice_id);
            const body = effectiveBody(i);
            const isEditing = editingId === i.invoice_id;
            const payClass =
              i.payment_status === "paid"
                ? "bg-success/15 text-success"
                : i.payment_status === "partial"
                ? "bg-warning/15 text-warning"
                : "bg-destructive/15 text-destructive";
            return (
              <label
                key={i.invoice_id}
                className={`flex cursor-pointer items-start gap-3 rounded-xl border bg-card p-3 shadow-sm transition ${checked ? "ring-2 ring-primary" : ""} ${i.sent ? "border-success/60" : ""}`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggle(i.invoice_id)}
                  className="mt-1 h-4 w-4 accent-primary"
                />
                <div className="flex-1 min-w-0">
                  {i.sent && (
                    <div className="mb-1.5 inline-flex items-center gap-1 rounded-full bg-success/15 px-2 py-0.5 text-[10px] font-bold text-success">
                      <CheckCircle2 className="h-3 w-3" /> تم الإرسال{i.sent_at ? ` — ${fmtDateTime(i.sent_at)}` : ""}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-bold">#{i.invoice_number} — {i.customer_name}</div>
                    <span dir="ltr" className="text-xs text-muted-foreground">{i.phone}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className="rounded-full bg-muted px-2 py-0.5 font-bold text-foreground">
                      المبلغ: {fmtMoney(i.total_amount)}
                    </span>
                    {i.remaining_amount > 0 && (
                      <span className="rounded-full bg-muted px-2 py-0.5 font-bold text-foreground">
                        المتبقي: {fmtMoney(i.remaining_amount)}
                      </span>
                    )}
                    <span className={`rounded-full px-2 py-0.5 font-bold ${payClass}`}>
                      {PAY_LABEL[i.payment_status] ?? i.payment_status}
                    </span>
                  </div>
                  {isEditing ? (
                    <textarea
                      value={body}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        setOverrides((o) => ({ ...o, [i.invoice_id]: e.target.value }))
                      }
                      className="mt-2 min-h-[70px] w-full rounded-md border bg-background p-2 text-xs outline-none focus:ring-2 focus:ring-primary/40"
                      dir="rtl"
                    />
                  ) : (
                    <div className="mt-1 text-xs text-foreground/80 break-words" dir="rtl">{body}</div>
                  )}
                  <div className="mt-1 flex items-center justify-between text-[10px] text-muted-foreground">
                    <span>{body.length} حرف</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setEditingId(isEditing ? null : i.invoice_id);
                      }}
                      className="rounded-md border px-2 py-0.5 hover:bg-accent"
                    >
                      {isEditing ? "تم" : "تعديل النص"}
                    </button>
                  </div>
                </div>
                <a
                  href={buildSmsHref(i.phone, body)}
                  onClick={async (e) => {
                    e.stopPropagation();
                    try {
                      await logFn({ data: { invoiceId: i.invoice_id, phone: i.phone, body, kind: i.kind } });
                      loadLog(logPage, logSearch, logKind);
                      load(filter, page);
                    } catch { /* ignore */ }
                  }}
                  className={`shrink-0 rounded-md border-2 px-3 py-2 text-xs font-bold ${i.sent ? "border-success bg-success/10 text-success" : "border-primary bg-primary/10 text-primary"}`}
                >
                  <Send className="inline h-3.5 w-3.5" /> {i.sent ? "إعادة الإرسال" : "إرسال"}
                </a>
              </label>
            );
          })}
        </div>

      )}

      {/* Invoice pagination */}
      {total > PAGE_SIZE && (
        <div className="flex items-center justify-between rounded-lg border bg-card px-3 py-2 text-xs">
          <span className="text-muted-foreground">
            صفحة <b className="text-foreground">{page + 1}</b> من <b className="text-foreground">{totalPages}</b>
            {" "}— الإجمالي <b className="text-foreground">{total}</b>
          </span>
          <div className="flex gap-1">
            <button
              disabled={page === 0 || loading}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="flex items-center gap-1 rounded-md border px-2 py-1 disabled:opacity-40"
            >
              <ChevronRight className="h-3.5 w-3.5" /> السابق
            </button>
            <button
              disabled={page + 1 >= totalPages || loading}
              onClick={() => setPage((p) => p + 1)}
              className="flex items-center gap-1 rounded-md border px-2 py-1 disabled:opacity-40"
            >
              التالي <ChevronLeft className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Sent messages log */}
      <div className="mt-6 rounded-xl border bg-card shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b p-3">
          <h2 className="flex items-center gap-2 text-sm font-bold">
            <History className="h-4 w-4 text-primary" /> سجل الرسائل المرسلة
            {logTotal > 0 && (
              <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-normal text-muted-foreground">
                {logTotal}
              </span>
            )}
          </h2>
          <button onClick={() => loadLog(logPage, logSearch, logKind)} className="text-xs text-primary hover:underline">تحديث</button>
        </div>

        {/* Kind filter chips */}
        <div className="flex flex-wrap gap-1.5 border-b p-3">
          {([
            { id: "all", label: "الكل" },
            { id: "received", label: "استلام" },
            { id: "ready", label: "جاهز للاستلام" },
            { id: "partial", label: "تسليم جزئي" },
            { id: "reminder", label: "إنذار" },
            { id: "manual", label: "يدوي" },
          ] as const).map((k) => (
            <button
              key={k.id}
              onClick={() => setLogKind(k.id)}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${
                logKind === k.id ? "bg-primary text-primary-foreground border-primary" : "bg-card hover:bg-accent"
              }`}
            >
              {k.label}
            </button>
          ))}
        </div>

        {/* Search */}
        <div className="border-b p-3">
          <div className="relative">
            <Search className="absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              inputMode="search"
              value={logSearchInput}
              onChange={(e) => setLogSearchInput(e.target.value)}
              placeholder="ابحث برقم الفاتورة أو رقم الهاتف..."
              className="w-full rounded-md border bg-background py-2 pe-8 ps-3 text-sm outline-none focus:ring-2 focus:ring-primary/40"
            />
          </div>
        </div>


        {logLoading ? (
          <div className="py-6 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : log.length === 0 ? (
          <div className="py-6 text-center text-xs text-muted-foreground">
            {logSearch ? "لا توجد نتائج مطابقة" : "لا توجد رسائل مرسلة بعد"}
          </div>
        ) : (
          <div className="max-h-96 overflow-y-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-muted/60 text-[10px]">
                <tr>
                  <th className="p-2 text-right">الفاتورة</th>
                  <th className="p-2 text-right">الزبون</th>
                  <th className="p-2 text-right">الهاتف</th>
                  <th className="p-2 text-right">النوع</th>
                  <th className="p-2 text-right">الوقت</th>
                </tr>
              </thead>
              <tbody>
                {log.map((l) => (
                  <tr key={l.id} className="border-t">
                    <td className="p-2 font-bold">{l.invoice_number ? `#${l.invoice_number}` : "—"}</td>
                    <td className="p-2">{l.customer_name ?? "—"}</td>
                    <td className="p-2" dir="ltr">{l.phone}</td>
                    <td className="p-2">
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">
                        {KIND_LABEL[l.kind] ?? l.kind}
                      </span>
                    </td>
                    <td className="p-2 text-muted-foreground">{fmtDateTime(l.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Log pagination */}
        {logTotal > LOG_PAGE_SIZE && (
          <div className="flex items-center justify-between gap-2 border-t p-3 text-xs">
            <span className="text-muted-foreground">
              صفحة <b className="text-foreground">{logPage + 1}</b> من <b className="text-foreground">{logTotalPages}</b>
            </span>
            <div className="flex gap-1">
              <button
                disabled={logPage === 0 || logLoading}
                onClick={() => setLogPage((p) => Math.max(0, p - 1))}
                className="flex items-center gap-1 rounded-md border px-2 py-1 disabled:opacity-40"
              >
                <ChevronRight className="h-3.5 w-3.5" /> السابق
              </button>
              <button
                disabled={logPage + 1 >= logTotalPages || logLoading}
                onClick={() => setLogPage((p) => p + 1)}
                className="flex items-center gap-1 rounded-md border px-2 py-1 disabled:opacity-40"
              >
                التالي <ChevronLeft className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Sequential bulk modal */}
      {cur && queue && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl bg-card p-5 shadow-2xl" dir="rtl">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-lg font-bold">إرسال جماعي تلقائي</h3>
              <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-bold text-primary tabular-nums">
                {idx + 1} / {queue.length}
              </span>
            </div>

            {/* Progress bar */}
            <div className="mb-3 h-2 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full bg-primary transition-all duration-300"
                style={{ width: `${Math.round(((idx) / queue.length) * 100)}%` }}
              />
            </div>

            <div className="mb-3 rounded-lg border bg-muted/30 p-3">
              <div className="text-sm font-bold">#{cur.invoice_number} — {cur.customer_name}</div>
              <div dir="ltr" className="text-xs text-muted-foreground">{cur.phone}</div>
              <div className="mt-2 text-sm">{cur.body}</div>
            </div>

            <button
              onClick={openCurrent}
              className="mb-2 flex w-full items-center justify-center gap-2 rounded-md bg-primary px-4 py-3 text-sm font-bold text-primary-foreground"
            >
              <Send className="h-4 w-4" /> فتح الرسالة في الهاتف
            </button>

            <p className="mb-2 text-center text-[11px] text-muted-foreground">
              بعد الإرسال في الهاتف، عُد للمتصفح وسيفتح الزبون التالي تلقائياً.
            </p>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={skipCurrent}
                className="rounded-md border px-3 py-2 text-xs font-medium hover:bg-accent"
              >
                <ChevronLeft className="inline h-3.5 w-3.5" /> تخطي
              </button>
              <button
                onClick={() => advance()}
                className="rounded-md bg-success px-3 py-2 text-xs font-bold text-success-foreground hover:opacity-90"
              >
                <CheckCircle2 className="inline h-3.5 w-3.5" /> تم — التالي
              </button>
            </div>

            <button
              onClick={stopBulk}
              className="mt-2 w-full rounded-md py-2 text-xs text-muted-foreground hover:bg-accent"
            >
              إيقاف
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
