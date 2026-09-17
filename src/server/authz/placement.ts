import { AppError } from "@/lib/errors/app-error";
import type { RoleCode } from "@/types/roles";
import { hasAnyRole, isGlobalSuperAdminRole, isModuleAdminRole } from "@/types/roles";

function isPlacementsAdmin(roles: RoleCode[]) {
  return isGlobalSuperAdminRole(roles) || isModuleAdminRole(roles);
}

export function canManagePlacementMasters(roles: RoleCode[]) {
  return isPlacementsAdmin(roles);
}

export function canManagePlacementCompanies(roles: RoleCode[]) {
  return canManagePlacementMasters(roles);
}

export function canManagePlacementDrives(roles: RoleCode[]) {
  return canManagePlacementMasters(roles);
}

export function assertCanManagePlacementCompanies(roles: RoleCode[]) {
  if (!canManagePlacementCompanies(roles)) {
    throw new AppError("FORBIDDEN", "Only a Placements Admin can manage placement companies.");
  }
}

export function assertCanManagePlacementDrives(roles: RoleCode[]) {
  if (!canManagePlacementDrives(roles)) {
    throw new AppError("FORBIDDEN", "Only a Placements Admin can manage placement drives.");
  }
}

export function canManagePlacementEligibility(roles: RoleCode[]) {
  return canManagePlacementMasters(roles);
}

export function assertCanManagePlacementEligibility(roles: RoleCode[]) {
  if (!canManagePlacementEligibility(roles)) {
    throw new AppError("FORBIDDEN", "Only a Placements Admin can manage placement eligibility.");
  }
}

export function canViewPlacementRegistrations(roles: RoleCode[]) {
  return isPlacementsAdmin(roles);
}

export function assertCanViewPlacementRegistrations(roles: RoleCode[]) {
  if (!canViewPlacementRegistrations(roles)) {
    throw new AppError("FORBIDDEN", "Only a Placements Admin can view placement registrations.");
  }
}

export function canRespondToPlacementDrive(roles: RoleCode[]) {
  return hasAnyRole(roles, ["STUDENT"]);
}

export function assertCanRespondToPlacementDrive(roles: RoleCode[]) {
  if (!canRespondToPlacementDrive(roles)) {
    throw new AppError("FORBIDDEN", "Only a student can respond to a placement drive.");
  }
}

export function canManagePlacementAttendance(roles: RoleCode[]) {
  return isPlacementsAdmin(roles);
}

export function assertCanManagePlacementAttendance(roles: RoleCode[]) {
  if (!canManagePlacementAttendance(roles)) {
    throw new AppError("FORBIDDEN", "Only a Placements Admin can mark placement drive attendance.");
  }
}

export function canViewPlacementAttendance(roles: RoleCode[]) {
  return isPlacementsAdmin(roles);
}

export function assertCanViewPlacementAttendance(roles: RoleCode[]) {
  if (!canViewPlacementAttendance(roles)) {
    throw new AppError("FORBIDDEN", "Only a Placements Admin can view placement drive attendance.");
  }
}

export function canViewOwnPlacementAttendance(roles: RoleCode[]) {
  return hasAnyRole(roles, ["STUDENT"]);
}

export function assertCanViewOwnPlacementAttendance(roles: RoleCode[]) {
  if (!canViewOwnPlacementAttendance(roles)) {
    throw new AppError("FORBIDDEN", "Only a student can view their own placement attendance.");
  }
}
