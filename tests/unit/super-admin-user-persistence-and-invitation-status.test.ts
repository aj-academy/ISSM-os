import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  derivePlatformUserInvitationStatus,
  PLATFORM_INVITATION_AUDIT_ACTIONS,
} from "@/lib/academic/staff-invitation-status";

const {
  requireGlobalSuperAdminMock,
  ensureAuthAppUserMock,
  syncAppUserStatusMock,
  grantModuleAccessForUserMock,
  assignModuleAdminMock,
  writeAuditLogMock,
  serviceFromMock,
  serviceRpcMock,
  callOrder,
} = vi.hoisted(() => ({
  requireGlobalSuperAdminMock: vi.fn(),
  ensureAuthAppUserMock: vi.fn(),
  syncAppUserStatusMock: vi.fn(),
  grantModuleAccessForUserMock: vi.fn(),
  assignModuleAdminMock: vi.fn(),
  writeAuditLogMock: vi.fn(),
  serviceFromMock: vi.fn(),
  serviceRpcMock: vi.fn(),
  callOrder: [] as string[],
}));

vi.mock("server-only", () => ({}));

vi.mock("@/lib/env/server", () => ({
  isServiceRoleConfigured: () => true,
}));

vi.mock("@/server/authz/require-user", () => ({
  requireGlobalSuperAdmin: requireGlobalSuperAdminMock,
}));

vi.mock("@/server/services/user-provisioning/provision", () => ({
  ensureAuthAppUser: ensureAuthAppUserMock,
  syncAppUserStatus: syncAppUserStatusMock,
}));

vi.mock("@/server/services/global-admin/platform-access", () => ({
  grantModuleAccessForUser: grantModuleAccessForUserMock,
  assignModuleAdmin: assignModuleAdminMock,
}));

vi.mock("@/server/audit/write-audit", () => ({
  writeAuditLog: writeAuditLogMock,
}));

vi.mock("@/server/db/service-role-client", () => ({
  createServiceRoleClient: () => ({
    from: serviceFromMock,
    rpc: serviceRpcMock,
  }),
}));

import {
  invitePlatformUser,
  planPlatformInviteDataClassAlignment,
} from "@/server/services/global-admin/invite";

const INSTITUTION_ID = "11111111-1111-4111-8111-111111111111";
const ACTOR_ID = "22222222-2222-4222-8222-222222222222";
const TARGET_ID = "33333333-3333-4333-8333-333333333333";
const CAMPUS_ID = "44444444-4444-4444-8444-444444444444";

function mockUsersLookup(rowsById: Record<string, Record<string, unknown> | null>) {
  serviceFromMock.mockImplementation((table: string) => {
    if (table !== "users") throw new Error(`Unexpected table: ${table}`);
    return {
      select: () => ({
        eq: (_col: string, id: string) => ({
          maybeSingle: async () => ({
            data: rowsById[id] ?? null,
            error: null,
          }),
        }),
      }),
    };
  });
}

describe("planPlatformInviteDataClassAlignment", () => {
  it("classifies newly provisioned UNKNOWN user as REAL for a REAL Global Super Admin", () => {
    const plan = planPlatformInviteDataClassAlignment({
      actorDataClass: "REAL",
      targetDataClass: "UNKNOWN",
      targetEmail: "dean@issm.in",
    });
    expect(plan).toEqual({
      kind: "classify",
      dataClass: "REAL",
      evidence: "USER_PROVISIONING",
      reason: "Global Super Admin provisioned institutional platform user.",
    });
  });

  it("is idempotent when retrying an already-REAL user from a REAL Global Super Admin", () => {
    expect(
      planPlatformInviteDataClassAlignment({
        actorDataClass: "REAL",
        targetDataClass: "REAL",
        targetEmail: "dean@issm.in",
      }),
    ).toEqual({ kind: "noop" });
  });

  it("refuses synthetic test emails when actor is a REAL Global Super Admin", () => {
    const plan = planPlatformInviteDataClassAlignment({
      actorDataClass: "REAL",
      targetDataClass: "UNKNOWN",
      targetEmail: "qa.user@issm.test",
    });
    expect(plan.kind).toBe("reject");
    if (plan.kind === "reject") {
      expect(plan.code).toBe("VALIDATION_ERROR");
    }
  });

  it("refuses linking a TEST user from a REAL Global Super Admin session", () => {
    const plan = planPlatformInviteDataClassAlignment({
      actorDataClass: "REAL",
      targetDataClass: "TEST",
      targetEmail: "qa.user@issm.test",
    });
    expect(plan.kind).toBe("reject");
    if (plan.kind === "reject") {
      expect(plan.code).toBe("FORBIDDEN");
    }
  });

  it("classifies newly provisioned UNKNOWN user as TEST for a TEST Global Super Admin", () => {
    const plan = planPlatformInviteDataClassAlignment({
      actorDataClass: "TEST",
      targetDataClass: "UNKNOWN",
      targetEmail: "qa.staff@issm.test",
    });
    expect(plan).toEqual({
      kind: "classify",
      dataClass: "TEST",
      evidence: "ADMIN_VERIFIED",
      reason: "TEST Global Super Admin provisioned test platform user.",
    });
  });

  it("refuses modifying a REAL user from a TEST Global Super Admin session", () => {
    const plan = planPlatformInviteDataClassAlignment({
      actorDataClass: "TEST",
      targetDataClass: "REAL",
      targetEmail: "real.staff@issm.in",
    });
    expect(plan.kind).toBe("reject");
    if (plan.kind === "reject") {
      expect(plan.code).toBe("FORBIDDEN");
    }
  });

  it("never auto-promotes UNKNOWN targets when actor is UNKNOWN, and still blocks TEST targets", () => {
    expect(
      planPlatformInviteDataClassAlignment({
        actorDataClass: "UNKNOWN",
        targetDataClass: "UNKNOWN",
        targetEmail: "staff@issm.in",
      }),
    ).toEqual({ kind: "noop" });

    const blocked = planPlatformInviteDataClassAlignment({
      actorDataClass: "UNKNOWN",
      targetDataClass: "TEST",
      targetEmail: "qa@issm.test",
    });
    expect(blocked.kind).toBe("reject");
  });
});

