/** Canonical KPI definitions for the Global Super Admin dashboard (single-institution scope). */
export const GSA_KPI_DEFINITIONS = {
  totalUsers: "Users in this institution, including inactive accounts.",
  activeUsers: "Active users in this institution.",
  inactiveUsers: "Inactive or suspended users in this institution.",
  moduleAdmins: "Active module admins in this institution.",
  academicsAccess: "Users with Academics access.",
  admissionsAccess: "Users with Admissions access.",
  placementsAccess: "Users with Placements access.",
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
