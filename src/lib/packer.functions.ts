import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export type PackerCategory = "large" | "small";

function classify(c: {
  carpet_type_name: string | null;
  pricing_mode: string;
  length: number;
  width: number;
}): PackerCategory | null {
  const name = (c.carpet_type_name ?? "").trim();
  if (name.includes("عفاسة")) return "small";
  if (name.includes("سجاد")) {
    const a = Number(c.length) || 0;
    const b = Number(c.width) || 0;
    const big = Math.max(a, b);
    const small = Math.min(a, b);
    if (c.pricing_mode === "per_sqm" && big >= 3 && small >= 2) return "large";
    return "small";
  }
  return null;
}

export const packerMarkPiece = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({
      invoiceNumber: z.number().int().min(1).max(9999999),
      category: z.enum(["large", "small"]),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { userId } = context;

    const { data: roles } = await supabaseAdmin
      .from("user_roles")
      .select("role")
      .eq("user_id", userId);
    const allowed = (roles ?? []).some(
      (r: any) => r.role === "packer" || r.role === "admin",
    );
    if (!allowed) throw new Error("Forbidden");

    const { data: inv, error: invErr } = await supabaseAdmin
      .from("invoices")
      .select("id, invoice_number, status, cancelled_at, is_legacy")
      .eq("invoice_number", data.invoiceNumber)
      .eq("is_legacy", false)
      .maybeSingle();
    if (invErr) throw new Error("خطأ في البحث");
    if (!inv) throw new Error(`الفاتورة رقم ${data.invoiceNumber} غير موجودة في المنظومة`);
    if (inv.cancelled_at || inv.status === "cancelled") {
      throw new Error("هذه الفاتورة ملغاة");
    }

    const { data: carpets, error: cErr } = await supabaseAdmin
      .from("carpets")
      .select("id, status, carpet_type_name, pricing_mode, length, width, quantity, ready_quantity, created_at")
      .eq("invoice_id", inv.id)
      .order("created_at", { ascending: true });
    if (cErr) throw new Error("تعذر قراءة قطع الفاتورة");
    if (!carpets || carpets.length === 0) {
      throw new Error("لا توجد قطع في هذه الفاتورة");
    }

    const matching = carpets.filter((c: any) => classify(c) === data.category);
    if (matching.length === 0) {
      const label = data.category === "large" ? "كبير" : "صغير";
      throw new Error(`لا توجد قطع من النوع (${label}) في هذه الفاتورة`);
    }
    // Pending = rows where status='received' and ready_quantity < quantity (per-piece)
    const pending = matching.filter(
      (c: any) => c.status === "received" && Number(c.ready_quantity || 0) < Number(c.quantity || 1),
    );
    if (pending.length === 0) {
      const label = data.category === "large" ? "السجاد الكبير" : "السجاد الصغير";
      throw new Error(`تنبيه: تم تجهيز جميع ${label} في هذه الفاتورة مسبقاً`);
    }

    const target = pending[0];
    const targetQty = Number(target.quantity || 1);
    const targetReady = Number(target.ready_quantity || 0);
    const newReady = targetReady + 1;
    const isFullyReady = newReady >= targetQty;

    const update: any = { ready_quantity: newReady };
    if (isFullyReady) {
      update.status = "ready_for_delivery";
      update.ready_at = new Date().toISOString();
    }
    const { error: uErr } = await supabaseAdmin
      .from("carpets")
      .update(update)
      .eq("id", target.id)
      .eq("status", "received");
    if (uErr) throw new Error("تعذر تحديث القطعة");

    // Auto-mark "other" items (not سجاد/عفاسة/بطانية/ورغان) as ready —
    // they're not packer-managed, so they piggy-back on the main work.
    const others = carpets.filter((c: any) => classify(c) === null && c.status === "received");
    if (others.length > 0) {
      await supabaseAdmin
        .from("carpets")
        .update({
          status: "ready_for_delivery",
          ready_at: new Date().toISOString(),
        } as any)
        .in("id", others.map((c: any) => c.id))
        .eq("status", "received");
      // Also bump their ready_quantity to quantity
      for (const o of others) {
        await supabaseAdmin
          .from("carpets")
          .update({ ready_quantity: Number(o.quantity || 1) } as any)
          .eq("id", o.id);
      }
    }

    // Totals = sum of piece counts across all rows
    let totalPieces = 0;
    let readyPieces = 0;
    let remainingInCategory = 0;
    for (const c of carpets as any[]) {
      const qty = Number(c.quantity || 1);
      let ready = Number(c.ready_quantity || 0);
      if (c.id === target.id) ready = newReady;
      if (others.some((o: any) => o.id === c.id)) ready = qty;
      if (c.status === "delivered") ready = qty;
      totalPieces += qty;
      readyPieces += Math.min(ready, qty);
      if (classify(c) === data.category) {
        remainingInCategory += Math.max(0, qty - ready);
      }
    }

    return {
      ok: true,
      invoiceNumber: inv.invoice_number,
      category: data.category,
      remainingInCategory,
      readyCount: readyPieces,
      totalCount: totalPieces,
      allReady: readyPieces >= totalPieces,
    };
  });
