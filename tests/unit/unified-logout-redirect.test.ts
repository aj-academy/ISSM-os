import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  isLocalSignOutInProgress,
  markLocalSignOutInProgress,
} from "@/lib/auth/active-identity-sync";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("unified application-wide logout to common login", () => {
  it("redirects both normal sign-out and sign-out all devices to /login?reason=signed_out", () => {
    const button = read("src/components/layout/sign-out-button.tsx");
    expect(button).toContain('const UNIFIED_SIGNED_OUT_HREF = "/login?reason=signed_out"');
    expect(button).toContain("markLocalSignOutInProgress(true)");
    expect(button).toContain('await logoutAction({ scope: "local" })');
    expect(button).toContain("await signOutAllDevicesAction()");
    expect(button).toContain("window.location.replace(UNIFIED_SIGNED_OUT_HREF)");
    expect(button).toContain('router.replace("/login?reason=signed_out")');
  });

  it("canonical /login page renders Sign in to ISSM College OS with SMART module", () => {
    const loginPage = read("src/app/(auth)/login/page.tsx");
    expect(loginPage).toContain('module="SMART"');
    expect(loginPage).toContain('label="Sign in to ISSM College OS"');
  });

  it("AuthIdentityGuard routes signed-out tabs to /login?reason=signed_out instead of module reload", () => {
    const guard = read("src/components/auth/auth-identity-guard.tsx");
    expect(guard).toContain("trySilentSessionRefreshOnce");
    expect(guard).toContain("refreshBrowserSessionOnce");
    expect(guard).toContain("refreshAttemptedRef");
    expect(guard).toContain("isLocalSignOutInProgress()");
    expect(guard).toContain('window.location.replace("/login?reason=signed_out")');
  });


  it("proxy sets no-store Cache-Control on protected module responses", () => {
    const proxy = read("src/proxy.ts");
    expect(proxy).toContain("private, no-store, no-cache, must-revalidate");
  });

  it("tracks in-flight manual sign-out state cleanly", () => {
    markLocalSignOutInProgress(false);
    expect(isLocalSignOutInProgress()).toBe(false);
    markLocalSignOutInProgress(true);
    expect(isLocalSignOutInProgress()).toBe(true);
    markLocalSignOutInProgress(false);
    expect(isLocalSignOutInProgress()).toBe(false);
  });
});
