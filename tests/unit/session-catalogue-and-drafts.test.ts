import { describe, expect, it } from "vitest";
import {
  isIdlePolicyEnforced,
  resolveSessionRolePolicy,
  SESSION_POLICY_VERSION,
  SESSION_WARNING_LEAD_MS,
} from "@/lib/session/policy";
import {
  authReasonMessage,
  parseAuthReason,
  withAuthReason,
} from "@/lib/session/auth-reasons";
import { withBoundedRetry } from "@/lib/network/bounded-retry";
import { FORM_DRAFT_DOMAINS, FORM_DRAFT_EXCLUSIONS } from "@/lib/drafts/types";

describe("session policy catalogue (Batch resilience)", () => {
  it("keeps a versioned proposal catalogue with role-sensitive idle proposals", () => {
    expect(SESSION_POLICY_VERSION).toMatch(/2026-11-14/);
    expect(SESSION_WARNING_LEAD_MS).toBe(5 * 60 * 1000);
    expect(resolveSessionRolePolicy({ platformRoles: ["GLOBAL_SUPER_ADMIN"] }).proposedIdleMs).toBe(
      30 * 60 * 1000,
    );
    expect(resolveSessionRolePolicy({ admissionsRole: "COUNSELLOR" }).proposedIdleMs).toBe(
      60 * 60 * 1000,
    );
    expect(resolveSessionRolePolicy({ isVendor: true }).proposedIdleMs).toBe(20 * 60 * 1000);
    expect(resolveSessionRolePolicy({ platformRoles: ["STUDENT"] }).proposedAbsoluteMs).toBe(
      4 * 60 * 60 * 1000,
    );
  });

  it("marks the Batch catalogue helper as non-authoritative vs lib/auth/session-policy", () => {
    // Authoritative enforcement lives in lib/auth/session-policy behind NEXT_PUBLIC_ISSM_SESSION_POLICY.
    expect(isIdlePolicyEnforced()).toBe(false);
  });
});

describe("auth reason helpers", () => {
  it("parses safe reason codes and rejects unknown values", () => {
    expect(parseAuthReason("session_expired")).toBe("session_expired");
    expect(parseAuthReason("evil")).toBeNull();
    expect(authReasonMessage("signed_out")).toMatch(/signed out/i);
  });

  it("preserves existing next query when attaching reason", () => {
    const href = withAuthReason("/login?next=%2Fadmissions%2Fleads", "session_expired");
    expect(href).toContain("next=%2Fadmissions%2Fleads");
    expect(href).toContain("reason=session_expired");
  });
});

describe("bounded retry", () => {
  it("retries transient failures then succeeds", async () => {
    let tries = 0;
    const value = await withBoundedRetry(
      async () => {
        tries += 1;
        if (tries < 3) throw new Error("network timeout");
        return "ok";
      },
      { attempts: 3, baseDelayMs: 1 },
    );
    expect(value).toBe("ok");
    expect(tries).toBe(3);
  });

  it("does not retry when shouldRetry is false", async () => {
    let tries = 0;
    await expect(
      withBoundedRetry(
        async () => {
          tries += 1;
          throw new Error("validation");
        },
        { attempts: 3, baseDelayMs: 1, shouldRetry: () => false },
      ),
    ).rejects.toThrow(/validation/);
    expect(tries).toBe(1);
  });
});

describe("form draft catalogue", () => {
  it("lists recoverable domains and irreversible exclusions", () => {
    expect(FORM_DRAFT_DOMAINS).toContain("academics.marks.grid");
    expect(FORM_DRAFT_EXCLUSIONS.some((item) => item.domain === "payment.capture")).toBe(true);
  });
});
