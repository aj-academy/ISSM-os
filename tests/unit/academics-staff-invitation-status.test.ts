import { describe, expect, it } from "vitest";
import {
  DEFAULT_INVITE_EXPIRY_MS,
  deriveAcademicsInvitationStatus,
} from "@/lib/academic/staff-invitation-status";

describe("deriveAcademicsInvitationStatus", () => {
  const now = Date.parse("2026-12-03T12:00:00.000Z");

  it("never assumes an ACTIVE account without sign-in is accepted", () => {
    const result = deriveAcademicsInvitationStatus({
      accountStatus: "ACTIVE",
      authLookupOk: true,
      invitedAt: "2026-12-03T10:00:00.000Z",
      emailConfirmedAt: null,
      lastSignInAt: null,
      latestInviteAudit: {
        action: "ACADEMICS_STAFF_INVITATION_CREATED",
        delivery: "INVITE_SENT",
        createdAt: "2026-12-03T10:00:00.000Z",
      },
      nowMs: now,
    });
    expect(result.lifecycleStatus).toBe("INVITATION_PENDING");
    expect(result.lifecycleLabel).toBe("Invitation pending");
    expect(result.canResendInvitation).toBe(true);
  });

  it("marks invitation accepted only when last_sign_in_at is at or after the latest invite", () => {
    const accepted = deriveAcademicsInvitationStatus({
      accountStatus: "ACTIVE",
      authLookupOk: true,
      invitedAt: "2026-12-03T09:00:00.000Z",
      emailConfirmedAt: "2026-12-03T09:15:00.000Z",
      lastSignInAt: "2026-12-03T09:15:00.000Z",
      latestInviteAudit: {
        action: "ACADEMICS_STAFF_INVITATION_CREATED",
        delivery: "INVITE_SENT",
        createdAt: "2026-12-03T09:00:00.000Z",
      },
      nowMs: now,
    });
    expect(accepted.lifecycleStatus).toBe("INVITATION_ACCEPTED");
    expect(accepted.lifecycleLabel).toBe("Invitation accepted");
    expect(accepted.canResendInvitation).toBe(false);
  });

  it("does not treat a historical sign-in before a newer invite resend as acceptance", () => {
    const resent = deriveAcademicsInvitationStatus({
      accountStatus: "ACTIVE",
      authLookupOk: true,
      invitedAt: "2026-12-03T11:30:00.000Z",
      emailConfirmedAt: "2026-12-01T08:00:00.000Z",
      lastSignInAt: "2026-12-01T08:05:00.000Z",
      latestInviteAudit: {
        action: "ACADEMICS_STAFF_INVITATION_RESENT",
        delivery: "INVITE_SENT",
        createdAt: "2026-12-03T11:30:00.000Z",
      },
      nowMs: now,
    });
    expect(resent.lifecycleStatus).toBe("INVITATION_PENDING");
    expect(resent.canResendInvitation).toBe(true);
  });

  it("marks expired when invite exceeds expiry window without sign-in", () => {
    const expiredAt = new Date(now - DEFAULT_INVITE_EXPIRY_MS - 60_000).toISOString();
    const result = deriveAcademicsInvitationStatus({
      accountStatus: "ACTIVE",
      authLookupOk: true,
      invitedAt: expiredAt,
      emailConfirmedAt: null,
      lastSignInAt: null,
      latestInviteAudit: {
        action: "ACADEMICS_STAFF_INVITATION_CREATED",
        delivery: "INVITE_SENT",
        createdAt: expiredAt,
      },
      nowMs: now,
    });
    expect(result.lifecycleStatus).toBe("INVITATION_EXPIRED");
    expect(result.lifecycleLabel).toBe("Invitation expired");
    expect(result.canResendInvitation).toBe(true);
  });

  it("marks failed when latest audit indicates delivery failure", () => {
    const result = deriveAcademicsInvitationStatus({
      accountStatus: "ACTIVE",
      authLookupOk: true,
      invitedAt: null,
      emailConfirmedAt: null,
      lastSignInAt: null,
      latestInviteAudit: {
        action: "ACADEMICS_STAFF_INVITATION_RESENT",
        delivery: "FAILED",
        failed: true,
        createdAt: "2026-12-03T11:00:00.000Z",
      },
      nowMs: now,
    });
    expect(result.lifecycleStatus).toBe("INVITATION_FAILED");
    expect(result.lifecycleLabel).toBe("Invitation failed");
    expect(result.canResendInvitation).toBe(true);
  });

  it("marks revoked when account is INACTIVE or SUSPENDED", () => {
    const result = deriveAcademicsInvitationStatus({
      accountStatus: "INACTIVE",
      authLookupOk: true,
      invitedAt: "2026-12-03T08:00:00.000Z",
      emailConfirmedAt: "2026-12-03T08:10:00.000Z",
      lastSignInAt: "2026-12-03T08:10:00.000Z",
      nowMs: now,
    });
    expect(result.lifecycleStatus).toBe("INVITATION_REVOKED");
    expect(result.lifecycleLabel).toBe("Invitation revoked");
    expect(result.canResendInvitation).toBe(false);
  });

  it("marks existing account access granted when reused and previously signed in", () => {
    const result = deriveAcademicsInvitationStatus({
      accountStatus: "ACTIVE",
      authLookupOk: true,
      invitedAt: null,
      emailConfirmedAt: "2026-11-10T09:00:00.000Z",
      lastSignInAt: "2026-12-01T10:00:00.000Z",
      latestInviteAudit: {
        action: "ACADEMICS_STAFF_INVITATION_CREATED",
        delivery: "REUSED",
        createdAt: "2026-12-03T11:00:00.000Z",
      },
      nowMs: now,
    });
    expect(result.lifecycleStatus).toBe("EXISTING_ACCOUNT_GRANTED");
    expect(result.lifecycleLabel).toBe("Existing account access granted");
    expect(result.canResendInvitation).toBe(false);
  });

  it("reports neutral unavailable state instead of inventing acceptance when auth lookup fails", () => {
    const result = deriveAcademicsInvitationStatus({
      accountStatus: "ACTIVE",
      authLookupOk: false,
      nowMs: now,
    });
    expect(result.lifecycleStatus).toBe("STATUS_UNAVAILABLE");
    expect(result.lifecycleLabel).toBe("Invitation status unavailable");
    expect(result.canResendInvitation).toBe(false);
  });
});
