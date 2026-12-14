import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, ShieldCheck, Fingerprint, Delete, KeyRound, UserCog, User, ArrowRight, Phone, MapPin, Receipt, DatabaseBackup, Users, LockKeyhole } from "lucide-react";
import { pinLogin, listLoginAccounts } from "@/lib/pin-auth.functions";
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
import { Button } from "@/components/ui/button";
import mazayaAsset from "@/assets/mazaya-logo.png.asset.json";
import { useQuery } from "@tanstack/react-query";
import { InstallPwaButton } from "@/components/HeaderTools";

export const Route = createFileRoute("/login")({
  component: LoginPage,
  head: () => ({
    meta: [{"title": "تسجيل الدخول — منظومة مزايا"}, {"name": "description", "content": "تسجيل الدخول بالاسم ورمز المستخدم في منظومة مزايا لنقاط البيع."}, {"property": "og:title", "content": "تسجيل الدخول — منظومة مزايا"}, {"property": "og:description", "content": "تسجيل الدخول بالاسم ورمز المستخدم في منظومة مزايا لنقاط البيع."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}],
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
  const [selected, setSelected] = useState<{ user_id: string; full_name: string; role: "admin" | "cashier" } | null>(null);
  const getAccounts = useServerFn(listLoginAccounts);
  const accounts = useQuery({ queryKey: ["login-accounts"], queryFn: () => getAccounts(), staleTime: 30_000 });
  const [role, setRole] = useState<"admin" | "cashier" | null>(null);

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
      const { token_hash } = await doPinLogin({ data: { pin: code, role: selectedRole, ...(selected ? { user_id: selected.user_id } : {}) } });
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
    <main className="named-login" dir="rtl">
      <div className="named-login-inner">
        <section className="named-login-side">
          <div className="inline-flex items-center gap-2 rounded-full border border-primary-foreground/20 bg-primary-foreground/10 px-4 py-1.5 text-xs">PREMIUM POS SYSTEM <span>•</span></div>
          <img src={business.logo} alt={business.name || "شعار النشاط"} className="business-logo" />
          <h1>{business.name || "المتألق الأولى"}</h1>
          <div className="named-login-info">{business.address && <span className="inline-flex items-center gap-1"><MapPin className="h-4 w-4" />{business.address}</span>}{(business.phone || business.extraPhone) && <span className="inline-flex flex-wrap items-center gap-2"><Phone className="h-4 w-4" /><span dir="ltr">{business.phone}</span><span dir="ltr">{business.extraPhone}</span></span>}</div>
          <p className="named-login-description">منظومة نقطة بيع متكاملة تعمل على جهازك. إدارة الفواتير وطباعة A5، الزبائن، الموظفين، المصروفات، والتقارير.</p>
          <div className="named-login-features mt-6 grid max-w-xl grid-cols-2 gap-3 text-sm">{[{Icon:Receipt,text:"فواتير وطباعة A5"},{Icon:DatabaseBackup,text:"نسخ احتياطي يومي تلقائي"},{Icon:Users,text:"مستخدمين بالاسم والصلاحيات"},{Icon:LockKeyhole,text:"قاعدة بيانات محلية آمنة"}].map(({Icon,text})=><div key={text} className="flex items-center justify-center gap-2 rounded-xl border border-primary-foreground/20 bg-primary-foreground/10 px-3 py-3 font-semibold"><Icon className="h-4 w-4" />{text}</div>)}</div>
        </section>
        <section className="named-login-sheet" aria-label="تسجيل الدخول">
          <img src={business.logo} alt="شعار النشاط" className="customer-logo" />
          <h2>أهلاً بعودتك</h2><p className="named-login-muted">اضغط على اسمك ثم أدخل رمزك</p>
          {accounts.isPending && <div className="flex h-24 items-center justify-center" role="status"><Loader2 className="animate-spin" /></div>}
          {accounts.isError && <div role="alert" className="py-3"><p className="mb-2 text-sm text-destructive">تعذّر قراءة الحسابات</p><Button variant="outline" onClick={()=>void accounts.refetch()}>إعادة المحاولة</Button></div>}
          <div className="named-login-users">{accounts.data?.map(account=><Button key={account.user_id} variant="outline" className="named-login-user" aria-pressed={selected?.user_id===account.user_id} disabled={pinBusy} onClick={()=>{setSelected(account);setRole(account.role);setPin("");}}><span className="named-login-avatar">{account.full_name.slice(0,1)}</span><span className="min-w-0 text-right"><span className="block break-words font-bold">{account.full_name}</span><small className="block">{account.role==="admin"?"مدير":"كاشير"}</small></span></Button>)}</div>
          {accounts.data?.length===0 && <p className="named-login-muted my-4">لا توجد حسابات برمز دخول؛ راجع المدير.</p>}
          <p className="text-center text-xs font-bold text-primary">{selected ? `مرحباً ${selected.full_name} — أدخل رمزك (6 أرقام)` : "اختر اسمك · رمز الدخول 6 أرقام"}</p>
          <div className="named-login-dots"><input aria-label="رمز الدخول" type="password" inputMode="numeric" autoComplete="off" maxLength={6} disabled={!selected||pinBusy} value={pin} onChange={e=>{if(pinBusy)return;const next=e.target.value.replace(/\D/g,"").slice(0,6);setPin(next);if(next.length===6&&role)void submitPin(next,role);}} className="absolute inset-0 z-10 h-full w-full opacity-0" />{Array.from({length:6},(_,i)=><span key={i} className={`named-login-dot ${pin.length>i?"filled":""}`} aria-hidden="true">{pin.length>i?"•":""}</span>)}</div>
          <div className="named-login-pad">{["1","2","3","4","5","6","7","8","9"].map(k=><Button key={k} variant="outline" onClick={()=>pressKey(k)} disabled={!selected||pinBusy}>{k}</Button>)}<Button variant="outline" onClick={()=>setPin("")} disabled={!selected||pinBusy} aria-label="مسح الرمز"><span className="text-sm">مسح</span></Button><Button variant="outline" onClick={()=>pressKey("0")} disabled={!selected||pinBusy}>0</Button><Button variant="outline" onClick={()=>setPin(p=>p.slice(0,-1))} disabled={!selected||pinBusy} aria-label="حذف الرقم الأخير"><Delete /></Button></div>
          <Button className="named-login-submit" disabled={!selected||pinBusy||pin.length!==6} onClick={()=>role&&void submitPin(pin,role)}>{pinBusy&&<Loader2 className="animate-spin" />}دخول</Button>
          {fpAvailable&&<Button variant="outline" className="mt-3 w-full" onClick={handleFingerprintLogin} disabled={fpBusy}>{fpBusy?<Loader2 className="animate-spin" />:<Fingerprint />}تسجيل الدخول ببصمة الجهاز</Button>}
          <p className="named-login-muted mt-3 flex items-center justify-center gap-1 text-xs"><ShieldCheck className="h-3 w-3" />بياناتك محفوظة محلياً بأمان</p>
        </section>
      </div>
      <footer className="named-login-footer"><div className="named-login-provider"><img src={mazayaAsset.url} alt="مزايا" /><p>صنع وتطوير بواسطة <b>libot</b> للبرمجيات والنظم</p></div><span className="named-login-support pr-36">الدعم الفني · <span dir="ltr">0914492424</span></span></footer>
    </main>
  );
}
