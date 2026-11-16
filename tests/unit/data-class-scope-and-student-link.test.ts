import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { sameDataClass } from "@/lib/identity/data-class";
import { evaluateStudentLoginLink } from "@/lib/identity/student-login-link";

describe("REAL/TEST scope guard", () => {
  it("allows same class and rejects cross class", () => {
    expect(sameDataClass("REAL", "REAL")).toBe(true);
    expect(sameDataClass("TEST", "TEST")).toBe(true);
    expect(sameDataClass("REAL", "TEST")).toBe(false);
    expect(sameDataClass("TEST", "REAL")).toBe(false);
    const guard = readFileSync(
      path.resolve(process.cwd(), "src/server/identity/scope-guard.ts"),
      "utf8",
    );
    expect(guard).toContain("assertSameDataClass");
    expect(guard).toContain("FORBIDDEN");
  });
});

describe("student login link evidence", () => {
  it("allows a shared institution and register number", () => {
    expect(
      evaluateStudentLoginLink({ sameInstitution: true, sameRegisterNumber: true }),
    ).toEqual({ allowed: true, evidence: "REGISTER_NUMBER" });
  });

  it("rejects name or email matches without a register number", () => {
    const decision = evaluateStudentLoginLink({
      sameInstitution: true,
      sameRegisterNumber: false,
      sameName: true,
      sameEmail: true,
    });
    expect(decision.allowed).toBe(false);
  });
});
