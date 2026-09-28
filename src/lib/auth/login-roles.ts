import type { OsModule } from "@/lib/modules/catalog";
import type { AdmissionsStaffRole } from "@/types/admissions";

/** Requested role submitted by the login UI — never an authorization decision. */
export type LoginRoleCode =
  | "MODULE_ADMIN"
  | "FACULTY_COORDINATOR"
  | "FACULTY"
  | "STUDENT"
  | "PLACEMENT_COORDINATOR"
  | AdmissionsStaffRole;

export type LoginRoleOption = {
  code: LoginRoleCode;
  label: string;
};

export const ACADEMICS_LOGIN_ROLES: LoginRoleOption[] = [
  { code: "MODULE_ADMIN", label: "Admin" },
  { code: "FACULTY_COORDINATOR", label: "Faculty Coordinator" },
  { code: "FACULTY", label: "Faculty" },
  { code: "STUDENT", label: "Student" },
];

/** Admin = MODULE_ADMIN. Operational staff use canonical Admissions staff roles. */
export const ADMISSIONS_LOGIN_ROLES: LoginRoleOption[] = [
  { code: "MODULE_ADMIN", label: "Admin" },
  { code: "ADMISSIONS_ADMIN", label: "Admissions Officer" },
  { code: "ADMISSIONS_MANAGER", label: "Admissions Manager" },
  { code: "COUNSELLOR", label: "Counsellor" },
  { code: "APPLICATION_REVIEWER", label: "Application Reviewer" },
  { code: "PANEL_MEMBER", label: "Interview Panel Member" },
];

/**
 * Placement Head display → MODULE_ADMIN authorization.
 * Placement Coordinator → PLACEMENT_COORDINATOR.
 * Student → STUDENT.
 */
export const PLACEMENTS_LOGIN_ROLES: LoginRoleOption[] = [
  { code: "MODULE_ADMIN", label: "Placement Head" },
  { code: "PLACEMENT_COORDINATOR", label: "Placement Coordinator" },
  { code: "STUDENT", label: "Student" },
];

export function loginRolesForModule(module: OsModule): LoginRoleOption[] {
  switch (module) {
    case "ACADEMICS":
      return ACADEMICS_LOGIN_ROLES;
    case "ADMISSIONS":
      return ADMISSIONS_LOGIN_ROLES;
    case "PLACEMENTS":
      return PLACEMENTS_LOGIN_ROLES;
    default:
      return [];
  }
}

export function isLoginRoleForModule(module: OsModule, code: string): code is LoginRoleCode {
  return loginRolesForModule(module).some((role) => role.code === code);
}

export function workspaceForModuleRole(module: OsModule, role: LoginRoleCode): string {
  if (module === "ACADEMICS") {
    switch (role) {
      case "MODULE_ADMIN":
        return "/academics/admin";
      case "FACULTY_COORDINATOR":
        return "/academics/coordinator";
      case "FACULTY":
        return "/academics/faculty";
      case "STUDENT":
        return "/academics/student";
      default:
        return "/unauthorized";
    }
  }

  if (module === "ADMISSIONS") {
    if (role === "MODULE_ADMIN") return "/admissions/admin";
    // Operational admissions staff land on the module dashboard.
    return "/admissions/dashboard";
  }

  if (module === "PLACEMENTS") {
    if (role === "MODULE_ADMIN") return "/placements/dashboard";
    if (role === "PLACEMENT_COORDINATOR") return "/placements/dashboard";
    if (role === "STUDENT") return "/placements/my-drives";
    return "/placements/dashboard";
  }

  return "/unauthorized";
}
