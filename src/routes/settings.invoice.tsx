import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Loader2, Save, Upload, MessageSquare, DatabaseBackup, Fingerprint, KeyRound } from "lucide-react";
import { toast } from "sonner";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { getSmsStats } from "@/lib/sms.functions";
import { resolveBrandLogo } from "@/lib/brand";
import { cacheBusinessSettings } from "@/lib/offline-db";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/settings/invoice")({
  component: InvoiceSettings,
  head: () => ({ meta: [{"title": "إعدادات الفاتورة — المتألق الأولى لغسيل السجاد"}, {"name": "description", "content": "إعدادات الفاتورة في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:title", "content": "إعدادات الفاتورة — المتألق الأولى لغسيل السجاد"}, {"property": "og:description", "content": "إعدادات الفاتورة في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),
});

type Settings = {
  id: string;
  business_name: string;
  logo_url: string | null;
  invoice_footer: string | null;
  invoice_note: string | null;
  invoice_terms: string | null;
  qr_caption: string | null;
  phone: string | null;
  address: string | null;
  support_phone: string | null;
  manager_phone: string | null;
  camera_snapshot_url: string | null;
  camera_user: string | null;
  camera_pass: string | null;
  ready_after_days: number;
  undeliver_pin: string | null;
};

function InvoiceSettings() {
  const { t, lang } = useI18n();
  const queryClient = useQueryClient();
  const { role, loading } = useAuth();
  const navigate = useNavigate();
  const [s, setS] = useState<Settings | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [nextNumber, setNextNumber] = useState("");
  const [seqBusy, setSeqBusy] = useState(false);
  const [currentMax, setCurrentMax] = useState<number | null>(null);

  const loadMax = async () => {
    const { data } = await supabase.from("invoices").select("invoice_number").order("invoice_number", { ascending: false }).limit(1).maybeSingle();
    setCurrentMax((data as any)?.invoice_number ?? 0);
  };
  useEffect(() => { loadMax(); }, []);

  const applyNextNumber = async () => {
    const n = parseInt(nextNumber, 10);
    if (!n || n < 1) return toast.error("أدخل رقماً صحيحاً");
    if (!confirm(`سيتم بدء ترقيم الفواتير القادمة من #${n}. هل أنت متأكد؟`)) return;
    setSeqBusy(true);
    const { error } = await supabase.rpc("set_invoice_number_start" as any, { p_next: n });
    setSeqBusy(false);
    if (error) return toast.error(error.message);
    toast.success(`تم — أول فاتورة قادمة ستحمل الرقم #${n}`);
    setNextNumber("");
    loadMax();
  };

  const smsStatsFn = useServerFn(getSmsStats);
  const smsStats = useQuery({
    queryKey: ["sms-stats"],
    queryFn: () => smsStatsFn(),
    refetchInterval: 30_000,
    enabled: role === "admin",
  });

  useEffect(() => { if (!loading && role !== "admin") navigate({ to: "/" }); }, [loading, role, navigate]);

  useEffect(() => {
    (async () => {
      const { data } = await supabase.from("business_settings").select("*").maybeSingle();
      if (data) return setS(data as any);
      // Fresh database: create the singleton settings row so the page doesn't spin forever
      const { data: created } = await supabase
        .from("business_settings")
        .insert({ business_name: "المتألق الأولى" } as any)
        .select("*")
        .single();
      setS((created as any) ?? null);
    })();
  }, []);

  const save = async () => {
    if (!s) return;
    setSaving(true);
    const { error } = await supabase.from("business_settings").update({
      business_name: s.business_name,
      invoice_footer: s.invoice_footer,
      invoice_note: s.invoice_note,
      invoice_terms: s.invoice_terms,
      qr_caption: s.qr_caption,
      phone: s.phone,
      address: s.address,
      support_phone: s.support_phone,
      manager_phone: s.manager_phone,
      undeliver_pin: (s.undeliver_pin ?? "").trim() || null,

      ready_after_days: Math.max(1, Number(s.ready_after_days) || 10),
    } as any).eq("id", s.id);
    setSaving(false);
    if (error) return toast.error(error.message);
    await cacheBusinessSettings(s);
    window.dispatchEvent(new CustomEvent("business-settings-updated", { detail: s }));
    void queryClient.invalidateQueries();
    toast.success("تم حفظ البيانات");
  };

  const uploadLogo = async (file: File) => {
    if (!s) return;
    setUploading(true);
    const ext = file.name.split(".").pop() || "png";
    const path = `logo-${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from("branding").upload(path, file, { upsert: true });
    if (error) { setUploading(false); return toast.error(error.message); }
    const { data: pub } = supabase.storage.from("branding").getPublicUrl(path);
    const { error: updateError } = await supabase.from("business_settings").update({ logo_url: pub.publicUrl } as any).eq("id", s.id);
    if (updateError) { setUploading(false); return toast.error(updateError.message); }
    const updated = { ...s, logo_url: pub.publicUrl };
    setS(updated);
    await cacheBusinessSettings(updated);
    window.dispatchEvent(new CustomEvent("business-settings-updated", { detail: updated }));
    void queryClient.invalidateQueries();
    setUploading(false);
    toast.success("OK");
  };

  if (role !== "admin" || !s) return <div className="py-10 text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin" /></div>;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <h1 className="text-2xl font-bold">{t("nav_settings")}</h1>
      <Button asChild variant="outline"><Link to="/settings/security"><KeyRound />رموز الدخول وكلمات المرور</Link></Button>

      {/* SMS stats */}
      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <h2 className="mb-4 flex items-center gap-2 text-lg font-bold">
          <MessageSquare className="h-5 w-5 text-primary" /> {t("sms_stats_title")}
        </h2>
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: t("sms_today"), value: smsStats.data?.today ?? 0, tone: "from-blue-500/15 to-blue-500/5 text-blue-700 dark:text-blue-300" },
            { label: t("sms_month"), value: smsStats.data?.month ?? 0, tone: "from-emerald-500/15 to-emerald-500/5 text-emerald-700 dark:text-emerald-300" },
            { label: t("sms_year"), value: smsStats.data?.year ?? 0, tone: "from-amber-500/15 to-amber-500/5 text-amber-700 dark:text-amber-300" },
          ].map((c) => (
            <div key={c.label} className={`rounded-xl border bg-gradient-to-br ${c.tone} p-4 text-center`}>
              <div className="text-xs font-medium opacity-80">{c.label}</div>
              <div className="mt-1 text-3xl font-black tabular-nums">
                {smsStats.isLoading ? <Loader2 className="mx-auto h-6 w-6 animate-spin" /> : c.value}
              </div>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          {lang === "fr"
            ? "Compteur basé sur les SMS envoyés avec succès."
            : "العداد محسوب من الرسائل المرسلة بنجاح فقط."}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link
            to="/sms"
            className="inline-flex items-center gap-2 rounded-md border bg-background px-3 py-2 text-sm font-medium hover:bg-accent"
          >
            <MessageSquare className="h-4 w-4" /> إرسال SMS يدوي عبر الهاتف
          </Link>
          <Link
            to="/settings/design"
            className="inline-flex items-center gap-2 rounded-md border bg-background px-3 py-2 text-sm font-medium hover:bg-accent"
          >
            <MessageSquare className="h-4 w-4" /> تصميم الفاتورة (نصوص وأحجام ومربعات)
          </Link>
          <Link
            to="/settings/backup"
            className="inline-flex items-center gap-2 rounded-md border bg-background px-3 py-2 text-sm font-medium hover:bg-accent"
          >
            <DatabaseBackup className="h-4 w-4" /> النسخ الاحتياطي للنظام
          </Link>
          <Link
            to="/settings/face"
            className="inline-flex items-center gap-2 rounded-md border bg-background px-3 py-2 text-sm font-medium hover:bg-accent"
          >
            <Fingerprint className="h-4 w-4" /> تسجيل الدخول ببصمة الجهاز
          </Link>
        </div>
      </section>


      <section className="rounded-xl border bg-card p-5 shadow-sm space-y-4">
        <div className="flex items-center gap-4">
          <img src={resolveBrandLogo(s.logo_url)} alt="شعار المتألق الأولى" width={80} height={80} className="h-20 w-20 shrink-0 object-contain" />
          <label className="flex cursor-pointer items-center gap-2 rounded-md border bg-background px-3 py-2 text-sm hover:bg-accent">
            <Upload className="h-4 w-4" />
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : t("upload_logo")}
            <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadLogo(f); }} />
          </label>
        </div>

        <label className="block text-sm">
          <span className="mb-1 block font-medium">{t("business_name")}</span>
          <input value={s.business_name} onChange={(e) => setS({ ...s, business_name: e.target.value })} className="w-full rounded-md border bg-background px-3 py-2.5" />
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="mb-1 block font-medium">هاتف المكتب (يظهر في الفاتورة)</span>
            <input dir="ltr" value={s.phone ?? ""} onChange={(e) => setS({ ...s, phone: e.target.value })} className="w-full rounded-md border bg-background px-3 py-2.5" />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium">هاتف التوصيل (يظهر في الفاتورة)</span>
            <input dir="ltr" value={s.support_phone ?? ""} onChange={(e) => setS({ ...s, support_phone: e.target.value })} className="w-full rounded-md border bg-background px-3 py-2.5" />
          </label>
        </div>

        <label className="block text-sm">
          <span className="mb-1 block font-medium">رقم واتساب المدير (للتقرير اليومي)</span>
          <input
            dir="ltr"
            placeholder="218910000000"
            value={s.manager_phone ?? ""}
            onChange={(e) => setS({ ...s, manager_phone: e.target.value })}
            className="w-full rounded-md border bg-background px-3 py-2.5"
          />
          <span className="mt-1 block text-xs text-muted-foreground">
            أدخل الرقم بصيغة دولية بدون + (مثال: 218910000000). يستخدم في زر إرسال التقرير اليومي على واتساب.
          </span>
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-medium">رمز إلغاء تسليم الفاتورة</span>
          <input
            dir="ltr"
            type="text"
            inputMode="numeric"
            placeholder="مثال: 1234"
            value={s.undeliver_pin ?? ""}
            onChange={(e) => setS({ ...s, undeliver_pin: e.target.value })}
            className="w-full rounded-md border bg-background px-3 py-2.5"
          />
          <span className="mt-1 block text-xs text-muted-foreground">
            يُطلب هذا الرمز كل مرة قبل إلغاء تسليم الفاتورة. اتركه فارغاً لتعطيل الحماية.
          </span>
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-medium">{t("address")}</span>
          <input value={s.address ?? ""} onChange={(e) => setS({ ...s, address: e.target.value })} className="w-full rounded-md border bg-background px-3 py-2.5" />
        </label>

      </section>

      <section className="rounded-xl border bg-card p-5 shadow-sm space-y-4">
        <h2 className="text-lg font-bold">نصوص الفاتورة المطبوعة</h2>
        <p className="text-xs text-muted-foreground">كل النصوص التالية تظهر في الفاتورة المطبوعة ويمكن تعديلها أو تركها فارغة لإخفائها.</p>

        <label className="block text-sm">
          <span className="mb-1 block font-medium">ملاحظة الفاتورة (تظهر بجانب الإجمالي)</span>
          <textarea rows={3} value={s.invoice_note ?? ""} onChange={(e) => setS({ ...s, invoice_note: e.target.value })} className="w-full rounded-md border bg-background px-3 py-2" />
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-medium">شروط وأحكام الشركة (أسفل الفاتورة)</span>
          <textarea rows={4} value={s.invoice_terms ?? ""} onChange={(e) => setS({ ...s, invoice_terms: e.target.value })} className="w-full rounded-md border bg-background px-3 py-2" />
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-medium">{t("invoice_footer")}</span>
          <textarea rows={3} value={s.invoice_footer ?? ""} onChange={(e) => setS({ ...s, invoice_footer: e.target.value })} className="w-full rounded-md border bg-background px-3 py-2" />
        </label>

        <label className="block text-sm">
          <span className="mb-1 block font-medium">نص أسفل رمز QR</span>
          <input value={s.qr_caption ?? ""} onChange={(e) => setS({ ...s, qr_caption: e.target.value })} className="w-full rounded-md border bg-background px-3 py-2.5" />
        </label>
      </section>


      <section className="rounded-xl border-2 border-primary/30 bg-primary/5 p-5 shadow-sm space-y-3">
        <h2 className="text-lg font-bold">مدة تجهيز السجاد الافتراضية</h2>
        <p className="text-xs text-muted-foreground">
          عدد الأيام التي يحتاجها السجاد ليصبح جاهزاً للاستلام. تُطبَّق تلقائياً على كل فاتورة جديدة، وعند انقضائها تتحول حالة الفاتورة إلى "جاهز للاستلام" بشكل تلقائي.
        </p>
        <div className="flex items-center gap-3">
          <input
            type="number"
            min={1}
            max={60}
            dir="ltr"
            value={s.ready_after_days ?? 10}
            onChange={(e) => setS({ ...s, ready_after_days: parseInt(e.target.value || "0", 10) })}
            className="w-32 rounded-md border-2 bg-background px-3 py-2.5 text-2xl font-extrabold tabular-nums text-center"
          />
          <span className="text-base font-medium">يوم</span>
        </div>
      </section>

      <section className="rounded-xl border bg-card p-5 shadow-sm space-y-3">
        <h2 className="text-lg font-bold">ترقيم الفواتير</h2>
        <p className="text-xs text-muted-foreground">
          أعلى رقم فاتورة حالياً: <span className="font-bold text-foreground">#{currentMax ?? "…"}</span>.
          الرقم الجديد يجب أن يكون أكبر من الحالي.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            dir="ltr"
            inputMode="numeric"
            value={nextNumber}
            onChange={(e) => setNextNumber(e.target.value.replace(/\D/g, ""))}
            placeholder="مثال: 3800"
            className="flex-1 rounded-md border bg-background px-3 py-2.5 text-lg font-bold tabular-nums"
          />
          <button
            onClick={applyNextNumber}
            disabled={seqBusy || !nextNumber}
            className="rounded-md bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-60"
          >
            {seqBusy ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : "بدء الترقيم من هذا الرقم"}
          </button>
        </div>
      </section>

      <Button onClick={save} disabled={saving} className="w-full" size="lg">
        {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : <Save className="h-5 w-5" />}
        {t("save")}
      </Button>
    </div>
  );
}
