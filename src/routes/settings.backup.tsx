import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Loader2, Download, DatabaseBackup, ShieldCheck, RefreshCw, ArrowLeft, Upload, AlertTriangle, Cloud, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { useQuery } from "@tanstack/react-query";
import { useServerFn, createClientOnlyFn } from "@tanstack/react-start";
import { DesktopBackupSettings } from "@/components/DesktopBackupSettings";
import { useAuth } from "@/lib/auth";
import {
  createBackup,
  listBackups,
  getBackupDownloadUrl,
  getBackupSettings,
  setBackupSettings,
  restoreBackup,
} from "@/lib/backup.functions";
import { backupNowToDrive, listDriveBackups, getInvoicesForXlsx } from "@/lib/drive-backup.functions";



export const Route = createFileRoute("/settings/backup")({
  component: BackupSettings,
  head: () => ({ meta: [{"title": "النسخ الاحتياطي — المتألق الأولى لغسيل السجاد"}, {"name": "description", "content": "النسخ الاحتياطي في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:title", "content": "النسخ الاحتياطي — المتألق الأولى لغسيل السجاد"}, {"property": "og:description", "content": "النسخ الاحتياطي في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),
});

function fmtBytes(n: number) {
  if (!n) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(1)} ${units[i]}`;
}

function fmtDate(s: string) {
  try { return new Date(s).toLocaleString("ar-LY"); } catch { return s; }
}

function BackupSettings() {
  const { role, loading } = useAuth();
  const [desktop, setDesktop] = useState<boolean | null>(null);
  useEffect(() => { let active = true; void fetch('/__desktop/available').then(r => r.ok ? r.json() : null).then(value => { if (active) setDesktop(value?.desktop === true); }).catch(() => { if(active) setDesktop(false); }); return () => { active = false; }; }, []);
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [autoEnabled, setAutoEnabled] = useState(true);
  const [savingToggle, setSavingToggle] = useState(false);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const createFn = useServerFn(createBackup);
  const listFn = useServerFn(listBackups);
  const urlFn = useServerFn(getBackupDownloadUrl);
  const getSettingsFn = useServerFn(getBackupSettings);
  const setSettingsFn = useServerFn(setBackupSettings);
  const restoreFn = useServerFn(restoreBackup);
  const driveBackupFn = useServerFn(backupNowToDrive);
  const listDriveFn = useServerFn(listDriveBackups);
  const xlsxFn = useServerFn(getInvoicesForXlsx);

  const [driveBusy, setDriveBusy] = useState(false);
  const [xlsxBusy, setXlsxBusy] = useState(false);

  useEffect(() => { if (!loading && role !== "admin") navigate({ to: "/" }); }, [loading, role, navigate]);

  const logs = useQuery({
    queryKey: ["backup-logs"],
    queryFn: () => listFn(),
    enabled: role === "admin" && desktop === false,
  });

  const settings = useQuery({
    queryKey: ["backup-settings"],
    queryFn: () => getSettingsFn(),
    enabled: role === "admin" && desktop === false,
  });

  const driveList = useQuery({
    queryKey: ["drive-backups"],
    queryFn: () => listDriveFn(),
    enabled: role === "admin" && desktop === false,
  });

  useEffect(() => {
    if (settings.data) setAutoEnabled(!!(settings.data as any).auto_daily_enabled);
  }, [settings.data]);

  const runDriveBackup = async () => {
    setDriveBusy(true);
    try {
      const res = await driveBackupFn();
      toast.success(`تم رفع النسخة إلى Google Drive (${(res.bytes / 1024).toFixed(0)} KB)`);
      driveList.refetch();
      logs.refetch();
    } catch (e: any) {
      toast.error(e?.message || "فشل الرفع إلى Google Drive");
    } finally {
      setDriveBusy(false);
    }
  };

  const downloadXlsx = async () => {
    setXlsxBusy(true);
    try {
      const res = await xlsxFn();
      const build = createClientOnlyFn(async () => {
        const m = await import("@/lib/invoices-xlsx.client");
        return m.buildInvoicesXlsxBlob;
      });
      const fn = await build();
      if (!fn) throw new Error("Client only");
      const blob = fn(res.rows as any);
      const url = URL.createObjectURL(blob);
      const ts = new Date().toISOString().slice(0, 10);
      triggerDownload(url, `murooj-invoices-${ts}.xlsx`);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast.success(`تم تنزيل ملف Excel (${res.count} فاتورة)`);
    } catch (e: any) {
      toast.error(e?.message || "فشل تنزيل Excel");
    } finally {
      setXlsxBusy(false);
    }
  };




  const triggerDownload = (url: string, filename: string) => {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.target = "_blank";
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const runManualBackup = async () => {
    setBusy(true);
    try {
      const res = await createFn({ data: { kind: "manual" } });
      triggerDownload(res.url, res.path);
      toast.success("تم إنشاء نسخة احتياطية جديدة");
      logs.refetch();
    } catch (e: any) {
      toast.error(e?.message || "فشل إنشاء النسخة");
    } finally {
      setBusy(false);
    }
  };

  const downloadExisting = async (id: string, path: string | null) => {
    try {
      const res = await urlFn({ data: { id } });
      triggerDownload(res.url, path || `backup-${id}.json`);
    } catch (e: any) {
      toast.error(e?.message || "فشل التحميل");
    }
  };

  const toggleAuto = async (val: boolean) => {
    setAutoEnabled(val);
    setSavingToggle(true);
    try {
      await setSettingsFn({ data: { auto_daily_enabled: val } });
      toast.success("تم الحفظ");
    } catch (e: any) {
      toast.error(e?.message || "فشل الحفظ");
      setAutoEnabled(!val);
    } finally {
      setSavingToggle(false);
    }
  };

  const onPickFile = (f: File | null) => {
    if (!f) { setRestoreFile(null); return; }
    const okExt = /\.(json|xlsx?)$/i.test(f.name);
    if (!okExt) { toast.error("الرجاء اختيار ملف JSON أو Excel"); return; }
    if (f.size > 50 * 1024 * 1024) { toast.error("حجم الملف يتجاوز 50MB"); return; }
    setRestoreFile(f);
  };

  const parseFile = async (file: File): Promise<any> => {
    const text = await file.text();
    if (/\.json$/i.test(file.name)) {
      try { return JSON.parse(text); } catch { throw new Error("ملف JSON غير صالح"); }
    }
    throw new Error("ملفات Excel غير مدعومة حالياً. يرجى استخدام ملف JSON الذي تم تنزيله من هذا النظام.");
  };

  const doRestore = async () => {
    if (!restoreFile) return;
    setRestoring(true);
    try {
      const parsed = await parseFile(restoreFile);
      if (!parsed?.tables || typeof parsed.tables !== "object") {
        throw new Error("بنية الملف غير صحيحة: لا يحتوي على tables");
      }
      const res = await restoreFn({ data: { payload: { tables: parsed.tables } } });
      const total = Object.values(res.restored as Record<string, number>).reduce((a, b) => a + b, 0);
      toast.success(`تمت الاستعادة بنجاح (${total} سجل)`);
      setConfirmOpen(false);
      setRestoreFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      logs.refetch();
    } catch (e: any) {
      toast.error(e?.message || "فشلت عملية الاستعادة");
    } finally {
      setRestoring(false);
    }
  };

  if (desktop === null) return null;
  if (desktop) return <DesktopBackupSettings />;
  if (role !== "admin") {
    return <div className="py-10 text-center"><Loader2 className="mx-auto h-6 w-6 animate-spin" /></div>;
  }

  const rows = (logs.data as any[]) ?? [];

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <DatabaseBackup className="h-6 w-6 text-primary" /> النسخ الاحتياطي للنظام
        </h1>
        <Link to="/settings/invoice" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> الإعدادات
        </Link>
      </div>

      {/* Auto backup toggle */}
      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <ShieldCheck className="h-5 w-5 text-emerald-600" /> النسخ الاحتياطي اليومي التلقائي
            </h2>
            <p className="text-sm text-muted-foreground">
              يحافظ النظام على نسخة احتياطية يومية كاملة لقاعدة البيانات على خوادم Lovable Cloud.
              يمكن استعادة أي نسخة عند الحاجة من لوحة الإدارة.
            </p>
          </div>
          <label className="relative inline-flex cursor-pointer items-center">
            <input
              type="checkbox"
              className="peer sr-only"
              checked={autoEnabled}
              onChange={(e) => toggleAuto(e.target.checked)}
              disabled={savingToggle}
            />
            <div className="h-7 w-12 rounded-full bg-muted transition peer-checked:bg-primary" />
            <div className="absolute start-0.5 top-0.5 h-6 w-6 rounded-full bg-background shadow transition peer-checked:translate-x-5 rtl:peer-checked:-translate-x-5" />
          </label>
        </div>
      </section>

      {/* Google Drive backup */}
      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <Cloud className="h-5 w-5 text-sky-600" /> النسخ إلى Google Drive
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              نسخة كاملة (JSON) + ملف Excel للفواتير تُرفع يومياً الساعة 2 صباحاً إلى مجلد "المتألق - نسخ احتياطية".
              تُحفظ آخر 14 نسخة تلقائياً ويُحذف الأقدم.
            </p>
          </div>
          <button
            onClick={runDriveBackup}
            disabled={driveBusy}
            className="shrink-0 inline-flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-sm font-bold text-white shadow-sm transition hover:opacity-90 disabled:opacity-60"
          >
            {driveBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            ارفع الآن
          </button>
        </div>

        {(driveList.data as any)?.error ? (
          <div className="rounded-md bg-amber-50 p-3 text-xs text-amber-800 ring-1 ring-amber-200">
            تعذّر قراءة Drive: {(driveList.data as any).error}
          </div>
        ) : null}

        <div className="mt-3 rounded-lg border bg-background/50">
          <div className="border-b px-3 py-2 text-xs font-medium text-muted-foreground">
            النسخ الموجودة في Google Drive ({((driveList.data as any)?.files ?? []).length})
          </div>
          {driveList.isLoading ? (
            <div className="p-4 text-center"><Loader2 className="mx-auto h-4 w-4 animate-spin" /></div>
          ) : ((driveList.data as any)?.files ?? []).length === 0 ? (
            <div className="p-4 text-center text-xs text-muted-foreground">لا توجد نسخ بعد — اضغط "ارفع الآن"</div>
          ) : (
            <ul className="divide-y text-sm">
              {((driveList.data as any).files as any[]).slice(0, 6).map((f) => (
                <li key={f.id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium">{f.name}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {fmtDate(f.createdTime)} · {fmtBytes(Number(f.size || 0))}
                    </div>
                  </div>
                  {f.webViewLink && (
                    <a
                      href={f.webViewLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-[11px] hover:bg-accent"
                    >
                      <ExternalLink className="h-3 w-3" /> فتح
                    </a>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Manual backup */}
      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <h2 className="mb-1 text-lg font-bold">نسخة احتياطية يدوية</h2>
        <p className="mb-4 text-sm text-muted-foreground">
          يقوم النظام بتجميع كل بيانات المنظومة الحالية (الفواتير، الأرشيف، الحسابات، سجلات الـ SMS، الإعدادات)
          وتنزيلها على جهازك كملف JSON.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={runManualBackup}
            disabled={busy}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-5 py-3 text-base font-bold text-primary-foreground shadow-sm transition hover:opacity-90 disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Download className="h-5 w-5" />}
            نسخة JSON كاملة
          </button>
          <button
            onClick={downloadXlsx}
            disabled={xlsxBusy}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-base font-bold text-white shadow-sm transition hover:opacity-90 disabled:opacity-60"
          >
            {xlsxBusy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Download className="h-5 w-5" />}
            تنزيل Excel للفواتير
          </button>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          ملف Excel يحتوي: رقم الفاتورة، رقم الهاتف، القيمة، حالة الدفع. الصف الأخضر = مستلمة، الأبيض = غير مستلمة.
        </p>

      </section>

      {/* Restore */}
      <section className="rounded-xl border border-destructive/30 bg-destructive/5 p-5 shadow-sm">
        <h2 className="mb-1 flex items-center gap-2 text-lg font-bold text-destructive">
          <AlertTriangle className="h-5 w-5" /> استرجاع البيانات من نسخة احتياطية
        </h2>
        <p className="mb-4 text-sm text-muted-foreground">
          ارفع ملف نسخة احتياطية تم تنزيله سابقاً من هذا النظام (بصيغة JSON).
          سيتم استبدال كافة البيانات الحالية بمحتوى الملف. هذه العملية متاحة للمدير العام فقط.
        </p>

        <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border bg-background/50 p-6 text-center transition hover:bg-background">
          <Upload className="h-8 w-8 text-muted-foreground" />
          <span className="text-sm font-medium">
            {restoreFile ? restoreFile.name : "اضغط لاختيار ملف النسخة الاحتياطية"}
          </span>
          <span className="text-xs text-muted-foreground">
            {restoreFile ? fmtBytes(restoreFile.size) : "JSON · حد أقصى 50MB"}
          </span>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => onPickFile(e.target.files?.[0] ?? null)}
          />
        </label>

        <button
          onClick={() => setConfirmOpen(true)}
          disabled={!restoreFile || restoring}
          className="mt-4 inline-flex items-center justify-center gap-2 rounded-xl bg-destructive px-5 py-3 text-base font-bold text-destructive-foreground shadow-sm transition hover:opacity-90 disabled:opacity-50"
        >
          {restoring ? <Loader2 className="h-5 w-5 animate-spin" /> : <Upload className="h-5 w-5" />}
          استعادة النظام الآن
        </button>
      </section>

      {/* Logs table */}
      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-bold">سجل النسخ الاحتياطية</h2>
          <button
            onClick={() => logs.refetch()}
            className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-xs hover:bg-accent"
          >
            <RefreshCw className="h-3.5 w-3.5" /> تحديث
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-start text-xs text-muted-foreground">
                <th className="p-2 text-start">التاريخ</th>
                <th className="p-2 text-start">النوع</th>
                <th className="p-2 text-start">الحجم</th>
                <th className="p-2 text-start">الحالة</th>
                <th className="p-2"></th>
              </tr>
            </thead>
            <tbody>
              {logs.isLoading ? (
                <tr><td colSpan={5} className="p-6 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin" /></td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={5} className="p-6 text-center text-muted-foreground">لا توجد نسخ بعد</td></tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className="border-b last:border-0 hover:bg-muted/40">
                    <td className="p-2 tabular-nums">{fmtDate(r.created_at)}</td>
                    <td className="p-2">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${r.kind === "auto" ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-blue-500/15 text-blue-700 dark:text-blue-300"}`}>
                        {r.kind === "auto" ? "تلقائية" : "يدوية"}
                      </span>
                    </td>
                    <td className="p-2 tabular-nums">{fmtBytes(Number(r.file_size_bytes || 0))}</td>
                    <td className="p-2">
                      <span className={`text-xs ${r.status === "success" ? "text-emerald-600" : "text-red-600"}`}>
                        {r.status === "success" ? "ناجحة" : r.status}
                      </span>
                    </td>
                    <td className="p-2 text-end">
                      {r.storage_path ? (
                        <button
                          onClick={() => downloadExisting(r.id, r.storage_path)}
                          className="inline-flex items-center gap-1 rounded-md border bg-background px-2 py-1 text-xs font-medium hover:bg-accent"
                        >
                          <Download className="h-3.5 w-3.5" /> تحميل النسخة
                        </button>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => !restoring && setConfirmOpen(false)}>
          <div className="w-full max-w-md rounded-2xl border bg-card p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center gap-2 text-destructive">
              <AlertTriangle className="h-6 w-6" />
              <h3 className="text-lg font-bold">تأكيد الاستعادة</h3>
            </div>
            <p className="mb-2 text-sm">
              سيتم استبدال <b>جميع البيانات الحالية</b> (الفواتير، الأرشيف، الحسابات، سجلات SMS، الإعدادات)
              بمحتوى الملف:
            </p>
            <p className="mb-4 rounded-md bg-muted px-3 py-2 text-sm font-medium break-all">
              {restoreFile?.name}
            </p>
            <p className="mb-5 text-xs text-muted-foreground">
              سيتم تلقائياً حفظ نسخة احتياطية من البيانات الحالية قبل الاستعادة (في سجل النسخ بحالة "قبل الاستعادة")
              حتى تتمكن من التراجع عند الحاجة.
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setConfirmOpen(false)}
                disabled={restoring}
                className="rounded-md border bg-background px-4 py-2 text-sm font-medium hover:bg-accent disabled:opacity-50"
              >
                إلغاء
              </button>
              <button
                onClick={doRestore}
                disabled={restoring}
                className="inline-flex items-center gap-2 rounded-md bg-destructive px-4 py-2 text-sm font-bold text-destructive-foreground hover:opacity-90 disabled:opacity-60"
              >
                {restoring ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                نعم، استعادة الآن
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
