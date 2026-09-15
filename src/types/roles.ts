export const ROLE_CODES = [
  "SUPER_ADMIN",
  "FACULTY_COORDINATOR",
  "FACULTY",
  "STUDENT",
] as const;

export type RoleCode = (typeof ROLE_CODES)[number];

export const USER_STATUSES = ["ACTIVE", "INACTIVE", "SUSPENDED"] as const;
export type UserStatus = (typeof USER_STATUSES)[number];

export const ROLE_HOME: Record<RoleCode, string> = {
  SUPER_ADMIN: "/academics/super-admin",
  FACULTY_COORDINATOR: "/academics/coordinator",
  FACULTY: "/academics/faculty",
  STUDENT: "/academics/student",
};

export const ROLE_PRIORITY: RoleCode[] = [
  "SUPER_ADMIN",
  "FACULTY_COORDINATOR",
  "FACULTY",
  "STUDENT",
];

export function isRoleCode(value: string): value is RoleCode {
  return (ROLE_CODES as readonly string[]).includes(value);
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
