import { AppError } from "@/lib/errors/app-error";
import type { RoleCode } from "@/types/roles";
import { hasAnyRole } from "@/types/roles";

export function canManagePlacementMasters(roles: RoleCode[]) {
  return hasAnyRole(roles, ["SUPER_ADMIN"]);
}

export function canManagePlacementCompanies(roles: RoleCode[]) {
  return canManagePlacementMasters(roles);
}

export function canManagePlacementDrives(roles: RoleCode[]) {
  return canManagePlacementMasters(roles);
}

export function assertCanManagePlacementCompanies(roles: RoleCode[]) {
  if (!canManagePlacementCompanies(roles)) {
    throw new AppError("FORBIDDEN", "Only a Super Admin can manage placement companies.");
  }
}

export function assertCanManagePlacementDrives(roles: RoleCode[]) {
  if (!canManagePlacementDrives(roles)) {
    throw new AppError("FORBIDDEN", "Only a Super Admin can manage placement drives.");
  }
}

export function canManagePlacementEligibility(roles: RoleCode[]) {
  return canManagePlacementMasters(roles);
}

export function assertCanManagePlacementEligibility(roles: RoleCode[]) {
  if (!canManagePlacementEligibility(roles)) {
    throw new AppError("FORBIDDEN", "Only a Super Admin can manage placement eligibility.");
  }
}
