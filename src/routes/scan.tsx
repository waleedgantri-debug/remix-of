import { createFileRoute, useSearch } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";
import { CheckCircle2, AlertCircle, Loader2, Receipt, Camera } from "lucide-react";

import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { z } from "zod";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { markCarpetReady } from "@/lib/scan.functions";
import { useServerFn } from "@tanstack/react-start";

export const Route = createFileRoute("/scan")({
  head: () => ({ meta: [{"title": "مسح السجاد — المتألق الأولى لغسيل السجاد"}, {"name": "description", "content": "مسح السجاد في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:title", "content": "مسح السجاد — المتألق الأولى لغسيل السجاد"}, {"property": "og:description", "content": "مسح السجاد في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),
  component: ScanPage,
  validateSearch: z.object({ c: z.string().uuid().optional() }),
});

type Pending = { carpetId: string; invoiceId: string; invoiceNumber: number; carpetTypeName: string; customerName: string; phone: string; totalAmount: number; depositAmount: number; paymentStatus: string; quantity: number; pricingMode: "per_sqm" | "per_unit" | "per_meter"; length: number; width: number } | null;

type PendingInvoice = {
  id: string;
  invoice_number: number;
  customers: { name: string };
  carpets: { id: string; status: string }[];
};

function ScanPage() {
  const { t, lang } = useI18n();
  const { role, canScanQr } = useAuth();
  const allowed = role === "admin" || canScanQr;
  const markReady = useServerFn(markCarpetReady);

  const search = useSearch({ from: "/scan" });
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  const [lastOk, setLastOk] = useState<{ name: string; invoice: number; size: string } | null>(null);
  const [pendingInvoices, setPendingInvoices] = useState<PendingInvoice[]>([]);
  const [shelfLocation, setShelfLocation] = useState("");

  const [scanning, setScanning] = useState(false);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const containerId = "qr-reader";
  const lastIdRef = useRef<string>("");

  const loadPending = async () => {
    const { data } = await supabase
      .from("invoices")
      .select("id, invoice_number, customers(name), carpets(id,status)")
      .eq("status", "processing")
      .order("created_at", { ascending: false })
      .limit(50);
    setPendingInvoices((data as any) ?? []);
  };

  const fetchCarpet = async (carpetId: string) => {
    if (busy || carpetId === lastIdRef.current) return;
    lastIdRef.current = carpetId;
    setBusy(true);
    try {
      const { data: c } = await supabase
        .from("carpets")
        .select("id,status,carpet_type_name,invoice_id,quantity,pricing_mode,length,width, invoices(id,invoice_number,total_amount,deposit_amount,payment_status, customers(name,phone))")
        .eq("id", carpetId)
        .maybeSingle();
      if (!c) { toast.error(lang === "fr" ? "Tapis inconnu" : "سجادة غير معروفة"); return; }
      if (c.status === "ready_for_delivery" || c.status === "delivered") {
        toast.info(lang === "fr" ? "Déjà prêt" : "معلّمة بالفعل");
        return;
      }
      const inv: any = c.invoices;
      setPending({
        carpetId,
        invoiceId: inv?.id ?? "",
        invoiceNumber: inv?.invoice_number ?? 0,
        carpetTypeName: c.carpet_type_name ?? "—",
        customerName: inv?.customers?.name ?? "",
        phone: inv?.customers?.phone ?? "",
        totalAmount: Number(inv?.total_amount ?? 0),
        depositAmount: Number(inv?.deposit_amount ?? 0),
        paymentStatus: inv?.payment_status ?? "unpaid",
        quantity: Number((c as any).quantity ?? 1),
        pricingMode: ((c as any).pricing_mode ?? "per_sqm") as "per_sqm" | "per_unit" | "per_meter",
        length: Number((c as any).length ?? 0),
        width: Number((c as any).width ?? 0),
      });
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setTimeout(() => { lastIdRef.current = ""; }, 1500);
      setBusy(false);
    }
  };

  const pickInvoice = async (inv: PendingInvoice) => {
    const target = inv.carpets.find((c) => c.status === "received");
    if (target) await fetchCarpet(target.id);
    else toast.info(lang === "fr" ? "Aucun tapis à marquer" : "كل السجاد جاهز بالفعل");
  };

  const confirmSize = async (size: "large" | "small") => {
    if (!pending) return;
    setBusy(true);
    try {
      await markReady({
        data: {
          carpetId: pending.carpetId,
          size,
          shelfLocation: size === "large" ? shelfLocation.trim() || undefined : undefined,
        },
      });

      setLastOk({ name: pending.customerName, invoice: pending.invoiceNumber, size });
      toast.success(t("status_ready"));
      setPending(null);
      setShelfLocation("");
      loadPending();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setBusy(false);
    }
  };

  const startScan = async () => {
    setScanning(true); setLastOk(null);
    try {
      const scanner = new Html5Qrcode(containerId);
      scannerRef.current = scanner;
      await scanner.start(
        { facingMode: "environment" },
        { fps: 30, qrbox: { width: 280, height: 280 }, aspectRatio: 1.0 },
        (decoded) => {
          let id = decoded.trim();
          try { const u = new URL(decoded); const c = u.searchParams.get("c"); if (c) id = c; } catch {}
          fetchCarpet(id);
        },
        () => {},
      );
    } catch (e) {
      console.error(e);
      toast.error(lang === "fr" ? "Caméra refusée" : "تعذر فتح الكاميرا");
      setScanning(false);
    }
  };

  const stopScan = async () => {
    try { await scannerRef.current?.stop(); await scannerRef.current?.clear(); } catch {}
    scannerRef.current = null;
    setScanning(false);
  };

  useEffect(() => () => { stopScan(); }, []);

  useEffect(() => {
    if (allowed) loadPending();
    if (search.c && allowed) fetchCarpet(search.c);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.c, allowed]);

  if (!allowed) {
    return (
      <div className="mx-auto max-w-md rounded-xl border bg-card p-6 text-center">
        <AlertCircle className="mx-auto h-8 w-8 text-destructive" />
        <h2 className="mt-3 text-lg font-bold">{lang === "fr" ? "Accès refusé" : "غير مصرح"}</h2>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md space-y-4">
      <h1 className="text-2xl font-bold">{lang === "fr" ? "Marquer comme prêt" : "تجهيز القطعة"}</h1>

      {/* Camera scanner */}
      <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
        <div id={containerId} className={scanning ? "aspect-square bg-black" : "hidden"} />
        <div className="p-4">
          {!scanning ? (
            <button onClick={startScan} className="flex w-full items-center justify-center gap-2 rounded-xl bg-primary py-4 text-lg font-bold text-primary-foreground hover:opacity-90">
              <Camera className="h-5 w-5" /> {t("scan_start")}
            </button>
          ) : (
            <button onClick={stopScan} className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-destructive py-4 text-lg font-bold text-destructive hover:bg-destructive/10">
              {t("scan_stop")}
            </button>
          )}
        </div>
      </div>

      {busy && <div className="flex justify-center"><Loader2 className="h-5 w-5 animate-spin" /></div>}

      {/* Pending invoices list */}
      <section className="rounded-xl border bg-card p-4">
        <h2 className="mb-3 text-base font-bold">{t("ready_to_scan")}</h2>
        {pendingInvoices.length === 0 ? (
          <p className="py-3 text-center text-sm text-muted-foreground">{t("no_pending")}</p>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {pendingInvoices.map((inv) => (
              <button
                key={inv.id}
                onClick={() => pickInvoice(inv)}
                className="flex items-center gap-2 rounded-lg border-2 bg-background p-3 text-start hover:border-primary active:scale-95"
              >
                <Receipt className="h-4 w-4 text-primary" />
                <div>
                  <div className="text-base font-bold tabular-nums">#{inv.invoice_number}</div>
                  <div className="truncate text-xs text-muted-foreground">{inv.customers?.name}</div>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {pending && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-card p-5 shadow-2xl">
            <h3 className="mb-1 text-center text-lg font-bold">#{pending.invoiceNumber}</h3>
            <p className="mb-1 text-center text-sm text-muted-foreground">{pending.carpetTypeName} — {pending.customerName}</p>
            <p className="mb-4 text-center text-base font-bold">
              {pending.pricingMode === "per_unit"
                ? `العدد: ${pending.quantity} قطعة`
                : `المقاس: ${pending.length} × ${pending.width} م`}
            </p>

            <div className="mb-3 grid grid-cols-2 gap-3">
              <button onClick={() => confirmSize("small")} disabled={busy} className="rounded-2xl border-4 border-blue-500 bg-blue-50 py-10 text-3xl font-black text-blue-700 hover:bg-blue-100 active:scale-95">
                {t("size_small")}
              </button>
              <button onClick={() => confirmSize("large")} disabled={busy} className="rounded-2xl border-4 border-orange-500 bg-orange-50 py-10 text-3xl font-black text-orange-700 hover:bg-orange-100 active:scale-95">
                {t("size_large")}
              </button>
            </div>
            <input
              value={shelfLocation}
              onChange={(e) => setShelfLocation(e.target.value)}
              placeholder={t("shelf_location")}
              className="mb-2 w-full rounded-lg border bg-background px-3 py-2 text-sm"
            />
            <button onClick={() => { setPending(null); setShelfLocation(""); }} className="w-full py-2 text-xs text-muted-foreground">
              {t("cancel")}
            </button>
          </div>
        </div>
      )}

      {lastOk && (
        <div className="flex items-start gap-3 rounded-lg border-2 border-success bg-success/10 p-4 text-success">
          <CheckCircle2 className="h-6 w-6 shrink-0" />
          <div>
            <div className="font-bold">#{lastOk.invoice} — {t("status_ready")}</div>
            <div className="text-sm">{lastOk.name} · {lastOk.size === "large" ? t("size_large") : t("size_small")}</div>
          </div>
        </div>
      )}
    </div>
  );
}
