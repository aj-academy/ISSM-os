import { describe, expect, it } from "vitest";
import { classifyLoginIdentifier } from "@/lib/auth/login-identifier";
import { loginSchema } from "@/lib/validation/auth";

describe("login identifier classification", () => {
  it("accepts normalized emails", () => {
    expect(classifyLoginIdentifier("Ada.Admin@ISSM.ac.in")).toEqual({
      ok: true,
      kind: "email",
      value: "ada.admin@issm.ac.in",
    });
  });

  it("accepts short usernames and rejects invalid shapes", () => {
    expect(classifyLoginIdentifier("faculty01")).toEqual({
      ok: true,
      kind: "username",
      value: "faculty01",
    });
    expect(classifyLoginIdentifier("ab")).toEqual({ ok: false });
    expect(classifyLoginIdentifier("bad name")).toEqual({ ok: false });
    expect(classifyLoginIdentifier("@nouser")).toEqual({ ok: false });
    expect(classifyLoginIdentifier("admin")).toEqual({ ok: false });
    expect(classifyLoginIdentifier("gsa")).toEqual({ ok: false });
    expect(classifyLoginIdentifier("super_admin")).toEqual({ ok: false });
  });

  it("keeps loginSchema compatible with email or username", () => {
    expect(loginSchema.safeParse({ email: "counsellor01", password: "x" }).success).toBe(true);
    expect(loginSchema.safeParse({ email: "a@b.co", password: "x" }).success).toBe(true);
    expect(loginSchema.safeParse({ email: "no", password: "x" }).success).toBe(false);
  });
});
