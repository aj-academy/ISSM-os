import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  GSA_IDLE_TIMEOUT_MS,
  GSA_MAX_LIFETIME_MS,
  REGULAR_IDLE_TIMEOUT_MS,
  REGULAR_MAX_LIFETIME_MS,
  SESSION_POLICY_ENV_KEY,
  SESSION_WARNING_MS,
  evaluateSessionPolicy,
  isSessionPolicyEnabled,
  sanitizeReturnPath,
  sessionPolicyLimits,
} from "@/lib/auth/session-policy";
import { decidePostLoginLanding, destinationForModuleRole } from "@/lib/auth/post-login-landing";
import { safeReturnPath } from "@/lib/modules/paths";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("role-aware session policy", () => {
  const startedAt = Date.parse("2026-11-14T08:00:00.000Z");

  it("stays off unless NEXT_PUBLIC_ISSM_SESSION_POLICY=1", () => {
    expect(isSessionPolicyEnabled({})).toBe(false);
    expect(isSessionPolicyEnabled({ [SESSION_POLICY_ENV_KEY]: "" })).toBe(false);
    expect(isSessionPolicyEnabled({ [SESSION_POLICY_ENV_KEY]: "true" })).toBe(false);
    expect(isSessionPolicyEnabled({ [SESSION_POLICY_ENV_KEY]: "1" })).toBe(true);
  });

  it("applies approved regular and GSA limits", () => {
    expect(sessionPolicyLimits(false)).toEqual({
      maxLifetimeMs: REGULAR_MAX_LIFETIME_MS,
      idleTimeoutMs: REGULAR_IDLE_TIMEOUT_MS,
    });
    expect(sessionPolicyLimits(true)).toEqual({
      maxLifetimeMs: GSA_MAX_LIFETIME_MS,
      idleTimeoutMs: GSA_IDLE_TIMEOUT_MS,
    });
    expect(REGULAR_MAX_LIFETIME_MS).toBe(8 * 60 * 60 * 1000);
    expect(REGULAR_IDLE_TIMEOUT_MS).toBe(30 * 60 * 1000);
    expect(GSA_MAX_LIFETIME_MS).toBe(3 * 60 * 60 * 1000);
    expect(GSA_IDLE_TIMEOUT_MS).toBe(15 * 60 * 1000);
    expect(SESSION_WARNING_MS).toBe(5 * 60 * 1000);
  });

  it("warns on the earliest idle or absolute deadline", () => {
    const idleWarning = evaluateSessionPolicy({
      startedAt,
      lastActivityAt: startedAt,
      isGlobalSuperAdmin: false,
      now: startedAt + REGULAR_IDLE_TIMEOUT_MS - SESSION_WARNING_MS,
    });
    expect(idleWarning.kind).toBe("warning");
    if (idleWarning.kind === "warning") {
      expect(idleWarning.warningKind).toBe("idle");
    }

    const absoluteWarning = evaluateSessionPolicy({
      startedAt,
      lastActivityAt: startedAt + REGULAR_MAX_LIFETIME_MS,
      isGlobalSuperAdmin: false,
      now: startedAt + REGULAR_MAX_LIFETIME_MS - SESSION_WARNING_MS,
    });
    expect(absoluteWarning.kind).toBe("warning");
    if (absoluteWarning.kind === "warning") {
      expect(absoluteWarning.warningKind).toBe("absolute");
    }

    const gsaIdle = evaluateSessionPolicy({
      startedAt,
      lastActivityAt: startedAt,
      isGlobalSuperAdmin: true,
      now: startedAt + GSA_IDLE_TIMEOUT_MS - SESSION_WARNING_MS,
    });
    expect(gsaIdle.kind).toBe("warning");
  });

  it("expires absolute lifetime from the original start, not later activity", () => {
    const decision = evaluateSessionPolicy({
      startedAt,
      lastActivityAt: startedAt + REGULAR_MAX_LIFETIME_MS,
      isGlobalSuperAdmin: false,
      now: startedAt + REGULAR_MAX_LIFETIME_MS,
    });
    expect(decision.kind).toBe("expired");
    if (decision.kind === "expired") {
      expect(decision.reason).toBe("absolute");
    }
  });

  it("treats continue-style activity as idle reset only", () => {
    const before = evaluateSessionPolicy({
      startedAt,
      lastActivityAt: startedAt,
      isGlobalSuperAdmin: true,
      now: startedAt + GSA_IDLE_TIMEOUT_MS - 1_000,
    });
    expect(before.kind).toBe("warning");

    const continuedAt = startedAt + GSA_IDLE_TIMEOUT_MS - 1_000;
    const after = evaluateSessionPolicy({
      startedAt,
      lastActivityAt: continuedAt,
      isGlobalSuperAdmin: true,
      now: continuedAt,
    });
    expect(after.kind).toBe("active");
    expect(after.absoluteExpiresAt).toBe(startedAt + GSA_MAX_LIFETIME_MS);
  });
});

