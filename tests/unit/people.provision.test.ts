import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(
  path.resolve(process.cwd(), "src/server/services/user-provisioning/provision.ts"),
  "utf8",
);

describe("controlled user provisioning", () => {
  it("SEC-01 does not generate or store plaintext passwords", () => {
    expect(source).toContain("inviteUserByEmail");
    expect(source).toContain("createUser");
    expect(source).not.toMatch(/123456|welcome123|student@123|generatePassword|plaintext/i);
    expect(source).not.toContain("password:");
  });

  it("falls back to createUser when invite email delivery is blocked", () => {
    expect(source).toContain("over_email_send_rate_limit");
    expect(source).toContain("email_address_invalid");
    expect(source).toContain("email_confirm: true");
    expect(source).toContain("INVITE_FALLBACK_NO_EMAIL");
    expect(source).toMatch(/deliveryBlocked|invite delivery blocked/i);
  });

  it("passes redirectTo on inviteUserByEmail using resolveAppUrl", () => {
    expect(source).toContain("authInviteRedirectTo");
    expect(source).toContain("redirectTo: authInviteRedirectTo");
    expect(source).not.toContain("issm-os.vercel.app");
  });

  it("uses service-role only for auth invite and role assignment", () => {
    expect(source).toContain("createServiceRoleClient");
    expect(source).toContain("isServiceRoleConfigured");
  });

  it("grants Academic Operations only during academic user provisioning", () => {
    expect(source).toContain('module: "ACADEMICS"');
    expect(source).not.toContain('module: "ADMISSIONS"');
    expect(source).not.toContain('module: "PLACEMENTS"');
  });

  it("reuses existing Auth/app users instead of inviting twice", () => {
    expect(source).toContain("existingUserId");
    expect(source).toContain("findAuthUserIdByEmail");
    expect(source).toContain("findAppUserByEmail");
    expect(source).toContain("reused");
    expect(source).toMatch(/already|email_exists/);
  });
});
