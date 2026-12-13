import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { Search, Receipt, Tag, MessageSquare, CheckCircle, XCircle, AlertTriangle, Loader2, PackageCheck, Trash2, CloudOff } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { fmtJOD, fmtDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
// SMS is now manual via /sms page (phone SMS Intent).
import { ReasonDialog } from "@/components/ReasonDialog";
import type { CachedInvoice } from "@/lib/offline-core";
import { cacheInvoiceListRows, getCachedInvoiceRows, type CachedInvoiceListRow } from "@/lib/offline-db";
import { subscribeSyncStatus } from "@/lib/offline-sync";


export const Route = createFileRoute("/orders")({
  component: OrdersPage,
  head: () => ({ meta: [{"title": "الفواتير — المتألق الأولى لغسيل السجاد"}, {"name": "description", "content": "الفواتير في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:title", "content": "الفواتير — المتألق الأولى لغسيل السجاد"}, {"property": "og:description", "content": "الفواتير في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),
});

type Row = CachedInvoice;

const PAGE_SIZE = 50;
const SELECT = "id,invoice_number,total_amount,deposit_amount,payment_status,status,delivered_at,ready_at,created_at,is_legacy,excel_row, customers!inner(name,phone)";

/** In-memory cache of the default (unfiltered) first page so returning to
 *  the invoices list renders instantly while fresh data loads in background. */
let defaultPageCache: { rows: unknown[]; at: number } | null = null;

/**
 * Smart search classifier:
 * - 1..5 digits   -> exact invoice_number lookup
 * - 7..11 digits  -> phone number partial search
 * - otherwise     -> customer name partial search
 */
type SearchMode = "invoice" | "phone" | "name";
function classifySearch(raw: string): { mode: SearchMode; value: string } | null {
  const s = raw.trim();
  if (!s) return null;
  if (/^\d+$/.test(s)) {
    if (s.length >= 1 && s.length <= 5) return { mode: "invoice", value: s };
    if (s.length >= 7 && s.length <= 11) return { mode: "phone", value: s };
    return { mode: "phone", value: s };
  }
  return { mode: "name", value: s };
}

function OrdersPage() {
  const { t, lang } = useI18n();
  const { role } = useAuth();
  const queryClient = useQueryClient();
  // Bulk SMS moved to /sms (phone Intent).
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Row[]>(() => (defaultPageCache ? (defaultPageCache.rows as Row[]) : []));
  const [loading, setLoading] = useState(!defaultPageCache);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [payOpen, setPayOpen] = useState<Row | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Advanced filters (invoice number range + status + legacy)
  const [numFrom, setNumFrom] = useState("");
  const [numTo, setNumTo] = useState("");
  const [rowFrom, setRowFrom] = useState("");
  const [rowTo, setRowTo] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "processing" | "ready" | "delivered">("all");
  const [legacyFilter, setLegacyFilter] = useState<"all" | "legacy" | "new">("all");
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const reqIdRef = useRef(0);
  const [isOnline, setIsOnline] = useState(typeof navigator !== "undefined" ? navigator.onLine : true);
  const DEFAULT_TPL = "المتألق الأولى لغسيل السجاد: زبوننا الكريم، تذكير بأن سجادك جاهز للاستلام، فاتورة رقم: {رقم}.";
  const TPL_KEY = "orders_ready_sms_tpl_v1";
  const [template, setTemplate] = useState<string>(DEFAULT_TPL);
  const [showTplEditor, setShowTplEditor] = useState(false);
  useEffect(() => {
    try { const v = localStorage.getItem(TPL_KEY); if (v) setTemplate(v); } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    try { localStorage.setItem(TPL_KEY, template); } catch { /* ignore */ }
  }, [template]);
  const fmtMoney = (n: number) => {
    const v = Number(n) || 0;
    return Number.isInteger(v) ? `${v} د.ل` : `${(Math.round(v * 100) / 100).toFixed(2)} د.ل`;
  };
  const PAY_LABEL: Record<string, string> = { paid: "خالصة", partial: "دفع جزئي", unpaid: "غير خالصة" };
  const renderTemplate = (tpl: string, r: Row) => {
    const remaining = Math.max(0, (r.total_amount || 0) - (r.deposit_amount || 0));
    return tpl
      .replaceAll("{رقم}", String(r.invoice_number))
      .replaceAll("{المبلغ}", fmtMoney(r.total_amount))
      .replaceAll("{المتبقي}", fmtMoney(remaining))
      .replaceAll("{الحالة}", PAY_LABEL[r.payment_status] ?? r.payment_status);
  };

  useEffect(() => {
    const on = () => setIsOnline(true);
    const off = () => setIsOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);

  const fetchPageOffline = useCallback(async (term: string, from: number): Promise<Row[]> => {
    const cached = await getCachedInvoiceRows({
      term,
      numFrom,
      numTo,
      rowFrom,
      rowTo,
      status: statusFilter,
      legacy: legacyFilter,
    });
    return cached.slice(from, from + PAGE_SIZE);
  }, [numFrom, numTo, rowFrom, rowTo, statusFilter, legacyFilter]);


  const hasAdvFilters = !!(numFrom || numTo || rowFrom || rowTo || statusFilter !== "all" || legacyFilter !== "all");

  const fetchPage = useCallback(async (term: string, from: number): Promise<Row[]> => {
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return fetchPageOffline(term, from);
    }
    const cls = classifySearch(term);
    const to = from + PAGE_SIZE - 1;

    // Advanced filter mode (range + status + legacy)
    if (hasAdvFilters) {
      let query = supabase.from("invoices").select(SELECT);
      if (statusFilter !== "all") query = query.eq("status", statusFilter);
      if (legacyFilter === "legacy") query = query.eq("is_legacy", true);
      if (legacyFilter === "new") query = query.eq("is_legacy", false);
      if (numFrom) query = query.gte("invoice_number", Number(numFrom));
      if (numTo) query = query.lte("invoice_number", Number(numTo));
      if (rowFrom) query = query.gte("excel_row", Number(rowFrom));
      if (rowTo) query = query.lte("excel_row", Number(rowTo));
      if (cls?.mode === "phone") query = query.ilike("customers.phone", `%${cls.value}%`);
      else if (cls?.mode === "name") query = query.ilike("customers.name", `%${cls.value}%`);
      else if (cls?.mode === "invoice") query = query.eq("invoice_number", Number(cls.value));
      const useRowOrder = !!(rowFrom || rowTo);
      const ordered = useRowOrder
        ? query.order("excel_row", { ascending: true, nullsFirst: false })
        : query.order("is_legacy", { ascending: true }).order("created_at", { ascending: false });
      const { data, error } = await ordered.range(from, to);
      if (error) return fetchPageOffline(term, from);
      await cacheInvoiceListRows((data ?? []) as unknown as CachedInvoiceListRow[]);
      return fetchPageOffline(term, from);
    }


    if (!cls) {
      const { data, error } = await supabase
        .from("invoices")
        .select(SELECT)
        .order("is_legacy", { ascending: true })
        .order("created_at", { ascending: false })
        .range(from, to);
      if (error) return fetchPageOffline(term, from);
      await cacheInvoiceListRows((data ?? []) as unknown as CachedInvoiceListRow[]);
      return fetchPageOffline(term, from);
    }
    let query = supabase.from("invoices").select(SELECT);
    if (cls.mode === "invoice") {
      query = query.eq("invoice_number", Number(cls.value)).range(from, to);
    } else if (cls.mode === "phone") {
      query = query
        .ilike("customers.phone", `%${cls.value}%`)
        .order("excel_row", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: true })
        .range(from, to);
    } else {
      query = query
        .ilike("customers.name", `%${cls.value}%`)
        .order("excel_row", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: true })
        .range(from, to);
    }
    const { data, error } = await query;
    if (error) return fetchPageOffline(term, from);
    await cacheInvoiceListRows((data ?? []) as unknown as CachedInvoiceListRow[]);
    return fetchPageOffline(term, from);
  }, [fetchPageOffline, hasAdvFilters, numFrom, numTo, rowFrom, rowTo, statusFilter, legacyFilter]);

  const load = useCallback(async (term: string) => {
    const myReq = ++reqIdRef.current;
    const isDefaultView = !term.trim() && !hasAdvFilters;
    // Keep showing cached rows instead of a spinner when we already have data.
    setLoading(!(isDefaultView && defaultPageCache));
    setHasMore(true);
    const cached = await fetchPageOffline(term, 0);
    if (myReq === reqIdRef.current && cached.length > 0) {
      setRows(cached);
      setLoading(false);
    }
    const page = await fetchPage(term, 0);
    if (myReq !== reqIdRef.current) return;
    if (isDefaultView) defaultPageCache = { rows: page, at: Date.now() };
    setRows(page);
    setHasMore(page.length >= PAGE_SIZE);
    setLoading(false);
  }, [fetchPage, fetchPageOffline, hasAdvFilters]);

  const loadMore = useCallback(async () => {
    if (loadingMore || loading || !hasMore) return;
    setLoadingMore(true);
    const myReq = reqIdRef.current;
    const page = await fetchPage(q, rows.length);
    if (myReq !== reqIdRef.current) return;
    const existing = new Set(rows.map((r) => r.id));
    const fresh = page.filter((r) => !existing.has(r.id));
    setRows((prev) => [...prev, ...fresh]);
    setHasMore(page.length >= PAGE_SIZE);
    setLoadingMore(false);
  }, [fetchPage, q, rows, loading, loadingMore, hasMore]);

  useEffect(() => {
    const tm = setTimeout(() => load(q), 300);
    return () => clearTimeout(tm);
  }, [q, load, isOnline, numFrom, numTo, rowFrom, rowTo, statusFilter, legacyFilter]);

  useEffect(() => subscribeSyncStatus(() => {
    void fetchPageOffline(q, 0).then((cached) => setRows(cached));
  }), [fetchPageOffline, q]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) loadMore();
    }, { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [loadMore]);

  const [cancelTarget, setCancelTarget] = useState<Row | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);

  const cancelInvoice = (r: Row) => setCancelTarget(r);

  const confirmCancel = async (reason: string) => {
    if (!cancelTarget) return;
    if (cancelTarget.syncStatus && cancelTarget.syncStatus !== "synced") {
      toast.error("استنى اكتمال مزامنة الفاتورة قبل إلغائها");
      return;
    }
    if (!navigator.onLine) {
      toast.error("الإلغاء يحتاج اتصال بالإنترنت");
      return;
    }
    setCancelBusy(true);
    const { error } = await (supabase as any).rpc("cancel_invoice_with_reason", {
      p_invoice_id: cancelTarget.id,
      p_reason: reason,
    });
    setCancelBusy(false);
    if (error) return toast.error(error.message);
    setCancelTarget(null);
    toast.success(t("cancelled"));
    queryClient.invalidateQueries({ queryKey: ["stats"] });
    load(q);
  };

  const deleteInvoice = async (r: Row) => {
    if ((r.syncStatus && r.syncStatus !== "synced") || !navigator.onLine) {
      toast.error("الحذف يحتاج فاتورة متزامنة واتصال بالإنترنت");
      return;
    }
    if (!confirm("هل أنت متأكد من الحذف النهائي للفاتورة؟ لا يمكن التراجع.")) return;
    if (!confirm("تأكيد أخير: سيتم حذف الفاتورة وكل بياناتها نهائياً.")) return;
    try {
      await supabase.from("carpets").delete().eq("invoice_id", r.id);
      await supabase.from("cash_transactions").delete().eq("invoice_id", r.id);
      const { error } = await supabase.from("invoices").delete().eq("id", r.id);
      if (error) return toast.error(error.message);
      toast.success("تم حذف الفاتورة نهائياً");
      queryClient.invalidateQueries({ queryKey: ["stats"] });
      load(q);
    } catch (e: any) {
      toast.error(e.message || "فشل الحذف");
    }
  };

  const openPay = (r: Row) => {
    setPayOpen(r);
    setPayAmount(r.is_legacy ? String(r.total_amount) : String(Math.max(0, r.total_amount - (r.deposit_amount || 0))));
  };

  const confirmPay = async (r: Row, amountNow: number, archive: boolean, movedToNew = false) => {
    if ((r.syncStatus && r.syncStatus !== "synced") || !navigator.onLine) {
      toast.error("التسليم يحتاج فاتورة متزامنة واتصال بالإنترنت");
      return;
    }
    const paidAmount = Math.max(0, amountNow || 0);
    const payload: any = {
      payment_status: "paid",
      delivered_at: new Date().toISOString(),
      status: "delivered",
      deposit_amount: archive ? r.deposit_amount : (r.deposit_amount || 0) + paidAmount,
    };
    if (r.is_legacy && !archive) {
      payload.total_amount = paidAmount;
      payload.deposit_amount = paidAmount;
    }
    if (movedToNew) {
      payload.notes = ((r as any).notes ? (r as any).notes + " | " : "") + "تمت إضافة القيمة إلى فاتورة جديدة";
    }
    const { error } = await supabase.from("invoices").update(payload).eq("id", r.id);
    if (error) return toast.error(error.message);
    await supabase.from("carpets").update({ status: "delivered" }).eq("invoice_id", r.id);
    toast.success(t("status_delivered"));
    setPayOpen(null); setPayAmount("");
    queryClient.invalidateQueries({ queryKey: ["stats"] });
    load(q);
  };

  // ---- selection ----
  const toggleOne = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  const allVisibleIds = useMemo(() => rows.map((r) => r.id), [rows]);
  const allSelected = selected.size > 0 && allVisibleIds.every((id) => selected.has(id));
  const toggleAll = () => {
    setSelected((s) => {
      if (allSelected) {
        const next = new Set(s);
        for (const id of allVisibleIds) next.delete(id);
        return next;
      }
      const next = new Set(s);
      for (const id of allVisibleIds) next.add(id);
      return next;
    });
  };

  const sendReadyReminders = () => {
    const list = rows.filter((r) => selected.has(r.id) && r.customers?.phone);
    if (list.length === 0) {
      toast.error("اختر فاتورة واحدة على الأقل تحتوي رقم هاتف");
      return;
    }
    const queue = list.map((r) => ({
      invoice_id: r.id,
      invoice_number: r.invoice_number,
      customer_name: r.customers.name,
      phone: r.customers.phone,
      body: renderTemplate(template, r),
      kind: "ready" as const,
      total_amount: r.total_amount,
      remaining_amount: Math.max(0, (r.total_amount || 0) - (r.deposit_amount || 0)),
      payment_status: r.payment_status,
      remaining_items: 0,
      sent: false,
      sent_at: null as string | null,
    }));
    try {
      sessionStorage.setItem("sms_external_queue_v1", JSON.stringify({ queue, ts: Date.now() }));
    } catch { /* ignore */ }
    navigate({ to: "/sms" });
  };

  const STATUS: Record<string, { bg: string; label: string }> = {
    processing: { bg: "border-l-4 border-blue-500 bg-blue-50/50 dark:bg-blue-950/20", label: t("status_processing") },
    ready:      { bg: "border-l-4 border-orange-500 bg-orange-50/50 dark:bg-orange-950/20", label: t("status_ready") },
    delivered:  { bg: "border-l-4 border-green-600 bg-green-50/50 dark:bg-green-950/20", label: t("status_delivered") },
    cancelled:  { bg: "border-l-4 border-red-700 bg-red-50/50 opacity-60 dark:bg-red-950/20", label: t("status_cancelled") },
  };

  const isOverdue = (r: Row) => {
    if (r.status !== "ready" || !r.ready_at) return false;
    const days = (Date.now() - new Date(r.ready_at).getTime()) / 86400000;
    return days > 10;
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t("nav_invoices")}</h1>
        <Link to="/" className="rounded-md bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground">
          + {t("new_invoice")}
        </Link>
      </div>

      <div className="relative">
        <Search className="absolute end-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={lang === "fr" ? "Recherche: téléphone, nom ou n° de facture" : "بحث: الهاتف، الاسم أو رقم الفاتورة"}
          dir="ltr"
          className="w-full rounded-lg border bg-card px-4 py-3 pe-10 text-lg outline-none ring-ring focus:ring-2"
        />
      </div>

      {/* Advanced filters: invoice number range + status */}
      <div className="rounded-lg border bg-card p-3 space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-xs text-muted-foreground">من رقم فاتورة</label>
            <input
              type="number"
              inputMode="numeric"
              value={numFrom}
              onChange={(e) => setNumFrom(e.target.value.replace(/[^\d]/g, ""))}
              placeholder="مثال: 3400"
              className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/40"
            />
          </div>
          <div>
            <label className="text-xs text-muted-foreground">إلى رقم فاتورة</label>
            <input
              type="number"
              inputMode="numeric"
              value={numTo}
              onChange={(e) => setNumTo(e.target.value.replace(/[^\d]/g, ""))}
              placeholder="مثال: 3900"
              className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/40"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="text-xs text-muted-foreground">من صف إكسل (فواتير قديمة)</label>
            <input
              type="number"
              inputMode="numeric"
              value={rowFrom}
              onChange={(e) => setRowFrom(e.target.value.replace(/[^\d]/g, ""))}
              placeholder="مثال: 2"
              className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/40"
            />
          </div>
          <div>
            <label className="text-xs text-muted-foreground">إلى صف إكسل</label>
            <input
              type="number"
              inputMode="numeric"
              value={rowTo}
              onChange={(e) => setRowTo(e.target.value.replace(/[^\d]/g, ""))}
              placeholder="مثال: 500"
              className="mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/40"
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {([
            { id: "all", label: "الكل" },
            { id: "processing", label: "قيد التجهيز" },
            { id: "ready", label: "جاهزة للتسليم" },
            { id: "delivered", label: "تم التسليم" },
          ] as const).map((s) => (
            <button
              key={s.id}
              onClick={() => setStatusFilter(s.id)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                statusFilter === s.id ? "bg-primary text-primary-foreground border-primary" : "bg-card hover:bg-accent"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {([
            { id: "all", label: "كل الفواتير" },
            { id: "legacy", label: "فواتير قديمة" },
            { id: "new", label: "فواتير جديدة" },
          ] as const).map((s) => (
            <button
              key={s.id}
              onClick={() => setLegacyFilter(s.id)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                legacyFilter === s.id ? "bg-primary text-primary-foreground border-primary" : "bg-card hover:bg-accent"
              }`}
            >
              {s.label}
            </button>
          ))}
          {(numFrom || numTo || rowFrom || rowTo || statusFilter !== "all" || legacyFilter !== "all") && (
            <button
              onClick={() => { setNumFrom(""); setNumTo(""); setRowFrom(""); setRowTo(""); setStatusFilter("all"); setLegacyFilter("all"); }}
              className="ms-auto rounded-full border px-3 py-1 text-xs text-muted-foreground hover:bg-accent"
            >
              مسح الفلاتر
            </button>
          )}
        </div>
      </div>

      {/* Bulk selection bar */}
      {rows.length > 0 && (
        <div className="sticky top-[68px] z-30 flex flex-wrap items-center justify-between gap-2 rounded-lg border-2 border-primary/50 bg-card/95 px-3 py-2 shadow-md backdrop-blur">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={toggleAll}
              className="h-4 w-4 accent-primary"
            />
            {t("select_all")}
          </label>
          <div className="flex items-center gap-2">
            <span className="text-xs text-muted-foreground">
              المحدد: <span className="font-bold text-foreground">{selected.size}</span>
            </span>
            <button
              disabled={selected.size === 0}
              onClick={sendReadyReminders}
              className="flex items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-bold text-primary-foreground shadow disabled:opacity-40"
            >
              <MessageSquare className="h-4 w-4" /> إرسال SMS تذكير بالجاهزية
            </button>
          </div>
          <div className="flex w-full flex-col gap-2">
            <button
              type="button"
              onClick={() => setShowTplEditor((v) => !v)}
              className="self-start rounded-md border px-2 py-1 text-xs text-muted-foreground hover:bg-accent"
            >
              {showTplEditor ? "إخفاء محرر النص" : "تعديل نص الرسالة"}
            </button>
            {showTplEditor && (
              <div className="rounded-md border bg-background p-2">
                <div className="mb-1 flex flex-wrap gap-1 text-[11px]">
                  {["{رقم}", "{المبلغ}", "{المتبقي}", "{الحالة}"].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setTemplate((t) => t + " " + v)}
                      className="rounded border bg-card px-2 py-0.5 hover:bg-accent"
                    >
                      {v}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setTemplate(DEFAULT_TPL)}
                    className="ms-auto rounded border bg-card px-2 py-0.5 text-muted-foreground hover:bg-accent"
                  >
                    استعادة الافتراضي
                  </button>
                </div>
                <textarea
                  value={template}
                  onChange={(e) => setTemplate(e.target.value)}
                  rows={3}
                  className="w-full rounded border bg-card p-2 text-xs"
                  dir="rtl"
                />
                <div className="mt-1 text-[11px] text-muted-foreground">
                  المتغيرات: رقم الفاتورة، المبلغ الكلي، المتبقي، حالة الدفع (خالصة / دفع جزئي / غير خالصة).
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {loading ? (
        <div className="py-8 text-center text-muted-foreground">{t("loading")}</div>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border bg-card py-12 text-center text-muted-foreground">{t("no_invoices")}</div>
      ) : (
        <>
          {q.trim() && (
            <div className="rounded-xl border-2 border-primary/40 bg-primary/10 px-4 py-3 text-center">
              <span className="text-sm text-muted-foreground">عدد الفواتير: </span>
              <span className="text-2xl font-extrabold text-primary">{rows.length}</span>
            </div>
          )}
        <div className="space-y-2">

          {rows.map((r) => {
            const theme = STATUS[r.status] || STATUS.processing;
            const overdue = isOverdue(r);
            const isPending = r.syncStatus === "pending" || r.syncStatus === "syncing" || r.syncStatus === "error";
            const remaining = r.payment_status === "paid" ? 0 : Math.max(0, r.total_amount - (r.deposit_amount || 0));
            const checked = selected.has(r.id);
            return (
              <div
                key={r.id}
                className={`rounded-xl border bg-card p-4 shadow-sm transition ${theme.bg} ${overdue ? "ring-2 ring-red-500" : ""} ${checked ? "ring-2 ring-primary" : ""}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex flex-1 items-start gap-3">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleOne(r.id)}
                      className="mt-1.5 h-4 w-4 accent-primary"
                      aria-label="select invoice"
                    />
                    <Link to="/invoice/$id" params={{ id: r.id }} className="flex flex-1 items-center gap-3 hover:underline">
                      <div className="rounded-lg bg-primary/10 p-2 text-primary">
                        <Receipt className="h-5 w-5" />
                      </div>
                      <div>
                        <div className="text-lg font-bold">#{r.invoice_number} — {r.customers.name}</div>
                        <div className="text-xs text-muted-foreground" dir="ltr">
                          {r.customers.phone} · {fmtDate(r.created_at, lang)}
                          {r.is_legacy && <span className="ms-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-amber-700">{t("legacy_invoice")}</span>}
                        </div>
                        {r.status === "delivered" && r.delivered_at && (
                          <div className="text-xs font-bold text-green-700" dir="ltr">
                            ✓ {fmtDate(r.delivered_at, lang)}
                          </div>
                        )}
                      </div>
                    </Link>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-md bg-card px-2.5 py-1 font-bold">{theme.label}</span>
                    {isPending && (
                      <span className="flex items-center gap-1 rounded-md bg-primary/10 px-2.5 py-1 font-bold text-primary">
                        <CloudOff className="h-3.5 w-3.5" />
                        {r.syncStatus === "error" ? "تحتاج مراجعة" : "قيد المزامنة"}
                      </span>
                    )}
                    {overdue && (
                      <span className="flex items-center gap-1 rounded-md bg-red-600 px-2.5 py-1 font-bold text-white">
                        <AlertTriangle className="h-3.5 w-3.5" /> {t("overdue")}
                      </span>
                    )}
                    <span className="rounded-md bg-primary/10 px-2.5 py-1 font-bold text-primary">
                      {fmtJOD(r.total_amount, lang)} د.ل
                    </span>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-2">
                  {isPending ? (
                    <span className="text-xs font-semibold text-muted-foreground">الفاتورة محفوظة ويمكن فتحها وطباعتها؛ بقية العمليات تتاح بعد المزامنة.</span>
                  ) : (
                  <>
                  {r.status !== "delivered" && r.status !== "cancelled" && (
                    <>
                      <button onClick={() => openPay(r)} className="flex items-center gap-1.5 rounded-md bg-success px-3 py-2 text-xs font-bold text-success-foreground hover:opacity-90">
                        <CheckCircle className="h-4 w-4" /> {t("pay_and_deliver")}
                      </button>
                      <Link to="/invoice/$id" params={{ id: r.id }} search={{ partial: 1 } as any} className="flex items-center gap-1.5 rounded-md border-2 border-amber-500 bg-amber-100 px-3 py-2 text-xs font-bold text-amber-900 hover:bg-amber-200 dark:bg-amber-500/20 dark:text-amber-100">
                        <PackageCheck className="h-4 w-4" /> تسليم جزئي
                      </Link>
                    </>
                  )}
                  <Link to="/labels/$id" params={{ id: r.id }} className="flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs hover:bg-accent">
                    <Tag className="h-4 w-4" /> {t("print_labels")}
                  </Link>
                  {r.status !== "cancelled" && (
                    <button onClick={() => cancelInvoice(r)} className="flex items-center gap-1.5 rounded-md border-2 border-destructive px-3 py-2 text-xs font-bold text-destructive hover:bg-destructive/10">
                      <XCircle className="h-4 w-4" /> {t("cancel_invoice")}
                    </button>
                  )}
                  {role === "admin" && (
                    <button onClick={() => deleteInvoice(r)} className="flex items-center gap-1.5 rounded-md bg-destructive px-3 py-2 text-xs font-bold text-destructive-foreground hover:opacity-90">
                      <Trash2 className="h-4 w-4" /> حذف نهائي
                    </button>
                  )}
                  {r.status !== "cancelled" && (
                    r.payment_status === "paid" ? (
                      <span className="ms-auto rounded-md bg-green-100 px-2.5 py-1 text-xs font-bold text-green-800">
                        مدفوعة
                      </span>
                    ) : (r.deposit_amount || 0) > 0 && remaining > 0 ? (
                      <span className="ms-auto rounded-md bg-blue-100 px-2.5 py-1 text-xs font-bold text-blue-800">
                        عربون: {fmtJOD(r.deposit_amount || 0, lang)} د.ل
                      </span>
                    ) : remaining > 0 ? (
                      <span className="ms-auto rounded-md bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800">
                        {t("remaining")}: {fmtJOD(remaining, lang)} د.ل
                      </span>
                    ) : null
                  )}
                  </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <div ref={sentinelRef} className="flex justify-center py-4">
          {loadingMore && <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />}
          {!hasMore && rows.length > 0 && (
            <span className="text-xs text-muted-foreground">{lang === "fr" ? "Fin de la liste" : "نهاية القائمة"}</span>
          )}
        </div>
        </>
      )}

      {/* Pay & Deliver popup for legacy invoices */}
      {payOpen && (() => {
        const remaining = Math.max(0, payOpen.total_amount - (payOpen.deposit_amount || 0));
        const paid = Number(payOpen.deposit_amount || 0);
        const statusLabel = payOpen.payment_status === "paid" ? "مدفوعة بالكامل"
          : payOpen.payment_status === "partial" ? "دفع جزئي"
          : "غير مدفوعة";
        const statusColor = payOpen.payment_status === "paid" ? "text-green-700"
          : payOpen.payment_status === "partial" ? "text-blue-700"
          : "text-gray-600";
        return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-card p-5 shadow-2xl" dir="rtl">
            <h3 className="mb-1 text-lg font-bold">{t("pay_options_title")}</h3>
            <p className="mb-3 text-sm text-muted-foreground">#{payOpen.invoice_number} — {payOpen.customers.name}</p>

            {/* Financial summary — shown first for ALL invoices */}
            <div className="mb-4 grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-md border p-2">
                <div className="text-muted-foreground">الإجمالي</div>
                <div className="text-sm font-bold tabular-nums">{fmtJOD(payOpen.total_amount, lang)} د.ل</div>
              </div>
              <div className="rounded-md border p-2">
                <div className="text-muted-foreground">المدفوع</div>
                <div className="text-sm font-bold tabular-nums">{fmtJOD(paid, lang)} د.ل</div>
              </div>
              <div className="rounded-md border p-2 border-amber-500/60 bg-amber-50/60 dark:bg-amber-500/10">
                <div className="text-muted-foreground">المتبقي</div>
                <div className="text-sm font-bold tabular-nums text-amber-900 dark:text-amber-100">{fmtJOD(remaining, lang)} د.ل</div>
              </div>
              <div className={`col-span-3 rounded-md border p-2 text-center text-xs font-bold ${statusColor}`}>
                حالة الدفع: {statusLabel}
              </div>
            </div>

            {payOpen.is_legacy && (
              <div className="mb-3">
                <div className="mb-1 text-sm font-medium">{t("pay_amount")} (د.ل) — أدخل المبلغ أولاً</div>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  placeholder="0.00"
                  className="w-full rounded-md border-2 bg-background px-3 py-3 text-center text-2xl font-bold tabular-nums"
                />
              </div>
            )}

            <div className="mb-3 grid grid-cols-1 gap-2">
              {payOpen.is_legacy ? (
                <>
                  <button
                    onClick={() => confirmPay(payOpen, parseFloat(payAmount) || 0, false)}
                    disabled={!((parseFloat(payAmount) || 0) > 0)}
                    className="rounded-xl bg-success px-4 py-4 text-base font-bold text-success-foreground hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {t("paid_now")}{(parseFloat(payAmount) || 0) > 0 ? ` (${fmtJOD(parseFloat(payAmount), lang)} د.ل)` : ""}
                  </button>
                  <button
                    onClick={() => confirmPay(payOpen, 0, true)}
                    className="rounded-xl border-2 border-muted px-4 py-4 text-base font-bold hover:bg-accent"
                  >
                    {t("paid_before")}
                  </button>
                </>
              ) : (
                <button
                  onClick={() => confirmPay(payOpen, remaining, false)}
                  className="rounded-xl bg-success px-4 py-4 text-base font-bold text-success-foreground hover:opacity-90"
                >
                  دفع المتبقي ({fmtJOD(remaining, lang)} د.ل) وتسليم
                </button>
              )}
              <button
                onClick={() => confirmPay(payOpen, 0, true, true)}
                className="rounded-xl border-2 border-blue-500 bg-blue-50 px-4 py-4 text-base font-bold text-blue-900 hover:bg-blue-100 dark:bg-blue-500/20 dark:text-blue-100"
              >
                تمت إضافة القيمة إلى فاتورة جديدة وتم التسليم
              </button>
            </div>

            <button onClick={() => setPayOpen(null)} className="w-full rounded-md py-2 text-sm text-muted-foreground hover:bg-accent">
              {t("cancel")}
            </button>
          </div>
        </div>
        );
      })()}


      <ReasonDialog
        open={!!cancelTarget}
        title="سبب إلغاء الفاتورة"
        description={cancelTarget ? `فاتورة رقم ${cancelTarget.invoice_number}` : ""}
        confirmLabel="تأكيد الإلغاء"
        busy={cancelBusy}
        suggestions={["زبون اعتذر", "خطأ في الإدخال", "تكرار فاتورة", "زبون رفض الجودة"]}
        onCancel={() => setCancelTarget(null)}
        onConfirm={confirmCancel}
      />
    </div>
  );
}
