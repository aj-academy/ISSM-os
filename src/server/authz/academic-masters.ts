import { AppError } from "@/lib/errors/app-error";
import type { RoleCode } from "@/types/roles";
import { hasAnyRole, isGlobalSuperAdminRole, isModuleAdminRole } from "@/types/roles";

function isAcademicAdmin(roles: RoleCode[]) {
  return isGlobalSuperAdminRole(roles) || isModuleAdminRole(roles);
}

export function canManageAcademicMasters(roles: RoleCode[]) {
  return isAcademicAdmin(roles);
}

export function canReadAcademicMasters(roles: RoleCode[]) {
  return isAcademicAdmin(roles) || hasAnyRole(roles, ["FACULTY_COORDINATOR"]);
}

export function assertCanManageAcademicMasters(roles: RoleCode[]) {
  if (!canManageAcademicMasters(roles)) {
    throw new AppError("FORBIDDEN", "Only an Academics Admin can change academic masters.");
  }
}

export function assertCanReadAcademicMasters(roles: RoleCode[]) {
  if (!canReadAcademicMasters(roles)) {
    throw new AppError("FORBIDDEN", "You do not have access to academic masters.");
  }
}
