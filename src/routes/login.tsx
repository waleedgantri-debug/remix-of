import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, ShieldCheck, Fingerprint, Delete, KeyRound, UserCog, User } from "lucide-react";
import { pinLogin } from "@/lib/pin-auth.functions";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import {
  hasFingerprintEnrolled,
  isFingerprintSupported,
  loginWithFingerprint,
} from "@/lib/fingerprint";
import { brandLogoUrl as muroojLogo } from "@/lib/brand";
import { useBusinessIdentity } from "@/lib/business-identity";
import { InstallPwaButton } from "@/components/HeaderTools";

export const Route = createFileRoute("/login")({
  component: LoginPage,
  head: () => ({
    meta: [{"title": "تسجيل الدخول — المتألق الأولى لغسيل السجاد"}, {"name": "description", "content": "تسجيل الدخول في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:title", "content": "تسجيل الدخول — المتألق الأولى لغسيل السجاد"}, {"property": "og:description", "content": "تسجيل الدخول في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}],
    links: [
      { rel: "preload", as: "image", href: muroojLogo, fetchPriority: "high" },
    ],
  }),
});

function LoginPage() {
  const { signIn, user, role: accountRole, loading } = useAuth();
  const { t } = useI18n();
  const business = useBusinessIdentity();
  const navigate = useNavigate();
  const [role, setRole] = useState<"admin" | "cashier" | null>(null);
  const [busy, setBusy] = useState(false);
  const [fpAvailable, setFpAvailable] = useState(false);
  const [fpBusy, setFpBusy] = useState(false);
  const [pin, setPin] = useState("");
  const [pinBusy, setPinBusy] = useState(false);
  const pinAttemptInFlight = useRef(false);
  const doPinLogin = useServerFn(pinLogin);

  const submitPin = async (code: string, selectedRole: "admin" | "cashier") => {
    // State updates are not synchronous. A ref closes the small window where
    // a fast second tap could verify another magic link and revoke the first.
    if (pinAttemptInFlight.current) return;
    pinAttemptInFlight.current = true;
    setPinBusy(true);
    try {
      // Stop a suspended Safari tab's old refresh timer before replacing its
      // session. The auth client restarts refresh automatically after verifyOtp.
      supabase.auth.stopAutoRefresh();
      const { token_hash } = await doPinLogin({ data: { pin: code, role: selectedRole } });
      const { error } = await supabase.auth.verifyOtp({ token_hash, type: "email" });
      if (error) throw error;
      supabase.auth.startAutoRefresh();
      toast.success("مرحباً");
    } catch (err: any) {
      supabase.auth.startAutoRefresh();
      toast.error(err?.message || "الرمز غير صحيح");
      setPin("");
      setPinBusy(false);
      pinAttemptInFlight.current = false;
    }
  };

  const pressKey = (k: string) => {
    if (pinBusy || !role) return;
    const next = (pin + k).slice(0, 6);
    setPin(next);
    if (next.length === 6) void submitPin(next, role);
  };


  useEffect(() => {
    (async () => {
      const supported = await isFingerprintSupported();
      setFpAvailable(supported && hasFingerprintEnrolled());
    })();
  }, []);

  const handleFingerprintLogin = async () => {
    setFpBusy(true);
    try {
      const creds = await loginWithFingerprint();
      await signIn(creds.email, creds.password);
      toast.success("مرحباً بعودتك");
    } catch (err: any) {
      const name = err?.name as string | undefined;
      let msg = err?.message || "تعذّر تسجيل الدخول بالبصمة";
      if (name === "NotAllowedError") {
        msg =
          "تم إلغاء العملية أو انتهت المهلة. تأكد من تأكيد البصمة فور ظهور الطلب، ومن أن البصمة مسجّلة على هذا الجهاز ونفس الموقع.";
      } else if (name === "SecurityError") {
        msg = "البصمة مسجّلة على نطاق مختلف. أعد تفعيلها من إعدادات البصمة.";
      } else if (name === "InvalidStateError") {
        msg = "البصمة المخزّنة لم تعد متاحة على هذا الجهاز. أعد تفعيلها.";
      }
      toast.error(msg);
      setFpBusy(false);
    }
  };

  useEffect(() => {
    if (!loading && user && accountRole) navigate({ to: "/" });
  }, [user, accountRole, loading, navigate]);

  return (
    <div className="relative min-h-screen overflow-hidden bg-gradient-primary text-white">
      <div className="absolute right-3 top-3 z-20">
        <InstallPwaButton />
      </div>
      {/* Ambient glow orbs — desktop only to save GPU/paint on mobile */}
      <div className="pointer-events-none absolute -top-32 -right-32 hidden h-96 w-96 rounded-full bg-white/10 blur-3xl lg:block" />
      <div className="pointer-events-none absolute -bottom-40 -left-40 hidden h-[28rem] w-[28rem] rounded-full bg-[oklch(0.78_0.12_75/0.18)] blur-3xl lg:block" />

      <div className="relative mx-auto flex min-h-screen max-w-6xl flex-col items-center justify-center gap-10 px-4 py-12 lg:flex-row lg:gap-16">
        {/* Brand panel — desktop only */}
        <div className="hidden flex-1 lg:block">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-1.5 text-xs uppercase tracking-[0.25em] text-white/80 ring-1 ring-white/20 backdrop-blur">
            <span className="h-1.5 w-1.5 rounded-full bg-[oklch(0.78_0.12_75)]" />
            Premium POS System
          </div>
          <div className="mb-6 inline-block">
            <img
              src={business.logo}
              alt="المتألق الأولى لغسيل السجاد"
              loading="lazy"
              decoding="async"
              className="block h-72 w-72 object-contain"
            />
          </div>
          <h1 className="font-display text-4xl font-bold leading-tight text-white">
            {business.name || "المتألق الأولى"}
            <span className="block text-xl font-normal italic text-white/70">
              لغسيل السجاد والبطاطين والستائر والصالونات
            </span>
          </h1>
          <p className="mt-6 max-w-md text-base leading-relaxed text-white/70">
            منظومة نقطة بيع متكاملة بهوية احترافية. إدارة الفواتير، الزبائن، الموظفين، والإحصائيات في واجهة واحدة أنيقة.
          </p>
        </div>

        {/* Login card */}
        <div className="w-full max-w-md">
          <div className="relative rounded-2xl bg-white/95 p-8 text-foreground shadow-luxe ring-1 ring-white/40">
            <div className="absolute -top-px left-8 right-8 h-px bg-gradient-to-r from-transparent via-[oklch(0.78_0.12_75)] to-transparent" />

            <div className="mb-7 flex flex-col items-center text-center">
              <div className="mb-4">
                <img
                  src={business.logo}
                  alt="المتألق"
                  width={96}
                  height={96}
                  decoding="async"
                  fetchPriority="high"
                  className="block h-24 w-24 object-contain"
                />
              </div>
              <h2 className="font-display text-2xl font-bold text-primary">أهلاً بعودتك</h2>
              <p className="mt-1.5 text-sm text-muted-foreground">{t("login_subtitle")}</p>
            </div>

            {/* Role selection then PIN keypad */}
            {!role ? (
              <div className="space-y-4">
                <p className="text-center text-sm font-semibold text-muted-foreground">
                  اختر نوع الحساب
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setRole("admin")}
                    className="flex flex-col items-center gap-2 rounded-2xl border-2 border-primary/20 bg-primary/5 py-6 text-primary transition active:scale-95 hover:border-primary hover:bg-primary/10"
                  >
                    <UserCog className="h-8 w-8" />
                    <span className="text-base font-bold">مدير</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setRole("cashier")}
                    className="flex flex-col items-center gap-2 rounded-2xl border-2 border-primary/20 bg-primary/5 py-6 text-primary transition active:scale-95 hover:border-primary hover:bg-primary/10"
                  >
                    <User className="h-8 w-8" />
                    <span className="text-base font-bold">كاشير</span>
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      setRole(null);
                      setPin("");
                    }}
                    disabled={pinBusy}
                    className="text-xs font-semibold text-muted-foreground underline-offset-4 hover:underline disabled:opacity-50"
                  >
                    تغيير الدور
                  </button>
                  <p className="text-sm font-semibold text-muted-foreground">
                    {role === "admin" ? "أدخل رمز المدير" : "أدخل رمز الكاشير"}
                  </p>
                </div>
                <div className="flex justify-center gap-2" dir="ltr">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div
                      key={i}
                      className={`h-11 w-9 rounded-xl border-2 text-center text-xl font-bold leading-10 transition ${
                        pin.length > i ? "border-primary bg-primary/5 text-primary" : "border-input bg-background"
                      }`}
                    >
                      {pin.length > i ? "•" : ""}
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-2" dir="ltr">
                  {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => pressKey(k)}
                      disabled={pinBusy}
                      className="rounded-xl border border-input bg-background py-4 text-xl font-bold text-foreground transition active:scale-95 hover:border-primary hover:bg-primary/5 disabled:opacity-50"
                    >
                      {k}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setPin("")}
                    disabled={pinBusy}
                    className="rounded-xl border border-input bg-background py-4 text-sm font-bold text-muted-foreground transition active:scale-95 disabled:opacity-50"
                  >
                    مسح
                  </button>
                  <button
                    type="button"
                    onClick={() => pressKey("0")}
                    disabled={pinBusy}
                    className="rounded-xl border border-input bg-background py-4 text-xl font-bold text-foreground transition active:scale-95 hover:border-primary hover:bg-primary/5 disabled:opacity-50"
                  >
                    0
                  </button>
                  <button
                    type="button"
                    onClick={() => setPin((p) => p.slice(0, -1))}
                    disabled={pinBusy}
                    className="flex items-center justify-center rounded-xl border border-input bg-background py-4 text-muted-foreground transition active:scale-95 disabled:opacity-50"
                  >
                    <Delete className="h-5 w-5" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => role && pin.length === 6 && submitPin(pin, role)}
                  disabled={pinBusy || pin.length !== 6}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-primary py-3.5 text-sm font-bold text-white shadow-elegant transition hover:shadow-glow disabled:opacity-60"
                >
                  {pinBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                  <span>دخول</span>
                </button>
              </div>
            )}

            {/* Fingerprint login — shown only when enrolled on this device */}
            {fpAvailable && (
              <div className="mt-5">
                <button
                  type="button"
                  onClick={handleFingerprintLogin}
                  disabled={fpBusy}
                  className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-primary/20 bg-primary/5 py-3 text-sm font-bold text-primary transition hover:bg-primary/10 disabled:opacity-60"
                >
                  {fpBusy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Fingerprint className="h-5 w-5" />}
                  تسجيل الدخول ببصمة الجهاز
                </button>
              </div>
            )}

            <div className="mt-6 flex items-center justify-center gap-2 text-[11px] uppercase tracking-[0.2em] text-muted-foreground">
              <ShieldCheck className="h-3 w-3" />
              اتصال مشفّر · بياناتك بأمان
            </div>
          </div>
          <p className="mt-6 text-center text-xs text-white/60">{t("credit")}</p>
        </div>
      </div>
    </div>
  );
}
