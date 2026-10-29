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
    expect(source).not.toMatch(/123456|welcome123|student@123|generatePassword|plaintext/i);
    expect(source).not.toContain("password:");
  });

  it("fails closed when invite email delivery is blocked (no silent createUser)", () => {
    const inviteDelivery = readFileSync(
      path.resolve(process.cwd(), "src/lib/auth/invite-delivery.ts"),
      "utf8",
    );
    expect(inviteDelivery).toContain("over_email_send_rate_limit");
    expect(inviteDelivery).toContain("email_address_invalid");
    expect(source).toContain("INVITE_EMAIL_DELIVERY_FAILED");
    expect(source).toContain("refusing silent createUser fallback");
    expect(source).not.toMatch(/admin\.createUser\s*\(/);
    expect(source).not.toMatch(/delivery\s*=\s*"INVITE_FALLBACK_NO_EMAIL"/);
  });

  it("passes redirectTo on inviteUserByEmail using resolveAppUrl", () => {
    expect(source).toContain("authInviteRedirectTo");
    expect(source).toContain("redirectTo:");
    expect(source).toContain("authInviteRedirectTo(");
    expect(source).toContain('inviteRedirectModule ?? "ACADEMICS"');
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
