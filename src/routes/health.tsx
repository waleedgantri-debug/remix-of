import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import {
  Activity, Database, HardDrive, ShieldCheck, AlertTriangle, CheckCircle2,
  RefreshCcw, Clock, FileText, Users, Package, Loader2, TrendingUp,
} from "lucide-react";
import { getSystemHealth } from "@/lib/health.functions";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/health")({
  head: () => ({ meta: [{"title": "صحة النظام — المتألق الأولى لغسيل السجاد"}, {"name": "description", "content": "صحة النظام في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:title", "content": "صحة النظام — المتألق الأولى لغسيل السجاد"}, {"property": "og:description", "content": "صحة النظام في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),
  component: HealthPage,
});

function formatBytes(b: number) {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  if (b < 1024 * 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)} MB`;
  return `${(b / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

function timeSince(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "الآن";
  if (m < 60) return `قبل ${m} دقيقة`;
  const h = Math.floor(m / 60);
  if (h < 24) return `قبل ${h} ساعة`;
  const d = Math.floor(h / 24);
  return `قبل ${d} يوم`;
}

// Lovable Cloud free monthly quota
const CLOUD_FREE_USD = 25;
const AI_FREE_USD = 1;
// Storage limits (rough free tier)
const FREE_STORAGE_GB = 5;

function HealthPage() {
  const { role } = useAuth();
  const navigate = useNavigate();
  const fetchHealth = useServerFn(getSystemHealth);

  useEffect(() => {
    if (role && role !== "admin") navigate({ to: "/" });
  }, [role, navigate]);

  const { data, isLoading, isFetching, refetch, error } = useQuery({
    queryKey: ["system-health"],
    queryFn: () => fetchHealth(),
    refetchInterval: 60_000,
  });

  if (role !== "admin") return null;

  if (isLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-6 text-center">
        <AlertTriangle className="mx-auto h-10 w-10 text-destructive" />
        <h2 className="mt-3 text-lg font-bold">تعذر فحص النظام</h2>
        <p className="mt-1 text-sm text-muted-foreground">{(error as Error)?.message ?? "خطأ غير معروف"}</p>
        <button onClick={() => refetch()} className="mt-4 rounded-md bg-primary px-4 py-2 text-primary-foreground">
          إعادة المحاولة
        </button>
      </div>
    );
  }

  const dbOk = data.database.ok;
  const lastBackup = data.backup.last;
  const backupHours = lastBackup
    ? Math.floor((Date.now() - new Date(lastBackup.created_at).getTime()) / 3600_000)
    : Infinity;
  const backupOk = lastBackup && backupHours < 36 && lastBackup.status === "success";

  const storageGb = data.storage.totalBackupBytes / 1024 / 1024 / 1024;
  const storagePct = Math.min(100, (storageGb / FREE_STORAGE_GB) * 100);

  // Estimate monthly Cloud cost — rough: ~$0.01 per 1000 rows + storage
  const totalRows =
    data.activity.invoicesTotal + data.activity.customersTotal + data.activity.carpetsTotal;
  const estimatedMonthlyUsd = Math.max(0.3, totalRows * 0.00001 + storageGb * 0.5);
  const cloudPct = Math.min(100, (estimatedMonthlyUsd / CLOUD_FREE_USD) * 100);

  const overallOk = dbOk && backupOk && cloudPct < 80 && storagePct < 80;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="overflow-hidden rounded-2xl bg-gradient-primary p-6 text-white shadow-luxe">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Activity className="h-6 w-6" />
              <h1 className="text-2xl font-bold">صحة النظام</h1>
            </div>
            <p className="mt-1 text-sm text-white/80">
              فحص شامل لقاعدة البيانات والنسخ الاحتياطية واستهلاك السعة
            </p>
          </div>
          <button
            onClick={() => refetch()}
            disabled={isFetching}
            className="flex items-center gap-2 rounded-full bg-white/15 px-4 py-2 text-sm text-white ring-1 ring-white/25 transition hover:bg-white/25 disabled:opacity-50"
          >
            <RefreshCcw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
            تحديث
          </button>
        </div>

        <div className={`mt-5 inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold ${
          overallOk ? "bg-emerald-500/20 ring-1 ring-emerald-300/40" : "bg-amber-500/20 ring-1 ring-amber-300/40"
        }`}>
          {overallOk ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
          {overallOk ? "كل شيء يعمل بشكل طبيعي" : "يحتاج انتباهك"}
        </div>

        <div className="mt-3 text-xs text-white/70">
          <Clock className="mr-1 inline h-3 w-3" />
          آخر فحص: {timeSince(data.checkedAt)} · زمن الاستجابة {data.responseTimeMs}ms
        </div>
      </div>

      {/* 4 critical health cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <HealthCard
          icon={Database}
          title="قاعدة البيانات"
          ok={dbOk}
          value={dbOk ? "تعمل" : "متوقفة"}
          detail={`زمن الاستجابة: ${data.database.latencyMs}ms`}
        />
        <HealthCard
          icon={ShieldCheck}
          title="آخر نسخة احتياطية"
          ok={!!backupOk}
          value={lastBackup ? timeSince(lastBackup.created_at) : "لا توجد"}
          detail={
            lastBackup
              ? `${formatBytes(lastBackup.size_bytes)} · ${lastBackup.kind === "manual" ? "يدوية" : "تلقائية"}`
              : "أنشئ نسخة الآن"
          }
          warn={!lastBackup || backupHours > 24}
        />
        <HealthCard
          icon={HardDrive}
          title="مساحة التخزين"
          ok={storagePct < 80}
          value={`${storageGb.toFixed(2)} GB`}
          detail={`${storagePct.toFixed(0)}% من ${FREE_STORAGE_GB} GB`}
          progress={storagePct}
        />
        <HealthCard
          icon={TrendingUp}
          title="استهلاك Cloud الشهري"
          ok={cloudPct < 80}
          value={`$${estimatedMonthlyUsd.toFixed(2)}`}
          detail={`${cloudPct.toFixed(0)}% من $${CLOUD_FREE_USD} مجاني`}
          progress={cloudPct}
        />
      </div>

      {/* Activity today */}
      <div className="rounded-2xl border bg-card p-5 shadow-sm">
        <h2 className="mb-4 flex items-center gap-2 text-base font-bold">
          <FileText className="h-4 w-4 text-primary" />
          نشاط النظام
        </h2>
        <div className="grid gap-3 sm:grid-cols-3">
          <StatTile label="فواتير اليوم" value={data.activity.invoicesToday} accent="emerald" />
          <StatTile label="قيد المعالجة" value={data.activity.processingCount} accent="amber" />
          <StatTile label="جاهز للاستلام" value={data.activity.readyCount} accent="sky" />
          <StatTile label="إجمالي الفواتير" value={data.activity.invoicesTotal} icon={FileText} />
          <StatTile label="عدد الزبائن" value={data.activity.customersTotal} icon={Users} />
          <StatTile label="عدد السجاد" value={data.activity.carpetsTotal} icon={Package} />
        </div>
      </div>

      {/* Recommendations */}
      <div className="rounded-2xl border border-primary/20 bg-primary/5 p-5">
        <h2 className="mb-3 flex items-center gap-2 text-base font-bold text-primary">
          <CheckCircle2 className="h-4 w-4" />
          توصيات
        </h2>
        <ul className="space-y-2 text-sm">
          {!backupOk && (
            <li className="flex gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              <span>آخر نسخة احتياطية {lastBackup ? `قديمة (${backupHours} ساعة)` : "غير موجودة"}. أنشئ واحدة الآن من <button onClick={() => navigate({ to: "/settings/backup" })} className="font-bold text-primary underline">صفحة النسخ الاحتياطية</button></span>
            </li>
          )}
          {storagePct > 70 && (
            <li className="flex gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              <span>مساحة التخزين تجاوزت 70%. احذف النسخ القديمة جداً للحفاظ على المساحة.</span>
            </li>
          )}
          {cloudPct > 70 && (
            <li className="flex gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              <span>اقتربت من حد Cloud المجاني ({cloudPct.toFixed(0)}%). فكّر بترقية الباقة أو أرشفة بيانات قديمة.</span>
            </li>
          )}
          {!data.backup.autoDailyEnabled && (
            <li className="flex gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              <span>النسخ الاحتياطي اليومي التلقائي مُعطّل. يُنصح بتفعيله.</span>
            </li>
          )}
          {overallOk && (
            <li className="flex gap-2">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>كل شيء على ما يرام. استمر بمراجعة هذه الصفحة كل صباح.</span>
            </li>
          )}
        </ul>
      </div>
    </div>
  );
}

function HealthCard({
  icon: Icon, title, ok, value, detail, progress, warn,
}: {
  icon: any; title: string; ok: boolean; value: string; detail: string;
  progress?: number; warn?: boolean;
}) {
  const status = ok ? "ok" : warn ? "warn" : "bad";
  const color =
    status === "ok"
      ? "border-emerald-200 bg-emerald-50/50"
      : status === "warn"
      ? "border-amber-200 bg-amber-50/50"
      : "border-red-200 bg-red-50/50";
  const iconColor =
    status === "ok" ? "text-emerald-600 bg-emerald-100"
    : status === "warn" ? "text-amber-600 bg-amber-100"
    : "text-red-600 bg-red-100";

  return (
    <div className={`rounded-2xl border p-4 shadow-sm ${color}`}>
      <div className="flex items-start justify-between">
        <div className={`grid h-10 w-10 place-items-center rounded-xl ${iconColor}`}>
          <Icon className="h-5 w-5" />
        </div>
        {ok ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <AlertTriangle className="h-4 w-4 text-amber-600" />}
      </div>
      <div className="mt-3 text-xs font-medium text-muted-foreground">{title}</div>
      <div className="mt-1 text-xl font-bold">{value}</div>
      <div className="mt-1 text-[11px] text-muted-foreground">{detail}</div>
      {typeof progress === "number" && (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-black/5">
          <div
            className={`h-full transition-all ${progress > 80 ? "bg-red-500" : progress > 60 ? "bg-amber-500" : "bg-emerald-500"}`}
            style={{ width: `${progress}%` }}
          />
        </div>
      )}
    </div>
  );
}

function StatTile({
  label, value, icon: Icon, accent,
}: { label: string; value: number; icon?: any; accent?: "emerald" | "amber" | "sky" }) {
  const accentClass =
    accent === "emerald" ? "text-emerald-700 bg-emerald-50 border-emerald-200"
    : accent === "amber" ? "text-amber-700 bg-amber-50 border-amber-200"
    : accent === "sky" ? "text-sky-700 bg-sky-50 border-sky-200"
    : "text-foreground bg-muted/30 border-border";
  return (
    <div className={`flex items-center justify-between rounded-xl border p-3 ${accentClass}`}>
      <div className="flex items-center gap-2">
        {Icon && <Icon className="h-4 w-4 opacity-70" />}
        <span className="text-xs font-medium">{label}</span>
      </div>
      <span className="text-lg font-bold">{value.toLocaleString("ar-EG")}</span>
    </div>
  );
}
