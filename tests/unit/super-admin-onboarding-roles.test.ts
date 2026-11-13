import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  admissionsRoleOwnershipNote,
  buildInviteNextSteps,
  describeModuleAccessState,
  describeOnboardingRoleChoice,
  isOnboardingRoleForModule,
  moduleAdminHandoffNote,
  ONBOARDING_ROLES_BY_MODULE,
} from "@/lib/super-admin/onboarding-roles";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Super Admin — Module Admin ownership model", () => {
  const inviteSvc = read("src/server/services/global-admin/invite.ts");
  const inviteUi = read("src/components/super-admin/invite-user-wizard.tsx");
  const actions = read("src/server/actions/super-admin-governance.ts");
  const catalog = read("src/lib/super-admin/onboarding-roles.ts");
  const adminsUi = read("src/components/super-admin/module-admins-workspace.tsx");

  it("exposes Module Admin only for Super Admin onboarding", () => {
    expect(ONBOARDING_ROLES_BY_MODULE.ACADEMICS).toEqual(["MODULE_ADMIN"]);
    expect(ONBOARDING_ROLES_BY_MODULE.ADMISSIONS).toEqual(["MODULE_ADMIN"]);
    expect(ONBOARDING_ROLES_BY_MODULE.PLACEMENTS).toEqual(["MODULE_ADMIN"]);
    expect(isOnboardingRoleForModule("ACADEMICS", "MODULE_ADMIN")).toBe(true);
    expect(isOnboardingRoleForModule("ACADEMICS", "FACULTY")).toBe(false);
    expect(isOnboardingRoleForModule("ACADEMICS", "FACULTY_COORDINATOR")).toBe(false);
    expect(isOnboardingRoleForModule("ADMISSIONS", "COUNSELLOR")).toBe(false);
    expect(isOnboardingRoleForModule("PLACEMENTS", "PLACEMENT_COORDINATOR")).toBe(false);
    expect(isOnboardingRoleForModule("ACADEMICS", "STUDENT")).toBe(false);
  });

  it("assigns Module Admin via canonical assignModuleAdmin only", () => {
    expect(inviteSvc).toContain("assignModuleAdmin");
    expect(inviteSvc).toContain("requireGlobalSuperAdmin");
    expect(inviteSvc).not.toContain('assignRole(input.userId, "FACULTY_COORDINATOR"');
    expect(inviteSvc).not.toContain('assignRole(input.userId, "PLACEMENT_COORDINATOR"');
    expect(inviteSvc).not.toContain("admissions_staff_memberships");
    expect(inviteSvc).not.toContain("password:");
  });

  it("rejects invalid roles and roles without module access", () => {
    expect(inviteSvc).toContain("Cannot assign a role for");
    expect(inviteSvc).toContain("Invalid role for");
    expect(actions).toContain("isOnboardingRoleForModule");
  });

  it("single invite form assigns Module Admin for one selected module", () => {
    expect(inviteUi).toContain("Full name");
    expect(inviteUi).toContain("Email address");
    expect(inviteUi).toContain("Mobile number");
    expect(inviteUi).toContain("Assign Module Admin");
    expect(inviteUi).toContain("Create & Invite");
    expect(inviteUi).not.toContain("Module access only");
    expect(inviteUi).not.toContain("Review & invite");
    expect(describeModuleAccessState(true)).toBe("Enabled");
    expect(describeOnboardingRoleChoice("ADMISSIONS", null)).toBe("Configure in Admissions");
    expect(describeOnboardingRoleChoice("ACADEMICS", "MODULE_ADMIN")).toBe("Module Admin");
  });

  it("success screen includes Module Admin handoff guidance", () => {
    expect(inviteUi).toContain("User created successfully");
    expect(inviteUi).toContain("nextSteps");
    expect(inviteUi).toContain("moduleAdminOpenHref");
    const steps = buildInviteNextSteps({
      modules: ["ACADEMICS", "ADMISSIONS", "PLACEMENTS"],
      roles: {
        ACADEMICS: "MODULE_ADMIN",
        ADMISSIONS: "MODULE_ADMIN",
        PLACEMENTS: "MODULE_ADMIN",
      },
    });
    expect(steps.some((step) => step.includes("Faculty Coordinators"))).toBe(true);
    expect(steps.some((step) => step.includes("Admissions Staff Management"))).toBe(true);
    expect(steps.some((step) => step.includes("Placement Coordinators"))).toBe(true);
    expect(moduleAdminHandoffNote("ACADEMICS")).toContain("Academics module");
    expect(admissionsRoleOwnershipNote()).toContain("Admissions Staff Management");
    expect(catalog).toContain("ONBOARDING_ROLES_BY_MODULE");
  });

  it("Module Admins page is the primary staffing surface", () => {
    expect(adminsUi).toContain("Add Module Admin");
    expect(adminsUi).toContain("moduleAdminHandoffNote");
    expect(adminsUi).toContain("Faculty, Faculty Coordinators, Counsellors");
    expect(adminsUi).not.toContain("FACULTY_COORDINATOR");
    expect(adminsUi).not.toContain("COUNSELLOR");
    expect(adminsUi).not.toContain("PLACEMENT_COORDINATOR");
  });
});