describe("invitePlatformUser persistence and data_class classification", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    callOrder.length = 0;

    requireGlobalSuperAdminMock.mockResolvedValue({
      user: { id: ACTOR_ID, institution_id: INSTITUTION_ID },
    });
    ensureAuthAppUserMock.mockImplementation(async () => {
      callOrder.push("ensureAuthAppUser");
      return {
        id: TARGET_ID,
        email: "new.admin@issm.in",
        delivery: "INVITE_SENT",
        reused: false,
        provisioned: true,
      };
    });
    syncAppUserStatusMock.mockImplementation(async () => {
      callOrder.push("syncAppUserStatus");
    });
    grantModuleAccessForUserMock.mockImplementation(async () => {
      callOrder.push("grantModuleAccessForUser");
    });
    assignModuleAdminMock.mockImplementation(async () => {
      callOrder.push("assignModuleAdmin");
    });
    writeAuditLogMock.mockResolvedValue(undefined);
    serviceRpcMock.mockImplementation(async (fn: string) => {
      callOrder.push(`rpc:${fn}`);
      return { data: null, error: null };
    });
  });

  it("classifies a newly invited REAL institutional user before granting module access and role", async () => {
    mockUsersLookup({
      [ACTOR_ID]: { id: ACTOR_ID, data_class: "REAL" },
      [TARGET_ID]: {
        id: TARGET_ID,
        institution_id: INSTITUTION_ID,
        status: "ACTIVE",
        data_class: "UNKNOWN",
      },
    });

    const result = await invitePlatformUser({
      fullName: "New Module Admin",
      email: "new.admin@issm.in",
      phone: "9876543210",
      modules: ["ACADEMICS"],
      moduleRoles: { ACADEMICS: "MODULE_ADMIN" },
      campusId: CAMPUS_ID,
    });

    expect(result.userId).toBe(TARGET_ID);
    expect(result.delivery).toBe("INVITE_SENT");
    expect(serviceRpcMock).toHaveBeenCalledWith("classify_user_data_class", {
      p_user_id: TARGET_ID,
      p_data_class: "REAL",
      p_evidence: "USER_PROVISIONING",
      p_reason: "Global Super Admin provisioned institutional platform user.",
    });
    expect(callOrder).toEqual([
      "ensureAuthAppUser",
      "syncAppUserStatus",
      "rpc:classify_user_data_class",
      "grantModuleAccessForUser",
      "assignModuleAdmin",
    ]);
  });

  it("fails closed when classify_user_data_class returns an error instead of reporting success", async () => {
    mockUsersLookup({
      [ACTOR_ID]: { id: ACTOR_ID, data_class: "REAL" },
      [TARGET_ID]: {
        id: TARGET_ID,
        institution_id: INSTITUTION_ID,
        status: "ACTIVE",
        data_class: "UNKNOWN",
      },
    });
    serviceRpcMock.mockResolvedValueOnce({
      data: null,
      error: { code: "42501", message: "CLASSIFY_USER_DATA_CLASS_FORBIDDEN" },
    });

    await expect(
      invitePlatformUser({
        fullName: "New Module Admin",
        email: "new.admin@issm.in",
        modules: ["ACADEMICS"],
        moduleRoles: { ACADEMICS: "MODULE_ADMIN" },
        campusId: CAMPUS_ID,
      }),
    ).rejects.toThrow(/institutional scope classification could not be completed/i);

    expect(grantModuleAccessForUserMock).not.toHaveBeenCalled();
    expect(assignModuleAdminMock).not.toHaveBeenCalled();
  });

  it("rejects synthetic test emails from a REAL GSA before sending any Auth invitation", async () => {
    mockUsersLookup({
      [ACTOR_ID]: { id: ACTOR_ID, data_class: "REAL" },
    });

    await expect(
      invitePlatformUser({
        fullName: "Synthetic User",
        email: "synthetic.user@issm.test",
        modules: ["ACADEMICS"],
        moduleRoles: { ACADEMICS: "MODULE_ADMIN" },
        campusId: CAMPUS_ID,
      }),
    ).rejects.toThrow(/synthetic test email addresses cannot be provisioned/i);

    expect(ensureAuthAppUserMock).not.toHaveBeenCalled();
    expect(serviceRpcMock).not.toHaveBeenCalled();
  });

  it("skips redundant classification on safe retry when target is already REAL", async () => {
    mockUsersLookup({
      [ACTOR_ID]: { id: ACTOR_ID, data_class: "REAL" },
      [TARGET_ID]: {
        id: TARGET_ID,
        institution_id: INSTITUTION_ID,
        status: "ACTIVE",
        data_class: "REAL",
      },
    });

    await invitePlatformUser({
      fullName: "Existing Admin",
      email: "new.admin@issm.in",
      modules: ["ACADEMICS"],
      moduleRoles: { ACADEMICS: "MODULE_ADMIN" },
      campusId: CAMPUS_ID,
    });

    expect(serviceRpcMock).not.toHaveBeenCalled();
    expect(grantModuleAccessForUserMock).toHaveBeenCalledTimes(1);
    expect(assignModuleAdminMock).toHaveBeenCalledTimes(1);
  });
});

