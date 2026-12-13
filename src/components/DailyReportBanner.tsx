import { useEffect, useMemo, useRef, useState } from "react";
import { MessageCircle, CalendarClock, Download, Image as ImageIcon, Calendar as CalendarIcon, Printer } from "lucide-react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { getReportRange } from "@/lib/reports.functions";
import { getFinancialDetailsRange, type ExpenseItem, type AdvanceItem } from "@/lib/daily-report.functions";
import { fmtJOD, fmtNum } from "@/lib/format";

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function formatArabicDate(ymd: string) {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(y, (m ?? 1) - 1, d ?? 1);
  return dt.toLocaleDateString("ar", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

type ReportData = {
  date: string;
  date_label: string;
  revenue: number;
  expenses_total: number;
  advances_total: number;
  invoices_count: number;
  total_meters: number;
  net: number;
  business_name?: string | null;
  expenses: ExpenseItem[];
  expenses_by_category: { category: string; total: number }[];
  advances: AdvanceItem[];
};

function groupExpenses(expenses: ExpenseItem[]): { category: string; total: number; count: number }[] {
  const map = new Map<string, { total: number; count: number }>();
  for (const e of expenses) {
    const cur = map.get(e.category) ?? { total: 0, count: 0 };
    cur.total += e.amount;
    cur.count += 1;
    map.set(e.category, cur);
  }
  return Array.from(map.entries())
    .map(([category, v]) => ({ category, total: v.total, count: v.count }))
    .sort((a, b) => b.total - a.total);
}

function esc(v: unknown) {
  return String(v ?? "").replace(/[&<>"]/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string,
  );
}

function buildPrintHtml(s: ReportData) {
  const grouped = groupExpenses(s.expenses);
  const expRows = s.expenses.length
    ? s.expenses
        .map(
          (e) =>
            `<tr><td>${esc(e.category)}</td><td>${esc(e.description ?? "")}</td><td class="n">${fmtJOD(e.amount)}</td></tr>`,
        )
        .join("")
    : `<tr><td colspan="3" class="c">لا توجد مصروفات</td></tr>`;
  const groupRows = grouped
    .map(
      (g) =>
        `<tr><td>${esc(g.category)}${g.count > 1 ? ` (×${g.count})` : ""}</td><td class="n">${fmtJOD(g.total)}</td></tr>`,
    )
    .join("");
  const advRows = s.advances.length
    ? s.advances
        .map(
          (a) =>
            `<tr><td>${esc(a.employee_name)}</td><td>${esc(a.note ?? "")}</td><td class="n">${fmtJOD(a.amount)}</td></tr>`,
        )
        .join("")
    : `<tr><td colspan="3" class="c">لا توجد سلف</td></tr>`;

  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<title>تقرير المدير</title>
<style>
@page { size: A5; margin: 8mm; }
* { box-sizing: border-box; }
body { font-family: "Segoe UI", Tahoma, Arial, sans-serif; color:#000; margin:0; font-size:11pt; }
h1 { font-size:15pt; margin:0 0 2mm; text-align:center; }
.sub { text-align:center; font-size:10pt; margin-bottom:3mm; }
h2 { font-size:12pt; margin:4mm 0 1.5mm; border-bottom:1px solid #000; padding-bottom:1mm; }
table { width:100%; border-collapse:collapse; font-size:10pt; }
th, td { border:1px solid #444; padding:1.2mm 2mm; text-align:right; }
th { background:#eee; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
td.n { text-align:left; font-weight:700; white-space:nowrap; }
td.c { text-align:center; color:#555; }
.total { font-weight:800; }
.net { margin-top:4mm; font-size:13pt; font-weight:800; text-align:center; border:2px solid #000; padding:2mm; }
tr, table { page-break-inside:auto; }
</style></head><body>
<h1>${esc(s.business_name ?? "المتألق")}</h1>
<div class="sub">تقرير المدير — ${esc(s.date_label)}</div>

<h2>الملخص</h2>
<table>
<tr><td>الدخل المحصّل</td><td class="n">${fmtJOD(s.revenue)} د.ل</td></tr>
<tr><td>عدد الفواتير</td><td class="n">${s.invoices_count}</td></tr>
<tr><td>إجمالي الأمتار</td><td class="n">${fmtNum(s.total_meters)} م²</td></tr>
<tr><td>المصروفات</td><td class="n">${fmtJOD(s.expenses_total)} د.ل</td></tr>
<tr><td>سلف الرواتب</td><td class="n">${fmtJOD(s.advances_total)} د.ل</td></tr>
</table>

${groupRows ? `<h2>المصروفات حسب البند</h2><table><tr><th>البند</th><th>الإجمالي</th></tr>${groupRows}</table>` : ""}

<h2>تفاصيل المصروفات</h2>
<table><tr><th>البند</th><th>الوصف</th><th>المبلغ</th></tr>${expRows}
<tr class="total"><td colspan="2">الإجمالي</td><td class="n">${fmtJOD(s.expenses_total)} د.ل</td></tr></table>

<h2>سلف الرواتب</h2>
<table><tr><th>الموظف</th><th>ملاحظة</th><th>المبلغ</th></tr>${advRows}
<tr class="total"><td colspan="2">الإجمالي</td><td class="n">${fmtJOD(s.advances_total)} د.ل</td></tr></table>

<div class="net">صافي الدخل: ${fmtJOD(s.net)} د.ل<br><span style="font-size:9pt;font-weight:600">(الدخل − المصروفات − السلف)</span></div>
<script>window.onload = function(){ window.focus(); window.print(); }</script>
</body></html>`;
}

function buildMessage(s: ReportData) {
  const date = s.date_label;
  let msg =
    `📊 *التقرير اليومي* — ${s.business_name ?? "المتألق"}\n` +
    `📅 ${date}\n` +
    `━━━━━━━━━━━━━━\n` +
    `💰 الدخل المحصّل: ${fmtJOD(s.revenue)} د.ل\n` +
    `🧾 عدد الفواتير: ${s.invoices_count}\n` +
    `📐 إجمالي الأمتار: ${fmtNum(s.total_meters)} م²\n` +
    `💸 المصروفات: ${fmtJOD(s.expenses_total)} د.ل\n` +
    `👤 سلف الرواتب: ${fmtJOD(s.advances_total)} د.ل\n`;

  const groupedExp = groupExpenses(s.expenses);
  if (groupedExp.length > 0) {
    msg += `━━━━━━━━━━━━━━\n📝 *تفاصيل المصروفات:*\n`;
    for (const g of groupedExp) {
      const cnt = g.count > 1 ? ` (×${g.count})` : "";
      msg += `• ${g.category}${cnt}: ${fmtJOD(g.total)} د.ل\n`;
    }
  }

  if (s.advances.length > 0) {
    msg += `━━━━━━━━━━━━━━\n👤 *تفاصيل سلف الرواتب:*\n`;
    for (const a of s.advances) {
      const note = a.note ? ` — ${a.note}` : "";
      msg += `• ${a.employee_name}${note}: ${fmtJOD(a.amount)} د.ل\n`;
    }
  }

  msg += `━━━━━━━━━━━━━━\n🏦 *صافي الدخل: ${fmtJOD(s.net)} د.ل*\n(الدخل − المصروفات − السلف)`;
  return msg;
}

function normalizePhone(raw: string): string {
  return raw.replace(/[^\d]/g, "");
}

async function renderReportImage(s: ReportData): Promise<Blob> {
  const dpr = 2;
  const W = 800;
  const padding = 40;
  const lineH = 32;
  const expLines = groupExpenses(s.expenses).length;
  const advLines = s.advances.length;
  const baseH = 600;
  const H = baseH
    + (expLines > 0 ? 50 + expLines * lineH : 0)
    + (advLines > 0 ? 50 + advLines * lineH : 0);

  const canvas = document.createElement("canvas");
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(dpr, dpr);

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#065f46");
  bg.addColorStop(1, "#022c22");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  const r = 24;
  const cx = padding, cy = padding, cw = W - padding * 2, ch = H - padding * 2;
  ctx.moveTo(cx + r, cy);
  ctx.arcTo(cx + cw, cy, cx + cw, cy + ch, r);
  ctx.arcTo(cx + cw, cy + ch, cx, cy + ch, r);
  ctx.arcTo(cx, cy + ch, cx, cy, r);
  ctx.arcTo(cx, cy, cx + cw, cy, r);
  ctx.closePath();
  ctx.fill();

  ctx.direction = "rtl";
  ctx.textAlign = "right";
  const rightX = W - padding - 24;
  const leftX = padding + 24;
  let y = padding + 50;

  ctx.fillStyle = "#065f46";
  ctx.font = "bold 28px system-ui, -apple-system, sans-serif";
  ctx.fillText(`📊 التقرير اليومي`, rightX, y);
  y += 36;
  ctx.fillStyle = "#374151";
  ctx.font = "18px system-ui, -apple-system, sans-serif";
  ctx.fillText(s.business_name ?? "المتألق", rightX, y);
  y += 24;
  ctx.fillStyle = "#6b7280";
  ctx.font = "14px system-ui, -apple-system, sans-serif";
  ctx.fillText(s.date_label, rightX, y);
  y += 24;

  ctx.strokeStyle = "#e5e7eb";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(leftX, y);
  ctx.lineTo(rightX, y);
  ctx.stroke();
  y += 28;

  const row = (label: string, value: string, color: string) => {
    ctx.fillStyle = "#374151";
    ctx.font = "16px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(label, rightX, y);
    ctx.fillStyle = color;
    ctx.font = "bold 18px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(value, leftX, y);
    y += 32;
  };

  row("💰 الدخل المحصّل", `${fmtJOD(s.revenue)} د.ل`, "#059669");
  row("🧾 عدد الفواتير", String(s.invoices_count), "#2563eb");
  row("📐 إجمالي الأمتار", `${fmtNum(s.total_meters)} م²`, "#2563eb");
  row("💸 المصروفات", `${fmtJOD(s.expenses_total)} د.ل`, "#dc2626");
  row("👤 سلف الرواتب", `${fmtJOD(s.advances_total)} د.ل`, "#dc2626");

  if (s.expenses.length > 0) {
    y += 8;
    ctx.strokeStyle = "#e5e7eb";
    ctx.beginPath(); ctx.moveTo(leftX, y); ctx.lineTo(rightX, y); ctx.stroke();
    y += 24;
    ctx.fillStyle = "#991b1b";
    ctx.font = "bold 16px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "right";
    ctx.fillText("📝 تفاصيل المصروفات", rightX, y);
    y += 28;
    ctx.font = "14px system-ui, -apple-system, sans-serif";
    for (const g of groupExpenses(s.expenses)) {
      const cnt = g.count > 1 ? ` (×${g.count})` : "";
      ctx.fillStyle = "#374151";
      ctx.textAlign = "right";
      ctx.fillText(`• ${g.category}${cnt}`, rightX, y);
      ctx.fillStyle = "#dc2626";
      ctx.font = "bold 14px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(`${fmtJOD(g.total)} د.ل`, leftX, y);
      ctx.font = "14px system-ui, -apple-system, sans-serif";
      y += lineH;
    }
  }

  if (s.advances.length > 0) {
    y += 8;
    ctx.strokeStyle = "#e5e7eb";
    ctx.beginPath(); ctx.moveTo(leftX, y); ctx.lineTo(rightX, y); ctx.stroke();
    y += 24;
    ctx.fillStyle = "#7c2d12";
    ctx.font = "bold 16px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "right";
    ctx.fillText("👤 تفاصيل سلف الرواتب", rightX, y);
    y += 28;
    ctx.font = "14px system-ui, -apple-system, sans-serif";
    for (const a of s.advances) {
      const note = a.note ? ` — ${a.note}` : "";
      ctx.fillStyle = "#374151";
      ctx.textAlign = "right";
      ctx.fillText(`• ${a.employee_name}${note}`, rightX, y);
      ctx.fillStyle = "#dc2626";
      ctx.font = "bold 14px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText(`${fmtJOD(a.amount)} د.ل`, leftX, y);
      ctx.font = "14px system-ui, -apple-system, sans-serif";
      y += lineH;
    }
  }

  y += 8;
  ctx.strokeStyle = "#065f46";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(leftX, y); ctx.lineTo(rightX, y); ctx.stroke();
  y += 36;
  ctx.fillStyle = "#065f46";
  ctx.font = "bold 22px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "right";
  ctx.fillText("🏦 صافي الدخل", rightX, y);
  ctx.textAlign = "left";
  ctx.fillStyle = s.net >= 0 ? "#065f46" : "#dc2626";
  ctx.font = "bold 24px system-ui, -apple-system, sans-serif";
  ctx.fillText(`${fmtJOD(s.net)} د.ل`, leftX, y);

  return await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b!), "image/png", 0.95));
}

export function DailyReportBanner() {
  const [date, setDate] = useState<string>(todayStr());
  const [dateTo, setDateTo] = useState<string>(todayStr());
  const rangeFn = useServerFn(getReportRange);
  const detailsFn = useServerFn(getFinancialDetailsRange);

  const from = date <= dateTo ? date : dateTo;
  const to = date <= dateTo ? dateTo : date;
  const isRange = from !== to;

  const rangeQuery = useQuery({
    queryKey: ["daily-report-range", from, to],
    queryFn: () => rangeFn({ data: { from, to } }),
    staleTime: 30_000,
  });
  const detailsQuery = useQuery({
    queryKey: ["daily-report-details", from, to],
    queryFn: () => detailsFn({ data: { from, to } }),
    staleTime: 30_000,
  });

  const [settings, setSettings] = useState<{ manager_phone: string | null; business_name: string | null } | null>(null);
  const [sentToday, setSentToday] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem("daily_report_sent_at") === todayStr();
  });
  const [busy, setBusy] = useState(false);
  const imgRef = useRef<HTMLImageElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    supabase
      .from("business_settings")
      .select("manager_phone, business_name")
      .maybeSingle()
      .then(({ data }) => setSettings(data as never));
  }, []);

  const today = todayStr();
  const isToday = !isRange && date === today;
  const hour = new Date().getHours();
  const isReminderTime = hour >= 21;

  const r = rangeQuery.data;
  const d = detailsQuery.data;

  const advances_total = useMemo(
    () => (d?.advances ?? []).reduce((s, a) => s + Number(a.amount || 0), 0),
    [d],
  );

  if (!r) {
    return (
      <div className="rounded-xl border-2 border-border bg-card p-5 shadow-sm">
        <div className="flex items-center gap-2">
          <CalendarClock className="h-5 w-5 text-green-600 dark:text-green-400" />
          <h2 className="text-lg font-bold">التقرير اليومي للمدير</h2>
        </div>
        <div className="mt-3 text-sm text-muted-foreground">جارٍ التحميل…</div>
      </div>
    );
  }

  const phone = settings?.manager_phone ? normalizePhone(settings.manager_phone) : "";
  const net = Number(r.revenue ?? 0) - Number(r.expenses_total ?? 0) - advances_total;
  const report: ReportData = {
    date: from,
    date_label: isRange
      ? `من ${formatArabicDate(from)} إلى ${formatArabicDate(to)}`
      : formatArabicDate(from),
    revenue: Number(r.revenue ?? 0),
    expenses_total: Number(r.expenses_total ?? 0),
    advances_total,
    invoices_count: Number(r.invoices_count ?? 0),
    total_meters: Number(r.total_meters ?? 0),
    net,
    business_name: settings?.business_name,
    expenses: d?.expenses ?? [],
    expenses_by_category: d?.expenses_by_category ?? [],
    advances: d?.advances ?? [],
  };
  const message = buildMessage(report);
  const waUrl = phone
    ? `https://wa.me/${phone}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;

  const generateImage = async () => {
    setBusy(true);
    try {
      const blob = await renderReportImage(report);
      const url = URL.createObjectURL(blob);
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      setPreviewUrl(url);
      return blob;
    } finally {
      setBusy(false);
    }
  };

  const shareImage = async () => {
    const blob = await generateImage();
    const file = new File([blob], `daily-report-${date}.png`, { type: "image/png" });
    const nav = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
    if (nav.canShare && nav.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], text: message, title: "التقرير اليومي" });
        if (isToday) {
          localStorage.setItem("daily_report_sent_at", today);
          setSentToday(true);
        }
        return;
      } catch {
        // user cancelled
      }
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `daily-report-${date}.png`;
    a.click();
    window.open(waUrl, "_blank", "noopener");
    if (isToday) {
      localStorage.setItem("daily_report_sent_at", today);
      setSentToday(true);
    }
  };

  const onSendText = () => {
    if (isToday) {
      localStorage.setItem("daily_report_sent_at", today);
      setSentToday(true);
    }
  };

  const highlight = isToday && isReminderTime && !sentToday;

  return (
    <div
      className={`rounded-xl border-2 p-5 shadow-sm transition ${
        highlight
          ? "border-green-500/60 bg-gradient-to-br from-green-500/15 to-emerald-500/5"
          : "border-border bg-card"
      }`}
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <CalendarClock className="h-5 w-5 text-green-600 dark:text-green-400" />
          <h2 className="text-lg font-bold">التقرير اليومي للمدير</h2>
        </div>
        {isToday && sentToday && (
          <span className="rounded-full bg-green-500/15 px-3 py-1 text-xs font-semibold text-green-700 dark:text-green-300">
            تم الإرسال اليوم ✓
          </span>
        )}
        {highlight && (
          <span className="rounded-full bg-amber-500/20 px-3 py-1 text-xs font-bold text-amber-700 dark:text-amber-300">
            وقت التقرير! ⏰
          </span>
        )}
      </div>

      <div className="mb-4 rounded-lg border border-border bg-muted/40 p-3">
        <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <CalendarIcon className="h-3.5 w-3.5 text-primary" />
          اختر الفترة
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted-foreground">من</span>
          <input
            type="date"
            value={date}
            max={today}
            onChange={(e) => { if (e.target.value) setDate(e.target.value); }}
            className="rounded-md border bg-background px-3 py-2 text-sm"
          />
          <span className="text-xs text-muted-foreground">إلى</span>
          <input
            type="date"
            value={dateTo}
            max={today}
            onChange={(e) => { if (e.target.value) setDateTo(e.target.value); }}
            className="rounded-md border bg-background px-3 py-2 text-sm"
          />
          <button
            type="button"
            onClick={() => { setDate(today); setDateTo(today); }}
            disabled={isToday}
            className="rounded-md border px-3 py-2 text-xs hover:bg-accent disabled:opacity-50"
          >
            اليوم
          </button>
          <button
            type="button"
            onClick={() => {
              const dt = new Date(today);
              dt.setDate(dt.getDate() - 6);
              setDate(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`);
              setDateTo(today);
            }}
            className="rounded-md border px-3 py-2 text-xs hover:bg-accent"
          >
            آخر 7 أيام
          </button>
          <button
            type="button"
            onClick={() => {
              const dt = new Date(today);
              dt.setDate(dt.getDate() - 29);
              setDate(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`);
              setDateTo(today);
            }}
            className="rounded-md border px-3 py-2 text-xs hover:bg-accent"
          >
            آخر 30 يوم
          </button>
          <span className="text-xs text-muted-foreground">
            {isRange ? `من ${formatArabicDate(from)} إلى ${formatArabicDate(to)}` : formatArabicDate(from)}
          </span>
        </div>
      </div>

      <div className="mb-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        <Stat label="الدخل" value={`${fmtJOD(report.revenue)} د.ل`} tone="success" />
        <Stat label="الفواتير" value={String(report.invoices_count)} tone="primary" />
        <Stat label="الأمتار" value={`${fmtNum(report.total_meters)} م²`} tone="primary" />
        <Stat label="المصروفات" value={`${fmtJOD(report.expenses_total)} د.ل`} tone="destructive" />
        <Stat label="سلف الرواتب" value={`${fmtJOD(report.advances_total)} د.ل`} tone="destructive" />
        <Stat label="صافي الدخل" value={`${fmtJOD(net)} د.ل`} tone={net >= 0 ? "success" : "destructive"} />
      </div>

      {report.expenses.length > 0 && (
        <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 p-3 dark:border-rose-900/40 dark:bg-rose-950/30">
          <div className="mb-2 text-xs font-bold text-rose-700 dark:text-rose-300">
            📝 تفاصيل المصروفات
          </div>
          <ul className="space-y-1 text-sm">
            {groupExpenses(report.expenses).map((g, i) => (
              <li key={i} className="flex items-center justify-between gap-2">
                <span className="text-foreground">
                  <span className="font-semibold">{g.category}</span>
                  {g.count > 1 ? (
                    <span className="text-muted-foreground"> (×{g.count})</span>
                  ) : null}
                </span>
                <span className="font-bold tabular-nums text-rose-700 dark:text-rose-300">
                  {fmtJOD(g.total)} د.ل
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {report.advances.length > 0 && (
        <div className="mb-4 rounded-lg border border-orange-200 bg-orange-50 p-3 dark:border-orange-900/40 dark:bg-orange-950/30">
          <div className="mb-2 text-xs font-bold text-orange-700 dark:text-orange-300">
            👤 سلف الرواتب
          </div>
          <ul className="space-y-1 text-sm">
            {report.advances.map((a, i) => (
              <li key={i} className="flex items-center justify-between gap-2">
                <span className="text-foreground">
                  <span className="font-semibold">{a.employee_name}</span>
                  {a.note ? <span className="text-muted-foreground"> — {a.note}</span> : null}
                </span>
                <span className="font-bold tabular-nums text-orange-700 dark:text-orange-300">
                  {fmtJOD(a.amount)} د.ل
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={shareImage}
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-md bg-green-600 px-5 py-2.5 text-sm font-bold text-white shadow-md transition hover:bg-green-700 disabled:opacity-60"
        >
          <ImageIcon className="h-4 w-4" />
          {busy ? "جارٍ التحضير..." : "إرسال صورة على واتساب"}
        </button>
        <a
          href={waUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={onSendText}
          className="inline-flex items-center gap-2 rounded-md border border-green-600 px-4 py-2.5 text-sm font-semibold text-green-700 transition hover:bg-green-50 dark:text-green-300 dark:hover:bg-green-950/40"
        >
          <MessageCircle className="h-4 w-4" />
          نص فقط
        </a>
        <button
          type="button"
          onClick={generateImage}
          disabled={busy}
          className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2.5 text-xs text-muted-foreground transition hover:bg-muted"
        >
          <Download className="h-3.5 w-3.5" />
          معاينة
        </button>
        <button
          type="button"
          onClick={() => {
            const w = window.open("", "_blank", "width=760,height=900");
            if (!w) return;
            w.document.write(buildPrintHtml(report));
            w.document.close();
          }}
          className="inline-flex items-center gap-2 rounded-md border border-primary px-4 py-2.5 text-sm font-semibold text-primary transition hover:bg-primary/10"
        >
          <Printer className="h-4 w-4" />
          طباعة التقرير (A5)
        </button>
        {!phone && (
          <span className="text-xs text-amber-600 dark:text-amber-400">
            ⚠️ أضف رقم المدير من الإعدادات
          </span>
        )}
        {phone && (
          <span dir="ltr" className="text-xs text-muted-foreground">
            → {settings?.manager_phone}
          </span>
        )}
      </div>

      {previewUrl && (
        <div className="mt-4 overflow-hidden rounded-lg border border-border">
          <img ref={imgRef} src={previewUrl} alt="معاينة التقرير" className="w-full" />
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone: "success" | "primary" | "destructive" }) {
  const toneClass =
    tone === "success"
      ? "text-green-700 dark:text-green-300 bg-green-500/10"
      : tone === "destructive"
      ? "text-rose-700 dark:text-rose-300 bg-rose-500/10"
      : "text-blue-700 dark:text-blue-300 bg-blue-500/10";
  return (
    <div className={`rounded-lg px-3 py-2 ${toneClass}`}>
      <div className="text-[11px] font-medium opacity-80">{label}</div>
      <div className="text-base font-extrabold tabular-nums">{value}</div>
    </div>
  );
}
