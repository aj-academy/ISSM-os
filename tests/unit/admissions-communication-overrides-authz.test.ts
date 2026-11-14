import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertCanSendStudentRecordEmail,
  assertCanWriteCustomEmailContent,
  resolveStudentCommunicationCapabilities,
} from "@/lib/admissions/student-communication-permissions";
import {
  canAccessAdmissionsStaff,
  canManageAdmissionsTeam,
  isAdmissionsAdminRoles,
} from "@/lib/admissions/access";

vi.mock("server-only", () => ({}));

const INST_A = "11111111-1111-4111-8111-111111111111";
const INST_B = "22222222-2222-4222-8222-222222222222";

const serviceRoleConfigured = vi.hoisted(() => ({ value: false }));

vi.mock("@/lib/env/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/env/server")>();
  return {
    ...actual,
    isServiceRoleConfigured: () => serviceRoleConfigured.value,
  };
});

vi.mock("@/server/db/service-role-client", () => ({
  createServiceRoleClient: () => {
    if (!serviceRoleConfigured.value) {
      throw new AppError("INTERNAL_ERROR", "Privileged database access is not configured.");
    }
    return {
      from: (table: string) => {
        expect(table).toBe("admission_staff_communication_overrides");
        return {
          select: () => ({
            eq: (_column: string, value: string) => ({
              eq: (_column2: string, value2: string) =>
                Promise.resolve({
                  data: [
                    {
                      capability: "write_custom",
                      allowed: true,
                      institution_id: value,
                      staff_user_id: value2,
                    },
                  ],
                  error: null,
                }),
            }),
          }),
        };
      },
    };
  },
}));

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("admissions communication overrides vs authorization", () => {
  beforeEach(() => {
    serviceRoleConfigured.value = false;
  });

  it("lets MODULE_ADMIN keep Admissions access without privileged credentials", async () => {
    expect(
      isAdmissionsAdminRoles(["MODULE_ADMIN"], [
        { module: "ADMISSIONS", role: "MODULE_ADMIN" },
      ]),
    ).toBe(true);
    expect(
      canManageAdmissionsTeam(["MODULE_ADMIN"], true, [
        { module: "ADMISSIONS", role: "MODULE_ADMIN" },
      ]),
    ).toBe(true);

    const { loadStaffCommunicationOverrides } = await import(
      "@/server/services/admissions/communications/staff-communication-overrides"
    );
    await expect(loadStaffCommunicationOverrides(INST_A, "user-admin")).resolves.toEqual([]);

    const caps = resolveStudentCommunicationCapabilities({
      canManageLeadOps: true,
      overrides: [],
    });
    expect(caps.canSendStudentRecordEmail).toBe(true);
    // Custom content still requires an explicit write_custom override.
    expect(caps.canWriteCustomEmailContent).toBe(false);
  });

  it("still denies unauthorized users without privileged credentials", async () => {
    expect(isAdmissionsAdminRoles(["FACULTY"], [])).toBe(false);
    expect(
      canAccessAdmissionsStaff({
        hasAdmissionsModule: false,
        isSuperAdmin: false,
        membershipStatus: null,
        membershipInstitutionId: null,
        sessionInstitutionId: INST_A,
      }),
    ).toBe(false);
    expect(
      canAccessAdmissionsStaff({
        hasAdmissionsModule: true,
        isSuperAdmin: false,
        membershipStatus: null,
        membershipInstitutionId: null,
        sessionInstitutionId: INST_A,
      }),
    ).toBe(false);

    const { loadStaffCommunicationOverrides } = await import(
      "@/server/services/admissions/communications/staff-communication-overrides"
    );
    await expect(loadStaffCommunicationOverrides(INST_A, "user-none")).resolves.toEqual([]);
    const caps = resolveStudentCommunicationCapabilities({
      canManageLeadOps: false,
      overrides: [],
    });
    expect(caps.canSendStudentRecordEmail).toBe(false);
    expect(() => assertCanSendStudentRecordEmail(caps)).toThrow(AppError);
  });

  it("keeps active and inactive module grants distinct from override loading", () => {
    expect(
      canAccessAdmissionsStaff({
        hasAdmissionsModule: true,
        isSuperAdmin: false,
        membershipStatus: "ACTIVE",
        membershipInstitutionId: INST_A,
        sessionInstitutionId: INST_A,
      }),
    ).toBe(true);
    expect(
      canAccessAdmissionsStaff({
        hasAdmissionsModule: false,
        isSuperAdmin: false,
        membershipStatus: "ACTIVE",
        membershipInstitutionId: INST_A,
        sessionInstitutionId: INST_A,
      }),
    ).toBe(false);
    expect(
      canAccessAdmissionsStaff({
        hasAdmissionsModule: true,
        isSuperAdmin: false,
        membershipStatus: "INACTIVE",
        membershipInstitutionId: INST_A,
        sessionInstitutionId: INST_A,
      }),
    ).toBe(false);
  });

  it("keeps institution scoping on staff membership", () => {
    expect(
      canAccessAdmissionsStaff({
        hasAdmissionsModule: true,
        isSuperAdmin: false,
        membershipStatus: "ACTIVE",
        membershipInstitutionId: INST_A,
        sessionInstitutionId: INST_B,
      }),
    ).toBe(false);
  });

  it("loads stored overrides only when privileged credentials exist", async () => {
    serviceRoleConfigured.value = true;
    const { loadStaffCommunicationOverrides } = await import(
      "@/server/services/admissions/communications/staff-communication-overrides"
    );
    const rows = await loadStaffCommunicationOverrides(INST_A, "user-admin");
    expect(rows).toEqual([{ capability: "write_custom", allowed: true }]);
    const caps = resolveStudentCommunicationCapabilities({
      canManageLeadOps: true,
      overrides: rows,
    });
    expect(caps.canWriteCustomEmailContent).toBe(true);
  });

  it("keeps communication restrictions enforced on empty override sets", () => {
    const counsellor = resolveStudentCommunicationCapabilities({
      canManageLeadOps: false,
      overrides: [],
    });
    expect(counsellor.canSendStudentRecordEmail).toBe(false);
    expect(counsellor.canRunBulkEmailCampaigns).toBe(false);
    expect(() => assertCanSendStudentRecordEmail(counsellor)).toThrow(AppError);

    const leadOps = resolveStudentCommunicationCapabilities({
      canManageLeadOps: true,
      overrides: [],
    });
    expect(leadOps.canWriteCustomEmailContent).toBe(false);
    expect(leadOps.canRunBulkEmailCampaigns).toBe(false);
    expect(() => assertCanWriteCustomEmailContent(leadOps)).toThrow(AppError);
  });

  it("keeps email and WhatsApp send paths fail-closed without privileged credentials", () => {
    const overrides = read(
      "src/server/services/admissions/communications/staff-communication-overrides.ts",
    );
    const studentEmail = read(
      "src/server/services/admissions/communications/student-record-email.ts",
    );
    const admissionsAuthz = read("src/server/authz/admissions.ts");
    const guard = read("src/server/authz/admissions.ts");

    expect(overrides).toContain("isServiceRoleConfigured");
    expect(overrides).toContain("if (!isServiceRoleConfigured()) return [];");
    expect(studentEmail).toContain("createServiceRoleClient");
    expect(studentEmail).toContain("assertCanSendStudentRecordEmail");
    expect(admissionsAuthz).toContain("loadStaffCommunicationOverrides");
    expect(guard).toContain("guardAdmissionsStaffRoute");
    expect(guard).toContain('settleRouteAuthFailure(error, "ADMISSIONS")');
    expect(read("src/server/authz/settle-auth-failure.ts")).toContain("ACCESS_DENIED_PATH");
  });
});
