import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { credentialUpdateSchema, assertManagerRole } from "@/lib/access-rules";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

const ensureAdmin = async (supabase: SupabaseClient<Database>, userId: string) => {
  const { data, error } = await supabase
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "admin")
    .maybeSingle();
  assertManagerRole(error ? null : data?.role);
};

export const listUsers = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    await ensureAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: profiles } = await supabaseAdmin
      .from("profiles")
      .select("user_id, full_name, created_at, can_scan_qr")
      .order("created_at", { ascending: false }).limit(1000);
    const { data: roles } = await supabaseAdmin.from("user_roles").select("user_id, role").limit(1000);
    const { data: list } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    const emails = new Map(list.users.map((u) => [u.id, u.email]));
    return (profiles ?? []).map((p: any) => {
      const r = (roles ?? []).find((x) => x.user_id === p.user_id)?.role ?? null;
      return {
        user_id: p.user_id,
        full_name: p.full_name,
        created_at: p.created_at,
        can_scan_qr: Boolean(p.can_scan_qr),
        email: emails.get(p.user_id) ?? null,
        role: r === "worker" ? "cashier" : r,

      };
    });
  });

export const createWorker = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        email: z.string().email(),
        password: z.string().min(6).max(72),
        full_name: z.string().min(1).max(120),
        role: z.enum(["admin", "cashier", "packer"]),
        can_scan_qr: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    await ensureAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
      email: data.email,
      password: data.password,
      email_confirm: true,
      user_metadata: { full_name: data.full_name },
    });
    if (error) throw new Error(error.message);
    if (!created.user) throw new Error("تعذّر إنشاء الحساب");
    const uid = created.user.id;
    await supabaseAdmin.from("user_roles").delete().eq("user_id", uid);
    await supabaseAdmin.from("user_roles").insert({ user_id: uid, role: data.role });
    if (data.can_scan_qr !== undefined) {
      await supabaseAdmin
        .from("profiles")
        .update({ can_scan_qr: data.can_scan_qr } as any)
        .eq("user_id", uid);
    }
    return { ok: true };
  });

export const updateUserRole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ user_id: z.string().uuid(), role: z.enum(["admin", "cashier", "packer"]) }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await ensureAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin.from("user_roles").delete().eq("user_id", data.user_id);
    await supabaseAdmin.from("user_roles").insert({ user_id: data.user_id, role: data.role });
    return { ok: true };
  });

export const updateCanScanQr = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ user_id: z.string().uuid(), can_scan_qr: z.boolean() }).parse(d),
  )
  .handler(async ({ data, context }) => {
    await ensureAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    await supabaseAdmin
      .from("profiles")
      .update({ can_scan_qr: data.can_scan_qr } as any)
      .eq("user_id", data.user_id);
    return { ok: true };
  });

export const deleteUser = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ user_id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    await ensureAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    if (data.user_id === context.userId) throw new Error("لا يمكنك حذف حسابك");
    const { error } = await supabaseAdmin.auth.admin.deleteUser(data.user_id);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

/** Only an authenticated manager may replace another account's credentials. */
export const updateUserCredentials = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => credentialUpdateSchema.parse(input))
  .handler(async ({ data, context }) => {
    await ensureAdmin(context.supabase, context.userId);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: target, error: targetError } = await supabaseAdmin.auth.admin.getUserById(data.user_id);
    if (targetError || !target.user) throw new Error("الحساب غير موجود");
    if (data.pin !== undefined) {
      const { data: existing, error: readError } = await supabaseAdmin.from("login_pins")
        .select("user_id").eq("pin", data.pin).maybeSingle();
      if (readError) throw new Error("تعذّر التحقق من الرمز");
      if (existing && existing.user_id !== data.user_id) throw new Error("هذا الرمز مستخدم لحساب آخر");
      if (!existing) {
        const { error } = await supabaseAdmin.from("login_pins").insert({ pin: data.pin, user_id: data.user_id });
        if (error) throw new Error("تعذّر حفظ الرمز؛ اختر رمزاً غير مستخدم");
      }
      const { error } = await supabaseAdmin.from("login_pins").delete().eq("user_id", data.user_id).neq("pin", data.pin);
      if (error) throw new Error("تعذّر إلغاء الرمز القديم، أعد الحفظ");
    }
    if (data.password !== undefined) {
      const { error } = await supabaseAdmin.auth.admin.updateUserById(data.user_id, { password: data.password });
      if (error) throw new Error("تعذّر تحديث كلمة المرور");
    }
    return { ok: true };
  });
