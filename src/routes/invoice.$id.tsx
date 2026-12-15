import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import html2canvas from "html2canvas-pro";
import QRCode from "qrcode";
import { Printer, Tag, Loader2, CheckCircle, XCircle, PackageCheck, Trash2, Pencil, Plus, X, Download } from "lucide-react";
import { toast } from "sonner";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { resolveBrandLogo } from "@/lib/brand";
import { fmtJOD, fmtNum, fmtDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { mergeInvoiceDesign } from "@/lib/invoiceDesign";
import { useAuth } from "@/lib/auth";
import { logSmsSent } from "@/lib/sms.functions";
import { buildSmsHref } from "@/lib/messages";
import { ReasonDialog } from "@/components/ReasonDialog";
import type { CachedInvoice } from "@/lib/offline-core";
import { cacheBusinessSettings, cacheInvoice, getCachedBusinessSettings, getCachedInvoice } from "@/lib/offline-db";
import { subscribeSyncStatus } from "@/lib/offline-sync";
import { waitForInvoicePrint } from "@/lib/print-ready";

type Product = { id: string; name: string; pricing_mode: "per_sqm" | "per_unit" | "per_meter"; unit_price: number };
type EditRow = {
  id?: string; // existing carpet id
  product_id: string | null;
  carpet_type_name: string;
  pricing_mode: "per_sqm" | "per_unit" | "per_meter";
  length: string;
  width: string;
  quantity: string;
  price_per_meter: string;
};

export const Route = createFileRoute("/invoice/$id")({
  head: () => ({ meta: [{"title": "تفاصيل الفاتورة — المتألق الأولى لغسيل السجاد"}, {"name": "description", "content": "تفاصيل الفاتورة في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:title", "content": "تفاصيل الفاتورة — المتألق الأولى لغسيل السجاد"}, {"property": "og:description", "content": "تفاصيل الفاتورة في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),
  component: InvoicePage,
  validateSearch: (s: Record<string, unknown>): { partial?: number; print?: number } => ({
    ...(s.partial ? { partial: 1 } : {}),
    ...(s.print ? { print: 1 } : {}),
  }),
});

type Invoice = CachedInvoice;

type Settings = { business_name: string; logo_url: string | null; invoice_footer: string | null; phone: string | null; manager_phone?: string | null; address: string | null; support_phone: string | null; invoice_design?: unknown; invoice_note?: string | null; invoice_terms?: string | null; qr_caption?: string | null };

function formatPhoneList(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw.split(/[,\/+\n]+/).map((s) => s.trim()).filter(Boolean);
}

function InvoicePage() {
  const { id } = Route.useParams();
  const search = Route.useSearch();
  const navigate = useNavigate();
  const { t, lang } = useI18n();
  const { role } = useAuth();
  const logSms = useServerFn(logSmsSent);
  const invoiceRef = useRef<HTMLDivElement>(null);
  const printing = useRef(false);
  const autoPrintedId = useRef<string | null>(null);
  const [settingsReady, setSettingsReady] = useState(false);
  const [inv, setInv] = useState<Invoice | null>(null);
  const [qr, setQr] = useState("");
  const [settings, setSettings] = useState<Settings | null>({
    business_name: "المتألق الأولى لغسيل السجاد",
    logo_url: null,
    invoice_footer: null,
    phone: "091 584 91 48 ، 092 884 91 48",
    address: "طرابلس - ليبيا، جزيرة باب تاجوراء بجانب أوقاف طرابلس",
    support_phone: null,
  });
  const design = mergeInvoiceDesign((settings as any)?.invoice_design);
  const [smsOpen, setSmsOpen] = useState(false);
  const [smsText, setSmsText] = useState("يرجى استلام السجاد");
  const [smsSending, setSmsSending] = useState(false);
  const [partialOpen, setPartialOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [selectedCarpets, setSelectedCarpets] = useState<Record<string, boolean>>({});
  const [partialBusy, setPartialBusy] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [editBusy, setEditBusy] = useState(false);
  const [cancelReasonOpen, setCancelReasonOpen] = useState(false);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [undeliverOpen, setUndeliverOpen] = useState(false);
  const [undeliverPin, setUndeliverPin] = useState("");
  const [undeliverBusy, setUndeliverBusy] = useState(false);
  const [amountReasonOpen, setAmountReasonOpen] = useState(false);
  const [pendingEditPayload, setPendingEditPayload] = useState<{
    totalAmount: number;
    depositVal: number;
    totalMeters: number;
    paymentStatus: string;
  } | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [editName, setEditName] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editPaymentMethod, setEditPaymentMethod] = useState<"cash" | "on_delivery">("on_delivery");
  const [editPaymentStatus, setEditPaymentStatus] = useState<"paid" | "partial" | "unpaid">("unpaid");
  const [editDeposit, setEditDeposit] = useState("0");
  const [editRows, setEditRows] = useState<EditRow[]>([]);
  const [deletedIds, setDeletedIds] = useState<string[]>([]);
  const [editExtraAmount, setEditExtraAmount] = useState("");
  const [editExtraInvoiceNumber, setEditExtraInvoiceNumber] = useState("");

  const load = async () => {
    const local = await getCachedInvoice(id);
    if (local) setInv(local as Invoice);
    if (!navigator.onLine) return;
    const { data } = await supabase
      .from("invoices")
      .select("*, customers(name,phone), carpets(*)")
      .eq("id", id)
      .single();
    if (data) {
      const fresh = data as unknown as Invoice;
      setInv(fresh);
      await cacheInvoice(fresh, "synced");
    }
  };

  useEffect(() => {
    let active = true;
    void load();
    void getCachedBusinessSettings<Settings>().then((cached) => { if (active && cached) { setSettings(cached); setSettingsReady(true); } });
    void supabase.from("business_settings").select("*").maybeSingle().then(({ data }) => {
      if (data) {
        if (active) setSettings(data as any);
        void cacheBusinessSettings(data);
      }
      if (active) setSettingsReady(true);
    });
    const unsubscribe = subscribeSyncStatus(() => {
      void getCachedInvoice(id).then((local) => { if (active && local) setInv(local as Invoice); });
    });
    const url = `${window.location.origin}/t/${id}`;
    void QRCode.toDataURL(url, { width: 180, margin: 1 }).then((value) => { if (active) setQr(value); });
    return () => { active = false; unsubscribe(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (search?.partial && inv && inv.status !== "delivered" && inv.status !== "cancelled") {
      const init: Record<string, boolean> = {};
      inv.carpets.forEach((c) => { if (c.status !== "delivered") init[c.id] = false; });
      setSelectedCarpets(init);
      setPartialOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inv, search?.partial]);

  useEffect(() => {
    const root = invoiceRef.current;
    if (search?.print && inv && settingsReady && qr && root && autoPrintedId.current !== id) {
      let cancelled = false;
      void waitForInvoicePrint(root).then(() => {
        if (cancelled || autoPrintedId.current === id) return;
        autoPrintedId.current = id;
        window.print();
        void navigate({ to: "/invoice/$id", params: { id }, search: {}, replace: true });
      });
      return () => { cancelled = true; };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, inv, settingsReady, qr, search?.print]);

  const payAndDeliver = async (movedToNew = false) => {
    if (!inv) return;
    // When movedToNew: keep deposit_amount unchanged so the cash trigger
    // records no new payment (the money is collected on the new invoice).
    const payload: any = {
      payment_status: "paid",
      delivered_at: new Date().toISOString(),
      status: "delivered",
      deposit_amount: movedToNew ? (inv.deposit_amount || 0) : inv.total_amount,
    };
    if (movedToNew) {
      payload.notes = ((inv as any).notes ? (inv as any).notes + " | " : "") + "تمت إضافة القيمة إلى فاتورة جديدة";
    }
    const { error } = await supabase.from("invoices").update(payload).eq("id", inv.id);
    if (error) return toast.error(error.message);
    await supabase.from("carpets").update({ status: "delivered" }).eq("invoice_id", inv.id);
    toast.success(t("status_delivered"));
    setPayOpen(false);
    load();
  };

  const openPartial = () => {
    if (!inv) return;
    const init: Record<string, boolean> = {};
    inv.carpets.forEach((c) => { if (c.status !== "delivered") init[c.id] = false; });
    setSelectedCarpets(init);
    setPartialOpen(true);
  };

  const selectedIds = Object.keys(selectedCarpets).filter((k) => selectedCarpets[k]);
  const selectedSum = inv ? inv.carpets.filter((c) => selectedCarpets[c.id]).reduce((s, c) => s + Number(c.total_price || 0), 0) : 0;
  const remainingMoney = inv ? Math.max(0, Number(inv.total_amount) - Number(inv.deposit_amount || 0)) : 0;
  const undeliveredCount = inv ? inv.carpets.filter((c) => c.status !== "delivered" && !selectedCarpets[c.id]).length : 0;

  const doPartial = async (mode: "selected_only" | "full_invoice") => {
    if (!inv || selectedIds.length === 0) {
      toast.error("اختر قطعة واحدة على الأقل");
      return;
    }
    setPartialBusy(true);
    try {
      // 1) Mark selected carpets as delivered
      const { error: cErr } = await supabase.from("carpets").update({ status: "delivered" } as any).in("id", selectedIds);
      if (cErr) throw cErr;

      // 2) Compute new financials
      const currentDeposit = Number(inv.deposit_amount || 0);
      const total = Number(inv.total_amount);
      let newDeposit = currentDeposit;
      let newPaymentStatus: "paid" | "partial" | "unpaid" = inv.payment_status;

      if (mode === "selected_only") {
        newDeposit = Math.min(total, currentDeposit + selectedSum);
        newPaymentStatus = newDeposit >= total ? "paid" : (newDeposit > 0 ? "partial" : "unpaid");
      } else {
        newDeposit = total;
        newPaymentStatus = "paid";
      }

      // 3) Determine invoice status: only fully delivered if no undelivered carpets remain AND fully paid
      const { data: remainingCarpets } = await supabase
        .from("carpets").select("id,status").eq("invoice_id", inv.id);
      const allDelivered = (remainingCarpets ?? []).every((c: any) => c.status === "delivered");
      const fullyPaid = newPaymentStatus === "paid";
      const newStatus = allDelivered && fullyPaid ? "delivered" : "processing";
      const deliveredAt = allDelivered && fullyPaid ? new Date().toISOString() : inv.delivered_at;

      const { error: iErr } = await supabase.from("invoices").update({
        deposit_amount: newDeposit,
        payment_status: newPaymentStatus,
        status: newStatus,
        delivered_at: deliveredAt,
      } as any).eq("id", inv.id);
      if (iErr) throw iErr;

      toast.success(mode === "full_invoice" ? "تم سداد كامل الفاتورة وتسليم القطع المحددة" : "تم تسليم القطع المحددة وتحصيل قيمتها");
      setPartialOpen(false);
      load();
    } catch (e: any) {
      toast.error(e.message || "فشلت العملية");
    } finally {
      setPartialBusy(false);
    }
  };

  const cancelInvoice = () => {
    if (!inv) return;
    setCancelReasonOpen(true);
  };

  const confirmCancelInvoice = async (reason: string) => {
    if (!inv) return;
    setCancelBusy(true);
    const { error } = await (supabase as any).rpc("cancel_invoice_with_reason", {
      p_invoice_id: inv.id,
      p_reason: reason,
    });
    setCancelBusy(false);
    if (error) return toast.error(error.message);
    setCancelReasonOpen(false);
    toast.success(t("cancelled"));
    load();
  };

  const confirmUndeliver = async () => {
    if (!inv) return;
    const expected = ((settings as any)?.undeliver_pin ?? "").toString().trim();
    if (!expected) {
      toast.error("لم يتم ضبط رمز إلغاء التسليم. اضبطه من الإعدادات أولاً.");
      return;
    }
    if (undeliverPin.trim() !== expected) {
      toast.error("الرمز غير صحيح");
      return;
    }
    setUndeliverBusy(true);
    try {
      const { error: cErr } = await supabase
        .from("carpets")
        .update({ status: "ready_for_delivery" } as any)
        .eq("invoice_id", inv.id)
        .eq("status", "delivered");
      if (cErr) throw cErr;
      const { error: iErr } = await supabase
        .from("invoices")
        .update({ status: "ready", delivered_at: null } as any)
        .eq("id", inv.id);
      if (iErr) throw iErr;
      toast.success("تم إلغاء تسليم الفاتورة");
      setUndeliverOpen(false);
      setUndeliverPin("");
      load();
    } catch (e: any) {
      toast.error(e.message || "فشلت العملية");
    } finally {
      setUndeliverBusy(false);
    }
  };

  const deleteInvoice = async () => {
    if (!inv) return;
    if (!confirm("هل أنت متأكد من الحذف النهائي للفاتورة؟ لا يمكن التراجع عن هذا الإجراء.")) return;
    if (!confirm("تأكيد أخير: سيتم حذف الفاتورة وكل بياناتها نهائياً.")) return;
    try {
      await supabase.from("carpets").delete().eq("invoice_id", inv.id);
      await supabase.from("cash_transactions").delete().eq("invoice_id", inv.id);
      const { error } = await supabase.from("invoices").delete().eq("id", inv.id);
      if (error) return toast.error(error.message);
      toast.success("تم حذف الفاتورة نهائياً");
      window.location.href = "/orders";
    } catch (e: any) {
      toast.error(e.message || "فشل الحذف");
    }
  };

  const sendSms = async () => {
    if (!inv || !smsText.trim()) return;
    setSmsSending(true);
    try {
      const phone = inv.customers?.phone || "";
      if (!phone) { toast.error("لا يوجد رقم هاتف"); return; }
      const body = smsText.trim();
      window.location.href = buildSmsHref(phone, body);
      await logSms({ data: { invoiceId: inv.id, phone, body, kind: "manual" } });
      setSmsOpen(false);
    } catch (e: any) {
      toast.error(e.message || "فشل الإرسال");
    } finally {
      setSmsSending(false);
    }
  };

  const printA5Invoice = async () => {
    const root = invoiceRef.current;
    if (!root || printing.current) return;
    printing.current = true;
    try { await waitForInvoicePrint(root); window.print(); }
    finally { printing.current = false; }
  };

  const downloadInvoiceImage = async () => {
    if (!invoiceRef.current || !inv) return;
    const canvas = await html2canvas(invoiceRef.current, {
      scale: 2,
      backgroundColor: "#ffffff",
      useCORS: true,
    });
    const dataUrl = canvas.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `invoice-${inv.invoice_number}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };




  const openEdit = async () => {
    if (!inv) return;
    if (role !== "admin") { toast.error("تعديل الفاتورة بعد حفظها متاح للمدير فقط"); return; }
    setEditName(inv.customers.name || "");
    setEditPhone(inv.customers.phone || "");
    setEditPaymentMethod(inv.payment_method);
    setEditPaymentStatus(inv.payment_status);
    setEditDeposit(String(inv.deposit_amount || 0));
    setEditRows(
      inv.carpets.map((c) => ({
        id: c.id,
        product_id: null,
        carpet_type_name: c.carpet_type_name,
        pricing_mode: c.pricing_mode,
        length: String(c.length || 0),
        width: String(c.width || 0),
        quantity: String(c.quantity || 1),
        price_per_meter: String(c.price_per_meter || 0),
      })),
    );
    setDeletedIds([]);
    setEditExtraAmount("");
    setEditExtraInvoiceNumber("");
    if (products.length === 0) {
      const { data } = await supabase
        .from("products")
        .select("id,name,pricing_mode,unit_price")
        .eq("active", true)
        .order("sort_order", { ascending: true });
      if (data) setProducts(data as Product[]);
    }
    setEditOpen(true);
  };

  const computeRowTotal = (r: EditRow) => {
    const price = parseFloat(r.price_per_meter) || 0;
    if (r.pricing_mode === "per_sqm") {
      const meters = (parseFloat(r.length) || 0) * (parseFloat(r.width) || 0) * (parseFloat(r.quantity) || 1);
      return { meters, total: meters * price };
    }
    if (r.pricing_mode === "per_meter") {
      const qty = parseFloat(r.quantity) || 0;
      return { meters: qty, total: qty * price };
    }
    const qty = parseFloat(r.quantity) || 1;
    return { meters: 0, total: qty * price };
  };

  const addEditRow = (p: Product) => {
    setEditRows((rs) => [
      ...rs,
      {
        product_id: p.id,
        carpet_type_name: p.name,
        pricing_mode: p.pricing_mode,
        length: p.pricing_mode === "per_sqm" ? "1" : "0",
        width: p.pricing_mode === "per_sqm" ? "1" : "0",
        quantity: "1",
        price_per_meter: String(p.unit_price || 0),
      },
    ]);
  };

  const removeEditRow = (idx: number) => {
    setEditRows((rs) => {
      const row = rs[idx];
      if (row?.id) setDeletedIds((d) => [...d, row.id!]);
      return rs.filter((_, i) => i !== idx);
    });
  };

  const saveEdit = async () => {
    if (!inv) return;
    if (role !== "admin") return toast.error("تعديل الفاتورة بعد حفظها متاح للمدير فقط");
    if (!editName.trim()) return toast.error("الاسم مطلوب");
    if (!editPhone.trim()) return toast.error("الهاتف مطلوب");
    if (editRows.length === 0) return toast.error("أضف قطعة واحدة على الأقل");

    setEditBusy(true);
    try {
      let totalAmount = 0;
      let totalMeters = 0;
      for (const r of editRows) {
        const { meters, total } = computeRowTotal(r);
        totalAmount += total;
        totalMeters += meters;
      }
      const extraVal = Math.max(0, parseFloat(editExtraAmount) || 0);
      const extraInvNum = editExtraInvoiceNumber.trim();
      if (extraVal > 0 && !extraInvNum) {
        setEditBusy(false);
        return toast.error("أدخل رقم الفاتورة الأخرى");
      }
      totalAmount += extraVal;
      let depositVal = Math.max(0, parseFloat(editDeposit) || 0);
      let paymentStatus = editPaymentStatus;
      if (paymentStatus === "paid") {
        depositVal = totalAmount;
      } else if (paymentStatus === "unpaid") {
        depositVal = 0;
      } else {
        // partial: clamp deposit between 0 and total; auto-flip if out of range
        if (depositVal >= totalAmount && totalAmount > 0) {
          paymentStatus = "paid";
          depositVal = totalAmount;
        } else if (depositVal <= 0) {
          paymentStatus = "unpaid";
          depositVal = 0;
        }
      }

      // 1) Customer — handle phone change with possible collision
      const newPhone = editPhone.trim();
      const newName = editName.trim();
      const currentCustomerId = (inv as any).customer_id as string;
      const phoneChanged = newPhone !== (inv.customers.phone || "");
      if (phoneChanged) {
        const { data: existing, error: lookupErr } = await supabase
          .from("customers")
          .select("id")
          .eq("phone", newPhone)
          .maybeSingle();
        if (lookupErr) throw lookupErr;
        if (existing && (existing as any).id !== currentCustomerId) {
          // Reassign invoice to existing customer with that phone
          const { error: invErr } = await supabase
            .from("invoices")
            .update({ customer_id: (existing as any).id } as any)
            .eq("id", inv.id);
          if (invErr) throw invErr;
          const { error: nmErr } = await supabase
            .from("customers")
            .update({ name: newName } as any)
            .eq("id", (existing as any).id);
          if (nmErr) throw nmErr;
        } else {
          const { error: cuErr } = await supabase
            .from("customers")
            .update({ name: newName, phone: newPhone } as any)
            .eq("id", currentCustomerId);
          if (cuErr) throw cuErr;
        }
      } else {
        const { error: cuErr } = await supabase
          .from("customers")
          .update({ name: newName } as any)
          .eq("id", currentCustomerId);
        if (cuErr) throw cuErr;
      }

      // 2) Delete removed carpets
      if (deletedIds.length > 0) {
        const { error } = await supabase.from("carpets").delete().in("id", deletedIds);
        if (error) throw error;
      }

      // 3) Update existing + insert new
      for (const r of editRows) {
        const { meters, total } = computeRowTotal(r);
        const payload: any = {
          carpet_type_name: r.carpet_type_name,
          pricing_mode: r.pricing_mode,
          length: r.pricing_mode === "per_sqm" ? parseFloat(r.length) || 0 : 0,
          width: r.pricing_mode === "per_sqm" ? parseFloat(r.width) || 0 : 0,
          quantity: parseFloat(r.quantity) || 1,
          price_per_meter: parseFloat(r.price_per_meter) || 0,
          total_meters: meters,
          total_price: total,
        };
        if (r.id) {
          const { error } = await supabase.from("carpets").update(payload).eq("id", r.id);
          if (error) throw error;
        } else {
          const { error } = await supabase.from("carpets").insert({
            ...payload,
            invoice_id: inv.id,
            product_id: r.product_id,
            carpet_type_id: null,
          });
          if (error) throw error;
        }
      }

      // Append linked-invoice note
      if (extraVal > 0 && extraInvNum) {
        const linkNote = `يشمل مديونية الفاتورة رقم #${extraInvNum} (${extraVal.toFixed(2)} د.ل)`;
        const existingNotes = ((inv as any).notes as string | null) || "";
        const newNotes = existingNotes && existingNotes.includes(linkNote)
          ? existingNotes
          : (existingNotes ? `${existingNotes} — ${linkNote}` : linkNote);
        await supabase.from("invoices").update({ notes: newNotes } as any).eq("id", inv.id);
      }

      // 4) Update invoice — require reason if total amount changes
      const totalChanged = Number(inv.total_amount) !== Number(totalAmount);
      if (totalChanged) {
        // stash payload + open reason dialog; rest happens in confirmAmountChange
        setPendingEditPayload({ totalAmount, depositVal, totalMeters, paymentStatus });
        setEditBusy(false);
        setAmountReasonOpen(true);
        return;
      }

      const { error: invErr } = await (supabase as any).rpc("update_invoice_total_with_reason", {
        p_invoice_id: inv.id,
        p_new_total: totalAmount,
        p_new_deposit: depositVal,
        p_new_meters: totalMeters,
        p_payment_method: editPaymentMethod,
        p_payment_status: paymentStatus,
        p_reason: "",
      });
      if (invErr) throw invErr;

      toast.success("تم حفظ التعديلات");
      setEditOpen(false);
      load();
    } catch (e: any) {
      toast.error(e.message || "فشل الحفظ");
    } finally {
      setEditBusy(false);
    }
  };

  const confirmAmountChange = async (reason: string) => {
    if (!inv || !pendingEditPayload) return;
    setEditBusy(true);
    const { totalAmount, depositVal, totalMeters, paymentStatus } = pendingEditPayload;
    const { error } = await (supabase as any).rpc("update_invoice_total_with_reason", {
      p_invoice_id: inv.id,
      p_new_total: totalAmount,
      p_new_deposit: depositVal,
      p_new_meters: totalMeters,
      p_payment_method: editPaymentMethod,
      p_payment_status: paymentStatus,
      p_reason: reason,
    });
    setEditBusy(false);
    if (error) return toast.error(error.message);
    setAmountReasonOpen(false);
    setPendingEditPayload(null);
    setEditOpen(false);
    toast.success("تم حفظ التعديلات");
    load();
  };

  if (!inv) {
    return <div className="flex items-center justify-center py-20 text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  }

  // If payment_status is "paid", treat invoice as fully paid even when deposit_amount
  // wasn't synced (e.g. legacy/imported invoices marked paid with deposit=0).
  const displayPaid = inv.payment_status === "paid" ? Number(inv.total_amount) : Number(inv.deposit_amount || 0);
  const remaining = Math.max(0, Number(inv.total_amount) - displayPaid);
  const isDelivered = inv.status === "delivered";
  const isCancelled = inv.status === "cancelled";
  const isLocalPending = inv.syncStatus === "pending" || inv.syncStatus === "syncing" || inv.syncStatus === "error";

  // Stamp
  let stampLabel = "", stampColor = "";
  if (isCancelled) { stampLabel = t("stamp_cancelled"); stampColor = "border-red-700 text-red-700"; }
  else if (inv.payment_status === "paid") { stampLabel = t("stamp_paid"); stampColor = "border-green-600 text-green-600"; }
  else if (inv.payment_status === "partial") { stampLabel = t("stamp_partial"); stampColor = "border-blue-600 text-blue-600"; }
  else { stampLabel = t("stamp_unpaid"); stampColor = "border-gray-500 text-gray-500"; }

  return (
    <div className="mx-auto" style={{ maxWidth: "148mm" }}>

      {isLocalPending && (
        <div className="no-print mb-4 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm">
          <div className="font-bold text-primary">
            {inv.syncStatus === "error" ? "الفاتورة محفوظة على الجهاز وتحتاج مراجعة" : "الفاتورة محفوظة على الجهاز وجارٍ رفعها"}
          </div>
          <p className="mt-1 text-muted-foreground">
            تقدر تطبعها برقمها الحالي. التعديل والتسليم والإلغاء يتاحوا بعد اكتمال المزامنة.
            {inv.syncError ? ` السبب: ${inv.syncError}` : ""}
          </p>
        </div>
      )}

      <div className="no-print mb-4 flex flex-wrap gap-2">
        <button onClick={printA5Invoice} className="flex items-center gap-1.5 rounded-md bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground hover:opacity-90">
          <Printer className="h-4 w-4" /> {t("print_invoice")}
        </button>
        <button onClick={downloadInvoiceImage} className="flex items-center gap-1.5 rounded-md border bg-card px-4 py-2.5 text-sm font-bold hover:bg-accent">
          <Download className="h-4 w-4" /> تحميل صورة الفاتورة
        </button>
        {!isLocalPending && (
          <Link to="/labels/$id" params={{ id }} className="flex items-center gap-1.5 rounded-md border bg-card px-4 py-2.5 text-sm font-bold hover:bg-accent">
            <Tag className="h-4 w-4" /> {t("print_labels")}
          </Link>
        )}
        {!isLocalPending && !isDelivered && !isCancelled && (
          <>
            <button onClick={() => setPayOpen(true)} className="flex items-center gap-1.5 rounded-md bg-success px-4 py-2.5 text-sm font-bold text-success-foreground hover:opacity-90">
              <CheckCircle className="h-4 w-4" /> {t("pay_and_deliver")}
            </button>
            <button onClick={openPartial} className="flex items-center gap-1.5 rounded-md border-2 border-amber-500 bg-amber-100 px-4 py-2.5 text-sm font-bold text-amber-900 hover:bg-amber-200 dark:bg-amber-500/20 dark:text-amber-100">
              <PackageCheck className="h-4 w-4" /> تسليم جزئي
            </button>
          </>
        )}
        {!isLocalPending && isDelivered && !isCancelled && (
          <button onClick={() => { setUndeliverPin(""); setUndeliverOpen(true); }} className="flex items-center gap-1.5 rounded-md border-2 border-amber-600 px-4 py-2.5 text-sm font-bold text-amber-700 hover:bg-amber-50 dark:text-amber-300 dark:hover:bg-amber-500/10">
            <XCircle className="h-4 w-4" /> إلغاء تسليم الفاتورة
          </button>
        )}
        {!isLocalPending && !isCancelled && (
          <button onClick={cancelInvoice} className="flex items-center gap-1.5 rounded-md border-2 border-destructive px-4 py-2.5 text-sm font-bold text-destructive hover:bg-destructive/10">
            <XCircle className="h-4 w-4" /> {t("cancel_invoice")}
          </button>
        )}
        {!isLocalPending && !isCancelled && role === "admin" && (
          <button onClick={openEdit} className="flex items-center gap-1.5 rounded-md border-2 border-primary bg-primary/10 px-4 py-2.5 text-sm font-bold text-primary hover:bg-primary/20">
            <Pencil className="h-4 w-4" /> تعديل الفاتورة
          </button>
        )}
        {!isLocalPending && role === "admin" && (
          <button onClick={deleteInvoice} className="flex items-center gap-1.5 rounded-md bg-destructive px-4 py-2.5 text-sm font-bold text-destructive-foreground hover:opacity-90">
            <Trash2 className="h-4 w-4" /> حذف نهائي
          </button>
        )}
        <Link to="/" className="rounded-md px-4 py-2.5 text-sm hover:bg-accent">{t("new_invoice")}</Link>
      </div>

      {(() => {
        const CHUNK_SIZE = 20;
        const MIN_ROW_COUNT = 20;
        const allRows = inv.carpets;
        const chunks: (typeof allRows)[] = [];
        for (let i = 0; i < allRows.length; i += CHUNK_SIZE) {
          chunks.push(allRows.slice(i, i + CHUNK_SIZE));
        }
        if (chunks.length === 0) chunks.push([]);
        const totalChunks = chunks.length;
        const totalPieces = inv.carpets.reduce(
          (s, c) => s + Number(c.quantity || 1),
          0,
        );
        const d = inv.created_at ? new Date(inv.created_at) : new Date();
        const dd = String(d.getDate()).padStart(2, "0");
        const mm = String(d.getMonth() + 1).padStart(2, "0");
        const yy = String(d.getFullYear());
        const hh = String(d.getHours()).padStart(2, "0");
        const mi = String(d.getMinutes()).padStart(2, "0");
        const readyDays = Math.max(1, Number((settings as any)?.ready_after_days) || 10);
        const rd = new Date(d.getTime());
        rd.setDate(rd.getDate() + readyDays);
        const rdd = String(rd.getDate()).padStart(2, "0");
        const rmm = String(rd.getMonth() + 1).padStart(2, "0");
        const ryy = String(rd.getFullYear());
        const rawNote = inv.notes || "";
        const cleanedNote = rawNote
          .replace(/يشمل مديونية الفاتورة رقم #\d+\s*\([^)]*\)/g, "")
          .replace(/Inclut la dette de la facture #\d+\s*\([^)]*\)/g, "")
          .replace(/\s*—\s*/g, " ")
          .trim();
        const globalFirstMeterIdx = allRows.findIndex((r) => r.pricing_mode === "per_meter");

        return (
          <div ref={invoiceRef}>
            {chunks.map((rows, chunkIdx) => {
              const isFirst = chunkIdx === 0;
              const padCount = Math.max(0, MIN_ROW_COUNT - rows.length);
              const startIdx = chunkIdx * CHUNK_SIZE;
              const suffix = totalChunks > 1 ? `/${chunkIdx + 1}` : "";
              return (
          <div
            key={chunkIdx}
            className="print-a5 invoice-card relative mx-auto rounded-lg border bg-white text-[#1e3a8a] shadow-sm"
            style={{
              fontFamily: '"Cairo","Tajawal",Arial,sans-serif',
              pageBreakAfter: chunkIdx < totalChunks - 1 ? "always" : "auto",
              marginTop: chunkIdx > 0 ? "16px" : undefined,
            }}
            dir="rtl"
          >

            {/* Header */}
            <div className="flex items-center justify-between gap-3 border-b-2 border-[#1e3a8a] pb-1">
              {/* Right: brand + logo */}
              <div className="flex items-center gap-3 text-right">
                {design.show_logo && <img src={resolveBrandLogo(settings?.logo_url)} alt="شعار" width={64} height={64} className="h-16 w-16 shrink-0 object-contain" />}
                <div>
                  <div className="font-extrabold text-[#1e3a8a]" style={{ fontSize: `${design.size_brand}px` }}>
                    {settings?.business_name ?? "المتألق الأولى"}
                  </div>
                  {design.tagline1 && (
                    <div className="font-semibold text-[#1e3a8a]" style={{ fontSize: `${design.size_tagline}px` }}>
                      {design.tagline1}
                    </div>
                  )}
                  {design.tagline2 && (
                    <div className="font-semibold text-[#1e3a8a]" style={{ fontSize: `${design.size_tagline}px` }}>
                      {design.tagline2}
                    </div>
                  )}
                </div>
              </div>
              {/* Left: contact */}
              {design.show_contact && (
                <div className="text-left font-semibold leading-relaxed text-[#1e3a8a]">
                  {settings?.address && (
                    <div className="whitespace-nowrap" style={{ fontSize: `${design.size_contact}px` }}>{settings.address}</div>
                  )}
                  {settings?.phone && (
                    <div dir="rtl" className="whitespace-nowrap" style={{ fontSize: `${design.size_phones}px` }}>
                      <span>المكتب / </span>
                      <span dir="ltr">{[...formatPhoneList(settings.phone), ...formatPhoneList(settings.manager_phone)].join(" / ")}</span>
                    </div>
                  )}
                  {settings?.support_phone && (
                    <div dir="rtl" className="whitespace-nowrap" style={{ fontSize: `${design.size_phones}px` }}>
                      <span>التوصيل / </span>
                      <span dir="ltr">{formatPhoneList(settings.support_phone).join(" / ")}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Invoice number + date */}
            <div className="mt-1 flex items-center justify-between">
              <div className="flex items-baseline gap-2">
                <span className="font-extrabold text-[#1e3a8a]" style={{ fontSize: `${design.size_invoice_number}px` }}>{design.invoice_word}</span>
                <span className="text-sm font-bold text-[#1e3a8a]">Nº</span>
                <span className="rounded border-2 border-[#1e3a8a] px-2 py-0.5 font-black tabular-nums text-[#1e3a8a]" style={{ fontSize: `${design.size_invoice_number}px` }}>
                  {String(inv.invoice_number).padStart(7, "0")}{suffix}
                </span>
                {totalChunks > 1 && (
                  <span className="text-xs font-bold text-[#1e3a8a]">
                    (صفحة {chunkIdx + 1} من {totalChunks})
                  </span>
                )}
              </div>
              <div className="font-semibold" style={{ fontSize: `${design.size_meta}px` }}>
                التاريخ: <span className="tabular-nums">{dd}</span> / <span className="tabular-nums">{mm}</span> / <span className="tabular-nums">{yy}</span>
                <span className="ms-2 inline-block rounded border-2 border-[#1e3a8a] px-2 py-0.5 text-lg font-extrabold text-[#1e3a8a]">
                  🕐 <span className="tabular-nums">{hh}</span>:<span className="tabular-nums">{mi}</span>
                </span>
              </div>
            </div>

            {/* Stamp banner */}
            {design.show_stamp && (
              <div className={`mt-1 select-none rounded-md border-2 py-0.5 text-center font-black tracking-wide ${stampColor}`} style={{ fontSize: `${design.size_meta}px` }}>
                {stampLabel}
              </div>
            )}

            {/* Ready date banner */}
            {design.show_ready_banner && (
              <div className="mt-1 flex items-center justify-between rounded-md border-2 border-[#1e3a8a] px-3 py-0.5 font-bold text-[#1e3a8a]" style={{ fontSize: `${design.size_meta}px` }}>
                <span>{design.ready_label}</span>
                <span className="text-lg font-black tabular-nums">
                  {rdd}/{rmm}/{ryy}
                </span>
                <span className="text-xs">({readyDays} يوم)</span>
              </div>
            )}


            {/* Customer line */}
            {design.show_customer && (
              <div className="mt-1 grid grid-cols-2 gap-3" style={{ fontSize: `${design.size_meta}px` }}>
                <div className="border-b border-dotted border-[#1e3a8a]/60 pb-0">
                  <span className="font-bold">{design.customer_label}: </span>
                  <span>{inv.customers.name}</span>
                </div>
                <div className="border-b border-dotted border-[#1e3a8a]/60 pb-0" dir="rtl">
                  <span className="font-bold">{design.phone_label}: </span>
                  <span dir="ltr">{inv.customers.phone}</span>
                </div>
              </div>
            )}

            {design.show_shelf && inv.shelf_location && (
              <div className="mt-1 rounded-md border-2 border-[#1e3a8a] bg-[#eff3fb] px-2 py-0.5 text-center text-[13px] font-black text-[#1e3a8a]">
                📍 {design.shelf_label}: {inv.shelf_location}
              </div>
            )}


            {/* Items table */}
            <table className="mt-1 w-full border-collapse" style={{ border: "1.5px solid #1e3a8a", fontSize: `${design.size_table}px` }}>
              <colgroup>
                <col style={{ width: "6%" }} />
                <col style={{ width: "20%" }} />
                <col style={{ width: "18%" }} />
                <col style={{ width: "12%" }} />
                <col style={{ width: "13%" }} />
                <col style={{ width: "16%" }} />
                <col style={{ width: "15%" }} />
              </colgroup>
              <thead>
                <tr className="bg-[#eff3fb] text-[#1e3a8a]">
                  <th className="border border-[#1e3a8a] px-1 py-1 w-8">{design.th_index}</th>
                  <th className="border border-[#1e3a8a] px-1 py-1">{design.th_type}</th>
                  <th className="border border-[#1e3a8a] px-1 py-1">{design.th_statement}</th>
                  <th className="border border-[#1e3a8a] px-1 py-1 w-14">{design.th_price}</th>
                  <th className="border border-[#1e3a8a] px-1 py-1 w-16">{design.th_meters}</th>
                  <th className="border border-[#1e3a8a] px-1 py-1 w-16">{design.th_total}</th>
                  <th className="border border-[#1e3a8a] px-1 py-1 w-20">{design.th_notes}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c, idx) => {
                  const globalIdx = startIdx + idx;
                  const delivered = c.status === "delivered";
                  const showNoteHere = cleanedNote && globalIdx === globalFirstMeterIdx;
                  return (
                    <tr key={c.id} className={delivered ? "line-through text-[#1e3a8a]/60" : ""}>
                      <td className="border border-[#1e3a8a] px-1 py-1 text-center font-bold tabular-nums">{globalIdx + 1}</td>
                      <td className="border border-[#1e3a8a] px-1 py-1 text-center">{c.carpet_type_name}</td>
                      <td className="invoice-statement border border-[#1e3a8a] px-1 py-1 text-center tabular-nums">
                        {c.pricing_mode === "per_sqm"
                          ? `${fmtNum(c.length, lang)}×${fmtNum(c.width, lang)}${Number(c.quantity || 1) > 1 ? ` ×${fmtNum(c.quantity, lang)}` : ""}`
                          : `${fmtNum(c.quantity || 1, lang)} قطعة`}
                        {showNoteHere && (
                          <div className="mt-1 whitespace-pre-line text-[10px] font-bold text-[#1e3a8a]">{cleanedNote}</div>
                        )}
                      </td>
                      <td className="border border-[#1e3a8a] px-1 py-1 text-center tabular-nums">{fmtNum(c.price_per_meter, lang)}</td>
                      <td className="border border-[#1e3a8a] px-1 py-1 text-center tabular-nums">
                        {c.pricing_mode === "per_sqm" ? fmtNum(c.total_meters, lang) : "—"}
                      </td>
                      <td className="border border-[#1e3a8a] px-1 py-1 text-center font-bold tabular-nums">{fmtNum(c.total_price, lang)}</td>
                      <td className="border border-[#1e3a8a] px-1 py-1 text-center align-top">
                        {(() => {
                          const sz = c.size_category === "large" ? "كبيرة" : c.size_category === "small" ? "صغيرة" : "";
                          const qty = Number(c.quantity || 1);
                          const rq = Number((c as any).ready_quantity || 0);
                          const fullyReady = c.status === "ready_for_delivery" || c.status === "delivered";
                          let badge = "";
                          if (fullyReady) badge = "جاهز ✓";
                          else if (rq > 0) badge = `جاهز ${rq}/${qty}`;
                          const itemNote = ((c as any).notes ?? "").toString().trim();
                          return (
                            <>
                              {itemNote && (
                                <div className="mb-0.5 whitespace-pre-line break-words text-[11px] font-extrabold text-[#2563eb] leading-tight">
                                  {itemNote}
                                </div>
                              )}
                              {sz}
                              {sz && badge ? " — " : ""}
                              {badge && (
                                <span className={fullyReady ? "font-bold text-emerald-700" : "font-bold text-amber-700"}>
                                  {badge}
                                </span>
                              )}
                            </>
                          );
                        })()}
                      </td>

                    </tr>
                  );
                })}

                {Array.from({ length: padCount }).map((_, i) => (
                  <tr key={`pad-${i}`} style={{ height: "18px" }}>
                    <td className="border border-[#1e3a8a] px-1 text-center font-bold tabular-nums text-[#1e3a8a]/40">{startIdx + rows.length + i + 1}</td>
                    <td className="border border-[#1e3a8a]"></td>
                    <td className="border border-[#1e3a8a]"></td>
                    <td className="border border-[#1e3a8a]"></td>
                    <td className="border border-[#1e3a8a]"></td>
                    <td className="border border-[#1e3a8a]"></td>
                    <td className="border border-[#1e3a8a]"></td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* Footer: note + totals + QR (totals only on first page) */}
            {isFirst ? (
              <div className="invoice-footer mt-1 grid grid-cols-[1fr_auto_auto] items-end gap-3">
                <div className="font-bold leading-relaxed text-[#1e3a8a]" style={{ fontSize: `${design.size_note}px` }}>
                  {inv.cashier_name && <div className="mb-1 text-xs text-primary">الكاشير: {inv.cashier_name}</div>}
                  {design.show_note && (settings?.invoice_note ?? "").trim() && (
                    <>
                      <div className="font-bold">{design.note_title}</div>
                      <div className="whitespace-pre-line">{settings?.invoice_note}</div>
                    </>
                  )}
                  {inv.deposit_amount > 0 && (
                    <div className="mt-2 space-y-0.5 text-[11px] text-[#1e3a8a]">
                      <div className="flex gap-2"><span className="font-bold">المدفوع:</span><span className="tabular-nums">{fmtNum(inv.deposit_amount, lang)} د.ل</span></div>
                      <div className="flex gap-2"><span className="font-bold">المتبقي:</span><span className="tabular-nums">{fmtNum(remaining, lang)} د.ل</span></div>
                    </div>
                  )}
                </div>
                <div className={`w-44 border-2 border-[#1e3a8a] ${design.show_totals ? "" : "hidden"}`} style={{ fontSize: `${design.size_totals}px` }}>
                  <div className="flex border-b-2 border-[#1e3a8a]">
                  <div className="flex-1 bg-[#eff3fb] px-2 py-1 text-[11px] font-bold text-[#1e3a8a] border-l-2 border-[#1e3a8a]">{design.total_meters_label}</div>
                  <div className="w-20 px-2 py-1 text-center text-[12px] font-black tabular-nums text-[#1e3a8a]">{fmtNum(inv.total_meters, lang)}</div>
                  </div>
                  {(() => {
                    const m = inv.notes?.match(/مديونية الفاتورة رقم #(\d+)\s*\(([\d.]+)/);
                    if (!m) return null;
                    const debtNum = m[1];
                    const debtAmt = parseFloat(m[2]) || 0;
                    const goods = Math.max(0, Number(inv.total_amount) - debtAmt);
                    return (
                      <>
                        <div className="flex border-b-2 border-[#1e3a8a]">
                          <div className="flex-1 bg-[#eff3fb] px-2 py-1 text-[10px] font-bold text-[#1e3a8a] border-l-2 border-[#1e3a8a]">قيمة السجاد</div>
                          <div className="w-20 px-2 py-1 text-center text-[11px] font-bold tabular-nums text-[#1e3a8a]">{fmtJOD(goods, lang)}</div>
                        </div>
                        <div className="flex border-b-2 border-[#1e3a8a]">
                          <div className="flex-1 bg-[#fef3c7] px-2 py-1 text-[10px] font-bold text-[#92400e] border-l-2 border-[#1e3a8a]">مديونية #{debtNum}</div>
                          <div className="w-20 px-2 py-1 text-center text-[11px] font-bold tabular-nums text-[#92400e]">{fmtJOD(debtAmt, lang)}</div>
                        </div>
                      </>
                    );
                  })()}
                  {Number(inv.delivery_fee || 0) > 0 && (
                    <div className="flex border-b-2 border-[#1e3a8a]">
                    <div className="flex-1 bg-[#eff3fb] px-2 py-1 text-[10px] font-bold text-[#1e3a8a] border-l-2 border-[#1e3a8a]">سعر التوصيل</div>
                    <div className="w-20 px-2 py-1 text-center text-[11px] font-bold tabular-nums text-[#1e3a8a]">{fmtJOD(Number(inv.delivery_fee || 0), lang)}</div>
                    </div>
                  )}
                  <div className="flex border-b-2 border-[#1e3a8a]">
                    <div className="flex-1 bg-[#eff3fb] px-2 py-1 text-[11px] font-bold text-[#1e3a8a] border-l-2 border-[#1e3a8a]">{design.total_amount_label}</div>
                    <div className="w-20 px-2 py-1 text-center text-[12px] font-black tabular-nums text-[#1e3a8a]">{fmtNum(Math.floor(Number(inv.total_amount) || 0), lang)} دينار</div>
                  </div>
                  <div className="flex border-b-2 border-[#1e3a8a]">
                    <div className="flex-1 bg-[#dbeafe] px-2 py-1 text-[10px] font-bold text-[#1e40af] border-l-2 border-[#1e3a8a]">{design.paid_label}</div>
                    <div className="w-20 px-2 py-1 text-center text-[11px] font-bold tabular-nums text-[#1e40af]">{fmtJOD(displayPaid, lang)}</div>
                  </div>
                  <div className="flex">
                    <div className="flex-1 bg-[#eff3fb] px-2 py-1 text-[10px] font-bold text-[#1e3a8a] border-l-2 border-[#1e3a8a]">{design.remaining_label}</div>
                    <div className="w-20 px-2 py-1 text-center text-[11px] font-bold tabular-nums text-[#1e3a8a]">{fmtNum(Math.floor(Number(remaining) || 0), lang)} دينار</div>
                  </div>
                </div>
                <div className="flex flex-col items-center gap-1 text-[12px] font-bold text-[#1e3a8a]">
                  {design.pieces_label}: <span className="tabular-nums">{fmtNum(totalPieces, lang)}</span> قطعة
                  {design.show_qr && qr && (
                    <>
                      <img src={qr} alt="QR" className="h-20 w-20" />
                    <div className="text-[9px] opacity-70">{settings?.qr_caption ?? "امسح لتتبع الفاتورة"}</div>
                    </>
                  )}
                </div>
              </div>
            ) : (
              <div className="mt-2 rounded-md border-2 border-dashed border-[#1e3a8a] px-3 py-2 text-center text-[12px] font-bold text-[#1e3a8a]">
                تابع لفاتورة رقم {String(inv.invoice_number).padStart(7, "0")} — الإجمالي والمدفوع موجودان على الصفحة الأولى
              </div>
            )}



            {design.show_terms && (settings?.invoice_terms ?? "").trim() && (
              <div className="invoice-terms mt-1 border-t border-gray-300 pt-1 text-center leading-tight text-gray-500" style={{ fontSize: `${design.size_terms}px` }}>
                <div className="font-semibold">{design.terms_title}</div>
                <div className="whitespace-pre-line">{settings?.invoice_terms}</div>
              </div>
            )}

            {design.show_footer && settings?.invoice_footer && (
              <div className="mt-1 whitespace-pre-line text-center opacity-80" style={{ fontSize: `${design.size_footer}px` }}>{settings.invoice_footer}</div>
            )}
          </div>
              );
            })}
          </div>
        );
      })()}


      {smsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-card p-5 shadow-2xl">
            <h3 className="mb-2 text-lg font-bold">{t("send_sms")} — #{inv.invoice_number}</h3>
            <p className="mb-3 text-xs text-muted-foreground">{t("sms_auto_append_hint")}</p>
            <textarea
              value={smsText}
              onChange={(e) => setSmsText(e.target.value)}
              rows={4}
              maxLength={300}
              className="mb-3 w-full rounded-md border bg-background px-3 py-2 text-sm"
            />
            <div className="flex gap-2">
              <button onClick={() => setSmsOpen(false)} className="flex-1 rounded-md border px-4 py-2 text-sm">
                {t("cancel")}
              </button>
              <button onClick={sendSms} disabled={smsSending || !smsText.trim()} className="flex-1 rounded-md bg-primary px-4 py-2 text-sm font-bold text-primary-foreground disabled:opacity-60">
                {smsSending ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : t("send_sms")}
              </button>
            </div>
          </div>
        </div>
      )}

      {payOpen && (() => {
        const paid = Number(inv.deposit_amount || 0);
        const rem = Math.max(0, Number(inv.total_amount) - paid);
        const statusLabel = inv.payment_status === "paid" ? "مدفوعة بالكامل"
          : inv.payment_status === "partial" ? "دفع جزئي"
          : "غير مدفوعة";
        const statusColor = inv.payment_status === "paid" ? "text-green-700"
          : inv.payment_status === "partial" ? "text-blue-700"
          : "text-gray-600";
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
            <div className="w-full max-w-md rounded-2xl bg-card p-5 shadow-2xl" dir="rtl">
              <h3 className="mb-1 text-lg font-bold">{t("pay_options_title")}</h3>
              <p className="mb-3 text-sm text-muted-foreground">#{inv.invoice_number} — {inv.customers.name}</p>

              <div className="mb-4 grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-md border p-2">
                  <div className="text-muted-foreground">الإجمالي</div>
                  <div className="text-sm font-bold tabular-nums">{fmtJOD(inv.total_amount, lang)} د.ل</div>
                </div>
                <div className="rounded-md border p-2">
                  <div className="text-muted-foreground">المدفوع</div>
                  <div className="text-sm font-bold tabular-nums">{fmtJOD(paid, lang)} د.ل</div>
                </div>
                <div className="rounded-md border p-2 border-amber-500/60 bg-amber-50/60 dark:bg-amber-500/10">
                  <div className="text-muted-foreground">المتبقي</div>
                  <div className="text-sm font-bold tabular-nums text-amber-900 dark:text-amber-100">{fmtJOD(rem, lang)} د.ل</div>
                </div>
                <div className={`col-span-3 rounded-md border p-2 text-center text-xs font-bold ${statusColor}`}>
                  حالة الدفع: {statusLabel}
                </div>
              </div>

              <div className="mb-3 grid grid-cols-1 gap-2">
                <button
                  onClick={() => payAndDeliver(false)}
                  className="rounded-xl bg-success px-4 py-4 text-base font-bold text-success-foreground hover:opacity-90"
                >
                  دفع المتبقي ({fmtJOD(rem, lang)} د.ل) وتسليم
                </button>
                <button
                  onClick={() => payAndDeliver(true)}
                  className="rounded-xl border-2 border-blue-500 bg-blue-50 px-4 py-4 text-base font-bold text-blue-900 hover:bg-blue-100 dark:bg-blue-500/20 dark:text-blue-100"
                >
                  تمت إضافة القيمة إلى فاتورة جديدة وتم التسليم
                </button>
                {role === "admin" && <button
                  onClick={() => { setPayOpen(false); openEdit(); }}
                  className="rounded-xl border-2 border-primary bg-primary/10 px-4 py-4 text-base font-bold text-primary hover:bg-primary/20"
                >
                  إضافة بند
                </button>}
              </div>

              <button onClick={() => setPayOpen(false)} className="w-full rounded-md py-2 text-sm text-muted-foreground hover:bg-accent">
                {t("cancel")}
              </button>
            </div>
          </div>
        );
      })()}

      {partialOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-card p-5 shadow-2xl max-h-[90vh] overflow-y-auto" dir="rtl">
            <h3 className="mb-1 text-lg font-bold">تسليم جزئي — فاتورة #{inv.invoice_number}</h3>
            <p className="mb-3 text-xs text-muted-foreground">حدد القطع التي سيستلمها الزبون الآن، ثم اختر طريقة الدفع.</p>

            <div className="mb-3 max-h-64 space-y-1.5 overflow-y-auto rounded-md border p-2">
              {inv.carpets.map((c) => {
                const already = c.status === "delivered";
                const ready = c.status === "ready_for_delivery";
                return (
                  <label key={c.id} className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-sm ${already ? "bg-muted opacity-60" : "hover:bg-accent cursor-pointer"}`}>
                    <input
                      type="checkbox"
                      disabled={already || partialBusy}
                      checked={!!selectedCarpets[c.id]}
                      onChange={(e) => setSelectedCarpets((s) => ({ ...s, [c.id]: e.target.checked }))}
                      className="h-4 w-4"
                    />
                    <span className="flex-1">
                      {c.carpet_type_name}
                      {c.pricing_mode === "per_sqm" ? ` (${fmtNum(c.total_meters, lang)} م²)` : ` (×${fmtNum(c.quantity || 1, lang)})`}
                    </span>
                    <span className="tabular-nums font-semibold">{fmtNum(c.total_price, lang)} د.ل</span>
                    {already ? (
                      <span className="text-[10px] text-success">تم التسليم</span>
                    ) : ready ? (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">جاهز ✓</span>
                    ) : Number((c as any).ready_quantity || 0) > 0 ? (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                        جاهز {Number((c as any).ready_quantity)}/{Number(c.quantity || 1)}
                      </span>
                    ) : null}
                  </label>
                );
              })}
            </div>

            <div className="mb-3 grid grid-cols-2 gap-2 text-xs">
              <div className="rounded-md border p-2">
                <div className="text-muted-foreground">قيمة المحدد</div>
                <div className="text-base font-bold tabular-nums">{fmtJOD(selectedSum, lang)} د.ل</div>
              </div>
              <div className="rounded-md border p-2">
                <div className="text-muted-foreground">إجمالي الفاتورة</div>
                <div className="text-base font-bold tabular-nums">{fmtJOD(Number(inv.total_amount), lang)} د.ل</div>
              </div>
              <div className="rounded-md border p-2">
                <div className="text-muted-foreground">العربون المدفوع</div>
                <div className="text-base font-bold tabular-nums">{fmtJOD(Number(inv.deposit_amount || 0), lang)} د.ل</div>
              </div>
              <div className="rounded-md border p-2">
                <div className="text-muted-foreground">المتبقي الفعلي</div>
                <div className="text-base font-bold tabular-nums">{fmtJOD(remainingMoney, lang)} د.ل</div>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <button
                onClick={() => doPartial("selected_only")}
                disabled={partialBusy || selectedIds.length === 0}
                className="rounded-md border-2 border-amber-500 bg-amber-100 px-4 py-3 text-sm font-bold text-amber-900 hover:bg-amber-200 disabled:opacity-60 dark:bg-amber-500/20 dark:text-amber-100"
              >
                دفع ثمن المستلم فقط ({fmtJOD(selectedSum, lang)} د.ل)
                <div className="mt-0.5 text-[10px] font-normal opacity-80">
                  يبقى متبقي مالي على الزبون لباقي القطع
                </div>
              </button>
              <button
                onClick={() => doPartial("full_invoice")}
                disabled={partialBusy || selectedIds.length === 0}
                className="rounded-md bg-success px-4 py-3 text-sm font-bold text-success-foreground hover:opacity-90 disabled:opacity-60"
              >
                دفع كامل المتبقي ({fmtJOD(remainingMoney, lang)} د.ل)
                <div className="mt-0.5 text-[10px] font-normal opacity-90">
                  تصفير حساب الفاتورة بالكامل (بخصم العربون تلقائياً) وتسليم كافة القطع المحددة للزبون
                </div>
              </button>

              <button onClick={() => setPartialOpen(false)} disabled={partialBusy} className="rounded-md border px-4 py-2 text-sm">
                {t("cancel")}
              </button>
            </div>
            {partialBusy && (
              <div className="mt-2 flex justify-center"><Loader2 className="h-4 w-4 animate-spin" /></div>
            )}
          </div>
        </div>
      )}

      {editOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-2xl rounded-2xl bg-card p-5 shadow-2xl max-h-[92vh] overflow-y-auto" dir="rtl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-lg font-bold">تعديل الفاتورة #{inv.invoice_number}</h3>
              <button onClick={() => setEditOpen(false)} className="rounded-md p-1 hover:bg-accent"><X className="h-5 w-5" /></button>
            </div>

            <div className="mb-4 grid grid-cols-2 gap-3">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-muted-foreground">اسم الزبون</span>
                <input value={editName} onChange={(e) => setEditName(e.target.value)} className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-muted-foreground">رقم الهاتف</span>
                <input value={editPhone} onChange={(e) => setEditPhone(e.target.value)} dir="ltr" className="w-full rounded-md border bg-background px-3 py-2 text-sm" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-muted-foreground">طريقة الدفع</span>
                <select value={editPaymentMethod} onChange={(e) => setEditPaymentMethod(e.target.value as any)} className="w-full rounded-md border bg-background px-3 py-2 text-sm">
                  <option value="cash">نقداً الآن</option>
                  <option value="on_delivery">عند التسليم</option>
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-muted-foreground">حالة الدفع</span>
                <select
                  value={editPaymentStatus}
                  onChange={(e) => setEditPaymentStatus(e.target.value as any)}
                  className="w-full rounded-md border bg-background px-3 py-2 text-sm font-bold"
                >
                  <option value="unpaid">غير مدفوعة</option>
                  <option value="partial">دفع جزئي (عربون)</option>
                  <option value="paid">مدفوعة بالكامل</option>
                </select>
              </label>
              <label className="block col-span-2">
                <span className="mb-1 block text-xs font-semibold text-muted-foreground">
                  العربون / المدفوع (د.ل){editPaymentStatus !== "partial" ? " — يُحسب تلقائياً حسب حالة الدفع" : ""}
                </span>
                <input
                  type="number"
                  inputMode="decimal"
                  value={editDeposit}
                  onChange={(e) => setEditDeposit(e.target.value)}
                  disabled={editPaymentStatus !== "partial"}
                  className="w-full rounded-md border bg-background px-3 py-2 text-sm tabular-nums disabled:opacity-60"
                />
              </label>
            </div>

            <div className="mb-4 rounded-md border border-dashed border-primary/40 bg-primary/5 p-3">
              <div className="mb-2 text-sm font-bold">اضافة قيمة فاتورة اخرى</div>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-muted-foreground">رقم الفاتورة الأخرى</span>
                  <input
                    value={editExtraInvoiceNumber}
                    onChange={(e) => setEditExtraInvoiceNumber(e.target.value)}
                    placeholder="123"
                    inputMode="numeric"
                    className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs font-semibold text-muted-foreground">المبلغ المضاف (د.ل)</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    value={editExtraAmount}
                    onChange={(e) => setEditExtraAmount(e.target.value)}
                    placeholder="0.00"
                    className="w-full rounded-md border bg-background px-3 py-2 text-sm tabular-nums"
                  />
                </label>
              </div>
              <p className="mt-1 text-[11px] text-muted-foreground">سيتم إضافة هذا المبلغ إلى إجمالي الفاتورة وتسجيل الملاحظة تلقائياً.</p>
            </div>


            <div className="mb-2 flex items-center justify-between">
              <h4 className="text-sm font-bold">القطع</h4>
              <span className="text-xs text-muted-foreground">{editRows.length} قطعة</span>
            </div>

            <div className="mb-3 space-y-2 rounded-md border p-2">
              {editRows.length === 0 && (
                <div className="py-4 text-center text-sm text-muted-foreground">لا توجد قطع — أضف من الأسفل</div>
              )}
              {editRows.map((r, idx) => {
                const { total, meters } = computeRowTotal(r);
                return (
                  <div key={idx} className="rounded-md border bg-background p-2">
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <input
                        value={r.carpet_type_name}
                        onChange={(e) => setEditRows((rs) => rs.map((x, i) => i === idx ? { ...x, carpet_type_name: e.target.value } : x))}
                        className="flex-1 rounded-md border bg-background px-2 py-1 text-sm font-semibold"
                      />
                      <button onClick={() => removeEditRow(idx)} className="rounded-md border border-destructive/40 p-1.5 text-destructive hover:bg-destructive/10">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5 text-xs">
                      {r.pricing_mode === "per_sqm" ? (
                        <>
                          <label className="block">
                            <span className="text-[10px] text-muted-foreground">الطول</span>
                            <input type="number" inputMode="decimal" value={r.length} onChange={(e) => setEditRows((rs) => rs.map((x, i) => i === idx ? { ...x, length: e.target.value } : x))} className="w-full rounded-md border bg-background px-2 py-1 tabular-nums" />
                          </label>
                          <label className="block">
                            <span className="text-[10px] text-muted-foreground">العرض</span>
                            <input type="number" inputMode="decimal" value={r.width} onChange={(e) => setEditRows((rs) => rs.map((x, i) => i === idx ? { ...x, width: e.target.value } : x))} className="w-full rounded-md border bg-background px-2 py-1 tabular-nums" />
                          </label>
                          <label className="block">
                            <span className="text-[10px] text-muted-foreground">الكمية</span>
                            <input type="number" inputMode="decimal" value={r.quantity} onChange={(e) => setEditRows((rs) => rs.map((x, i) => i === idx ? { ...x, quantity: e.target.value } : x))} className="w-full rounded-md border bg-background px-2 py-1 tabular-nums" />
                          </label>
                          <label className="block">
                            <span className="text-[10px] text-muted-foreground">سعر م²</span>
                            <input type="number" inputMode="decimal" value={r.price_per_meter} onChange={(e) => setEditRows((rs) => rs.map((x, i) => i === idx ? { ...x, price_per_meter: e.target.value } : x))} className="w-full rounded-md border bg-background px-2 py-1 tabular-nums" />
                          </label>
                        </>
                      ) : (
                        <>
                          <label className="col-span-2 block">
                            <span className="text-[10px] text-muted-foreground">{r.pricing_mode === "per_meter" ? "الأمتار" : "الكمية"}</span>
                            <input type="number" inputMode="decimal" value={r.quantity} onChange={(e) => setEditRows((rs) => rs.map((x, i) => i === idx ? { ...x, quantity: e.target.value } : x))} className="w-full rounded-md border bg-background px-2 py-1 tabular-nums" />
                          </label>
                          <label className="col-span-2 block">
                            <span className="text-[10px] text-muted-foreground">{r.pricing_mode === "per_meter" ? "السعر للمتر" : "السعر للقطعة"}</span>
                            <input type="number" inputMode="decimal" value={r.price_per_meter} onChange={(e) => setEditRows((rs) => rs.map((x, i) => i === idx ? { ...x, price_per_meter: e.target.value } : x))} className="w-full rounded-md border bg-background px-2 py-1 tabular-nums" />
                          </label>
                        </>
                      )}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">
                        {r.pricing_mode === "per_sqm" ? `${fmtNum(meters, lang)} م²` : r.pricing_mode === "per_meter" ? `${fmtNum(meters, lang)} متر` : "بالقطعة"}
                      </span>
                      <span className="font-bold tabular-nums">{fmtJOD(total, lang)} د.ل</span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="mb-3">
              <div className="mb-1.5 text-xs font-semibold text-muted-foreground">إضافة قطعة</div>
              <div className="flex flex-wrap gap-1.5">
                {products.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => addEditRow(p)}
                    className="flex items-center gap-1 rounded-md border bg-background px-2.5 py-1.5 text-xs font-semibold hover:bg-accent"
                  >
                    <Plus className="h-3 w-3" /> {p.name}
                  </button>
                ))}
              </div>
            </div>

            {(() => {
              const newTotal = editRows.reduce((s, r) => s + computeRowTotal(r).total, 0);
              const dep = Math.max(0, parseFloat(editDeposit) || 0);
              const rem = Math.max(0, newTotal - dep);
              return (
                <div className="mb-4 grid grid-cols-3 gap-2 rounded-md border bg-muted/40 p-2 text-xs">
                  <div><div className="text-muted-foreground">الإجمالي</div><div className="text-sm font-bold tabular-nums">{fmtJOD(newTotal, lang)}</div></div>
                  <div><div className="text-muted-foreground">المدفوع</div><div className="text-sm font-bold tabular-nums">{fmtJOD(dep, lang)}</div></div>
                  <div><div className="text-muted-foreground">المتبقي</div><div className="text-sm font-bold tabular-nums">{fmtJOD(rem, lang)}</div></div>
                </div>
              );
            })()}

            <div className="flex gap-2">
              <button onClick={() => setEditOpen(false)} disabled={editBusy} className="flex-1 rounded-md border px-4 py-2.5 text-sm">إلغاء</button>
              <button onClick={saveEdit} disabled={editBusy} className="flex-1 rounded-md bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-60">
                {editBusy ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : "حفظ التعديلات"}
              </button>
            </div>
          </div>
        </div>
      )}

      <ReasonDialog
        open={cancelReasonOpen}
        title="سبب إلغاء الفاتورة"
        description={`فاتورة رقم ${inv.invoice_number}`}
        confirmLabel="تأكيد الإلغاء"
        busy={cancelBusy}
        suggestions={["زبون اعتذر", "خطأ في الإدخال", "تكرار فاتورة", "زبون رفض الجودة"]}
        onCancel={() => setCancelReasonOpen(false)}
        onConfirm={confirmCancelInvoice}
      />

      <ReasonDialog
        open={amountReasonOpen}
        title="سبب تعديل المبلغ"
        description="المبلغ الإجمالي للفاتورة سيتغيّر — اكتب السبب"
        confirmLabel="حفظ التعديل"
        busy={editBusy}
        suggestions={["تخفيض للزبون", "إضافة قطعة", "حذف قطعة", "تصحيح خطأ"]}
        onCancel={() => { setAmountReasonOpen(false); setPendingEditPayload(null); }}
        onConfirm={confirmAmountChange}
      />

      {undeliverOpen && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => !undeliverBusy && setUndeliverOpen(false)}>
          <div className="w-full max-w-sm rounded-xl bg-card p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="mb-1 text-lg font-bold">إلغاء تسليم الفاتورة</h3>
            <p className="mb-3 text-sm text-muted-foreground">أدخل رمز التحقق للمتابعة. سيتم إرجاع الفاتورة والقطع إلى حالة "جاهز للاستلام".</p>
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              dir="ltr"
              value={undeliverPin}
              onChange={(e) => setUndeliverPin(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") confirmUndeliver(); }}
              placeholder="الرمز"
              className="w-full rounded-md border bg-background px-3 py-2.5 text-center text-lg tracking-widest"
            />
            <div className="mt-4 flex gap-2">
              <button onClick={() => setUndeliverOpen(false)} disabled={undeliverBusy} className="flex-1 rounded-md border px-4 py-2.5 text-sm font-bold hover:bg-accent disabled:opacity-60">
                إلغاء
              </button>
              <button onClick={confirmUndeliver} disabled={undeliverBusy || !undeliverPin.trim()} className="flex-1 rounded-md bg-destructive px-4 py-2.5 text-sm font-bold text-destructive-foreground hover:opacity-90 disabled:opacity-60">
                {undeliverBusy ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : "تأكيد"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
