import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import { loginPinSchema, pinBelongsToSelectedUser } from "@/lib/access-rules";

/**
 * Sign in using a short numeric code instead of email/password.
 * The code is mapped to an existing auth user in public.login_pins
 * (service-role only). We mint a one-time magic-link token server-side and
 * hand only the token hash to the browser, which exchanges it for a session.
 * The caller picks a role first; the PIN must belong to a user with that role.
 */
export const pinLogin = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        pin: loginPinSchema,
        user_id: z.string().uuid().optional(),
        role: z.enum(["admin", "cashier"]).optional(),
      })
      .parse(d),
  )
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const { data: row } = await supabaseAdmin
      .from("login_pins")
      .select("user_id")
      .eq("pin", data.pin.trim())
      .maybeSingle();

    if (!row || !pinBelongsToSelectedUser(row.user_id, data.user_id)) throw new Error("الرمز غير صحيح لهذا المستخدم");

    if (data.role) {
      const { data: roleRow } = await supabaseAdmin
        .from("user_roles")
        .select("role")
        .eq("user_id", (row as any).user_id)
        .eq("role", data.role)
        .maybeSingle();
      if (!roleRow) throw new Error("الرمز غير صحيح لهذا الدور");
    }

    const { data: userRes, error: userErr } = await supabaseAdmin.auth.admin.getUserById(
      (row as any).user_id,
    );
    if (userErr || !userRes?.user?.email) throw new Error("الحساب غير متوفر");

    const { data: link, error } = await supabaseAdmin.auth.admin.generateLink({
      type: "magiclink",
      email: userRes.user.email,
    });
    if (error || !link?.properties?.hashed_token) throw new Error("تعذّر تسجيل الدخول");

    return { token_hash: link.properties.hashed_token };
  });

export const listLoginAccounts = createServerFn({ method: "GET" }).handler(async () => {
  const url = process.env['SUPABASE_URL']; const key = process.env['SUPABASE_PUBLISHABLE_KEY'];
  if (!url || !key) throw new Error("تعذّر قراءة الحسابات");
  const client = createClient(url, key, { auth: { persistSession: false }, global: { fetch: (input, init) => {
    const headers = new Headers(init?.headers); if (headers.get("Authorization") === `Bearer ${key}` && key.startsWith("sb_")) headers.delete("Authorization");
    headers.set("apikey", key); return fetch(input, { ...init, headers });
  } } });
  const { data, error } = await client.rpc("list_login_accounts");
  if (error) throw new Error("تعذّر قراءة أسماء المستخدمين");
  return (data ?? []) as { user_id: string; full_name: string; role: "admin" | "cashier" }[];
});
