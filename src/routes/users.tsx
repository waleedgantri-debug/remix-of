import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Trash2, ShieldCheck, User as UserIcon, ScanLine } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { createNamedUser, updateUserName, deleteUser, listUsers, updateUserRole, updateCanScanQr } from "@/lib/users.functions";
import { Button } from "@/components/ui/button";
import { fmtDate } from "@/lib/format";

export const Route = createFileRoute("/users")({
  component: UsersPage,
  head: () => ({ meta: [{"title": "إدارة المستخدمين — المتألق الأولى لغسيل السجاد"}, {"name": "description", "content": "إدارة المستخدمين في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:title", "content": "إدارة المستخدمين — المتألق الأولى لغسيل السجاد"}, {"property": "og:description", "content": "إدارة المستخدمين في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),
});

function UsersPage() {
  const { t, lang } = useI18n();
  const { role, loading, user } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const list = useServerFn(listUsers);
  const create = useServerFn(createNamedUser);
  const rename = useServerFn(updateUserName);
  const upd = useServerFn(updateUserRole);
  const updScan = useServerFn(updateCanScanQr);
  const del = useServerFn(deleteUser);

  useEffect(() => {
    if (!loading && role !== "admin") navigate({ to: "/" });
  }, [loading, role, navigate]);

  const { data: users, isLoading } = useQuery({
    queryKey: ["users"],
    queryFn: () => list(),
    enabled: role === "admin",
  });

  const createMut = useMutation({
    mutationFn: (data: { pin: string; full_name: string; role: "admin" | "cashier" | "packer"; can_scan_qr: boolean }) =>
      create({ data }),
    onSuccess: () => { toast.success(lang === "fr" ? "Créé" : "تم"); qc.invalidateQueries({ queryKey: ["users"] }); setForm({ pin: "", full_name: "", role: "cashier", can_scan_qr: false }); },
    onError: (e: any) => toast.error(e.message),
  });
  const roleMut = useMutation({
    mutationFn: (v: { user_id: string; role: "admin" | "cashier" | "packer" }) => upd({ data: v }),
    onSuccess: () => { toast.success("OK"); qc.invalidateQueries({ queryKey: ["users"] }); },
    onError: (e: any) => toast.error(e.message),
  });
  const scanMut = useMutation({
    mutationFn: (v: { user_id: string; can_scan_qr: boolean }) => updScan({ data: v }),
    onSuccess: () => { toast.success("OK"); qc.invalidateQueries({ queryKey: ["users"] }); },
    onError: (e: any) => toast.error(e.message),
  });
  const delMut = useMutation({
    mutationFn: (user_id: string) => del({ data: { user_id } }),
    onSuccess: () => { toast.success(lang === "fr" ? "Supprimé" : "تم الحذف"); qc.invalidateQueries({ queryKey: ["users"] }); },
    onError: (e: any) => toast.error(e.message),
  });

  const [form, setForm] = useState({ pin: "", full_name: "", role: "cashier" as "admin" | "cashier" | "packer", can_scan_qr: false });

  if (role !== "admin") return null;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("user_management")}</h1>
      </div>

      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold"><Plus className="h-4 w-4" /> {t("add_user")}</h2>
        <form onSubmit={(e) => { e.preventDefault(); createMut.mutate(form); }} className="grid gap-3 sm:grid-cols-2">
          <input required placeholder={t("full_name")} value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className="rounded-md border bg-background px-3 py-2" />
          <input required type="password" minLength={6} maxLength={6} pattern="[0-9]{6}" inputMode="numeric" dir="ltr" placeholder="رمز الدخول (6 أرقام)" aria-label="رمز المستخدم الجديد" value={form.pin} onChange={(e) => setForm({ ...form, pin: e.target.value.replace(/\D/g, "").slice(0, 6) })} className="rounded-md border bg-background px-3 py-2" />
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as "admin" | "cashier" | "packer" })} className="rounded-md border bg-background px-3 py-2">
            <option value="cashier">{t("cashier")}</option>
            <option value="packer">عامل تجهيز</option>
            <option value="admin">{t("admin")}</option>
          </select>
          <label className="flex items-center gap-2 sm:col-span-2 text-sm">
            <input type="checkbox" checked={form.can_scan_qr} onChange={(e) => setForm({ ...form, can_scan_qr: e.target.checked })} />
            <ScanLine className="h-4 w-4" /> {t("can_scan_qr")}
          </label>
          <Button type="submit" disabled={createMut.isPending} className="sm:col-span-2 flex items-center justify-center gap-2 rounded-md bg-primary py-2.5 font-semibold text-primary-foreground disabled:opacity-60">
            {createMut.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            {t("add")}
          </Button>
        </form>
      </section>

      <section className="rounded-xl border bg-card p-5 shadow-sm">
        {isLoading ? (
          <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin" /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-start text-muted-foreground">
                  <th className="py-2 text-start">{t("name")}</th>
                  <th className="py-2 text-start">تعديل الاسم</th>
                  <th className="py-2 text-start">{t("role")}</th>
                  <th className="py-2 text-start">QR</th>
                  <th className="py-2 text-start">{t("date")}</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {(users ?? []).map((u: any) => (
                  <tr key={u.user_id} className="border-b last:border-0">
                    <td className="py-2 flex items-center gap-2">
                      {u.role === "admin" ? <ShieldCheck className="h-4 w-4 text-primary" /> : <UserIcon className="h-4 w-4 text-muted-foreground" />}
                      {u.full_name || "—"}
                      {u.user_id === user?.id && <span className="text-xs text-muted-foreground">({lang === "fr" ? "vous" : "أنت"})</span>}
                    </td>
                    <td className="py-2" dir="ltr"><Button size="sm" variant="outline" onClick={async () => { const name = window.prompt("اسم المستخدم", u.full_name || ""); if (!name?.trim()) return; try { await rename({ data: { user_id: u.user_id, full_name: name.trim() } }); await qc.invalidateQueries({ queryKey: ["users"] }); toast.success("تم حفظ الاسم"); } catch(e) { toast.error(e instanceof Error ? e.message : "تعذّر الحفظ"); } }}>تعديل الاسم</Button></td>
                    <td className="py-2">
                      <select value={u.role ?? "cashier"} disabled={u.user_id === user?.id} onChange={(e) => roleMut.mutate({ user_id: u.user_id, role: e.target.value as any })} className="rounded-md border bg-background px-2 py-1">
                        <option value="cashier">{t("cashier")}</option>
                        <option value="packer">عامل تجهيز</option>
                        <option value="admin">{t("admin")}</option>
                      </select>
                    </td>
                    <td className="py-2">
                      <label className="inline-flex cursor-pointer items-center">
                        <input
                          type="checkbox"
                          checked={!!u.can_scan_qr}
                          onChange={(e) => scanMut.mutate({ user_id: u.user_id, can_scan_qr: e.target.checked })}
                          className="peer sr-only"
                        />
                        <div className="relative h-5 w-9 rounded-full bg-muted transition peer-checked:bg-primary">
                          <div className="absolute top-0.5 start-0.5 h-4 w-4 rounded-full bg-white transition peer-checked:translate-x-4 rtl:peer-checked:-translate-x-4" />
                        </div>
                      </label>
                    </td>
                    <td className="py-2 text-muted-foreground">{fmtDate(u.created_at, lang)}</td>
                    <td className="py-2">
                      {u.user_id !== user?.id && (
                        <Button variant="ghost" size="icon" aria-label="حذف المستخدم" onClick={() => { if (confirm("حذف هذا الحساب؟")) delMut.mutate(u.user_id); }} className="rounded-md p-1.5 text-destructive hover:bg-destructive/10">
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
