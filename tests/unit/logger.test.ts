import { describe, expect, it } from "vitest";
import { redact } from "@/lib/logger/logger";

describe("logger redaction", () => {
  it("redacts password, token, and key fields", () => {
    const result = redact({
      email: "student@issm.ac.in",
      password: "secret",
      access_token: "abc",
      refresh_token: "def",
      authorization: "Bearer xyz",
      cookie: "sb-access-token=1",
      service_role: "super-secret",
      api_key: "rk_test",
      SUPABASE_SECRET_KEY: "service",
    }) as Record<string, unknown>;

    expect(result.email).toBe("student@issm.ac.in");
    expect(result.password).toBe("[REDACTED]");
    expect(result.access_token).toBe("[REDACTED]");
    expect(result.refresh_token).toBe("[REDACTED]");
    expect(result.authorization).toBe("[REDACTED]");
    expect(result.cookie).toBe("[REDACTED]");
    expect(result.service_role).toBe("[REDACTED]");
    expect(result.api_key).toBe("[REDACTED]");
    expect(result.SUPABASE_SECRET_KEY).toBe("[REDACTED]");
  });
});