describe("return path sanitization and resume fallback", () => {
  it("keeps filter context and strips secrets", () => {
    expect(sanitizeReturnPath("/academics/admin/timetable?week=2026-11-13")).toBe(
      "/academics/admin/timetable?week=2026-11-13",
    );
    expect(
      sanitizeReturnPath("/admissions/leads?id=lead-1&token=secret&password=x"),
    ).toBe("/admissions/leads?id=lead-1");
    expect(sanitizeReturnPath("https://evil.example/x")).toBe("");
    expect(sanitizeReturnPath("//evil.example")).toBe("");
    expect(safeReturnPath("/academics/login")).toBe("");
  });

  it("falls back with an explanatory notice when the previous page is unauthorized", () => {
    const decision = decidePostLoginLanding({
      isGlobalSuperAdmin: false,
      authorizedModules: ["ACADEMICS"],
      destinations: [destinationForModuleRole("ACADEMICS", "STUDENT")],
      nextPath: "/admissions/admin",
      entryModule: "SMART",
    });
    expect(decision).toEqual({
      kind: "redirect",
      path: "/academics/student?notice=resume-unavailable",
      reason: "unauthorized-deep-link-fallback",
    });
  });

  it("restores authorized deep links with query context", () => {
    const decision = decidePostLoginLanding({
      isGlobalSuperAdmin: false,
      authorizedModules: ["ACADEMICS"],
      destinations: [destinationForModuleRole("ACADEMICS", "MODULE_ADMIN")],
      nextPath: "/academics/admin/timetable?week=2026-11-13",
      entryModule: "SMART",
    });
    expect(decision).toEqual({
      kind: "redirect",
      path: "/academics/admin/timetable?week=2026-11-13",
      reason: "authorized-deep-link",
    });
  });
});

describe("session policy wiring", () => {
  it("enforces from requireAuthenticatedUser and stamps original login cookies", () => {
    const requireUser = read("src/server/authz/require-user.ts");
    const actions = read("src/server/auth/actions.ts");
    const cookies = read("src/server/auth/session-policy-cookies.ts");
    const guard = read("src/components/auth/session-inactivity-guard.tsx");
    expect(requireUser).toContain("enforceSessionPolicy");
    expect(requireUser).toContain("resolveAuthSessionIdentity");
    expect(actions).toContain("stampSessionPolicyStart");
    expect(actions).toContain("touchSessionPolicyActivity");
    expect(actions).toContain("clearSessionPolicyCookies");
    expect(cookies).toContain("readTrustedSessionPolicyStamps");
    expect(cookies).not.toContain("ensureSessionPolicyTimestamps");
    expect(cookies).toContain("signSessionPolicyToken");
    expect(guard).toContain("getSessionPolicySnapshotAction");
    expect(guard).toContain("Sign in again");
    expect(guard).not.toContain("createBrowserSupabaseClient");
    expect(read("src/server/auth/enforce-session-policy.ts")).toContain('scope: "local"');
    expect(read("src/server/auth/enforce-session-policy.ts")).toContain(
      "never mint a new absolute lifetime",
    );
  });
});
