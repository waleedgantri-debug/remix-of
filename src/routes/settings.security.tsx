import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { KeyRound, ShieldCheck, Save, Loader2, ArrowRight } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { listUsers, updateUserCredentials } from "@/lib/users.functions";
import { loginPinSchema } from "@/lib/access-rules";
import { Button } from "@/components/ui/button";
import { DesktopDataReset } from "@/components/DesktopDataReset";

export const Route = createFileRoute("/settings/security")({
  component: SecuritySettings,
  head: () => ({ meta: [
    { title: "رموز الدخول وكلمات المرور — منظومة مزايا" },
    { name: "description", content: "إدارة آمنة لرموز المدير والكاشير وكلمات مرور حسابات المنظومة." },
    { property: "og:title", content: "إعدادات الأمان — منظومة مزايا" },
    { property: "og:description", content: "إدارة رموز الدخول وكلمات مرور حسابات النشاط." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
});

type Account = { user_id: string; full_name: string | null; role: string | null };

function CredentialForm({ account }: { account: Account }) {
  const update = useServerFn(updateUserCredentials);
  const [pin, setPin] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"pin" | "password">("pin");
  const save = async () => {
    if (mode === "pin" && (!loginPinSchema.safeParse(pin).success || pin !== confirmation)) {
      return toast.error("أدخل 6 أرقام وتأكد من تطابق الرمز");
    }
    if (mode === "password" && (password.length < 8 || password !== passwordConfirmation)) {
      return toast.error("كلمة المرور 8 أحرف على الأقل، والتأكيد لازم يطابقها");
    }
    setBusy(true);
    try {
      await update({ data: { user_id: account.user_id, ...(mode === "pin" ? { pin } : { password }) } });
      setPin(""); setConfirmation(""); setPassword(""); setPasswordConfirmation("");
      toast.success("تم تحديث بيانات الدخول");
    } catch (error) { toast.error(error instanceof Error ? error.message : "تعذّر الحفظ"); }
    finally { setBusy(false); }
  };
  const inputClass = "w-full rounded-md border bg-background px-3 py-3 text-foreground";
  return <section className="border-b py-6 last:border-b-0">
    <div className="mb-4 flex items-center gap-3"><ShieldCheck className="h-6 w-6 text-primary" /><div>
      <h2 className="font-semibold">{account.full_name || "حساب مستخدم"}</h2>
      <p className="text-sm text-muted-foreground">{account.role === "admin" ? "المدير" : account.role === "cashier" ? "الكاشير" : "عامل تجهيز"}</p>
    </div></div>
    <div className="mb-4 flex gap-2" role="group" aria-label="نوع بيانات الدخول">
      <Button size="sm" variant={mode === "pin" ? "default" : "outline"} onClick={() => setMode("pin")} disabled={busy}><KeyRound />رمز الدخول</Button>
      <Button size="sm" variant={mode === "password" ? "default" : "outline"} onClick={() => setMode("password")} disabled={busy}>كلمة المرور</Button>
    </div>
    <form onSubmit={(event) => { event.preventDefault(); void save(); }} className="grid gap-4 sm:grid-cols-2">
      {mode === "pin" ? <>
        <label className="space-y-2 text-sm"><span>الرمز الجديد (6 أرقام)</span><input aria-label={`رمز ${account.full_name || account.user_id} الجديد`} required dir="ltr" type="password" inputMode="numeric" autoComplete="new-password" pattern="[0-9]{6}" maxLength={6} value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 6))} className={inputClass} /></label>
        <label className="space-y-2 text-sm"><span>تأكيد الرمز</span><input required dir="ltr" type="password" inputMode="numeric" autoComplete="new-password" pattern="[0-9]{6}" maxLength={6} value={confirmation} onChange={(event) => setConfirmation(event.target.value.replace(/\D/g, "").slice(0, 6))} className={inputClass} /></label>
      </> : <>
        <label className="space-y-2 text-sm"><span>كلمة المرور الجديدة</span><input required dir="ltr" type="password" autoComplete="new-password" minLength={8} maxLength={72} value={password} onChange={(event) => setPassword(event.target.value)} className={inputClass} /></label>
        <label className="space-y-2 text-sm"><span>تأكيد كلمة المرور</span><input required dir="ltr" type="password" autoComplete="new-password" minLength={8} maxLength={72} value={passwordConfirmation} onChange={(event) => setPasswordConfirmation(event.target.value)} className={inputClass} /></label>
      </>}
      <Button type="submit" disabled={busy} className="sm:col-span-2">{busy ? <Loader2 className="animate-spin" /> : <Save />}حفظ {mode === "pin" ? "الرمز" : "كلمة المرور"}</Button>
    </form>
  </section>;
}

function SecuritySettings() {
  const { role, loading } = useAuth();
  const list = useServerFn(listUsers);
  const accounts = useQuery({ queryKey: ["users"], queryFn: () => list(), enabled: role === "admin" });
  if (loading) return null;
  if (role !== "admin") return <p className="py-10 text-center text-muted-foreground">هذه الإعدادات متاحة للمدير فقط.</p>;
  return <div className="mx-auto max-w-2xl pb-28">
    <Button asChild variant="ghost" size="sm"><Link to="/settings/invoice"><ArrowRight />الإعدادات</Link></Button>
    <h1 className="mt-5 text-2xl font-bold">رموز الدخول وكلمات المرور</h1>
    {accounts.isPending && <Loader2 className="mx-auto my-8 animate-spin" />}
    {accounts.isError && <div className="py-6"><p className="mb-3 text-destructive">تعذّر جلب الحسابات</p><Button variant="outline" onClick={() => void accounts.refetch()}>إعادة المحاولة</Button></div>}
    {accounts.data?.map((account) => <CredentialForm key={account.user_id} account={account} />)}
    {accounts.data?.length === 0 && <p className="py-6 text-muted-foreground">لا توجد حسابات.</p>}
    <DesktopDataReset />
  </div>;
}
