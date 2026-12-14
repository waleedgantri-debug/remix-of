import { z } from "zod";

export const loginPinSchema = z.string().regex(/^\d{6}$/, "رمز الدخول لازم يكون 6 أرقام");
export const credentialUpdateSchema = z.object({
  user_id: z.string().uuid(),
  pin: loginPinSchema.optional(),
  password: z.string().min(8, "كلمة المرور لازم تكون 8 أحرف على الأقل").max(72).optional(),
}).refine((data) => data.pin !== undefined || data.password !== undefined, "أدخل رمزاً أو كلمة مرور جديدة");

export function assertManagerRole(role: string | null | undefined) {
  if (role !== "admin") throw new Error("صلاحيات غير كافية");
}

export const namedAccountSchema = z.object({ full_name: z.string().trim().min(1).max(120), role: z.enum(["admin", "cashier", "packer"]), pin: loginPinSchema, can_scan_qr: z.boolean().optional() });
export function pinBelongsToSelectedUser(actualUserId: string, selectedUserId?: string) { return selectedUserId === undefined || actualUserId === selectedUserId; }
