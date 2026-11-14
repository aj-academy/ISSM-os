import { describe, expect, it } from "vitest";
import { sessionPhaseCopy } from "@/lib/session/phases";
import { classifyFailure, failureKindCopy } from "@/lib/errors/failure-kind";
import { getServerSessionEnforcementPlan } from "@/lib/session/server-policy-design";
import { isIdlePolicyEnforced } from "@/lib/session/policy";
import { readFileSync } from "node:fs";
import path from "node:path";

describe("session UI phases", () => {
  it("does not describe access-token renewal as logout", () => {
    const copy = sessionPhaseCopy("ACCESS_TOKEN_EXPIRING");
    expect(copy.title.toLowerCase()).not.toMatch(/expired/);
    expect(copy.body.toLowerCase()).toMatch(/not a logout/);
    expect(sessionPhaseCopy("REFRESH_FAILED").title.toLowerCase()).toMatch(/sign-in/);
  });
});

describe("failure taxonomy", () => {
  it("keeps permission and auth distinct from network/database", () => {
    expect(classifyFailure({ code: "FORBIDDEN", message: "Access Denied" })).toBe("PERMISSION");
    expect(classifyFailure({ code: "UNAUTHENTICATED" })).toBe("AUTH");
    expect(classifyFailure({ online: false })).toBe("NETWORK");
    expect(classifyFailure({ message: "Couldn't load data from database" })).toBe("DATABASE");
    expect(failureKindCopy("PERMISSION").guidance.toLowerCase()).toMatch(/not cleared/);
  });
});

describe("server session enforcement plan", () => {
  it("remains inactive until migration + approval", () => {
    expect(isIdlePolicyEnforced()).toBe(false);
    const plan = getServerSessionEnforcementPlan();
    expect(plan.enforced).toBe(false);
    expect(plan.policies.length).toBeGreaterThan(5);
  });
});

describe("Batch-2 session banner source", () => {
  it("uses phase-aware copy instead of Session expired for token countdown", () => {
    const banner = readFileSync(
      path.resolve(process.cwd(), "src/components/session/session-expiry-banner.tsx"),
      "utf8",
    );
    expect(banner).toContain("sessionPhaseCopy");
    expect(banner).not.toMatch(/Session expiring soon/);
    expect(banner).toContain("ACCESS_TOKEN_EXPIRING");
  });
});
