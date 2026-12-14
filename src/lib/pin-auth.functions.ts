import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { loginPinSchema } from "@/lib/access-rules";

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

    if (!row) throw new Error("الرمز غير صحيح");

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
