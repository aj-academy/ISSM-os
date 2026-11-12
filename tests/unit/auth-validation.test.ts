import { describe, expect, it } from "vitest";
import { loginSchema, resetPasswordSchema } from "@/lib/validation/auth";

describe("auth validation", () => {
  it("rejects malformed login identifiers", () => {
    const invalid = loginSchema.safeParse({
      email: "bad name",
      password: "secret",
    });
    expect(invalid.success).toBe(false);

    const username = loginSchema.safeParse({
      email: "faculty01",
      password: "secret",
    });
    expect(username.success).toBe(true);

    const email = loginSchema.safeParse({
      email: "faculty01@issm.test",
      password: "secret",
    });
    expect(email.success).toBe(true);
  });

  it("requires matching reset passwords", () => {
    const result = resetPasswordSchema.safeParse({
      password: "longenough",
      confirmPassword: "different1",
    });
    expect(result.success).toBe(false);
  });
});
