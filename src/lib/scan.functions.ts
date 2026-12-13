import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export const markCarpetReady = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({
      carpetId: z.string().uuid(),
      size: z.enum(["large", "small"]),
      shelfLocation: z.string().max(100).optional(),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { userId } = context;

    // Server-side authorization: admin OR profile.can_scan_qr
    const [{ data: roles }, { data: profile }] = await Promise.all([
      supabaseAdmin.from("user_roles").select("role").eq("user_id", userId),
      supabaseAdmin.from("profiles").select("can_scan_qr").eq("user_id", userId).maybeSingle(),
    ]);
    const isAdmin = (roles ?? []).some((r: any) => r.role === "admin");
    const canScan = isAdmin || profile?.can_scan_qr === true;
    if (!canScan) throw new Error("Forbidden");

    const { data: carpet, error: cErr } = await supabaseAdmin
      .from("carpets")
      .select("id, status, invoice_id")
      .eq("id", data.carpetId)
      .maybeSingle();
    if (cErr) throw new Error("Unable to load carpet");
    if (!carpet) throw new Error("Carpet not found");
    if (carpet.status === "ready_for_delivery" || carpet.status === "delivered") {
      return { ok: true, alreadyReady: true, invoiceId: carpet.invoice_id };
    }

    const { error: uErr } = await supabaseAdmin
      .from("carpets")
      .update({
        status: "ready_for_delivery",
        ready_at: new Date().toISOString(),
        size_category: data.size,
      } as any)
      .eq("id", data.carpetId);
    if (uErr) throw new Error("Unable to update carpet");

    if (data.size === "large" && data.shelfLocation && data.shelfLocation.trim()) {
      await supabaseAdmin
        .from("invoices")
        .update({ shelf_location: data.shelfLocation.trim() } as any)
        .eq("id", carpet.invoice_id);
    }

    return { ok: true, alreadyReady: false, invoiceId: carpet.invoice_id };
  });
