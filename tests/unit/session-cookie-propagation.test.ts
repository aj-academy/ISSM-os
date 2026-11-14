import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Session cookie propagation (LOGIN-SESSION regression)", () => {
  const proxy = read("src/proxy.ts");
  const middleware = read("src/server/db/middleware-client.ts");
  const callback = read("src/app/auth/callback/route.ts");
  const authActions = read("src/server/auth/actions.ts");
  const browserClient = read("src/lib/supabase/browser-client.ts");

  it("LOGIN-SESSION-05 proxy redirects preserve refreshed session cookies", () => {
    expect(middleware).toContain("redirectWithSessionCookies");
    expect(middleware).toContain("cookiesToSet");
    expect(middleware).toContain("applySessionCookies");
    expect(proxy).toContain("redirectWithSessionCookies");
    expect(proxy).toContain("cookiesToSet");
    // Must not create bare redirects that drop Set-Cookie from refreshSession.
    expect(proxy).not.toMatch(/return NextResponse\.redirect\(/);
  });

  it("LOGIN-SESSION-05 auth callback writes exchange cookies onto the redirect response", () => {
    expect(callback).toContain("exchangeCodeForSession");
    expect(callback).toContain("response.cookies.set");
    expect(callback).toContain("cookiesToSet");
    expect(callback).toContain("recoveryFailurePath");
    expect(callback).toContain("@/lib/auth/recovery-callback");
    expect(callback).not.toContain("createAuthenticatedServerClient");
  });

  it("LOGIN-SESSION recovery exchange failures do not keep partial session cookies", () => {
    expect(callback).toContain("cookiesToSet.length = 0");
    expect(callback).toContain("exchangeFailed");
    expect(read("src/lib/auth/recovery-callback.ts")).toContain("recovery_link_invalid");
  });

  it("LOGIN-SESSION custom app session timeout is not present", () => {
    expect(authActions).not.toMatch(/setTimeout\s*\(/);
    expect(authActions).not.toMatch(/inactivity/i);
    expect(authActions).not.toMatch(/sessionTimeout/i);
    expect(browserClient).not.toMatch(/maxAge\s*:/);
    expect(middleware).not.toMatch(/maxAge\s*:\s*\d+/);
    expect(proxy).not.toMatch(/maxAge\s*:\s*\d+/);
  });

  it("LOGIN-SESSION-06 explicit signOut remains the logout path", () => {
    expect(authActions).toContain("export async function logoutAction");
    expect(authActions).not.toMatch(/export async function logoutAction[\s\S]*redirect\("\/"\)/);
    expect(read("src/components/layout/sign-out-button.tsx")).toContain(
      'router.replace("/login?reason=signed_out")',
    );
    expect(authActions).toContain("signOut");
    // Ordinary Sign out must stay local — not global revoke.
    expect(read("src/components/layout/sign-out-button.tsx")).toContain('scope: "local"');
    expect(authActions).toContain('options?.scope === "global" ? "global" : "local"');
  });

  it("LOGIN-SESSION resilience mounts browser refresh + expiry reason routing", () => {
    expect(read("src/app/(protected)/layout.tsx")).toContain("PlatformResilienceRoot");
    expect(read("src/components/session/session-continuity-provider.tsx")).toContain(
      "createBrowserSupabaseClient",
    );
    expect(read("src/server/authz/settle-auth-failure.ts")).toContain("session_expired");
    expect(read("src/lib/session/policy.ts")).toContain("isIdlePolicyEnforced");
    expect(read("src/lib/session/policy.ts")).toContain("return false");
  });
});
