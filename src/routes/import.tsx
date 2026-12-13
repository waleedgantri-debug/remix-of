import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Upload, Loader2, FileText, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import * as XLSX from "xlsx";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/import")({
  component: ImportPage,
  head: () => ({ meta: [{"title": "استيراد الأرشيف — المتألق الأولى لغسيل السجاد"}, {"name": "description", "content": "استيراد الأرشيف في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:title", "content": "استيراد الأرشيف — المتألق الأولى لغسيل السجاد"}, {"property": "og:description", "content": "استيراد الأرشيف في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),
});

type Row = {
  invoice_number: string;
  phone: string;
  name: string;
  status: "delivered" | "ready";
  excel_row: number;
};

function isGreenColor(rgb?: string): boolean {
  if (!rgb) return false;
  const hex = rgb.replace(/^#/, "").toLowerCase();
  const c = hex.length === 8 ? hex.slice(2) : hex;
  if (c.length !== 6) return false;
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  if (r > 240 && g > 240 && b > 240) return false;
  return g > 120 && g > r + 15 && g > b + 15;
}

function cellFillRgb(cell: any): string | undefined {
  if (!cell?.s) return undefined;
  return (
    cell.s.fgColor?.rgb ||
    cell.s.bgColor?.rgb ||
    cell.s.fill?.fgColor?.rgb ||
    cell.s.fill?.bgColor?.rgb
  );
}

async function parseWorkbook(file: File): Promise<Row[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array", cellStyles: true });
  const out: Row[] = [];
  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    const ref = ws["!ref"];
    if (!ref) continue;
    const range = XLSX.utils.decode_range(ref);
    for (let r = range.s.r; r <= range.e.r; r++) {
      const aRef = XLSX.utils.encode_cell({ r, c: 0 });
      const bRef = XLSX.utils.encode_cell({ r, c: 1 });
      const aCell: any = ws[aRef];
      const bCell: any = ws[bRef];
      const aRaw = String(aCell?.w ?? aCell?.v ?? "").trim();
      const bRaw = String(bCell?.w ?? bCell?.v ?? "").trim();
      const invoiceDigits = aRaw.replace(/\D/g, "");
      if (!invoiceDigits) continue;
      if (!/^\d/.test(aRaw)) continue;
      const bDigits = bRaw.replace(/\D/g, "");
      let phone = "";
      let name = "";
      if (bDigits.length >= 7) phone = bDigits.startsWith("0") ? bDigits : "0" + bDigits;
      else if (bRaw.length > 0) name = bRaw;
      const fg = cellFillRgb(aCell);
      const status: "delivered" | "ready" = isGreenColor(fg) ? "delivered" : "ready";
      out.push({ invoice_number: invoiceDigits, phone, name, status, excel_row: r + 1 });
    }
  }
  return out;
}

function parseCSV(text: string): Row[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const out: Row[] = [];
  const start = /^\d/.test((lines[0] || "").split(",")[0].trim()) ? 0 : 1;
  for (let i = start; i < lines.length; i++) {
    const parts = lines[i].split(",").map((p) => p.trim().replace(/^"|"$/g, ""));
    const invoice_number = String(parts[0] ?? "").trim().replace(/\D/g, "");
    const bRaw = String(parts[1] ?? "").trim();
    if (!invoice_number) continue;
    const bDigits = bRaw.replace(/\D/g, "");
    let phone = "";
    let name = "";
    if (bDigits.length >= 7) phone = bDigits;
    else if (bRaw.length > 0) name = bRaw;
    out.push({ invoice_number, phone, name, status: "ready", excel_row: i + 1 });
  }
  return out;
}

function ImportPage() {
  const { t, lang } = useI18n();
  const { role, loading } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const [progress, setProgress] = useState(0);
  const [totalRows, setTotalRows] = useState(0);
  const [processed, setProcessed] = useState(0);
  const [stage, setStage] = useState<string>("");
  const [pending, setPending] = useState<File | null>(null);

  useEffect(() => { if (!loading && role !== "admin") navigate({ to: "/" }); }, [loading, role, navigate]);

  const handleFile = async (file: File) => {
    setBusy(true); setDone(null); setProgress(0); setProcessed(0); setTotalRows(0); setStage("");
    try {
      setStage("قراءة الملف...");
      setProgress(5);
      const isXlsx = /\.xlsx?$/i.test(file.name) || file.type.includes("sheet") || file.type.includes("excel");
      const rows = isXlsx ? await parseWorkbook(file) : parseCSV(await file.text());
      if (rows.length === 0) throw new Error(lang === "fr" ? "Fichier vide" : "الملف فارغ أو الأعمدة غير موجودة");
      setTotalRows(rows.length);
      setProgress(10);

      const CHUNK = 500;
      let inserted = 0;
      let updated = 0;
      let skipped = 0;
      let doneRows = 0;
      const bump = (n = 1) => {
        doneRows += n;
        setProcessed(doneRows);
        const pct = 15 + Math.round((doneRows / Math.max(rows.length, 1)) * 85);
        setProgress(Math.min(pct, 100));
      };

      // 1) Lookup existing legacy_imports by original_number, then match phone client-side
      setStage("البحث عن الفواتير الموجودة...");
      const origNumbers = Array.from(new Set(rows.map((r) => r.invoice_number)));
      const existingMap = new Map<string, { invoice_id: string; status: string }>();
      const tempRows: { original_number: string; phone: string; invoice_id: string }[] = [];
      for (let i = 0; i < origNumbers.length; i += CHUNK) {
        const slice = origNumbers.slice(i, i + CHUNK);
        const { data, error } = await supabase
          .from("legacy_imports" as any)
          .select("original_number, phone, invoice_id")
          .in("original_number", slice);
        if (error) throw new Error(`legacy lookup: ${error.message}`);
        for (const row of (data ?? []) as any[]) tempRows.push(row);
      }
      const invoiceIds = Array.from(new Set(tempRows.map((r) => r.invoice_id)));
      const statusById = new Map<string, string>();
      for (let i = 0; i < invoiceIds.length; i += CHUNK) {
        const slice = invoiceIds.slice(i, i + CHUNK);
        const { data, error } = await supabase
          .from("invoices")
          .select("id, status")
          .in("id", slice);
        if (error) throw new Error(`invoices status lookup: ${error.message}`);
        for (const r of (data ?? []) as any[]) statusById.set(r.id, r.status);
      }
      for (const row of tempRows) {
        const key = `${row.original_number}|${row.phone || ""}`;
        existingMap.set(key, { invoice_id: row.invoice_id, status: statusById.get(row.invoice_id) ?? "" });
      }

      // 2) Classify
      const toUpdateDelivered: string[] = [];
      const newRows: { row: Row; idx: number }[] = [];
      rows.forEach((r, idx) => {
        const key = `${r.invoice_number}|${r.phone || ""}`;
        const existing = existingMap.get(key);
        if (existing) {
          if (r.status === "delivered" && existing.status !== "delivered" && existing.status !== "cancelled") {
            toUpdateDelivered.push(existing.invoice_id);
          } else {
            skipped++;
          }
          bump();
        } else {
          newRows.push({ row: r, idx });
        }
      });

      // 3) Apply updates in batches
      if (toUpdateDelivered.length > 0) {
        setStage("تحديث الفواتير المُسلَّمة...");
        const nowIso = new Date().toISOString();
        for (let i = 0; i < toUpdateDelivered.length; i += CHUNK) {
          const slice = toUpdateDelivered.slice(i, i + CHUNK);
          const { error } = await supabase
            .from("invoices")
            .update({ status: "delivered", delivered_at: nowIso, payment_status: "paid" })
            .in("id", slice);
          if (error) throw new Error(`update: ${error.message}`);
          updated += slice.length;
        }
      }

      // 4) Insert new rows
      if (newRows.length > 0) {
        setStage("إضافة الفواتير الجديدة...");
        const uniquePhones = new Set<string>();
        const nameOnlyRows: { idx: number; name: string }[] = [];
        const noContactRows: { idx: number }[] = [];
        newRows.forEach(({ row: r, idx }) => {
          if (r.phone) uniquePhones.add(r.phone);
          else if (r.name) nameOnlyRows.push({ idx, name: r.name });
          else noContactRows.push({ idx });
        });

        const keyToCustomerId = new Map<string, string>();

        const phoneList = Array.from(uniquePhones);
        for (let i = 0; i < phoneList.length; i += CHUNK) {
          const slice = phoneList.slice(i, i + CHUNK);
          const { data, error } = await supabase.from("customers").select("id,phone").in("phone", slice);
          if (error) throw new Error(`customers lookup: ${error.message}`);
          for (const c of data ?? []) keyToCustomerId.set(`p:${(c as any).phone}`, (c as any).id);
        }
        const newPhones = phoneList.filter((p) => !keyToCustomerId.has(`p:${p}`));
        const phonePayload = newPhones.map((p) => ({ phone: p, name: lang === "fr" ? "Client archive" : "زبون أرشيف" }));
        for (let i = 0; i < phonePayload.length; i += CHUNK) {
          const slice = phonePayload.slice(i, i + CHUNK);
          const { data, error } = await supabase.from("customers").insert(slice).select("id,phone");
          if (error) throw new Error(`customers (phone): ${error.message}`);
          for (const c of data ?? []) keyToCustomerId.set(`p:${(c as any).phone}`, (c as any).id);
        }

        const rand = () => Math.random().toString(36).slice(2, 10);
        const namePayload = nameOnlyRows.map((nr) => ({
          phone: `legacy-${nr.idx}-${Date.now().toString(36)}-${rand()}`,
          name: nr.name,
        }));
        for (let i = 0; i < namePayload.length; i += CHUNK) {
          const slice = namePayload.slice(i, i + CHUNK);
          const sliceIdxs = nameOnlyRows.slice(i, i + CHUNK).map((nr) => nr.idx);
          const { data, error } = await supabase.from("customers").insert(slice).select("id,phone");
          if (error) throw new Error(`customers (name): ${error.message}`);
          (data ?? []).forEach((c, k) => keyToCustomerId.set(`n:${sliceIdxs[k]}`, (c as any).id));
        }

        // Rows with no phone & no name: create synthetic customer per row
        const noPayload = noContactRows.map((nr) => ({
          phone: `legacy-${nr.idx}-${Date.now().toString(36)}-${rand()}`,
          name: lang === "fr" ? "Client archive" : "زبون أرشيف",
        }));
        for (let i = 0; i < noPayload.length; i += CHUNK) {
          const slice = noPayload.slice(i, i + CHUNK);
          const sliceIdxs = noContactRows.slice(i, i + CHUNK).map((nr) => nr.idx);
          const { data, error } = await supabase.from("customers").insert(slice).select("id,phone");
          if (error) throw new Error(`customers (none): ${error.message}`);
          (data ?? []).forEach((c, k) => keyToCustomerId.set(`x:${sliceIdxs[k]}`, (c as any).id));
        }

        type InvBuild = { payload: any; original: string; phone: string };
        const invBuild: InvBuild[] = [];
        newRows.forEach(({ row: r, idx }) => {
          const num = Number(r.invoice_number);
          if (!Number.isFinite(num) || num <= 0) { skipped++; bump(); return; }
          const cid = r.phone
            ? keyToCustomerId.get(`p:${r.phone}`)
            : r.name
              ? keyToCustomerId.get(`n:${idx}`)
              : keyToCustomerId.get(`x:${idx}`);
          if (!cid) { skipped++; bump(); return; }
          const isDelivered = r.status === "delivered";
          invBuild.push({
            phone: r.phone || "",
            original: r.invoice_number,
            payload: {
              customer_id: cid,
              invoice_number: num,
              payment_method: "on_delivery",
              payment_status: isDelivered ? "paid" : "unpaid",
              total_amount: 0,
              total_meters: 0,
              is_legacy: true,
              status: r.status,
              delivered_at: isDelivered ? new Date().toISOString() : null,
              ready_at: new Date().toISOString(),
              excel_row: r.excel_row,
            },
          });
        });

        for (let i = 0; i < invBuild.length; i += CHUNK) {
          const slice = invBuild.slice(i, i + CHUNK);
          const { data, error } = await supabase
            .from("invoices")
            .insert(slice.map((s) => s.payload) as any)
            .select("id,invoice_number,customer_id");
          if (error) throw new Error(`invoices: ${error.message}`);
          const ins = data ?? [];
          inserted += ins.length;
          const legacyPayload = ins.map((row: any, k: number) => ({
            phone: slice[k]?.phone || "",
            original_number: slice[k]?.original || String(row.invoice_number),
            invoice_id: row.id,
          }));
          if (legacyPayload.length > 0) {
            await supabase.from("legacy_imports" as any).insert(legacyPayload as any);
          }
          bump(slice.length);
        }
      }

      setProgress(100);
      setStage("اكتمل");
      setDone(inserted + updated);
      toast.success(`مُضافة: ${inserted} — مُحدَّثة: ${updated} — مُتخطّاة: ${skipped}`);
    } catch (e: any) {
      console.error(e);
      toast.error(e.message || "تعذر الاستيراد");
      setStage(`خطأ: ${e.message}`);
    } finally {
      setBusy(false);
    }
  };

  if (role !== "admin") return null;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <h1 className="text-2xl font-bold">{t("import_title")}</h1>
      <p className="text-sm text-muted-foreground">{t("import_hint")}</p>

      <div className="rounded-xl border-2 border-amber-400 bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950/20 dark:text-amber-200">
        <div className="flex items-start gap-2">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-bold">تنبيه — دمج ذكي</p>
            <p>سيتم إضافة الفواتير الجديدة وتحديث الفواتير التي تغيّر لونها للأخضر إلى "تم التسليم" فقط. الفواتير المُسلَّمة مسبقاً داخل المنظومة لن تتأثر، ولن يُحذف أي شيء.</p>
          </div>
        </div>
      </div>

      <div className="rounded-xl border-2 border-dashed bg-card p-10 text-center">
        <FileText className="mx-auto mb-3 h-12 w-12 text-muted-foreground" />
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-primary px-5 py-3 font-bold text-primary-foreground hover:opacity-90">
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Upload className="h-5 w-5" />}
          {busy ? "جارٍ المعالجة..." : "اختر ملف الإكسل (.xlsx)"}
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            disabled={busy}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) { setPending(f); handleFile(f); }
              e.currentTarget.value = "";
            }}
          />
        </label>
        {pending && <p className="mt-3 text-xs text-muted-foreground">{pending.name}</p>}
      </div>

      {busy && (
        <div className="rounded-xl border bg-card p-4 space-y-2">
          <div className="flex justify-between text-sm">
            <span className="font-bold">{stage}</span>
            <span>{processed} / {totalRows}</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
            <div className="h-full bg-primary transition-all" style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}

      {done !== null && !busy && (
        <div className="rounded-xl border-2 border-green-500 bg-green-50 p-4 text-sm text-green-900 dark:bg-green-950/20 dark:text-green-200">
          ✅ اكتمل الاستيراد — تم معالجة {done} فاتورة.
        </div>
      )}

      <div className="rounded-xl border bg-muted/30 p-4 text-sm">
        <p className="font-bold mb-1">شروط القراءة (مرجعية):</p>
        <ul className="list-disc ps-5 space-y-1 text-xs">
          <li>العمود (A): رقم الفاتورة — لون <b>أخضر</b> = تم التسليم، <b>أبيض</b> = جاهزة للاستلام.</li>
          <li>العمود (B): رقم الهاتف أو اسم الزبون.</li>
          <li>المطابقة بـ (رقم الفاتورة + الهاتف) لتفادي اللبس عند تكرار الأرقام.</li>
          <li>الفواتير المُسلَّمة مسبقاً داخل المنظومة لن تتأثر بأي تغيير في الملف.</li>
        </ul>
      </div>
    </div>
  );
}
