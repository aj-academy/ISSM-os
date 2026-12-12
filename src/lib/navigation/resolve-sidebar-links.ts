import {
  coordinatorNavLinks,
  facultyNavLinks,
  studentNavLinks,
} from "@/components/layout/app-nav-links";
import {
  getAdmissionsNavLinks,
  placementsAdminNavLinks,
  placementsCoordinatorNavLinks,
  placementsNavLinks,
  placementsStudentNavLinks,
} from "@/lib/navigation/module-links";
import { academicsAdminNavLinks } from "@/lib/navigation/academics-admin-links";
import { globalSuperAdminNavLinks } from "@/lib/navigation/global-super-admin-links";
import type { NavLink } from "@/lib/navigation/types";
import type { OsModule } from "@/lib/modules/catalog";

function isAdminRoleLabel(roleLabel: string) {
  return (
    roleLabel === "Admin" ||
    roleLabel === "Super Admin" ||
    roleLabel === "Module Admin" ||
    roleLabel === "Placement Head" ||
    roleLabel === "Global Super Admin"
  );
}

/**
 * Mirrors `canManageAdmissionsTeam`: Team / Admin pages require an ADMISSIONS
 * module-admin assignment or a global super admin — not an Admissions staff role.
 */
function canManageAdmissionsTeamNav(roleLabel: string) {
  return (
    roleLabel === "Admin" ||
    roleLabel === "Module Admin" ||
    roleLabel === "Super Admin" ||
    roleLabel === "Global Super Admin"
  );
}

function canManageAdmissionsSetupNav(roleLabel: string) {
  return (
    isAdminRoleLabel(roleLabel) ||
    roleLabel === "Admissions Admin" ||
    roleLabel === "Admissions Manager"
  );
}

export function resolveSidebarLinks(
  roleLabel: string,
  module: OsModule,
  options?: { canBulkImportLeads?: boolean },
): NavLink[] {
  // Keep Global Super Admin on Admissions CRM nav while inside the Admissions module.
  if (roleLabel === "Global Super Admin" && module !== "ADMISSIONS") {
    return globalSuperAdminNavLinks;
  }
  if (module === "ADMISSIONS") {
    return getAdmissionsNavLinks(
      canManageAdmissionsTeamNav(roleLabel),
      canManageAdmissionsSetupNav(roleLabel),
      roleLabel,
      options,
    );
  }
  if (module === "PLACEMENTS") {
    if (isAdminRoleLabel(roleLabel)) return placementsAdminNavLinks;
    if (roleLabel === "Placement Coordinator") return placementsCoordinatorNavLinks;
    if (roleLabel === "Student") return placementsStudentNavLinks;
    return placementsNavLinks;
  }
  switch (roleLabel) {
    case "Admin":
    case "Super Admin":
    case "Module Admin":
      return academicsAdminNavLinks;
    case "Faculty Coordinator":
      return coordinatorNavLinks;
    case "Faculty":
      return facultyNavLinks;
    case "Student":
      return studentNavLinks;
    default:
      return [];
  }
}
