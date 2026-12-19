/**
 * MOCKED / SYNTHETIC regression suite for session network resilience.
 * These tests do not exercise live 30/60/90-minute JWT duration against QA.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  classifySessionProbeError,
  decideSessionGuardAction,
  isGenuineUserActivityEvent,
  requiresSessionReauth,
  sessionValidationCopy,
  snapshotKindForStatus,
} from "@/lib/auth/session-validation";
import { withBoundedRetry } from "@/lib/network/bounded-retry";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("MOCKED: session validation taxonomy", () => {
  it("1. network offline while policy enabled does not require reauth", () => {
    const status = classifySessionProbeError(new Error("Failed to fetch"));
    expect(status).toBe("network");
    expect(requiresSessionReauth(status)).toBe(false);
    expect(snapshotKindForStatus(status)).toBe("unreachable");
    const decision = decideSessionGuardAction({ status, consecutiveTransientFailures: 0 });
    expect(decision.action).toBe("reconnect");
    expect(sessionValidationCopy(status).guidance.toLowerCase()).toMatch(/not signed out/);
  });

  it("2. Supabase temporary timeout does not require reauth", () => {
    const status = classifySessionProbeError(new Error("upstream timeout while contacting Auth"));
    expect(status).toBe("timeout");
    expect(requiresSessionReauth(status)).toBe(false);
    expect(decideSessionGuardAction({ status }).action).toBe("reconnect");
  });

  it("3. refresh token genuinely revoked requires reauth", () => {
    const status = classifySessionProbeError({
      code: "refresh_token_not_found",
      message: "Invalid Refresh Token: Refresh Token Not Found",
    });
    expect(status).toBe("revoked");
    expect(requiresSessionReauth(status)).toBe(true);
    const decision = decideSessionGuardAction({ status });
    expect(decision).toEqual({ action: "force_reauth", reason: "revoked" });
  });

  it("3b. HTTP 409 concurrent refresh never requires reauth", () => {
    const status = classifySessionProbeError({
      status: 409,
      message: "Too many concurrent token refresh requests on the same session or refresh token",
    });
    expect(status).toBe("transient");
    expect(requiresSessionReauth(status)).toBe(false);
    expect(decideSessionGuardAction({ status }).action).toBe("reconnect");
  });

  it("4. verified session expiration requires reauth", () => {
    expect(requiresSessionReauth("expired")).toBe(true);
    expect(snapshotKindForStatus("expired")).toBe("expired");
    expect(decideSessionGuardAction({ status: "expired" })).toEqual({
      action: "force_reauth",
      reason: "expired",
    });
  });

  it("5. Continue Session during active login shows warning path only", () => {
    expect(decideSessionGuardAction({ status: "warning" })).toEqual({ action: "show_warning" });
    expect(decideSessionGuardAction({ status: "active" })).toEqual({ action: "none" });
    expect(requiresSessionReauth("active")).toBe(false);
    expect(requiresSessionReauth("warning")).toBe(false);
  });

  it("6. local sign-out stays device-local across two simulated sessions (source contract)", () => {
    const auth = read("src/server/auth/actions.ts");
    const button = read("src/components/layout/sign-out-button.tsx");
    const logout = auth.slice(auth.indexOf("export async function logoutAction"));
    const logoutBody = logout.slice(0, logout.indexOf("export async function signOutAllDevicesAction"));
    expect(logoutBody).toContain('options?.scope === "global" ? "global" : "local"');
    expect(button).toContain('await logoutAction({ scope: "local" })');
    expect(button).toContain("signOutAllDevicesAction");
    expect(button).toContain("useIssmConfirm");
    // Simulated second device: global revoke is a separate confirmed action only.
    expect(auth).toContain('signOut({ scope: "global" })');
  });

  it("7. browser refresh during network interruption keeps cookies (no logout on unreachable)", () => {
    const guard = read("src/components/auth/session-inactivity-guard.tsx");
    const actions = read("src/server/auth/actions.ts");
    expect(actions).toContain('kind: "unreachable"');
    expect(actions).toContain("requiresReauth: false");
    expect(actions).toContain("Temporary network / timeout");
    // Guard must gate logout on requiresReauth, not bare !ok.
    expect(guard).toContain("next.requiresReauth");
    expect(guard).toContain("force_reauth");
    expect(guard).not.toMatch(/if \(next\.kind === "expired" \|\| !next\.ok\)/);
  });

  it("8. repeated failures stay bounded without infinite retries", async () => {
    const delays: number[] = [];
    for (let failures = 0; failures < 8; failures += 1) {
      const decision = decideSessionGuardAction({
        status: "network",
        consecutiveTransientFailures: failures,
        maxScheduledRetries: 5,
        baseRetryDelayMs: 1000,
        maxRetryDelayMs: 30_000,
      });
      expect(decision.action).toBe("reconnect");
      if (decision.action === "reconnect") delays.push(decision.retryDelayMs);
    }
    expect(delays[0]).toBe(1000);
    expect(delays[4]).toBe(16_000);
    expect(delays[7]).toBe(16_000); // capped at attempt maxRetries-1
    expect(Math.max(...delays)).toBeLessThanOrEqual(30_000);

    let tries = 0;
    await expect(
      withBoundedRetry(
        async () => {
          tries += 1;
          throw new Error("network timeout");
        },
        { attempts: 3, baseDelayMs: 1 },
      ),
    ).rejects.toThrow(/network timeout/);
    expect(tries).toBe(3);
  });

  it("9. user activity versus background refresh", () => {
    expect(isGenuineUserActivityEvent("pointerdown")).toBe(true);
    expect(isGenuineUserActivityEvent("keydown")).toBe(true);
    expect(isGenuineUserActivityEvent("touchstart")).toBe(true);
    expect(isGenuineUserActivityEvent("interval")).toBe(false);
    expect(isGenuineUserActivityEvent("online")).toBe(false);
    expect(isGenuineUserActivityEvent("visibilitychange")).toBe(false);

    const guard = read("src/components/auth/session-inactivity-guard.tsx");
    expect(guard).toContain("isGenuineUserActivityEvent");
    expect(guard).toContain("Background policy poll ΓÇö not user activity");
  });

  it("10. correct permissions after reconnect (reconnect copy + no silent ok)", () => {
    const copy = sessionValidationCopy("indeterminate");
    expect(copy.guidance.toLowerCase()).toMatch(/re-check permissions|not signed out/);
    expect(requiresSessionReauth("indeterminate")).toBe(false);
    // Snapshot must not claim ok:true for unreachable statuses.
    expect(snapshotKindForStatus("indeterminate")).toBe("unreachable");
    expect(snapshotKindForStatus("transient")).toBe("unreachable");
    const guard = read("src/components/auth/session-inactivity-guard.tsx");
    expect(guard).toContain("Retry connection");
    expect(guard).toContain("role=\"status\"");
  });
});

describe("authoritative session controller consolidation", () => {
  it("mounts SessionInactivityGuard only and does not mount a second resilience root", () => {
    const protectedLayout = read("src/app/(protected)/layout.tsx");
    const vendorLayout = read("src/app/(vendor)/vendor/layout.tsx");
    expect(protectedLayout).toContain("SessionInactivityGuard");
    expect(protectedLayout).not.toMatch(/import\s*\{[^}]*PlatformResilienceRoot/);
    expect(protectedLayout).not.toMatch(/<PlatformResilienceRoot[\s>]/);
    expect(vendorLayout).toContain("SessionInactivityGuard");
    expect(vendorLayout).not.toMatch(/import\s*\{[^}]*PlatformResilienceRoot/);
    expect(vendorLayout).not.toMatch(/<PlatformResilienceRoot[\s>]/);
  });

  it("server snapshot catch path no longer maps all errors to expired", () => {
    const actions = read("src/server/auth/actions.ts");
    expect(actions).toContain("unreachableSnapshot");
    expect(actions).toContain("classifySessionProbeError");
    expect(actions).not.toMatch(
      /catch \{\s*return \{ ok: false, enabled: true, kind: "expired"/,
    );
  });

  it("policy-OFF requireAuthenticatedUser maps transient getUser failures to INTERNAL_ERROR", () => {
    const requireUser = read("src/server/authz/require-user.ts");
    expect(requireUser).toContain("classifySessionProbeError");
    expect(requireUser).toContain("isTransientSessionFailure");
    expect(requireUser).toContain('"INTERNAL_ERROR"');
    expect(requireUser).toContain("Authentication service temporarily unavailable");
    const settle = read("src/server/authz/settle-auth-failure.ts");
    expect(settle).toContain('error.code === "INTERNAL_ERROR"');
    expect(settle).toContain("throw error");
  });

  it("proxy preserves cookies and skips login redirect on unreachable auth probe", () => {
    const proxy = read("src/proxy.ts");
    const middleware = read("src/server/db/middleware-client.ts");
    const probe = read("src/lib/auth/proxy-auth-probe.ts");
    expect(middleware).toContain("resolveAuthProbe");
    expect(middleware).toContain('authProbe === "unreachable"');
    expect(middleware).toContain('authProbe === "unreachable" && !rotated');
    expect(middleware).toContain("catch (thrown)");
    expect(probe).toContain("isTransientSessionFailure");
    expect(proxy).toContain("authProbe !== \"unreachable\"");
    expect(proxy).toContain("missingSession");
  });
});
