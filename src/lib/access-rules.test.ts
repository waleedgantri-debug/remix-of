import { describe, expect, it } from "vitest";
import { loginPinSchema, credentialUpdateSchema, assertManagerRole } from "./access-rules";

describe("login code rule", () => {
  it("accepts exactly six digits, including a leading zero", () => {
    expect(loginPinSchema.parse("012345")).toBe("012345");
    for (const code of ["1234", "12345", "1234567", "12345a", " 123456"]) {
      expect(loginPinSchema.safeParse(code).success).toBe(false);
    }
  });
  it("allows updating the six-digit code independently of a password", () => {
    const input = { user_id: "00000000-0000-4000-8000-000000000001", pin: "654321" };
    expect(credentialUpdateSchema.parse(input)).toEqual(input);
    expect(credentialUpdateSchema.safeParse({ ...input, pin: "1234" }).success).toBe(false);
  });
});

describe("credential management permissions", () => {
  it("permits managers only, never a cashier or a signed-out caller", () => {
    expect(() => assertManagerRole("admin")).not.toThrow();
    for (const role of ["cashier", "packer", null, undefined]) expect(() => assertManagerRole(role)).toThrow("صلاحيات غير كافية");
  });
});
