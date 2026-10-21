import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { classifyAuthInviteFailure } from "@/lib/auth/invite-delivery";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const provision = read("src/server/services/user-provisioning/provision.ts");
const staffInvite = read("src/server/services/admissions/staff-invite.ts");
const globalInvite = read("src/server/services/global-admin/invite.ts");

describe("classifyAuthInviteFailure", () => {
  it("detects already-registered identities", () => {
    expect(classifyAuthInviteFailure({ message: "User already registered", status: 422 })).toBe(
      "already_exists",
    );
    expect(classifyAuthInviteFailure({ code: "email_exists" })).toBe("already_exists");
  });

  it("detects Auth SMTP / rate-limit delivery blocks", () => {
    expect(classifyAuthInviteFailure({ code: "over_email_send_rate_limit", status: 429 })).toBe(
      "delivery_blocked",
    );
    expect(classifyAuthInviteFailure({ code: "email_address_invalid" })).toBe("delivery_blocked");
    expect(classifyAuthInviteFailure({ message: "Error sending invite email via SMTP" })).toBe(
      "delivery_blocked",
    );
    expect(classifyAuthInviteFailure({ message: "Email provider is not configured" })).toBe(
      "delivery_blocked",
    );
  });

  it("treats network timeouts and 5xx as delivery_blocked (fail-closed)", () => {
    expect(classifyAuthInviteFailure({ message: "fetch failed", status: 500 })).toBe(
      "delivery_blocked",
    );
    expect(classifyAuthInviteFailure({ message: "Request timed out" })).toBe("delivery_blocked");
    expect(classifyAuthInviteFailure({ message: "ECONNRESET" })).toBe("delivery_blocked");
    expect(classifyAuthInviteFailure({ status: 503, message: "unavailable" })).toBe(
      "delivery_blocked",
    );
  });

  it("defaults unknown errors to other (still fail-closed)", () => {
    expect(classifyAuthInviteFailure({ message: "unexpected auth admin failure" })).toBe("other");
    expect(classifyAuthInviteFailure(null)).toBe("other");
  });
});

describe("fail-closed Auth invite provisioning", () => {
  it("refuses createUser email_confirm fallback when invite delivery fails", () => {
    const inviteDelivery = read("src/lib/auth/invite-delivery.ts");
    expect(provision).toContain("INVITE_EMAIL_DELIVERY_FAILED");
    expect(provision).toContain("refusing silent createUser fallback");
    expect(provision).toContain("classifyAuthInviteFailure");
    expect(provision).toContain("never_activated");
    expect(provision).toContain("resend_never_activated");
    expect(provision).not.toMatch(/admin\.createUser\s*\(/);
    expect(provision).not.toMatch(/delivery\s*=\s*"INVITE_FALLBACK_NO_EMAIL"/);
    expect(inviteDelivery).toContain("over_email_send_rate_limit");
    expect(inviteDelivery).toContain("AUTH_INVITE_ORPHAN_RECOVERY");
    // Success delivery union no longer includes silent fallback.
    expect(provision).toMatch(/export type AuthIdentityDelivery = "INVITE_SENT" \| "REUSED"/);
  });

  it("does not present failed Auth invite delivery as successful staff/admin invite", () => {
    expect(staffInvite).not.toContain("INVITE_FALLBACK_NO_EMAIL");
    expect(staffInvite).not.toMatch(/Invite email could not be delivered.*Forgot Password/i);
    expect(globalInvite).not.toContain("INVITE_FALLBACK_NO_EMAIL");
    expect(globalInvite).not.toMatch(/Invite email could not be delivered — ask the user/i);
  });

  it("documents orphan Auth recovery without automatic Auth user deletion", () => {
    const inviteDelivery = read("src/lib/auth/invite-delivery.ts");
    expect(inviteDelivery).toMatch(/will not delete production Auth users/i);
    expect(provision).toContain("orphanAuthMayExist");
    expect(provision).not.toMatch(/auth\.admin\.deleteUser/);
  });

  it("keeps existing-user reuse and password-reset fail-closed paths", () => {
    expect(provision).toContain('delivery: "REUSED"');
    expect(staffInvite).toContain("Existing account was reused");
    expect(staffInvite).toContain("Password reset email could not be delivered");
    expect(staffInvite).toContain("ADMISSIONS_STAFF_PASSWORD_RESET_SENT");
  });

  it("gates already_exists recovery on verified activation before REUSED", () => {
    expect(provision).toContain("reuseActivatedOrResendInvite");
    expect(provision).toContain("already_exists_activation_gate");
    expect(provision).toContain('activation === "activated"');
    // already_exists must not return REUSED without the activation helper.
    const alreadyExistsBlock = provision.slice(
      provision.indexOf('failureClass === "already_exists"'),
      provision.indexOf("Fail-closed: never createUser"),
    );
    expect(alreadyExistsBlock).toContain("reuseActivatedOrResendInvite");
    expect(alreadyExistsBlock).not.toMatch(/delivery:\s*"REUSED"/);
  });

  it("keeps cross-institution invite FORBIDDEN on Admissions staff caller", () => {
    expect(staffInvite).toContain(
      "This email belongs to a user in another institution and cannot be invited here.",
    );
    expect(staffInvite).toContain('inviteRedirectModule: "ADMISSIONS"');
    expect(globalInvite).toContain("ensureAuthAppUser");
  });
});
