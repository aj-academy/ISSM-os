import type { OsModule } from "@/lib/modules/catalog";
import type { AdmissionsStaffRole } from "@/types/admissions";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";

/** Requested role submitted by the login UI — never an authorization decision. */
export type LoginRoleCode =
  | "MODULE_ADMIN"
  | "FACULTY_COORDINATOR"
  | "FACULTY"
  | "STUDENT"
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

/** Admin = MODULE_ADMIN. Operational staff roles from admissions catalogue. */
export const ADMISSIONS_LOGIN_ROLES: LoginRoleOption[] = [
  { code: "MODULE_ADMIN", label: "Admin" },
  { code: "ADMISSIONS_ADMIN", label: ADMISSIONS_STAFF_ROLE_LABELS.ADMISSIONS_ADMIN },
];

/** Admin = MODULE_ADMIN. Student is the only Placement operational platform role today. */
export const PLACEMENTS_LOGIN_ROLES: LoginRoleOption[] = [
  { code: "MODULE_ADMIN", label: "Admin" },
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
    if (role === "MODULE_ADMIN") return "/placements/admin";
    if (role === "STUDENT") return "/placements/my-drives";
    return "/placements/dashboard";
  }

  return "/unauthorized";
}
