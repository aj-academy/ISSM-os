import { AppError } from "@/lib/errors/app-error";
import { hasAnyRole, isGlobalSuperAdminRole, isModuleAdminRole, type RoleCode } from "@/types/roles";

function isAcademicAdmin(roles: RoleCode[]) {
  return isGlobalSuperAdminRole(roles) || isModuleAdminRole(roles);
}

export function assertCanManageAcademicMapping(roles: RoleCode[]) {
  if (!isAcademicAdmin(roles) && !hasAnyRole(roles, ["FACULTY_COORDINATOR"])) {
    throw new AppError("FORBIDDEN", "You cannot change academic mappings.");
  }
}

export function assertCanManageTimetable(roles: RoleCode[]) {
  if (!isAcademicAdmin(roles) && !hasAnyRole(roles, ["FACULTY_COORDINATOR"])) {
    throw new AppError("FORBIDDEN", "You cannot change the timetable.");
  }
}
