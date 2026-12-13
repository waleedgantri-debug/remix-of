import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Fingerprint, ShieldCheck, AlertTriangle, Loader2, Trash2 } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/integrations/supabase/client";
import {
  enrollFingerprint,
  disableFingerprint,
  hasFingerprintEnrolled,
  isFingerprintSupported,
  getStoredCreds,
} from "@/lib/fingerprint";

export const Route = createFileRoute("/settings/face")({
  component: BiometricSettingsPage,
  head: () => ({ meta: [{"title": "بصمة الجهاز — المتألق الأولى لغسيل السجاد"}, {"name": "description", "content": "بصمة الجهاز في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:title", "content": "بصمة الجهاز — المتألق الأولى لغسيل السجاد"}, {"property": "og:description", "content": "بصمة الجهاز في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),
});

function BiometricSettingsPage() {
  const { user } = useAuth();
  const [supported, setSupported] = useState<boolean | null>(null);
  const [enrolled, setEnrolled] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    isFingerprintSupported().then(setSupported);
    setEnrolled(hasFingerprintEnrolled());
  }, []);

  const handleEnroll = async () => {
    if (!user?.email) {
      toast.error("لا يوجد بريد للمستخدم");
      return;
    }
    if (!password) {
      toast.error("أدخل كلمة المرور للتحقق أولاً");
      return;
    }
    setBusy(true);
    try {
      // Verify password before storing
      const { error } = await supabase.auth.signInWithPassword({
        email: user.email,
        password,
      });
      if (error) throw new Error("كلمة المرور غير صحيحة");
      await enrollFingerprint(user.email, password);
      setEnrolled(true);
      setPassword("");
      toast.success("تم تفعيل تسجيل الدخول ببصمة الجهاز");
    } catch (e: any) {
      toast.error(e?.message || "تعذّر التفعيل");
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = () => {
    disableFingerprint();
    setEnrolled(false);
    toast.success("تم إلغاء البصمة من هذا الجهاز");
  };

  const stored = getStoredCreds();

  return (
    <div className="mx-auto max-w-2xl space-y-6 p-6" dir="rtl">
      <div className="flex items-center justify-between">
        <h1 className="flex items-center gap-2 font-display text-2xl font-bold">
          <Fingerprint className="h-7 w-7 text-primary" /> تسجيل الدخول ببصمة الجهاز
        </h1>
        <Link to="/settings/invoice" className="text-sm text-muted-foreground hover:underline">
          ← رجوع
        </Link>
      </div>

      <div className="rounded-xl border bg-card p-5 text-sm leading-relaxed text-muted-foreground">
        تتيح لك هذه الميزة الدخول السريع عبر بصمة إصبعك أو التعرف على الوجه المدمج في
        جهازك (Touch ID / Windows Hello / Android). تُخزَّن البيانات محلياً على هذا
        الجهاز فقط ولا تُرسَل لأي خادم.
      </div>

      {supported === false && (
        <div className="flex items-start gap-3 rounded-xl border-2 border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 h-5 w-5 flex-shrink-0" />
          <div>
            هذا الجهاز لا يدعم البصمة. تأكد من تفعيل قارئ البصمة في إعدادات النظام
            واستخدام متصفح حديث عبر اتصال آمن (HTTPS).
          </div>
        </div>
      )}

      {supported && enrolled && (
        <div className="space-y-4 rounded-xl border-2 border-success/30 bg-success/5 p-5">
          <div className="flex items-center gap-2 text-success">
            <ShieldCheck className="h-6 w-6" />
            <span className="font-bold">البصمة مفعّلة على هذا الجهاز</span>
          </div>
          {stored && (
            <div className="text-xs text-muted-foreground" dir="ltr">
              {stored.email}
            </div>
          )}
          <button
            onClick={handleDisable}
            className="inline-flex items-center gap-2 rounded-md border-2 border-destructive px-4 py-2 text-sm font-bold text-destructive hover:bg-destructive/10"
          >
            <Trash2 className="h-4 w-4" /> إلغاء البصمة من هذا الجهاز
          </button>
        </div>
      )}

      {supported && !enrolled && (
        <div className="space-y-4 rounded-xl border bg-card p-5 shadow-sm">
          <p className="text-sm">
            لتفعيل البصمة، أعد إدخال كلمة المرور للحساب{" "}
            <span dir="ltr" className="font-mono text-primary">
              {user?.email}
            </span>
            ، ثم اضغط تفعيل وأكّد بصمتك على الجهاز.
          </p>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="كلمة المرور"
            dir="ltr"
            className="w-full rounded-md border bg-background px-3 py-2 text-sm"
          />
          <button
            onClick={handleEnroll}
            disabled={busy || !password}
            className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-primary px-4 py-3 text-sm font-bold text-primary-foreground hover:opacity-90 disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Fingerprint className="h-5 w-5" />}
            تفعيل البصمة على هذا الجهاز
          </button>
        </div>
      )}

      {supported === null && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> فحص دعم الجهاز...
        </div>
      )}
    </div>
  );
}
