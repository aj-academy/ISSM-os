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

  it("LOGIN-ROLE-02 admissions exposes Admin plus real ADMISSIONS_ADMIN staff role", () => {
    expect(ADMISSIONS_LOGIN_ROLES.map((r) => r.code)).toEqual(["MODULE_ADMIN", "ADMISSIONS_ADMIN"]);
    expect(isLoginRoleForModule("ADMISSIONS", "COUNSELLOR")).toBe(false);
  });

  it("LOGIN-ROLE-03 placements exposes Admin and Student only", () => {
    expect(PLACEMENTS_LOGIN_ROLES.map((r) => r.code)).toEqual(["MODULE_ADMIN", "STUDENT"]);
  });

  it("LOGIN-ROLE-16 rejects unknown browser role codes", () => {
    expect(isLoginRoleForModule("ACADEMICS", "GLOBAL_SUPER_ADMIN")).toBe(false);
    expect(isLoginRoleForModule("ACADEMICS", "SUPER_ADMIN")).toBe(false);
  });

  it("maps authorized workspaces without trusting elevation", () => {
    expect(workspaceForModuleRole("ACADEMICS", "MODULE_ADMIN")).toBe("/academics/admin");
    expect(workspaceForModuleRole("ACADEMICS", "STUDENT")).toBe("/academics/student");
    expect(workspaceForModuleRole("ADMISSIONS", "MODULE_ADMIN")).toBe("/admissions/admin");
    expect(workspaceForModuleRole("PLACEMENTS", "MODULE_ADMIN")).toBe("/placements/admin");
    expect(workspaceForModuleRole("PLACEMENTS", "STUDENT")).toBe("/placements/my-drives");
  });
});
