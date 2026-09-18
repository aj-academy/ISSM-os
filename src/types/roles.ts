export const ROLE_CODES = [
  "GLOBAL_SUPER_ADMIN",
  "MODULE_ADMIN",
  "SUPER_ADMIN",
  "FACULTY_COORDINATOR",
  "FACULTY",
  "STUDENT",
  "PLACEMENT_COORDINATOR",
] as const;

export type RoleCode = (typeof ROLE_CODES)[number];

export const USER_STATUSES = ["ACTIVE", "INACTIVE", "SUSPENDED"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const ROLE_HOME: Record<RoleCode, string> = {
  GLOBAL_SUPER_ADMIN: "/super-admin/dashboard",
  MODULE_ADMIN: "/academics/admin",
  SUPER_ADMIN: "/academics/admin",
  FACULTY_COORDINATOR: "/academics/coordinator",
  FACULTY: "/academics/faculty",
  STUDENT: "/academics/student",
  PLACEMENT_COORDINATOR: "/placements/coordinator",
};

export const ROLE_PRIORITY: RoleCode[] = [
  "GLOBAL_SUPER_ADMIN",
  "SUPER_ADMIN",
  "MODULE_ADMIN",
  "FACULTY_COORDINATOR",
  "PLACEMENT_COORDINATOR",
  "FACULTY",
  "STUDENT",
];

export type ModuleRoleAssignment = {
  module: string;
  role: string;
};

export function isRoleCode(value: string): value is RoleCode {
  return (ROLE_CODES as readonly string[]).includes(value);
}

export function isGlobalSuperAdminRole(roles: RoleCode[]): boolean {
  return roles.includes("GLOBAL_SUPER_ADMIN") || roles.includes("SUPER_ADMIN");
}

export function isModuleAdminRole(roles: RoleCode[]): boolean {
  return roles.includes("MODULE_ADMIN");
}

export function hasModuleAdminFor(
  moduleRoles: ModuleRoleAssignment[],
  moduleCode: string,
): boolean {
  const target = moduleCode.toUpperCase();
  return moduleRoles.some(
    (row) => row.module.toUpperCase() === target && row.role === "MODULE_ADMIN",
  );
}

export function pickLandingPath(roles: RoleCode[]): string {
  for (const role of ROLE_PRIORITY) {
    if (roles.includes(role)) {
      return ROLE_HOME[role];
    }
  }
  return "/unauthorized";
}

export function hasAnyRole(roles: RoleCode[], required: RoleCode[]): boolean {
  return required.some((role) => roles.includes(role));
}

/** Satisfies legacy SUPER_ADMIN checks for platform or module admins. */
export function satisfiesAdminRole(
  roles: RoleCode[],
  required: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
  moduleCode?: string,
): boolean {
  if (required.some((role) => role === "SUPER_ADMIN" || role === "MODULE_ADMIN" || role === "GLOBAL_SUPER_ADMIN")) {
    if (isGlobalSuperAdminRole(roles)) {
      return true;
    }
    if (moduleCode && hasModuleAdminFor(moduleRoles, moduleCode)) {
      return true;
    }
    if (!moduleCode && isModuleAdminRole(roles)) {
      return true;
    }
  }
  return hasAnyRole(roles, required);
}
