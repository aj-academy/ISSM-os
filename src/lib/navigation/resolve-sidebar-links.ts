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

function canManageAdmissionsSetupNav(roleLabel: string) {
  return (
    isAdminRoleLabel(roleLabel) ||
    roleLabel === "Admissions Admin" ||
    roleLabel === "Admissions Manager"
  );
}

export function resolveSidebarLinks(roleLabel: string, module: OsModule): NavLink[] {
  if (roleLabel === "Global Super Admin") {
    return globalSuperAdminNavLinks;
  }
  if (module === "ADMISSIONS") {
    return getAdmissionsNavLinks(
      isAdminRoleLabel(roleLabel),
      canManageAdmissionsSetupNav(roleLabel),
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
      return academicsAdminNavLinks;
  }
}
