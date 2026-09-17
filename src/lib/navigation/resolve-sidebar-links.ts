import {
  coordinatorNavLinks,
  facultyNavLinks,
  studentNavLinks,
} from "@/components/layout/app-nav-links";
import {
  getAdmissionsNavLinks,
  placementsAdminNavLinks,
  placementsNavLinks,
  placementsStudentNavLinks,
} from "@/lib/navigation/module-links";
import { superAdminNavLinks } from "@/lib/navigation/super-admin-links";
import type { NavLink } from "@/lib/navigation/types";
import type { OsModule } from "@/lib/modules/catalog";

export function resolveSidebarLinks(roleLabel: string, module: OsModule): NavLink[] {
  if (module === "ADMISSIONS") {
    return getAdmissionsNavLinks(roleLabel === "Super Admin");
  }
  if (module === "PLACEMENTS") {
    if (roleLabel === "Super Admin") return placementsAdminNavLinks;
    if (roleLabel === "Student") return placementsStudentNavLinks;
    return placementsNavLinks;
  }
  switch (roleLabel) {
    case "Super Admin":
      return superAdminNavLinks;
    case "Faculty Coordinator":
      return coordinatorNavLinks;
    case "Faculty":
      return facultyNavLinks;
    case "Student":
      return studentNavLinks;
    default:
      return superAdminNavLinks;
  }
}