describe("derivePlatformUserInvitationStatus", () => {
  it("reports Invitation sent — pending acceptance after GSA invite before sign-in", () => {
    const derived = derivePlatformUserInvitationStatus({
      authLookupOk: true,
      invitedAt: "2026-12-04T09:00:00.000Z",
      emailConfirmedAt: null,
      lastSignInAt: null,
      latestInviteAudit: {
        action: "PLATFORM_USER_INVITED",
        delivery: "INVITE_SENT",
        createdAt: "2026-12-04T09:00:00.000Z",
      },
    });
    expect(derived.status).toBe("INVITATION_PENDING");
    expect(derived.label).toBe("Invitation sent — pending acceptance");
  });

  it("reports Invitation accepted only when last_sign_in_at is at or after the latest invite", () => {
    const derived = derivePlatformUserInvitationStatus({
      authLookupOk: true,
      invitedAt: "2026-12-04T09:00:00.000Z",
      emailConfirmedAt: "2026-12-04T09:10:00.000Z",
      lastSignInAt: "2026-12-04T09:10:00.000Z",
      latestInviteAudit: {
        action: "PLATFORM_USER_INVITED",
        delivery: "INVITE_SENT",
        createdAt: "2026-12-04T09:00:00.000Z",
      },
    });
    expect(derived.status).toBe("INVITATION_ACCEPTED");
    expect(derived.label).toBe("Invitation accepted");
    expect(derived.acceptedAt).toBe("2026-12-04T09:10:00.000Z");
  });

  it("does not treat an unconfirmed sign-in without email_confirmed_at as invitation acceptance", () => {
    const derived = derivePlatformUserInvitationStatus({
      authLookupOk: true,
      invitedAt: "2026-12-04T09:00:00.000Z",
      emailConfirmedAt: null,
      lastSignInAt: "2026-12-04T09:10:00.000Z",
      latestInviteAudit: {
        action: "PLATFORM_USER_INVITED",
        delivery: "INVITE_SENT",
        createdAt: "2026-12-04T09:00:00.000Z",
      },
    });
    expect(derived.status).toBe("INVITATION_PENDING");
    expect(derived.label).toBe("Invitation sent — pending acceptance");
  });

  it("does not treat an old login before a newer invite as acceptance", () => {
    const derived = derivePlatformUserInvitationStatus({
      authLookupOk: true,
      invitedAt: "2026-12-04T10:00:00.000Z",
      emailConfirmedAt: "2026-11-20T08:00:00.000Z",
      lastSignInAt: "2026-11-20T08:05:00.000Z",
      latestInviteAudit: {
        action: "PLATFORM_USER_INVITED",
        delivery: "INVITE_SENT",
        createdAt: "2026-12-04T10:00:00.000Z",
      },
    });
    expect(derived.status).toBe("INVITATION_PENDING");
    expect(derived.label).toBe("Invitation sent — pending acceptance");
  });

  it("never displays a failed invitation attempt as sent", () => {
    const derived = derivePlatformUserInvitationStatus({
      authLookupOk: true,
      invitedAt: null,
      emailConfirmedAt: null,
      lastSignInAt: null,
      latestInviteAudit: {
        action: "ACADEMICS_STAFF_INVITATION_RESENT",
        delivery: "FAILED",
        failed: true,
        createdAt: "2026-12-04T10:00:00.000Z",
      },
    });
    expect(derived.status).toBe("INVITATION_FAILED");
    expect(derived.label).toBe("Invitation failed");
  });

  it("reports Invitation not sent when user has never been invited and has never signed in", () => {
    const derived = derivePlatformUserInvitationStatus({
      authLookupOk: true,
      invitedAt: null,
      emailConfirmedAt: null,
      lastSignInAt: null,
      latestInviteAudit: null,
    });
    expect(derived.status).toBe("INVITATION_NOT_SENT");
    expect(derived.label).toBe("Invitation not sent");
  });

  it("reports Invitation status unavailable when historical invitation evidence is absent for an existing signed-in user", () => {
    const derived = derivePlatformUserInvitationStatus({
      authLookupOk: true,
      invitedAt: null,
      emailConfirmedAt: "2026-10-01T08:00:00.000Z",
      lastSignInAt: "2026-12-04T08:00:00.000Z",
      latestInviteAudit: null,
    });
    expect(derived.status).toBe("STATUS_UNAVAILABLE");
    expect(derived.label).toBe("Invitation status unavailable");
  });

  it("reports Invitation status unavailable when Auth metadata lookup fails", () => {
    const derived = derivePlatformUserInvitationStatus({
      authLookupOk: false,
      latestInviteAudit: {
        action: "PLATFORM_USER_INVITED",
        delivery: "INVITE_SENT",
        createdAt: "2026-12-04T09:00:00.000Z",
      },
    });
    expect(derived.status).toBe("STATUS_UNAVAILABLE");
    expect(derived.label).toBe("Invitation status unavailable");
  });

  it("supports all platform and module invitation audit actions", () => {
    expect(PLATFORM_INVITATION_AUDIT_ACTIONS).toContain("PLATFORM_USER_INVITED");
    expect(PLATFORM_INVITATION_AUDIT_ACTIONS).toContain("ADMISSIONS_STAFF_INVITED");
    expect(PLATFORM_INVITATION_AUDIT_ACTIONS).toContain("ACADEMICS_STAFF_INVITATION_CREATED");
    expect(PLATFORM_INVITATION_AUDIT_ACTIONS).toContain("ACADEMICS_STAFF_INVITATION_RESENT");

    const admissionsDerived = derivePlatformUserInvitationStatus({
      authLookupOk: true,
      invitedAt: null,
      emailConfirmedAt: null,
      lastSignInAt: null,
      latestInviteAudit: {
        action: "ADMISSIONS_STAFF_INVITED",
        delivery: "INVITE_SENT",
        createdAt: "2026-12-04T09:00:00.000Z",
      },
    });
    expect(admissionsDerived.status).toBe("INVITATION_PENDING");
  });
});

