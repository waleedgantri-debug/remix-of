import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

const DescriptorSchema = z.array(z.number()).length(128);
const MATCH_THRESHOLD = 0.5; // lower = stricter

function euclidean(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    sum += d * d;
  }
  return Math.sqrt(sum);
}

export const enrollFace = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ descriptor: DescriptorSchema }).parse(d))
  .handler(async ({ data, context }) => {
    const { error } = await supabaseAdmin
      .from("profiles")
      .update({
        face_descriptor: data.descriptor,
        face_enabled: true,
        face_enrolled_at: new Date().toISOString(),
      } as any)
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const disableFace = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { error } = await supabaseAdmin
      .from("profiles")
      .update({
        face_descriptor: null,
        face_enabled: false,
        face_enrolled_at: null,
      } as any)
      .eq("user_id", context.userId);
    if (error) throw new Error(error.message);
    return { ok: true };
  });

export const getFaceStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data } = await supabaseAdmin
      .from("profiles")
      .select("face_enabled, face_enrolled_at")
      .eq("user_id", context.userId)
      .maybeSingle();
    return {
      enabled: Boolean((data as any)?.face_enabled),
      enrolled_at: (data as any)?.face_enrolled_at ?? null,
    };
  });

/**
 * Public face-login. Matches the submitted descriptor against all enrolled
 * profiles. If a match is found, generates a magic-link token the client can
 * use to sign in via `supabase.auth.verifyOtp({ token_hash, type: 'email' })`.
 */
export const loginWithFace = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ descriptor: DescriptorSchema }).parse(d))
  .handler(async ({ data }) => {
    const { data: rows, error } = await supabaseAdmin
      .from("profiles")
      .select("user_id, face_descriptor")
      .eq("face_enabled", true);
    if (error) throw new Error(error.message);

    let bestId: string | null = null;
    let bestDist = Infinity;
    for (const r of rows ?? []) {
      const d = (r as any).face_descriptor as number[] | null;
      if (!d || d.length !== 128) continue;
      const dist = euclidean(d, data.descriptor);
      if (dist < bestDist) {
        bestDist = dist;
        bestId = (r as any).user_id;
      }
    }

    if (!bestId || bestDist > MATCH_THRESHOLD) {
      throw new Error("لم يتم التعرف على الوجه");
    }

    const { data: u, error: ue } = await supabaseAdmin.auth.admin.getUserById(bestId);
    if (ue || !u?.user?.email) throw new Error("تعذّر إيجاد الحساب");

    const { data: link, error: le } = await supabaseAdmin.auth.admin.generateLink({
      type: "magiclink",
      email: u.user.email,
    });
    if (le || !link?.properties?.hashed_token) {
      throw new Error("تعذّر إنشاء جلسة الدخول");
    }

    return {
      token_hash: link.properties.hashed_token,
      email: u.user.email,
      distance: Number(bestDist.toFixed(3)),
    };
  });
