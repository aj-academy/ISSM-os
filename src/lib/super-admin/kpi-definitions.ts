/** Canonical KPI definitions for the Global Super Admin dashboard (single-institution scope). */
export const GSA_KPI_DEFINITIONS = {
  totalUsers:
    "Distinct users in the current institution directory (all statuses).",
  activeUsers: "Distinct users with users.status = ACTIVE.",
  inactiveUsers:
    "Distinct users with users.status in (INACTIVE, SUSPENDED).",
  moduleAdmins:
    "Distinct active users with an ACTIVE MODULE_ADMIN assignment in user_module_roles.",
  academicsAccess:
    "Distinct users with ACTIVE Academics rows in user_module_access.",
  admissionsAccess:
    "Distinct users with ACTIVE Admissions rows in user_module_access.",
  placementsAccess:
    "Distinct users with ACTIVE Placements rows in user_module_access.",
} as const;

export const PLATFORM_AUDIT_ACTIONS = [
  "MODULE_ACCESS_GRANTED",
  "MODULE_ACCESS_REVOKED",
  "MODULE_ADMIN_ASSIGNED",
  "MODULE_ADMIN_REVOKED",
  "USER_STATUS_CHANGED",
  "PLATFORM_USER_INVITED",
] as const;

export type PlatformAuditAction = (typeof PLATFORM_AUDIT_ACTIONS)[number];

export function isPlatformAuditAction(value: string): value is PlatformAuditAction {
  return (PLATFORM_AUDIT_ACTIONS as readonly string[]).includes(value);
}
