import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  isPasswordResetDestination,
  recoveryFailurePath,
} from "@/lib/auth/recovery-callback";
import {
  decidePostLoginLanding,
  destinationForModuleRole,
} from "@/lib/auth/post-login-landing";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Auth recovery callback fail-closed", () => {
  const callback = read("src/app/auth/callback/route.ts");
  const authActions = read("src/server/auth/actions.ts");
  const vendorActions = read("src/server/auth/vendor-actions.ts");
  const forgotForm = read("src/components/auth/forgot-password-form.tsx");
  const resetForm = read("src/components/auth/reset-password-form.tsx");

  it("routes failed or missing recovery exchange away from reset-password", () => {
    expect(callback).toContain("exchangeCodeForSession");
    expect(callback).toContain("recoveryFailurePath");
    expect(callback).toContain("exchangeFailed");
    expect(callback).toContain("missingCodeForReset");
    expect(callback).toContain("cookiesToSet.length = 0");
    expect(isPasswordResetDestination("/reset-password?module=PLACEMENTS")).toBe(true);
    expect(isPasswordResetDestination("/academics/admin")).toBe(false);
    expect(recoveryFailurePath("/reset-password?module=ADMISSIONS")).toBe(
      "/forgot-password?error=recovery_link_invalid&module=ADMISSIONS",
    );
    expect(recoveryFailurePath("/reset-password?module=VENDOR")).toBe(
      "/vendor/forgot-password?error=recovery_link_invalid",
    );
    expect(recoveryFailurePath("/academics/admin")).toBe(
      "/forgot-password?error=recovery_link_invalid",
    );
  });

  it("rejects open-redirect style next values before recovery routing", () => {
    const helpers = read("src/lib/auth/recovery-callback.ts");
    expect(helpers).toContain('value.startsWith("//")');
    expect(helpers).toContain("safeAuthRedirectPath");
    expect(callback).toContain("resolveRecoveryNext");
    // Protocol-relative and absolute next values must collapse to "/" then generic forgot path.
    expect(recoveryFailurePath("//evil.example/phish")).toBe(
      "/forgot-password?error=recovery_link_invalid",
    );
  });

  it("gates password update on a recovery session and handles preview URL failures safely", () => {
    expect(authActions).toContain("auth.getUser()");
    expect(authActions).toContain("This reset link is invalid or has expired");
    expect(authActions).toContain("Password reset is temporarily unavailable for this environment");
    expect(vendorActions).toContain("Password reset is temporarily unavailable for this environment");
    expect(forgotForm).toContain("recovery_link_invalid");
    expect(resetForm).toContain("Request a new reset link");
  });

  it("never logs recovery tokens or full callback URLs", () => {
    expect(callback).not.toMatch(/logger\.(info|warn|error|debug)\([^)]*code/);
    expect(callback).not.toMatch(/console\.(log|info|warn|error)/);
    expect(authActions).not.toMatch(/redirectTo.*logger/);
  });

  it("ships Production recovery TokenHash → /auth/recover (not ConfirmationURL)", () => {
    const prodRecovery = read("docs/email/supabase-auth-templates/production/recovery.html");
    expect(prodRecovery).toContain("{{ .TokenHash }}");
    expect(prodRecovery).toContain("{{ .SiteURL }}/auth/recover?");
    expect(prodRecovery).toContain("type=recovery");
    expect(prodRecovery).toContain("redirect_to={{ .RedirectTo }}");
    expect(prodRecovery).not.toContain("{{ .ConfirmationURL }}");
    expect(prodRecovery).not.toMatch(/localhost|127\.0\.0\.1|wfjfqrhrvfxhtehipnwv/i);
    expect(prodRecovery).toContain("https://one.issm.in/email/issm-logo.png");
  });
});

describe("Vendor invite email fail-closed membership", () => {
  const vendorUsers = read("src/server/services/admissions/vendor-users.ts");
  const vendorUi = read("src/components/admissions/vendors-admin-workspace.tsx");

  it("does not activate Vendor Portal membership when invite email fails", () => {
    expect(vendorUsers).toContain('inviteStatus === "FAILED" ? "INACTIVE" : "ACTIVE"');
    expect(vendorUsers).toContain("Vendor Portal access was not activated");
    expect(vendorUsers).toContain('String(membership.invite_status ?? "") !== "FAILED"');
    expect(vendorUsers).toContain('status: "ACTIVE"');
    expect(vendorUi).toContain("Invite email failed — Vendor Portal access not activated");
    expect(vendorUi).not.toContain("Vendor account created, but invite email failed.");
  });

  it("allows resend for FAILED+INACTIVE and activates only after Auth SMTP success", () => {
    expect(vendorUsers).toContain("Reactivate the login before resending an invite");
    expect(vendorUsers).toContain('invite_status ?? "") !== "FAILED"');
    expect(vendorUsers).toContain("membershipActive: inviteStatus !== \"FAILED\"");
    expect(vendorUsers).toMatch(/identity\.delivery === "INVITE_SENT"[\s\S]*status: "ACTIVE"/);
  });
});

describe("Post-reset multi-role and unauthorized routing still apply", () => {
  it("routes multi-module users to the preferred workspace and ignores unauthorized deep links", () => {
    const multi = decidePostLoginLanding({
      isGlobalSuperAdmin: false,
      authorizedModules: ["ACADEMICS", "ADMISSIONS"],
      destinations: [
        destinationForModuleRole("ACADEMICS", "FACULTY"),
        destinationForModuleRole("ADMISSIONS", "MODULE_ADMIN"),
      ],
      nextPath: null,
      entryModule: "SMART",
    });
    expect(multi).toEqual({
      kind: "redirect",
      path: "/academics/faculty",
      reason: "preferred-module",
    });

    const unauthorized = decidePostLoginLanding({
      isGlobalSuperAdmin: false,
      authorizedModules: ["ACADEMICS"],
      destinations: [destinationForModuleRole("ACADEMICS", "FACULTY")],
      nextPath: "/placements/dashboard",
      entryModule: "SMART",
    });
    expect(unauthorized).toEqual({
      kind: "redirect",
      path: "/academics/faculty?notice=resume-unavailable",
      reason: "unauthorized-deep-link-fallback",
    });
    if (unauthorized.kind === "redirect") {
      const url = new URL(unauthorized.path, "https://issm.example");
      expect(url.pathname).toBe("/academics/faculty");
      expect(url.searchParams.get("notice")).toBe("resume-unavailable");
      expect(unauthorized.path).not.toMatch(/^\/placements\//);
    }
  });

  it("returns authorized deep links without a resume-unavailable notice", () => {
    const authorized = decidePostLoginLanding({
      isGlobalSuperAdmin: false,
      authorizedModules: ["ACADEMICS"],
      destinations: [destinationForModuleRole("ACADEMICS", "FACULTY")],
      nextPath: "/academics/faculty/timetable?week=2026-11-13",
      entryModule: "SMART",
    });
    expect(authorized).toEqual({
      kind: "redirect",
      path: "/academics/faculty/timetable?week=2026-11-13",
      reason: "authorized-deep-link",
    });
    if (authorized.kind === "redirect") {
      expect(authorized.path).not.toContain("notice=resume-unavailable");
    }
  });
});
