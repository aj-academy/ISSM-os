import { MODULE_LABEL, type OsModule } from "@/lib/modules/catalog";
import {
  ADMISSIONS_STAFF_ROLE_LABELS,
  ADMISSIONS_STAFF_ROLES,
  isAdmissionsStaffRole,
} from "@/types/admissions";

const PLATFORM_ROLE_LABELS: Record<string, string> = {
  GLOBAL_SUPER_ADMIN: "Global Super Admin",
  SUPER_ADMIN: "Super Admin (deprecated)",
  MODULE_ADMIN: "Module Admin",
  FACULTY_COORDINATOR: "Faculty Coordinator",
  FACULTY: "Faculty",
  STUDENT: "Student",
  PLACEMENT_COORDINATOR: "Placement Coordinator",
};

export function platformRoleLabel(code: string | null | undefined): string {
  if (!code) return "—";
  return PLATFORM_ROLE_LABELS[code] ?? code;
}

export function moduleRoleLabel(code: string | null | undefined): string {
  if (!code) return "—";
  if (code === "MODULE_ADMIN") return "Module Admin";
  if (code === "PLACEMENT_COORDINATOR") return "Placement Coordinator";
  if (code === "FACULTY_COORDINATOR") return "Faculty Coordinator";
  if (code === "FACULTY") return "Faculty";
  if (code === "STUDENT") return "Student";
  if (isAdmissionsStaffRole(code)) return ADMISSIONS_STAFF_ROLE_LABELS[code];
  // FINANCE_OFFICER and any other DB-only admissions codes: show exact stored code.
  return PLATFORM_ROLE_LABELS[code] ?? code;
}

/** Business-facing Module Admin badge for a specific module. */
export function moduleAdminDisplayLabel(module: OsModule): string {
  if (module === "ACADEMICS") return "Academics Admin";
  if (module === "ADMISSIONS") return "Admissions Admin";
  return "Placement Admin";
}

export function moduleAccessLabel(code: OsModule): string {
  return MODULE_LABEL[code];
}

/**
 * Header Role filter options.
 * Includes FINANCE_OFFICER (DB-allowed on admissions_staff_memberships; absent from
 * ADMISSIONS_STAFF_ROLES TypeScript catalogue — known follow-up, display-only).
 */
export const DIRECTORY_ROLE_FILTERS = [
  ...Object.keys(PLATFORM_ROLE_LABELS),
  ...ADMISSIONS_STAFF_ROLES,
  "FINANCE_OFFICER",
].filter((code, index, all) => all.indexOf(code) === index);

export function userStatusLabel(status: string): string {
  if (status === "ACTIVE") return "Active";
  if (status === "INACTIVE") return "Inactive";
  if (status === "SUSPENDED") return "Suspended";
  return status;
}
