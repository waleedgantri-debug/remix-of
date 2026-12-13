import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Trash2, Search, Receipt, Loader2, ChevronDown, ChevronUp } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fmtJOD, fmtNum } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import type { CachedProduct, NewInvoicePayload } from "@/lib/offline-core";
import {
  cacheBusinessSettings,
  clearCashierDraft,
  findCachedCustomerByPhone,
  getCachedBusinessSettings,
  getCachedProducts,
  loadCashierDraft,
  replaceCachedProducts,
  saveCashierDraft,
} from "@/lib/offline-db";
import { ensureOfflineGeneration, readNextInvoiceNumber } from "@/lib/offline-sync";
import { getPendingConfirmation, saveConfirmedInvoice } from "@/lib/confirmed-save";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/")({
  component: CashierPage,
  head: () => ({ meta: [{"title": "الكاشير — المتألق الأولى لغسيل السجاد"}, {"name": "description", "content": "الكاشير في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:title", "content": "الكاشير — المتألق الأولى لغسيل السجاد"}, {"property": "og:description", "content": "الكاشير في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),
});

type Product = CachedProduct;

type Row = {
  key: string;
  product_id: string;
  length: string;
  width: string;
  quantity: string;
  notes: string;
  notesOpen: boolean;
};

type PaymentChoice = "now" | "on_delivery" | "deposit" | "link_invoice";

function CashierPage() {
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [products, setProducts] = useState<Product[]>([]);
  const [nextInvoiceNumber, setNextInvoiceNumber] = useState<number | null>(null);
  const [readyAfterDays, setReadyAfterDays] = useState<number>(10);
  const [hasPhone, setHasPhone] = useState<boolean>(true);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [foundCustomer, setFoundCustomer] = useState<string | null>(null);
  const [payment, setPayment] = useState<PaymentChoice>("on_delivery");
  const [deposit, setDeposit] = useState("");
  const [deliveryFee, setDeliveryFee] = useState("");
  const [linkInvoiceNumber, setLinkInvoiceNumber] = useState("");
  const [linkManualAmount, setLinkManualAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [rows, setRows] = useState<Row[]>([
    { key: crypto.randomUUID(), product_id: "", length: "", width: "", quantity: "1", notes: "", notesOpen: false },
  ]);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const alive = useRef(true);
  const [barOpen, setBarOpen] = useState(true);
  const [draftReady, setDraftReady] = useState(false);

  const confirmAndOpen = useCallback(async (payload: NewInvoicePayload) => {
    savingRef.current = true;
    setSaving(true);
    try {
      const invoice = await saveConfirmedInvoice(payload);
      await clearCashierDraft().catch(() => undefined);
      void queryClient.invalidateQueries({ queryKey: ["stats"] });
      if (alive.current) await navigate({ to: "/invoice/$id", params: { id: invoice.id }, search: { print: 1 } });
    } catch (error) {
      if (alive.current) {
        const record = error as { message?: string };
        toast.error(record.message || "تعذر حفظ الفاتورة؛ بياناتك ما زالت في الشاشة");
      }
    } finally {
      savingRef.current = false;
      if (alive.current) setSaving(false);
    }
  }, [navigate, queryClient]);

  useEffect(() => {
    alive.current = true;
    void getPendingConfirmation().then((payload) => {
      if (alive.current && payload && !savingRef.current) void confirmAndOpen(payload);
    });
    return () => { alive.current = false; };
  }, [confirmAndOpen]);

  useEffect(() => {
    void Promise.all([
      router.preloadRoute({ to: "/invoice/$id", params: { id: "offline-preload" } }),
      router.preloadRoute({ to: "/orders" }),
    ]).catch(() => undefined);
  }, [router]);

  useEffect(() => {
    let active = true;
    const refreshNumber = async () => {
      const value = await readNextInvoiceNumber();
      if (active) setNextInvoiceNumber(value);
    };
    void refreshNumber().catch(() => undefined);
    const onOnline = () => void refreshNumber().catch(() => undefined);
    const onOffline = () => setNextInvoiceNumber(null);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    void getCachedBusinessSettings<any>().then((settings) => {
      const days = settings?.ready_after_days;
      if (active && typeof days === "number" && days > 0) setReadyAfterDays(days);
    });
    void supabase.from("business_settings").select("*").maybeSingle().then(({ data }) => {
      if (!data) return;
      void cacheBusinessSettings(data);
      const days = (data as any).ready_after_days;
      if (active && typeof days === "number" && days > 0) setReadyAfterDays(days);
    });
    return () => {
      active = false;
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);


  useEffect(() => {
    let cancelled = false;
    const applyProducts = (list: Product[]) => {
      if (cancelled || list.length === 0) return;
      setProducts(list);
      const def = list.find((p) => p.is_default) ?? list[0];
      if (def) setRows((rs) => rs.map((r, i) => (i === 0 && !r.product_id ? { ...r, product_id: def.id } : r)));
    };
    void getCachedProducts().then(applyProducts);
    void supabase.from("products").select("*").eq("active", true).order("sort_order").then(({ data, error }) => {
      if (cancelled || error || !data) return;
      const list = data as Product[];
      applyProducts(list);
      void replaceCachedProducts(list);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let active = true;
    void ensureOfflineGeneration().catch(() => undefined).then(() => loadCashierDraft()).then((draft) => {
      if (!active) return;
      if (draft) {
        setHasPhone(draft.hasPhone);
        setPhone(draft.phone);
        setName(draft.name);
        setPayment(draft.payment);
        setDeposit(draft.deposit);
        setDeliveryFee(draft.deliveryFee);
        setLinkInvoiceNumber(draft.linkInvoiceNumber);
        setLinkManualAmount(draft.linkManualAmount);
        setNotes(draft.notes);
        if (draft.rows.length > 0) setRows(draft.rows);
      }
      setDraftReady(true);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!draftReady || saving) return;
    const timer = window.setTimeout(() => {
      void saveCashierDraft({ hasPhone, phone, name, payment, deposit, deliveryFee, linkInvoiceNumber, linkManualAmount, notes, rows });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [draftReady, saving, hasPhone, phone, name, payment, deposit, deliveryFee, linkInvoiceNumber, linkManualAmount, notes, rows]);

  const phoneValid = /^09[1-4]\d{7}$/.test(phone.trim());
  const nameValid = name.trim().length >= 2;
  const formValid = hasPhone ? phoneValid : nameValid;

  useEffect(() => {
    if (!hasPhone || !phoneValid) {
      setFoundCustomer(null);
      return;
    }
    const tm = setTimeout(async () => {
      const autoLabels = ["", "زبون موجود", "عميل جديد", "Client", "زبون"];
      let data: { id: string | null; name: string } | null = null;
      if (navigator.onLine) {
        const result = await supabase.from("customers").select("id,name").eq("phone", phone.trim()).maybeSingle();
        data = result.data;
      }
      if (!data) data = await findCachedCustomerByPhone(phone.trim());
      if (data) {
        setFoundCustomer(data.id);
        setName((prev) => (autoLabels.includes(prev.trim()) ? "زبون موجود" : prev));
      } else {
        setFoundCustomer(null);
        setName((prev) => (autoLabels.includes(prev.trim()) ? "عميل جديد" : prev));
      }
    }, 400);
    return () => clearTimeout(tm);
  }, [phone, phoneValid, hasPhone]);







  const computed = useMemo(() => {
    return rows.map((r) => {
      const product = products.find((p) => p.id === r.product_id);
      if (!product) return { ...r, product: undefined, meters: 0, total: 0 };
      if (product.pricing_mode === "per_sqm") {
        const L = parseFloat(r.length) || 0;
        const W = parseFloat(r.width) || 0;
        const meters = L * W;
        const total = meters * product.unit_price;
        return { ...r, product, meters, total };
      }
      if (product.pricing_mode === "per_meter") {
        const qty = parseFloat(r.quantity) || 0;
        const total = qty * product.unit_price;
        return { ...r, product, meters: qty, total };
      }
      const qty = parseFloat(r.quantity) || 0;
      const total = qty * product.unit_price;
      return { ...r, product, meters: 0, total, quantity: r.quantity };
    });
  }, [rows, products]);

  const totalMeters = computed.reduce((s, r) => s + (r.product?.pricing_mode === "per_sqm" ? r.meters : 0), 0);
  const totalLinearMeters = computed.reduce((s, r) => s + (r.product?.pricing_mode === "per_meter" ? r.meters : 0), 0);
  const goodsTotal = computed.reduce((s, r) => s + r.total, 0);
  const manualLinkVal = parseFloat(linkManualAmount) || 0;
  const carryOver = payment === "link_invoice" ? manualLinkVal : 0;
  const deliveryVal = Math.max(0, parseFloat(deliveryFee) || 0);
  const totalAmount = goodsTotal + carryOver + deliveryVal;
  const depositVal = payment === "deposit" ? parseFloat(deposit) || 0 : 0;
  const remaining = Math.max(0, totalAmount - depositVal);

  const updateRow = (key: string, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const addRow = () => {
    const def = products.find((p) => p.is_default);
    setRows((rs) => [
      ...rs,
      { key: crypto.randomUUID(), product_id: def?.id ?? "", length: "", width: "", quantity: "1", notes: "", notesOpen: false },
    ]);
  };

  const removeRow = (key: string) =>
    setRows((rs) => (rs.length === 1 ? rs : rs.filter((r) => r.key !== key)));

  const submit = async () => {
    if (savingRef.current) return;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    if (hasPhone && !phoneValid) {
      toast.error("عذراً، يجب أن يبدأ الرقم بـ 091، 092، 093، أو 094 ويتكون من 10 أرقام");
      return;
    }
    if (!hasPhone && !nameValid) {
      toast.error(lang === "fr" ? "Le nom du client est requis" : "اسم الزبون مطلوب");
      return;
    }
    const valid = computed.filter((r) => r.product && r.total > 0);
    if (valid.length === 0) {
      toast.error(lang === "fr" ? "Ajouter au moins un article" : "أضف بنداً واحداً على الأقل");
      return;
    }
    if (payment === "deposit" && (depositVal <= 0 || depositVal >= totalAmount)) {
      toast.error(lang === "fr" ? "Montant d'acompte invalide" : "مبلغ العربون غير صحيح");
      return;
    }
    if (payment === "link_invoice") {
      if (!linkInvoiceNumber.trim()) {
        toast.error(lang === "fr" ? "Numéro de facture requis" : "رقم الفاتورة الأخرى مطلوب");
        return;
      }
      if (carryOver <= 0) {
        toast.error(lang === "fr" ? "Montant invalide" : "المبلغ غير صحيح");
        return;
      }
    }
    const customerName = name.trim() || (lang === "fr" ? "Client" : "زبون");
    const payment_method: "cash" | "on_delivery" = payment === "now" ? "cash" : "on_delivery";
    const payment_status: "paid" | "partial" | "unpaid" =
      payment === "now" ? "paid" : payment === "deposit" ? "partial" : "unpaid";
    const linkNote = payment === "link_invoice" && linkInvoiceNumber.trim()
      ? (lang === "fr"
          ? `Inclut la dette de la facture #${linkInvoiceNumber.trim()} (${carryOver.toFixed(2)} د.ل)`
          : `يشمل مديونية الفاتورة رقم #${linkInvoiceNumber.trim()} (${carryOver.toFixed(2)} د.ل)`)
      : null;
    const userNote = notes.trim() || null;
    const finalNote = [userNote, linkNote].filter(Boolean).join(" — ") || null;

    const pendingCarpets = valid.flatMap((r) => {
      const product = r.product;
      if (!product) return [];
      const mode = product.pricing_mode;
      const isSqm = mode === "per_sqm";
      const qty = isSqm ? 1 : parseFloat(r.quantity) || 1;
      return [{
        product_id: product.id,
        product_name: product.name,
        pricing_mode: mode,
        length: isSqm ? parseFloat(r.length) || 0 : 0,
        width: isSqm ? parseFloat(r.width) || 0 : 0,
        quantity: qty,
        price_per_meter: product.unit_price,
        total_meters: r.meters,
        total_price: r.total,
        notes: (r as any).notes?.trim() || null,
      }];
    });

    try {
      const payload: NewInvoicePayload = {
        id: crypto.randomUUID(),
        created_at: new Date().toISOString(),
        customer: { id: foundCustomer, name: customerName, phone: hasPhone ? phone.trim() : null },
        invoice: {
          payment_method,
          total_amount: totalAmount,
          total_meters: totalMeters,
          payment_status,
          deposit_amount: depositVal,
          delivery_fee: deliveryVal,
          notes: finalNote,
        },
        carpets: pendingCarpets.map((carpet) => ({
          id: crypto.randomUUID(),
          product_id: carpet.product_id,
          product_name: carpet.product_name,
          pricing_mode: carpet.pricing_mode,
          length: carpet.length,
          width: carpet.width,
          quantity: carpet.quantity,
          price_per_meter: carpet.price_per_meter,
          total_meters: carpet.total_meters,
          total_price: carpet.total_price,
          notes: carpet.notes,
        })),
      };

      await confirmAndOpen(payload);
    } catch (e: any) {
      console.error(e);
      const message = e?.message || (lang === "fr" ? "Erreur" : "تعذر حفظ الفاتورة");
      toast.error(message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-24">
      {saving && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/90 px-6" role="status" aria-live="polite">
          <div className="flex flex-col items-center gap-4 text-center">
            <Loader2 className="h-10 w-10 animate-spin text-primary motion-reduce:animate-none" />
            <p className="text-lg font-semibold">جارٍ الحفظ… في انتظار تأكيد الاتصال</p>
          </div>
        </div>
      )}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="text-2xl font-bold">{t("new_invoice")}</h1>
        <div className="flex items-center gap-2 rounded-2xl border-2 border-primary/40 bg-primary/5 px-4 py-2 shadow-sm">
          <span className="text-sm font-medium text-muted-foreground">
            {lang === "fr" ? "N° facture" : "رقم الفاتورة"}
          </span>
          <span className="text-3xl font-extrabold tabular-nums text-primary" dir="ltr">
            #{nextInvoiceNumber ?? "…"}
          </span>
        </div>
      </div>

      <div className="rounded-2xl border-2 border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 shadow-sm flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-muted-foreground">
            {lang === "fr" ? "Délai de préparation" : "مدة التجهيز"}
          </span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={365}
            value={readyAfterDays === 0 ? "" : String(readyAfterDays)}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "") { setReadyAfterDays(0); return; }
              const n = parseInt(v, 10);
              if (!isNaN(n) && n <= 365) setReadyAfterDays(n);
            }}
            className="w-24 rounded-md border-2 border-emerald-500/40 bg-background px-3 py-2 text-center text-2xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-300"
          />
          <span className="text-sm font-medium">{lang === "fr" ? "jours" : "يوم"}</span>
          <button
            type="button"
            onClick={async () => {
              if (!readyAfterDays || readyAfterDays < 1) return;
              const { error } = await supabase.rpc("set_ready_after_days" as any, { p_days: readyAfterDays });
              if (error) toast.error(error.message);
              else toast.success(lang === "fr" ? "Enregistré" : "تم الحفظ");
            }}
            className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700"
          >
            {lang === "fr" ? "Enregistrer" : "حفظ"}
          </button>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-muted-foreground">
            {lang === "fr" ? "Prêt le" : "جاهز بتاريخ"}
          </span>
          <span className="text-xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-300" dir="ltr">
            {(() => {
              const d = new Date();
              d.setDate(d.getDate() + readyAfterDays);
              const dd = String(d.getDate()).padStart(2, "0");
              const mm = String(d.getMonth() + 1).padStart(2, "0");
              const yy = String(d.getFullYear());
              return `${dd}/${mm}/${yy}`;
            })()}
          </span>
        </div>
      </div>

      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <h2 className="mb-3 text-lg font-semibold">{t("customer_data")}</h2>
        <div className="mb-4 grid grid-cols-2 gap-2 rounded-xl border-2 border-primary/30 bg-primary/5 p-1.5">
          <button
            type="button"
            onClick={() => setHasPhone(true)}
            className={`rounded-lg px-3 py-2.5 text-sm font-bold transition-colors ${
              hasPhone ? "bg-primary text-primary-foreground shadow" : "text-foreground/70 hover:bg-primary/10"
            }`}
          >
            {lang === "fr" ? "📱 A un numéro" : "📱 لديه رقم هاتف"}
          </button>
          <button
            type="button"
            onClick={() => setHasPhone(false)}
            className={`rounded-lg px-3 py-2.5 text-sm font-bold transition-colors ${
              !hasPhone ? "bg-primary text-primary-foreground shadow" : "text-foreground/70 hover:bg-primary/10"
            }`}
          >
            {lang === "fr" ? "🚫 Sans numéro" : "🚫 ليس لديه رقم"}
          </button>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-sm font-medium">
              {t("phone")} {hasPhone ? <>* <span className="text-xs text-muted-foreground">({t("required")})</span></> : <span className="text-xs text-muted-foreground">({t("optional")})</span>}
            </span>
            <div className="relative">
              <Search className="pointer-events-none absolute end-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="tel"
                inputMode="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/[^0-9]/g, ""))}
                placeholder="09XXXXXXXX"
                dir="ltr"
                disabled={!hasPhone}
                className={`w-full rounded-xl border-2 bg-background px-3 py-2.5 pe-9 text-start text-base font-semibold tabular-nums outline-none ring-ring focus:ring-2 disabled:opacity-50 ${
                  !hasPhone
                    ? "border-muted"
                    : phone.trim() === ""
                      ? "border-amber-400/70"
                      : phoneValid
                        ? "border-emerald-500/70"
                        : "border-red-500 bg-red-50 text-red-700 dark:bg-red-950/30"
                }`}
              />
            </div>
            {hasPhone && phone.trim() !== "" && !phoneValid && (
              <span className="mt-1 inline-block text-xs font-semibold text-red-600">
                عذراً، يجب أن يبدأ الرقم بـ 091، 092، 093، أو 094 ويتكون من 10 أرقام
              </span>
            )}
            {hasPhone && phoneValid && foundCustomer && (
              <span className="mt-1 inline-block text-xs text-success">
                {lang === "fr" ? "Client existant" : "زبون موجود"}
              </span>
            )}
          </label>
          <div className="block">
            <label className="mb-1 block text-sm font-medium">
              {t("customer_name")} {!hasPhone ? <>* <span className="text-xs text-muted-foreground">({t("required")})</span></> : <span className="text-xs text-muted-foreground">({t("optional")})</span>}
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={lang === "fr" ? "Nom du client" : "اسم الزبون"}
              className={`w-full rounded-md border-2 bg-background px-3 py-2 text-base outline-none ring-ring focus:ring-2 ${
                !hasPhone && !nameValid && name.trim() !== "" ? "border-red-500" : !hasPhone ? "border-amber-400/70" : "border-input"
              }`}
            />
          </div>
        </div>
      </section>


      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{t("products")}</h2>
          <button
            onClick={addRow}
            className="flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:opacity-90"
          >
            <Plus className="h-4 w-4" /> {t("add_item")}
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-start text-muted-foreground">
                <th className="py-2 text-start">{t("type")}</th>
                <th className="py-2 text-start">{lang === "fr" ? "Dimensions / Qté" : "المقاسات / الكمية"}</th>
                <th className="py-2 text-start">{t("unit_price")}</th>
                <th className="py-2 text-start">{t("total")}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {computed.map((r) => {
                const mode = r.product?.pricing_mode;
                const isSqm = mode === "per_sqm";
                const isMeter = mode === "per_meter";
                return (
                  <Fragment key={r.key}>
                  <tr key={r.key} className="border-b last:border-0 align-top">
                    <td className="py-2 pe-2">
                      <select
                        value={r.product_id}
                        onChange={(e) => updateRow(r.key, { product_id: e.target.value })}
                        className="w-full rounded-md border bg-background px-2 py-1.5"
                      >
                        <option value="">—</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({fmtJOD(p.unit_price, lang)} د.ل / {p.pricing_mode === "per_sqm" ? (lang === "fr" ? "m²" : "متر مربع") : p.pricing_mode === "per_meter" ? (lang === "fr" ? "m" : "متر") : (lang === "fr" ? "pc" : "قطعة")})
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 pe-2">
                      {!r.product ? (
                        <span className="text-muted-foreground">—</span>
                      ) : isSqm ? (
                        <div className="flex gap-1">
                          <input
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            value={r.length}
                            onChange={(e) => updateRow(r.key, { length: e.target.value })}
                            placeholder={t("length")}
                            className="w-20 rounded-md border-2 bg-background px-2 py-2 text-center text-base font-semibold tabular-nums"
                          />
                          <input
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            value={r.width}
                            onChange={(e) => updateRow(r.key, { width: e.target.value })}
                            placeholder={t("width")}
                            className="w-20 rounded-md border-2 bg-background px-2 py-2 text-center text-base font-semibold tabular-nums"
                          />
                          <span className="self-center text-xs tabular-nums text-muted-foreground">
                            = {fmtNum(r.meters, lang)} m²
                          </span>
                        </div>
                      ) : isMeter ? (
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            value={r.quantity}
                            onChange={(e) => updateRow(r.key, { quantity: e.target.value })}
                            placeholder={lang === "fr" ? "Mètres" : "أمتار"}
                            className="w-24 rounded-md border-2 bg-background px-2 py-2 text-center text-base font-semibold tabular-nums"
                          />
                          <span className="self-center text-xs text-muted-foreground">
                            {lang === "fr" ? "m" : "متر"}
                          </span>
                        </div>
                      ) : (
                        <input
                          type="number"
                          inputMode="numeric"
                          min={1}
                          value={r.quantity}
                          onChange={(e) => updateRow(r.key, { quantity: e.target.value })}
                          placeholder={t("quantity")}
                          className="w-24 rounded-md border-2 bg-background px-2 py-2 text-center text-base font-semibold tabular-nums"
                        />
                      )}
                    </td>
                    <td className="py-2 pe-2 tabular-nums">
                      {r.product ? fmtJOD(r.product.unit_price, lang) : "—"}
                    </td>
                    <td className="py-2 pe-2 font-semibold tabular-nums">{fmtJOD(r.total, lang)}</td>
                    <td className="py-2">
                      <div className="flex items-center gap-1">
                        {r.product && (
                          <button
                            type="button"
                            onClick={() => updateRow(r.key, { notesOpen: !(r as any).notesOpen } as any)}
                            className={`rounded-md border px-2 py-1 text-xs ${((r as any).notes?.trim()) ? "border-primary text-primary" : "text-muted-foreground"}`}
                            title={lang === "fr" ? "Note / Détails" : "ملاحظة / تفاصيل"}
                          >
                            {(r as any).notes?.trim() ? "✓" : ""}{lang === "fr" ? "Note" : "ملاحظة"}
                          </button>
                        )}
                        <button
                          onClick={() => removeRow(r.key)}
                          className="rounded-md p-1.5 text-destructive hover:bg-destructive/10"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                  {(r as any).notesOpen && (

                    <tr key={r.key + "-notes"} className="border-b last:border-0 bg-muted/30">
                      <td colSpan={5} className="p-3">
                        <div className="space-y-2">
                          <label className="block text-sm font-medium">
                            {lang === "fr" ? "Note / Détails pour cet article" : "ملاحظة / تفاصيل هذا الصنف"}
                          </label>
                          <textarea
                            value={(r as any).notes}
                            onChange={(e) => updateRow(r.key, { notes: e.target.value } as any)}
                            rows={2}
                            placeholder={lang === "fr" ? "Ex. couleur, état, instructions…" : "مثلاً: اللون، الحالة، تعليمات…"}
                            className="w-full rounded-md border bg-background px-3 py-2 text-base outline-none ring-ring focus:ring-2"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => updateRow(r.key, { notes: "", notesOpen: false } as any)}
                              className="rounded-md border px-3 py-1.5 text-sm"
                            >
                              {lang === "fr" ? "Effacer" : "مسح"}
                            </button>
                            <button
                              type="button"
                              onClick={() => updateRow(r.key, { notesOpen: false } as any)}
                              className="rounded-md bg-primary px-4 py-1.5 text-sm font-semibold text-primary-foreground"
                            >
                              {lang === "fr" ? "Enregistrer" : "حفظ"}
                            </button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-xl border bg-card p-4 shadow-sm space-y-3">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {([
            { v: "now" as const, label: t("pay_now") },
            { v: "on_delivery" as const, label: t("pay_on_delivery") },
            { v: "deposit" as const, label: t("deposit") },
            { v: "link_invoice" as const, label: lang === "fr" ? "Ajouter à une autre facture" : "اضافة قيمة فاتورة اخرى" },
          ]).map((opt) => (
            <button
              key={opt.v}
              onClick={() => setPayment(opt.v)}
              className={`min-h-[72px] rounded-xl border-2 px-3 py-5 text-center text-lg font-bold transition ${
                payment === opt.v
                  ? "border-primary bg-primary text-primary-foreground shadow-md"
                  : "border-border bg-background"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </section>



      <StickyActionBar
        saving={saving}
        submit={submit}
        totalAmount={totalAmount}
        lang={lang}
        t={t}
        disabled={hasPhone ? !phoneValid : !nameValid}
      />







      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <div className="mb-2 flex items-center justify-between">
          <div className="text-base font-semibold">
            {lang === "fr" ? "Frais de livraison" : "سعر التوصيل"} (د.ل)
          </div>
          <span className="text-xs text-muted-foreground">
            {lang === "fr" ? "optionnel" : "اختياري"}
          </span>
        </div>
        <input
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0"
          value={deliveryFee}
          onChange={(e) => setDeliveryFee(e.target.value)}
          placeholder="0.00"
          className="w-full rounded-md border-2 bg-background px-3 py-3 text-center text-2xl font-bold tabular-nums"
        />
        {deliveryVal > 0 && (
          <div className="mt-2 flex justify-between rounded-md bg-muted px-3 py-2 text-sm">
            <span>{lang === "fr" ? "Ajouté au total" : "يُضاف إلى الإجمالي"}</span>
            <span className="font-semibold tabular-nums">{fmtJOD(deliveryVal, lang)} د.ل</span>
          </div>
        )}
      </section>

      {payment === "deposit" && (
        <section className="rounded-xl border bg-card p-5 shadow-sm">
          <div className="mb-2 text-base font-semibold">{t("deposit_amount")} (د.ل)</div>
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            value={deposit}
            onChange={(e) => setDeposit(e.target.value)}
            placeholder="0.00"
            className="w-full rounded-md border-2 bg-background px-3 py-3 text-center text-2xl font-bold tabular-nums"
          />
          <div className="mt-2 flex justify-between rounded-md bg-muted px-3 py-2 text-sm">
            <span>{t("remaining")}</span>
            <span className="font-semibold tabular-nums">{fmtJOD(remaining, lang)} د.ل</span>
          </div>
        </section>
      )}
      {payment === "link_invoice" && (
        <section className="space-y-2 rounded-xl border bg-card p-5 shadow-sm">
          <label className="block text-sm font-medium">
            {lang === "fr" ? "Numéro de l'autre facture" : "رقم الفاتورة الأخرى"}
          </label>
          <input
            type="number"
            inputMode="numeric"
            value={linkInvoiceNumber}
            onChange={(e) => setLinkInvoiceNumber(e.target.value.replace(/[^0-9]/g, ""))}
            placeholder="123"
            className="w-full rounded-md border-2 bg-background px-3 py-2 text-center text-base font-semibold tabular-nums"
          />
          <label className="block pt-2 text-sm font-medium">
            {lang === "fr" ? "Montant à ajouter" : "المبلغ المراد إضافته"}
          </label>
          <input
            type="number"
            inputMode="decimal"
            step="0.01"
            value={linkManualAmount}
            onChange={(e) => setLinkManualAmount(e.target.value)}
            placeholder="0.00"
            className="w-full rounded-md border-2 bg-background px-3 py-2 text-center text-base font-semibold tabular-nums"
          />
        </section>
      )}

      <section className="grid gap-6">
        <div className="rounded-xl border bg-card p-5 shadow-sm">
          <h2 className="mb-3 text-lg font-semibold">{t("grand_total")}</h2>
          <div className="space-y-1 text-sm">
            {totalMeters > 0 && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">{t("total_meters")}</span>
                <span className="tabular-nums">{fmtNum(totalMeters, lang)} m²</span>
              </div>
            )}
            {totalLinearMeters > 0 && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">{lang === "fr" ? "Total mètres linéaires" : "إجمالي الأمتار الطولية"}</span>
                <span className="tabular-nums">{fmtNum(totalLinearMeters, lang)} {lang === "fr" ? "m" : "م"}</span>
              </div>
            )}
            {carryOver > 0 && (
              <>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    {lang === "fr" ? "Marchandise" : "قيمة البضاعة"}
                  </span>
                  <span className="tabular-nums">{fmtJOD(goodsTotal, lang)} د.ل</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    {lang === "fr"
                      ? `Dette facture #${linkInvoiceNumber.trim() || "—"}`
                      : `مديونية الفاتورة #${linkInvoiceNumber.trim() || "—"}`}
                  </span>
                  <span className="tabular-nums">{fmtJOD(carryOver, lang)} د.ل</span>
                </div>
              </>
            )}
            {deliveryVal > 0 && (
              <>
                {carryOver <= 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">
                      {lang === "fr" ? "Marchandise" : "قيمة البضاعة"}
                    </span>
                    <span className="tabular-nums">{fmtJOD(goodsTotal, lang)} د.ل</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-muted-foreground">
                    {lang === "fr" ? "Frais de livraison" : "سعر التوصيل"}
                  </span>
                  <span className="tabular-nums">{fmtJOD(deliveryVal, lang)} د.ل</span>
                </div>
              </>
            )}
            <div className="flex justify-between border-t pt-2 text-lg font-bold">
              <span>{t("total")}</span>
              <span className="tabular-nums">{fmtJOD(totalAmount, lang)} د.ل</span>
            </div>
          </div>
        </div>
      </section>

    </div>
  );
}

function StickyActionBar({
  saving,
  submit,
  totalAmount,
  lang,
  t,
  disabled,
}: any) {
  const isDisabled = saving || disabled;
  return (
    <div
      className="fixed inset-x-0 bottom-0 z-40 border-t-2 border-primary/30 bg-card/95 px-3 py-2 shadow-luxe backdrop-blur supports-[backdrop-filter]:bg-card/85 sm:px-6"
      style={{ paddingBottom: "calc(0.5rem + env(safe-area-inset-bottom))" }}
    >
      <div className="mx-auto max-w-6xl">
        <Button
          disabled={isDisabled}
          onClick={submit}
          title={disabled ? "أدخل رقم هاتف صحيح أولاً" : undefined}
          className="flex w-full items-center justify-between gap-2 rounded-xl bg-primary px-4 py-3 text-base font-extrabold text-primary-foreground shadow-luxe transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <span className="flex items-center gap-2">
            {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : <Receipt className="h-5 w-5" />}
            {saving ? "جارٍ الحفظ… في انتظار الاتصال" : t("save_invoice")}
          </span>
          <span className="tabular-nums">{fmtJOD(totalAmount, lang)} د.ل</span>
        </Button>
        {disabled && !saving && (
          <p className="mt-1 text-center text-xs font-semibold text-red-600">
            عذراً، يجب أن يبدأ الرقم بـ 091، 092، 093، أو 094 ويتكون من 10 أرقام
          </p>
        )}
      </div>
    </div>
  );
}