describe("Global Super Admin Users table UI contract", () => {
  const usersUi = readFileSync(
    path.resolve(process.cwd(), "src/components/super-admin/users-workspace.tsx"),
    "utf8",
  );

  it("keeps the exact existing 8 columns and renders invitation status inside the Status column only", () => {
    const columnKeys = [...usersUi.matchAll(/key:\s*"([^"]+)"/g)].map((m) => m[1]);
    expect(columnKeys).toEqual([
      "full_name",
      "email",
      "status",
      "platform_roles",
      "module_access",
      "module_roles",
      "campus",
      "actions",
    ]);
    expect(usersUi).toContain("userStatusLabel(row.status)");
    expect(usersUi).toContain("row.invitation_status_label");
    // Resend is an unconditional icon action inside the existing Actions column, not a ninth column.
    const actionsBlockMatch = usersUi.match(
      /<SuperAdminIconActions>([\s\S]*?)<\/SuperAdminIconActions>/,
    );
    expect(actionsBlockMatch).not.toBeNull();
    const actionsBlock = actionsBlockMatch?.[1] ?? "";
    expect(actionsBlock).toContain('data-action="RESEND_INVITATION"');
    expect(actionsBlock).toContain('icon="resend"');
    expect(actionsBlock).not.toContain("row.invitation_status");
  });
});
