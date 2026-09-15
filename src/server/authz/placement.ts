import { AppError } from "@/lib/errors/app-error";
import type { RoleCode } from "@/types/roles";
import { hasAnyRole } from "@/types/roles";

export function canManagePlacementCompanies(roles: RoleCode[]) {
  return hasAnyRole(roles, ["SUPER_ADMIN"]);
}

export function assertCanManagePlacementCompanies(roles: RoleCode[]) {
  if (!canManagePlacementCompanies(roles)) {
    throw new AppError("FORBIDDEN", "Only a Super Admin can manage placement companies.");
  }
}
