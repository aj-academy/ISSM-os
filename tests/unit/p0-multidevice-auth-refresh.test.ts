/**
 * P0 2026-12-12: multi-device auth refresh storm + automatic logout prevention.
 * MOCKED / SYNTHETIC — does not contact Production Auth.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ACCESS_TOKEN_REFRESH_SKEW_MS,
  accessTokenStillFresh,
  isSessionCookieWriteFresher,
  readAccessTokenClaimsFromCookies,
} from "@/lib/auth/access-token-claims";
import {
  classifySessionProbeError,
  decideSessionGuardAction,
  requiresSessionReauth,
} from "@/lib/auth/session-validation";
import { resolveAuthProbe } from "@/lib/auth/proxy-auth-probe";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function makeJwt(claims: Record<string, unknown>) {
  const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${header}.${body}.sig`;
}

function makeSessionCookie(sub: string, expSeconds: number) {
  const accessToken = makeJwt({ sub, exp: expSeconds, role: "authenticated" });
  const payload = JSON.stringify({
    access_token: accessToken,
    refresh_token: "refresh-placeholder",
    expires_at: expSeconds,
    token_type: "bearer",
  });
  return `base64-${Buffer.from(payload, "utf8").toString("base64url")}`;
}

describe("P0 multi-device auth — concurrent refresh classification", () => {
  it("treats HTTP 409 concurrent refresh as transient (never reauth)", () => {
    const status = classifySessionProbeError({
      status: 409,
      message: "Too many concurrent token refresh requests on the same session or refresh token",
    });
    expect(status).toBe("transient");
    expect(requiresSessionReauth(status)).toBe(false);
    expect(decideSessionGuardAction({ status }).action).toBe("reconnect");
    expect(
      resolveAuthProbe({
        userId: null,
        error: {
          status: 409,
          message: "Too many concurrent token refresh requests on the same session or refresh token",
        },
        hasAuthCookie: true,
      }),
    ).toBe("unreachable");
  });

  it("treats refresh-token already-used races as transient when cookies remain", () => {
    const status = classifySessionProbeError({
      message: "Invalid Refresh Token: Already Used",
    });
    expect(status).toBe("transient");
    expect(requiresSessionReauth(status)).toBe(false);
  });

  it("still revokes on genuine refresh_token_not_found", () => {
    const status = classifySessionProbeError({
      code: "refresh_token_not_found",
      message: "Invalid Refresh Token: Refresh Token Not Found",
    });
    expect(status).toBe("revoked");
    expect(requiresSessionReauth(status)).toBe(true);
  });
});

describe("P0 multi-device auth — local JWT short-circuit helpers", () => {
  it("reads access token claims from base64 session cookies", () => {
    const exp = Math.floor(Date.now() / 1000) + 3_600;
    const value = makeSessionCookie("user-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", exp);
    const claims = readAccessTokenClaimsFromCookies([
      { name: "sb-wfjfqrhrvfxhtehipnwv-auth-token", value },
    ]);
    expect(claims?.sub).toBe("user-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
    expect(claims?.exp).toBe(exp);
    expect(accessTokenStillFresh(claims)).toBe(true);
  });

  it("marks near-expiry tokens as not fresh", () => {
    const exp = Math.floor(Date.now() / 1000) + 30;
    const value = makeSessionCookie("user-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", exp);
    const claims = readAccessTokenClaimsFromCookies([
      { name: "sb-wfjfqrhrvfxhtehipnwv-auth-token", value },
    ]);
    expect(accessTokenStillFresh(claims, ACCESS_TOKEN_REFRESH_SKEW_MS)).toBe(false);
  });

  it("rejects stale cookie writes that would overwrite a newer session", () => {
    const newerExp = Math.floor(Date.now() / 1000) + 3_600;
    const olderExp = Math.floor(Date.now() / 1000) + 600;
    const newer = makeSessionCookie("user-1", newerExp);
    const older = makeSessionCookie("user-1", olderExp);
    expect(isSessionCookieWriteFresher(newer, older)).toBe(false);
    expect(isSessionCookieWriteFresher(older, newer)).toBe(true);
  });
});

describe("P0 multi-device auth — proxy / browser contracts", () => {
  it("excludes /sw.js, notification APIs, and static assets from auth refresh", () => {
    const proxy = read("src/proxy.ts");
    expect(proxy).toContain("isAuthExemptPath");
    expect(proxy).toContain('pathname === "/sw.js"');
    expect(proxy).toContain('pathname.startsWith("/api/notifications")');
    expect(proxy).toContain("return NextResponse.next()");
    const matcher = proxy.match(/matcher:\s*\[\s*"([^"]+)"/);
    expect(matcher?.[1]).toBeTruthy();
    const pattern = new RegExp(`^${matcher![1]}$`);
    expect(pattern.test("/api/notifications")).toBe(false);
    expect(pattern.test("/api/health")).toBe(false);
    expect(pattern.test("/admissions/leads")).toBe(true);
    expect(pattern.test("/login")).toBe(true);
    expect(pattern.test("/api/admissions/duplicates/queue-counts")).toBe(true);
  });

  it("middleware short-circuits fresh JWTs and guards stale cookie overwrites", () => {
    const middleware = read("src/server/db/middleware-client.ts");
    expect(middleware).toContain("accessTokenStillFresh");
    expect(middleware).toContain("isSessionCookieWriteFresher");
    expect(middleware).toContain("readAccessTokenClaimsFromCookies");
  });

  it("browser client exposes a coordinated single-flight refresh helper", () => {
    const browser = read("src/lib/supabase/browser-client.ts");
    expect(browser).toContain("isSingleton: true");
    expect(browser).toContain("refreshBrowserSessionOnce");
    expect(browser).toContain("refreshInFlight");
    const guard = read("src/components/auth/auth-identity-guard.tsx");
    expect(guard).toContain("refreshBrowserSessionOnce");
    expect(guard).not.toContain("supabase.auth.refreshSession()");
  });

  it("ordinary logout remains device-local; all-devices is explicit", () => {
    const button = read("src/components/layout/sign-out-button.tsx");
    expect(button).toContain('await logoutAction({ scope: "local" })');
    expect(button).toContain("signOutAllDevicesAction");
  });
});
