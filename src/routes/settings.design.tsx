import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Loader2, Save, RotateCcw, ArrowRight } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { DEFAULT_INVOICE_DESIGN, mergeInvoiceDesign, type InvoiceDesign } from "@/lib/invoiceDesign";
import { InvoiceDesignPreview } from "@/components/InvoiceDesignPreview";

export const Route = createFileRoute("/settings/design")({
  component: DesignSettings,
  head: () => ({
    meta: [
      { title: "تصميم الفاتورة — المتألق الأولى" },
      { name: "description", content: "التحكم الكامل في نصوص الفاتورة وأحجام الخطوط والمربعات مع معاينة مباشرة قبل الحفظ." },
      { property: "og:title", content: "تصميم الفاتورة — المتألق الأولى" },
      { property: "og:description", content: "تعديل نصوص الفاتورة وأحجامها ومربعاتها مع معاينة مباشرة." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
});

type Row = {
  id: string;
  business_name: string;
  address: string | null;
  phone: string | null;
  support_phone: string | null;
  invoice_note: string | null;
  invoice_terms: string | null;
  invoice_footer: string | null;
  qr_caption: string | null;
  invoice_design: unknown;
};

const TEXT_FIELDS: { key: keyof InvoiceDesign; label: string; multiline?: boolean }[] = [
  { key: "tagline1", label: "السطر الأول تحت الاسم" },
  { key: "tagline2", label: "السطر الثاني تحت الاسم" },
  { key: "invoice_word", label: "كلمة «فاتورة»" },
  { key: "ready_label", label: "عنوان تاريخ الجاهزية" },
  { key: "customer_label", label: "عنوان اسم الزبون" },
  { key: "phone_label", label: "عنوان رقم الهاتف" },
  { key: "shelf_label", label: "عنوان موقع الرف" },
  { key: "th_index", label: "عمود: ر.م" },
  { key: "th_type", label: "عمود: النوع" },
  { key: "th_statement", label: "عمود: البيان" },
  { key: "th_price", label: "عمود: سعر المتر" },
  { key: "th_meters", label: "عمود: إجمالي الأمتار" },
  { key: "th_total", label: "عمود: السعر" },
  { key: "th_notes", label: "عمود: الملاحظات" },
  { key: "total_meters_label", label: "مربع: إجمالي المتر" },
  { key: "total_amount_label", label: "مربع: إجمالي المبلغ" },
  { key: "paid_label", label: "مربع: المدفوع" },
  { key: "remaining_label", label: "مربع: المتبقي" },
  { key: "pieces_label", label: "نص إجمالي القطع" },
  { key: "note_title", label: "عنوان الملاحظة" },
  { key: "terms_title", label: "عنوان الشروط والأحكام" },
];

const SIZE_FIELDS: { key: keyof InvoiceDesign; label: string; min: number; max: number }[] = [
  { key: "size_brand", label: "اسم الشركة", min: 10, max: 44 },
  { key: "size_tagline", label: "السطور تحت الاسم", min: 6, max: 24 },
  { key: "size_contact", label: "العنوان (داخل الفاتورة)", min: 6, max: 34 },
  { key: "size_phones", label: "أرقام الهواتف (داخل الفاتورة)", min: 8, max: 40 },
  { key: "header_contact_size", label: "العنوان والهاتف (فوق جنب الشعار)", min: 8, max: 30 },
  { key: "size_invoice_number", label: "رقم الفاتورة", min: 10, max: 44 },
  { key: "size_meta", label: "التاريخ والبيانات العلوية", min: 8, max: 26 },
  { key: "size_table", label: "جدول القطع", min: 6, max: 20 },
  { key: "size_totals", label: "مربع الإجماليات", min: 6, max: 20 },
  { key: "size_note", label: "الملاحظة", min: 6, max: 20 },
  { key: "size_terms", label: "الشروط والأحكام", min: 5, max: 16 },
  { key: "size_footer", label: "تذييل الفاتورة", min: 5, max: 16 },
];

const BOX_FIELDS: { key: keyof InvoiceDesign; label: string }[] = [
  { key: "show_logo", label: "الشعار" },
  { key: "show_contact", label: "العنوان والهاتف" },
  { key: "show_stamp", label: "شريط حالة الفاتورة" },
  { key: "show_ready_banner", label: "مربع تاريخ الجاهزية" },
  { key: "show_customer", label: "بيانات الزبون" },
  { key: "show_shelf", label: "مربع موقع الرف" },
  { key: "show_totals", label: "مربع الإجماليات" },
  { key: "show_qr", label: "رمز QR" },
  { key: "show_note", label: "الملاحظة" },
  { key: "show_terms", label: "الشروط والأحكام" },
  { key: "show_footer", label: "تذييل الفاتورة" },
];

function DesignSettings() {
  const { role, loading } = useAuth();
  const navigate = useNavigate();
  const [row, setRow] = useState<Row | null>(null);
  const [d, setD] = useState<InvoiceDesign>(DEFAULT_INVOICE_DESIGN);
  const [saving, setSaving] = useState(false);

  useEffect(() => { if (!loading && role !== "admin") navigate({ to: "/" }); }, [loading, role, navigate]);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from("business_settings").select("*").maybeSingle();
      if (!data) return;
      setRow(data as any);
      setD(mergeInvoiceDesign((data as any).invoice_design));
    })();
  }, []);

  const save = async () => {
    if (!row) return;
    setSaving(true);
    const { error } = await supabase.from("business_settings").update({
      invoice_design: d as any,
      invoice_note: row.invoice_note,
      invoice_terms: row.invoice_terms,
      invoice_footer: row.invoice_footer,
      qr_caption: row.qr_caption,
      business_name: row.business_name,
      address: row.address,
      phone: row.phone,
      support_phone: row.support_phone,
    } as any).eq("id", row.id);
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success("تم حفظ تصميم الفاتورة");
  };

  if (role !== "admin" || !row) {
    return <div className="py-10 text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin" /></div>;
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-24">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">تصميم الفاتورة</h1>
        <Link to="/settings/invoice" className="inline-flex items-center gap-1 rounded-md border px-3 py-2 text-sm hover:bg-accent">
          <ArrowRight className="h-4 w-4" /> الإعدادات
        </Link>
      </div>

      {/* Live preview */}
      <section className="rounded-xl border bg-card p-3 shadow-sm">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-lg font-bold">معاينة مباشرة</h2>
          <span className="text-xs text-muted-foreground">تتحدث فوراً مع كل تعديل — لا تُحفظ إلا بالضغط على «حفظ»</span>
        </div>
        <div className="overflow-x-auto rounded-lg border bg-white p-2">
          <div className="origin-top-right" style={{ transform: "scale(0.62)", width: "760px", height: "auto", marginBottom: "-38%" }}>
            <InvoiceDesignPreview
              design={d}
              businessName={row.business_name}
              address={row.address ?? ""}
              phone={row.phone ?? ""}
              supportPhone={row.support_phone ?? ""}
              note={row.invoice_note ?? ""}
              terms={row.invoice_terms ?? ""}
              footer={row.invoice_footer ?? ""}
              qrCaption={row.qr_caption ?? ""}
            />
          </div>
        </div>
      </section>

      {/* Header texts */}
      <section className="rounded-xl border bg-card p-5 shadow-sm space-y-3">
        <h2 className="text-lg font-bold">اسم الفاتورة وبيانات الترويسة</h2>
        <label className="block text-sm">
          <span className="mb-1 block font-medium">اسم الشركة (فوق)</span>
          <input value={row.business_name} onChange={(e) => setRow({ ...row, business_name: e.target.value })} className="w-full rounded-md border bg-background px-3 py-2.5" />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="mb-1 block font-medium">العنوان</span>
            <input value={row.address ?? ""} onChange={(e) => setRow({ ...row, address: e.target.value })} className="w-full rounded-md border bg-background px-3 py-2.5" />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">هاتف المكتب</span>
            <input dir="ltr" value={row.phone ?? ""} onChange={(e) => setRow({ ...row, phone: e.target.value })} className="w-full rounded-md border bg-background px-3 py-2.5" />
          </label>
          <label className="block text-sm sm:col-span-2">
            <span className="mb-1 block font-medium">هاتف التوصيل</span>
            <input dir="ltr" value={row.support_phone ?? ""} onChange={(e) => setRow({ ...row, support_phone: e.target.value })} className="w-full rounded-md border bg-background px-3 py-2.5" />
          </label>
        </div>
      </section>

      {/* All texts */}
      <section className="rounded-xl border bg-card p-5 shadow-sm space-y-3">
        <h2 className="text-lg font-bold">جميع نصوص الفاتورة</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {TEXT_FIELDS.map((f) => (
            <label key={String(f.key)} className="block text-sm">
              <span className="mb-1 block font-medium">{f.label}</span>
              <input
                value={String(d[f.key] ?? "")}
                onChange={(e) => setD({ ...d, [f.key]: e.target.value })}
                className="w-full rounded-md border bg-background px-3 py-2"
              />
            </label>
          ))}
        </div>
        <div className="grid gap-3">
          <label className="block text-sm">
            <span className="mb-1 block font-medium">نص الملاحظة</span>
            <textarea rows={3} value={row.invoice_note ?? ""} onChange={(e) => setRow({ ...row, invoice_note: e.target.value })} className="w-full rounded-md border bg-background px-3 py-2" />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">نص الشروط والأحكام</span>
            <textarea rows={4} value={row.invoice_terms ?? ""} onChange={(e) => setRow({ ...row, invoice_terms: e.target.value })} className="w-full rounded-md border bg-background px-3 py-2" />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">تذييل الفاتورة</span>
            <textarea rows={2} value={row.invoice_footer ?? ""} onChange={(e) => setRow({ ...row, invoice_footer: e.target.value })} className="w-full rounded-md border bg-background px-3 py-2" />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">نص أسفل رمز QR</span>
            <input value={row.qr_caption ?? ""} onChange={(e) => setRow({ ...row, qr_caption: e.target.value })} className="w-full rounded-md border bg-background px-3 py-2.5" />
          </label>
        </div>
      </section>

      {/* Sizes */}
      <section className="rounded-xl border bg-card p-5 shadow-sm space-y-4">
        <h2 className="text-lg font-bold">أحجام النصوص</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          {SIZE_FIELDS.map((f) => (
            <div key={String(f.key)} className="text-sm">
              <div className="mb-1 flex items-center justify-between">
                <span className="font-medium">{f.label}</span>
                <span className="tabular-nums text-muted-foreground">{Number(d[f.key])}px</span>
              </div>
              <input
                type="range"
                min={f.min}
                max={f.max}
                value={Number(d[f.key])}
                onChange={(e) => setD({ ...d, [f.key]: parseInt(e.target.value, 10) })}
                className="w-full accent-primary"
              />
            </div>
          ))}
        </div>
      </section>

      {/* Boxes */}
      <section className="rounded-xl border bg-card p-5 shadow-sm space-y-3">
        <h2 className="text-lg font-bold">إظهار / إخفاء المربعات</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {BOX_FIELDS.map((f) => (
            <label key={String(f.key)} className="flex items-center gap-3 rounded-md border bg-background px-3 py-2 text-sm">
              <input
                type="checkbox"
                checked={Boolean(d[f.key])}
                onChange={(e) => setD({ ...d, [f.key]: e.target.checked })}
                className="h-4 w-4 accent-primary"
              />
              <span className="font-medium">{f.label}</span>
            </label>
          ))}
        </div>
      </section>

      <div className="sticky bottom-3 flex gap-2">
        <button
          onClick={() => setD(DEFAULT_INVOICE_DESIGN)}
          className="flex items-center justify-center gap-2 rounded-xl border bg-background px-4 py-4 text-sm font-bold"
        >
          <RotateCcw className="h-4 w-4" /> استعادة الافتراضي
        </button>
        <button
          onClick={save}
          disabled={saving}
          className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-primary py-4 text-lg font-bold text-primary-foreground shadow-lg disabled:opacity-60"
        >
          {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : <Save className="h-5 w-5" />} حفظ
        </button>
      </div>
    </div>
  );
}
