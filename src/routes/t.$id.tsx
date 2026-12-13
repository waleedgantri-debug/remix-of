import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Loader2, CheckCircle2, Clock, Truck, Phone, Star, XCircle } from "lucide-react";
import QRCode from "qrcode";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { fmtJOD, fmtDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { resolveBrandLogo } from "@/lib/brand";

export const Route = createFileRoute("/t/$id")({
  component: PublicTrack,
  head: () => ({ meta: [{"title": "تتبع الفاتورة — المتألق الأولى لغسيل السجاد"}, {"name": "description", "content": "تتبع الفاتورة في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:title", "content": "تتبع الفاتورة — المتألق الأولى لغسيل السجاد"}, {"property": "og:description", "content": "تتبع الفاتورة في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),
});

type PublicInfo = {
  id: string;
  invoice_number: number;
  total_amount: number;
  deposit_amount: number;
  payment_status: "paid" | "partial" | "unpaid";
  invoice_status: "processing" | "ready" | "delivered" | "cancelled";
  delivered_at: string | null;
  ready_at: string | null;
  created_at: string;
  carpets_total: number;
  carpets_ready: number;
  business_name: string;
  logo_url: string | null;
  support_phone: string | null;
};

function PublicTrack() {
  const { id } = Route.useParams();
  const { t, lang } = useI18n();
  const [info, setInfo] = useState<PublicInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [qr, setQr] = useState("");
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [rated, setRated] = useState(false);

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase.rpc("get_public_invoice_status" as any, { _invoice_id: id });
      if (error || !data || (data as any[]).length === 0) {
        setInfo(null);
      } else {
        setInfo((data as any[])[0] as PublicInfo);
      }
      setLoading(false);
    })();
    QRCode.toDataURL(`${typeof window !== "undefined" ? window.location.origin : ""}/t/${id}`, { width: 160, margin: 1 }).then(setQr);
  }, [id]);

  const submitRating = async () => {
    if (!stars) return toast.error(lang === "fr" ? "Choisissez une note" : "اختر عدد النجوم");
    setSubmitting(true);
    const { error } = await supabase.from("ratings" as any).insert({ invoice_id: id, stars, comment: comment.trim() || null } as any);
    setSubmitting(false);
    if (error) return toast.error(error.message);
    setRated(true);
    toast.success(t("thanks_rating"));
  };

  if (loading) return <div className="flex min-h-screen items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>;
  if (!info) return <div className="flex min-h-screen items-center justify-center text-muted-foreground">404</div>;

  const remaining = Math.max(0, info.total_amount - (info.deposit_amount || 0));
  const status = info.invoice_status;

  const STATUS_THEME: Record<string, { bg: string; ic: any; label: string }> = {
    processing: { bg: "bg-blue-500 text-white", ic: Clock, label: t("status_processing") },
    ready:      { bg: "bg-orange-500 text-white", ic: CheckCircle2, label: t("status_ready") },
    delivered:  { bg: "bg-green-600 text-white", ic: Truck, label: t("status_delivered") },
    cancelled:  { bg: "bg-red-700 text-white", ic: XCircle, label: t("status_cancelled") },
  };
  const theme = STATUS_THEME[status] || STATUS_THEME.processing;
  const SIcon = theme.ic;

  const PAY_THEME: Record<string, { bg: string; label: string }> = {
    paid:    { bg: "bg-green-100 text-green-800 border-green-300", label: lang === "fr" ? "Payée intégralement" : "مدفوعة بالكامل" },
    partial: { bg: "bg-blue-100 text-blue-800 border-blue-300", label: `${lang === "fr" ? "Acompte payé — Restant" : "مدفوع عربون — المتبقي"}: ${fmtJOD(remaining, lang)} د.ل` },
    unpaid:  { bg: "bg-amber-100 text-amber-800 border-amber-300", label: t("unpaid") },
  };
  const pay = PAY_THEME[info.payment_status];

  return (
    <div className="min-h-screen bg-gradient-to-b from-background to-muted/30 px-4 py-8" dir={lang === "ar" ? "rtl" : "ltr"}>
      <div className="mx-auto max-w-md">
        <div className="mb-4 flex flex-col items-center gap-2 text-center">
          <img src={resolveBrandLogo(info.logo_url)} alt="شعار المتألق الأولى" width={80} height={80} className="h-20 w-20 object-contain" />
          <h1 className="text-lg font-bold">{info.business_name}</h1>
        </div>

        {/* HUGE invoice number */}
        <div className="mb-4 rounded-3xl border-4 border-primary bg-card p-6 text-center shadow-xl">
          <div className="text-sm font-semibold uppercase tracking-widest text-muted-foreground">{t("invoice_number_short")}</div>
          <div className="my-2 text-7xl font-black leading-none text-primary tabular-nums sm:text-8xl">
            #{info.invoice_number}
          </div>
          {qr && <img src={qr} alt="QR" className="mx-auto mt-2 h-24 w-24" />}
        </div>

        {/* Status card */}
        <div className={`mb-3 flex items-center justify-center gap-3 rounded-2xl p-5 text-xl font-bold shadow-md ${theme.bg}`}>
          <SIcon className="h-7 w-7" />
          {theme.label}
        </div>

        {/* Payment card */}
        <div className={`mb-4 rounded-2xl border-2 p-4 text-center font-bold ${pay.bg}`}>
          {pay.label}
        </div>

        <div className="rounded-2xl border bg-card p-5 shadow-sm">
          <div className="space-y-2 text-sm">
            <div className="flex justify-between"><span className="text-muted-foreground">{t("date")}</span><span>{fmtDate(info.created_at, lang)}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">{t("items")}</span><span>{info.carpets_ready}/{info.carpets_total}</span></div>
            <hr />
            <div className="flex justify-between text-lg font-bold"><span>{t("total")}</span><span className="tabular-nums">{fmtJOD(info.total_amount, lang)} د.ل</span></div>
            {info.deposit_amount > 0 && (
              <div className="flex justify-between text-sm"><span className="text-muted-foreground">{t("deposit")}</span><span className="tabular-nums">{fmtJOD(info.deposit_amount, lang)} د.ل</span></div>
            )}
          </div>
        </div>

        {/* Call button */}
        {info.support_phone && (
          <a
            href={`tel:${info.support_phone}`}
            className="mt-4 flex w-full items-center justify-center gap-3 rounded-2xl bg-green-600 py-5 text-lg font-bold text-white shadow-lg hover:bg-green-700"
          >
            <Phone className="h-6 w-6" /> {t("call_us")}
          </a>
        )}

        {/* Rating */}
        {(status === "delivered" || status === "ready") && (
          <div className="mt-5 rounded-2xl border bg-card p-5 shadow-sm">
            <h3 className="mb-3 text-center text-base font-bold">{t("rate_us")}</h3>
            {rated ? (
              <div className="rounded-xl bg-success/15 p-4 text-center font-bold text-success">★ {t("thanks_rating")}</div>
            ) : (
              <>
                <div className="mb-3 flex justify-center gap-1">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} onClick={() => setStars(n)} className="p-1">
                      <Star className={`h-10 w-10 ${n <= stars ? "fill-yellow-400 text-yellow-400" : "text-muted-foreground"}`} />
                    </button>
                  ))}
                </div>
                <textarea
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder={t("comment")}
                  rows={3}
                  className="mb-2 w-full rounded-lg border bg-background px-3 py-2 text-sm"
                />
                <button
                  onClick={submitRating}
                  disabled={submitting || !stars}
                  className="w-full rounded-xl bg-primary py-3 font-bold text-primary-foreground disabled:opacity-50"
                >
                  {submitting ? <Loader2 className="mx-auto h-4 w-4 animate-spin" /> : t("submit_rating")}
                </button>
              </>
            )}
          </div>
        )}

        <p className="mt-6 text-center text-xs text-muted-foreground">{t("credit")}</p>
      </div>
    </div>
  );
}
