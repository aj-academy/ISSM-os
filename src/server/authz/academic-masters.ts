import { AppError } from "@/lib/errors/app-error";
import type { RoleCode } from "@/types/roles";
import { hasAnyRole } from "@/types/roles";

export function canManageAcademicMasters(roles: RoleCode[]) {
  return hasAnyRole(roles, ["SUPER_ADMIN"]);
}

export function canReadAcademicMasters(roles: RoleCode[]) {
  return hasAnyRole(roles, ["SUPER_ADMIN", "FACULTY_COORDINATOR"]);
}

export function assertCanManageAcademicMasters(roles: RoleCode[]) {
  if (!canManageAcademicMasters(roles)) {
    throw new AppError("FORBIDDEN", "Only a Super Admin can change academic masters.");
  }
}

export function assertCanReadAcademicMasters(roles: RoleCode[]) {
  if (!canReadAcademicMasters(roles)) {
    throw new AppError("FORBIDDEN", "You do not have access to academic masters.");
  }
}
