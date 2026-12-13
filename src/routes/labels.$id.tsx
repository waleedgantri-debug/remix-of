import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Printer, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { fmtNum } from "@/lib/format";

export const Route = createFileRoute("/labels/$id")({
  head: () => ({ meta: [{"title": "ملصقات السجاد — المتألق الأولى لغسيل السجاد"}, {"name": "description", "content": "ملصقات السجاد في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:title", "content": "ملصقات السجاد — المتألق الأولى لغسيل السجاد"}, {"property": "og:description", "content": "ملصقات السجاد في منظومة المتألق الأولى لغسيل السجاد."}, {"property": "og:type", "content": "website"}, {"name": "twitter:card", "content": "summary"}] }),
  component: LabelsPage,
});

type Carpet = {
  id: string;
  carpet_type_name: string;
  length: number;
  width: number;
  quantity: number;
  pricing_mode: "per_sqm" | "per_unit" | "per_meter";
};

function LabelsPage() {
  const { id } = Route.useParams();
  const [carpets, setCarpets] = useState<Carpet[]>([]);
  const [customer, setCustomer] = useState<{ name: string; phone: string; invoice_number: number } | null>(null);
  const [qrs, setQrs] = useState<Record<string, string>>({});

  useEffect(() => {
    (async () => {
      const { data: inv } = await supabase
        .from("invoices")
        .select("invoice_number, customers(name,phone), carpets(id,carpet_type_name,length,width,quantity,pricing_mode)")
        .eq("id", id)
        .single();
      if (!inv) return;
      const c = (inv.customers as unknown) as { name: string; phone: string };
      setCustomer({ name: c.name, phone: c.phone, invoice_number: inv.invoice_number });
      const list = (inv.carpets as Carpet[]) ?? [];
      setCarpets(list);
      const entries: (readonly [string, string])[] = [];
      for (const cp of list) {
        const qty = Math.max(1, Math.floor(Number(cp.quantity) || 1));
        if (cp.pricing_mode === "per_unit" && qty > 1) {
          for (let k = 1; k <= qty; k++) {
            const url = `${window.location.origin}/scan?c=${cp.id}&p=${k}`;
            entries.push([`${cp.id}:${k}`, await QRCode.toDataURL(url, { width: 400, margin: 1, errorCorrectionLevel: "H" })]);
          }
        } else {
          const url = `${window.location.origin}/scan?c=${cp.id}`;
          entries.push([cp.id, await QRCode.toDataURL(url, { width: 400, margin: 1, errorCorrectionLevel: "H" })]);
        }
      }
      setQrs(Object.fromEntries(entries));
    })();
  }, [id]);

  if (!customer) {
    return (
      <div className="flex items-center justify-center py-20 text-muted-foreground">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md">
      <div className="no-print mb-4 flex gap-2">
        <button
          onClick={() => window.print()}
          className="flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
        >
          <Printer className="h-4 w-4" /> طباعة الملصقات
        </button>
      </div>

      <div className="space-y-3">
        {(() => {
          const items: { cp: Carpet; pieceIdx?: number; pieceTotal?: number }[] = [];
          for (const cp of carpets) {
            const qty = Math.max(1, Math.floor(Number(cp.quantity) || 1));
            if (cp.pricing_mode === "per_unit" && qty > 1) {
              for (let k = 1; k <= qty; k++) items.push({ cp, pieceIdx: k, pieceTotal: qty });
            } else {
              items.push({ cp });
            }
          }
          const total = items.length;
          return items.map((it) => {
            return (
            <div
              key={`${it.cp.id}-${it.pieceIdx ?? 0}`}
              className="print-label print-thermal mx-auto flex items-center justify-center rounded-lg border bg-white p-6 text-black shadow-sm"
              style={{ width: "80mm", minHeight: "50mm" }}
            >
              <div className="text-center text-7xl font-extrabold tracking-wider leading-none">
                #{customer.invoice_number}
              </div>
            </div>
            );
          });
        })()}
      </div>

    </div>
  );
}
