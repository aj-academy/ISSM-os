import { describe, expect, it } from "vitest";
import { loginSchema, resetPasswordSchema } from "@/lib/validation/auth";

describe("auth validation", () => {
  it("rejects invalid login emails", () => {
    const result = loginSchema.safeParse({
      email: "not-an-email",
      password: "secret",
    });
    expect(result.success).toBe(false);
  });

  it("requires matching reset passwords", () => {
    const result = resetPasswordSchema.safeParse({
      password: "longenough",
      confirmPassword: "different1",
    });
    expect(result.success).toBe(false);
  });
});
