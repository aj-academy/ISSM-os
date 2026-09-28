import { describe, expect, it } from "vitest";
import {
  ACADEMICS_LOGIN_ROLES,
  ADMISSIONS_LOGIN_ROLES,
  PLACEMENTS_LOGIN_ROLES,
  isLoginRoleForModule,
  workspaceForModuleRole,
} from "@/lib/auth/login-roles";

describe("LOGIN-ROLE catalogues", () => {
  it("LOGIN-ROLE-01 academics exposes Admin/Coordinator/Faculty/Student", () => {
    expect(ACADEMICS_LOGIN_ROLES.map((r) => r.label)).toEqual([
      "Admin",
      "Faculty Coordinator",
      "Faculty",
      "Student",
    ]);
    expect(ACADEMICS_LOGIN_ROLES.map((r) => r.code)).toEqual([
      "MODULE_ADMIN",
      "FACULTY_COORDINATOR",
      "FACULTY",
      "STUDENT",
    ]);
  });

  it("LOGIN-ROLE-02 admissions exposes Admin, Officer, and UAT staff roles", () => {
    expect(ADMISSIONS_LOGIN_ROLES.map((r) => r.code)).toEqual([
      "MODULE_ADMIN",
      "ADMISSIONS_ADMIN",
      "ADMISSIONS_MANAGER",
      "COUNSELLOR",
      "APPLICATION_REVIEWER",
      "PANEL_MEMBER",
    ]);
    expect(ADMISSIONS_LOGIN_ROLES.map((r) => r.label)).toEqual([
      "Admin",
      "Admissions Officer",
      "Admissions Manager",
      "Counsellor",
      "Application Reviewer",
      "Interview Panel Member",
    ]);
    expect(isLoginRoleForModule("ADMISSIONS", "COUNSELLOR")).toBe(true);
    expect(isLoginRoleForModule("ADMISSIONS", "ADMISSIONS_MANAGER")).toBe(true);
    expect(isLoginRoleForModule("ADMISSIONS", "APPLICATION_REVIEWER")).toBe(true);
    expect(isLoginRoleForModule("ADMISSIONS", "PANEL_MEMBER")).toBe(true);
    expect(workspaceForModuleRole("ADMISSIONS", "COUNSELLOR")).toBe("/admissions/dashboard");
  });

  it("PLACEMENT-LOGIN-01/02/03/04 placement dropdown labels and MODULE_ADMIN mapping", () => {
    expect(PLACEMENTS_LOGIN_ROLES.map((r) => r.label)).toEqual([
      "Placement Head",
      "Placement Coordinator",
      "Student",
    ]);
    expect(PLACEMENTS_LOGIN_ROLES.map((r) => r.code)).toEqual([
      "MODULE_ADMIN",
      "PLACEMENT_COORDINATOR",
      "STUDENT",
    ]);
    expect(workspaceForModuleRole("PLACEMENTS", "MODULE_ADMIN")).toBe("/placements/dashboard");
    expect(workspaceForModuleRole("PLACEMENTS", "PLACEMENT_COORDINATOR")).toBe(
      "/placements/dashboard",
    );
    expect(workspaceForModuleRole("PLACEMENTS", "STUDENT")).toBe("/placements/my-drives");
  });

  it("LOGIN-ROLE-16 rejects unknown browser role codes", () => {
    expect(isLoginRoleForModule("ACADEMICS", "GLOBAL_SUPER_ADMIN")).toBe(false);
    expect(isLoginRoleForModule("ACADEMICS", "SUPER_ADMIN")).toBe(false);
    expect(isLoginRoleForModule("PLACEMENTS", "PLACEMENT_HEAD")).toBe(false);
  });

  it("maps authorized workspaces without trusting elevation", () => {
    expect(workspaceForModuleRole("ACADEMICS", "MODULE_ADMIN")).toBe("/academics/admin");
    expect(workspaceForModuleRole("ACADEMICS", "STUDENT")).toBe("/academics/student");
    expect(workspaceForModuleRole("ADMISSIONS", "MODULE_ADMIN")).toBe("/admissions/admin");
    expect(workspaceForModuleRole("PLACEMENTS", "MODULE_ADMIN")).toBe("/placements/dashboard");
  });
});
