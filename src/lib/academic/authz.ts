import { AppError } from "@/lib/errors/app-error";
import { hasAnyRole, type RoleCode } from "@/types/roles";

export function assertCanManageAcademicMapping(roles: RoleCode[]) {
  if (!hasAnyRole(roles, ["SUPER_ADMIN", "FACULTY_COORDINATOR"])) {
    throw new AppError("FORBIDDEN", "You cannot change academic mappings.");
  }
}

export function assertCanManageTimetable(roles: RoleCode[]) {
  if (!hasAnyRole(roles, ["SUPER_ADMIN", "FACULTY_COORDINATOR"])) {
    throw new AppError("FORBIDDEN", "You cannot change the timetable.");
  }
}
