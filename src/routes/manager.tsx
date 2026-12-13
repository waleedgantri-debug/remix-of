import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import {
  Shield,
  Loader2,
  AlertTriangle,
  XCircle,
  Trash2,
  Edit3,
  TrendingUp,
  ReceiptText,
  RefreshCw,
  Calendar as CalendarIcon,
  ChevronRight,
  ChevronLeft,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { fmtJOD } from "@/lib/format";
import { getManagerSummary, type ActivityEntry } from "@/lib/manager.functions";

export const Route = createFileRoute("/manager")({
  component: ManagerPage,
  head: () => ({ meta: [{"title": "حارس المدير — المتألق الأولى لغسيل السجاد"}, {"name": "description", "content": "حارس المدير في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:title", "content": "حارس المدير — المتألق الأولى لغسيل السجاد"}, {"property": "og:description", "content": "حارس المدير في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),
});

function fmtDateTime(s: string) {
  try {
    const d = new Date(s);
    const pad = (n: number) => String(n).padStart(2, "0");
    const date = `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
    const time = `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    return `${date} — ${time}`;
  } catch {
    return s;
  }
}

function relativeTime(s: string) {
  try {
    const diff = Date.now() - new Date(s).getTime();
    const sec = Math.floor(diff / 1000);
    if (sec < 60) return "قبل لحظات";
    const min = Math.floor(sec / 60);
    if (min < 60) return `قبل ${min} دقيقة`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `قبل ${hr} ساعة`;
    const day = Math.floor(hr / 24);
    return `قبل ${day} يوم`;
  } catch {
    return "";
  }
}

const actionMeta: Record<string, { label: string; icon: any; color: string }> = {
  invoice_cancelled: { label: "إلغاء فاتورة", icon: XCircle, color: "bg-amber-500/15 text-amber-700 dark:text-amber-300" },
  invoice_deleted: { label: "حذف فاتورة", icon: Trash2, color: "bg-red-500/15 text-red-700 dark:text-red-300" },
  invoice_amount_changed: { label: "تعديل مبلغ", icon: Edit3, color: "bg-blue-500/15 text-blue-700 dark:text-blue-300" },
  carpet_deleted: { label: "حذف سجادة", icon: Trash2, color: "bg-orange-500/15 text-orange-700 dark:text-orange-300" },
};

function todayLocalIso() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function shiftDate(iso: string, days: number) {
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + days);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function prettyDayLabel(iso: string) {
  const d = new Date(iso + "T00:00:00");
  const today = todayLocalIso();
  const yesterday = shiftDate(today, -1);
  if (iso === today) return "اليوم";
  if (iso === yesterday) return "أمس";
  return d.toLocaleDateString("ar", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function ManagerPage() {
  const { role, loading } = useAuth();
  const navigate = useNavigate();
  const fn = useServerFn(getManagerSummary);
  const [selectedDate, setSelectedDate] = useState<string>(() => todayLocalIso());
  const isToday = selectedDate === todayLocalIso();

  useEffect(() => {
    if (!loading && role !== "admin") navigate({ to: "/" });
  }, [loading, role, navigate]);

  const q = useQuery({
    queryKey: ["manager-summary", selectedDate],
    queryFn: () => fn({ data: { date: selectedDate } }),
    enabled: role === "admin",
    refetchInterval: isToday ? 30_000 : false,
  });

  if (role !== "admin" || (q.isLoading && !q.data)) {
    return (
      <div className="py-10 text-center">
        <Loader2 className="mx-auto h-6 w-6 animate-spin" />
      </div>
    );
  }

  const data = q.data;
  if (!data) return null;

  const alertsCount =
    data.today.cancelled + data.today.deleted + data.today.amount_changed + data.today.carpets_deleted;

  const dayLabel = prettyDayLabel(selectedDate);
  const canGoNext = selectedDate < todayLocalIso();

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          <Shield className="h-6 w-6 text-primary" /> حارس المدير
        </h1>
        <button
          onClick={() => q.refetch()}
          className="inline-flex items-center gap-1 rounded-md border bg-background px-3 py-1.5 text-xs hover:bg-accent"
        >
          <RefreshCw className="h-3.5 w-3.5" /> تحديث
        </button>
      </div>

      {/* Date selector */}
      <section className="rounded-xl border bg-card p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setSelectedDate(shiftDate(selectedDate, -1))}
            className="inline-flex items-center gap-1 rounded-md border bg-background px-2.5 py-1.5 text-xs hover:bg-accent"
            title="اليوم السابق"
          >
            <ChevronRight className="h-4 w-4" /> السابق
          </button>

          <label className="relative inline-flex flex-1 items-center gap-2 rounded-md border bg-background px-3 py-1.5 text-sm">
            <CalendarIcon className="h-4 w-4 text-primary" />
            <span className="font-semibold">{dayLabel}</span>
            <span className="ml-auto font-mono text-xs text-muted-foreground" dir="ltr">
              {selectedDate}
            </span>
            <input
              type="date"
              value={selectedDate}
              max={todayLocalIso()}
              onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
              className="absolute inset-0 cursor-pointer opacity-0"
            />
          </label>

          <button
            onClick={() => canGoNext && setSelectedDate(shiftDate(selectedDate, 1))}
            disabled={!canGoNext}
            className="inline-flex items-center gap-1 rounded-md border bg-background px-2.5 py-1.5 text-xs hover:bg-accent disabled:opacity-40"
            title="اليوم التالي"
          >
            التالي <ChevronLeft className="h-4 w-4" />
          </button>

          {!isToday && (
            <button
              onClick={() => setSelectedDate(todayLocalIso())}
              className="rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:opacity-90"
            >
              اليوم
            </button>
          )}
        </div>
      </section>

      {/* Day stats */}
      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <h2 className="mb-4 text-lg font-bold">ملخّص {dayLabel}</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard
            icon={<TrendingUp className="h-5 w-5" />}
            label="الإيراد"
            value={fmtJOD(data.today.revenue)}
            tone="emerald"
          />
          <StatCard
            icon={<ReceiptText className="h-5 w-5" />}
            label="الفواتير"
            value={String(data.today.invoices)}
            tone="blue"
          />
          <StatCard
            icon={<AlertTriangle className="h-5 w-5" />}
            label="التنبيهات"
            value={String(alertsCount)}
            tone={alertsCount > 0 ? "amber" : "muted"}
          />
          <StatCard
            icon={<XCircle className="h-5 w-5" />}
            label="الإلغاءات"
            value={String(data.today.cancelled)}
            tone={data.today.cancelled > 0 ? "red" : "muted"}
          />
        </div>

        {alertsCount > 0 && (
          <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200">
            ⚠️ يوجد {alertsCount} عملية حساسة في {dayLabel}. راجع السجل أدناه.
          </div>
        )}
      </section>

      {/* Activity log */}
      <section className="rounded-xl border bg-card p-5 shadow-sm">
        <h2 className="mb-3 text-lg font-bold">سجل العمليات الحساسة</h2>
        <p className="mb-4 text-xs text-muted-foreground">
          كل إلغاء، حذف، أو تعديل لمبلغ فاتورة يُسجَّل تلقائياً مع اسم الموظف والوقت. السجل دائم ولا يمكن لأحد تعديله أو حذفه.
        </p>

        {data.recent.length === 0 ? (
          <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
            ✅ لا توجد عمليات حساسة مسجّلة بعد
          </div>
        ) : (
          <ul className="space-y-2">
            {data.recent.map((e) => (
              <ActivityRow key={e.id} entry={e} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function StatCard({
  icon,
  label,
  value,
  tone,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  tone: "emerald" | "blue" | "amber" | "red" | "muted";
}) {
  const toneMap: Record<string, string> = {
    emerald: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 ring-emerald-500/20",
    blue: "bg-blue-500/10 text-blue-700 dark:text-blue-300 ring-blue-500/20",
    amber: "bg-amber-500/10 text-amber-700 dark:text-amber-300 ring-amber-500/20",
    red: "bg-red-500/10 text-red-700 dark:text-red-300 ring-red-500/20",
    muted: "bg-muted text-muted-foreground ring-border",
  };
  return (
    <div className={`rounded-xl p-3 ring-1 ${toneMap[tone]}`}>
      <div className="mb-1 flex items-center gap-1.5 text-xs font-medium opacity-80">
        {icon}
        {label}
      </div>
      <div className="text-xl font-bold tabular-nums">{value}</div>
    </div>
  );
}

function ActivityRow({ entry }: { entry: ActivityEntry }) {
  const meta = actionMeta[entry.action] ?? {
    label: entry.action,
    icon: AlertTriangle,
    color: "bg-muted text-foreground",
  };
  const Icon = meta.icon;
  return (
    <li className="flex items-start gap-3 rounded-lg border bg-background/50 p-3">
      <span className={`shrink-0 rounded-md p-2 ${meta.color}`}>
        <Icon className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{meta.label}</span>
          {entry.entity_label && <span className="text-sm text-muted-foreground">— {entry.entity_label}</span>}
          {entry.amount !== null && entry.amount !== undefined && (
            <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-bold tabular-nums">
              {fmtJOD(Math.abs(Number(entry.amount)))}
            </span>
          )}
        </div>
        <div className="mt-1 text-xs text-muted-foreground">
          بواسطة <b>{entry.user_name || "غير معروف"}</b>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-md bg-primary/10 px-2 py-1 font-mono font-semibold tabular-nums text-primary" dir="ltr">
            📅 {fmtDateTime(entry.created_at)}
          </span>
          <span className="text-muted-foreground">({relativeTime(entry.created_at)})</span>
        </div>
        {entry.reason && (
          <div className="mt-1 rounded-md bg-muted/60 px-2 py-1 text-xs">
            السبب: {entry.reason}
          </div>
        )}
      </div>
    </li>
  );
}
