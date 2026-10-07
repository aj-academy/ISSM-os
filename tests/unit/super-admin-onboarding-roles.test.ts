import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  admissionsRoleOwnershipNote,
  buildInviteNextSteps,
  describeModuleAccessState,
  describeOnboardingRoleChoice,
  isOnboardingRoleForModule,
  ONBOARDING_ROLES_BY_MODULE,
} from "@/lib/super-admin/onboarding-roles";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Super Admin final closure — onboarding module roles", () => {
  const inviteSvc = read("src/server/services/global-admin/invite.ts");
  const inviteUi = read("src/components/super-admin/invite-user-wizard.tsx");
  const actions = read("src/server/actions/super-admin-governance.ts");
  const catalog = read("src/lib/super-admin/onboarding-roles.ts");

  it("classifies Academics and Placements as supported; Admissions staff as module-owned", () => {
    expect(ONBOARDING_ROLES_BY_MODULE.ACADEMICS).toContain("FACULTY_COORDINATOR");
    expect(ONBOARDING_ROLES_BY_MODULE.ACADEMICS).toContain("MODULE_ADMIN");
    expect(ONBOARDING_ROLES_BY_MODULE.PLACEMENTS).toContain("PLACEMENT_COORDINATOR");
    expect(ONBOARDING_ROLES_BY_MODULE.ADMISSIONS).toEqual(["MODULE_ADMIN"]);
    expect(isOnboardingRoleForModule("ACADEMICS", "FACULTY_COORDINATOR")).toBe(true);
    expect(isOnboardingRoleForModule("ACADEMICS", "STUDENT")).toBe(false);
    expect(isOnboardingRoleForModule("ADMISSIONS", "COUNSELLOR")).toBe(false);
    expect(isOnboardingRoleForModule("PLACEMENTS", "FACULTY_COORDINATOR")).toBe(false);
    expect(admissionsRoleOwnershipNote()).toContain("Admissions Staff Management");
  });

  it("assigns Academics Faculty Coordinator and Placement Coordinator via canonical paths", () => {
    expect(inviteSvc).toContain('assignRole(input.userId, "FACULTY_COORDINATOR"');
    expect(inviteSvc).toContain('assignRole(input.userId, "PLACEMENT_COORDINATOR"');
    expect(inviteSvc).toContain("upsertUserModuleRole");
    expect(inviteSvc).toContain("assignModuleAdmin");
    expect(inviteSvc).toContain("requireGlobalSuperAdmin");
    expect(inviteSvc).not.toContain("admissions_staff_memberships");
    expect(inviteSvc).not.toContain("password:");
  });

  it("rejects invalid roles and roles without module access", () => {
    expect(inviteSvc).toContain("Cannot assign a role for");
    expect(inviteSvc).toContain("Invalid role for");
    expect(actions).toContain("isOnboardingRoleForModule");
    expect(actions).toContain('Invalid role for');
  });

  it("review screen shows user, module access, and module roles in business language", () => {
    expect(inviteUi).toContain(">User</h3>");
    expect(inviteUi).toContain(">Module access</h3>");
    expect(inviteUi).toContain(">Module roles</h3>");
    expect(inviteUi).toContain("describeModuleAccessState");
    expect(inviteUi).toContain("describeOnboardingRoleChoice");
    expect(inviteUi).toContain("Not applicable");
    expect(inviteUi).toContain("admissionsRoleOwnershipNote");
    expect(describeModuleAccessState(true)).toBe("Enabled");
    expect(describeOnboardingRoleChoice("ADMISSIONS", null)).toBe("Configure in Admissions");
    expect(describeOnboardingRoleChoice("ACADEMICS", "FACULTY_COORDINATOR")).toBe(
      "Faculty Coordinator",
    );
  });

  it("success screen includes configured roles and module-owned next steps", () => {
    expect(inviteUi).toContain("User created successfully");
    expect(inviteUi).toContain("Configured");
    expect(inviteUi).toContain("Still required");
    expect(inviteUi).toContain("nextSteps");
    const steps = buildInviteNextSteps({
      modules: ["ACADEMICS", "ADMISSIONS"],
      roles: { ACADEMICS: "FACULTY_COORDINATOR" },
    });
    expect(steps.some((step) => step.includes("Admissions staff"))).toBe(true);
    expect(steps.some((step) => step.includes("Academic programme"))).toBe(true);
  });

  it("keeps multi-module role selections independent per module", () => {
    expect(inviteUi).toContain("moduleRoles");
    expect(inviteSvc).toContain("moduleRoles");
    expect(catalog).toContain("ONBOARDING_ROLES_BY_MODULE");
    expect(inviteSvc).not.toContain("create table");
  });
});
