import { AppError } from "@/lib/errors/app-error";
import type { RoleCode } from "@/types/roles";
import {
  hasAnyRole,
  isGlobalSuperAdminRole,
  isModuleAdminRole,
} from "@/types/roles";

/** Placement Head (MODULE_ADMIN / GSA) or Placement Coordinator — operational staff. */
function isPlacementOperator(roles: RoleCode[]) {
  return (
    isGlobalSuperAdminRole(roles) ||
    isModuleAdminRole(roles) ||
    roles.includes("PLACEMENT_COORDINATOR")
  );
}

export function canManagePlacementMasters(roles: RoleCode[]) {
  return isPlacementOperator(roles);
}

export function canManagePlacementCompanies(roles: RoleCode[]) {
  return canManagePlacementMasters(roles);
}

export function canManagePlacementDrives(roles: RoleCode[]) {
  return canManagePlacementMasters(roles);
}

export function assertCanManagePlacementCompanies(roles: RoleCode[]) {
  if (!canManagePlacementCompanies(roles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Placement Coordinator can manage placement companies.",
    );
  }
}

export function assertCanManagePlacementDrives(roles: RoleCode[]) {
  if (!canManagePlacementDrives(roles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Placement Coordinator can manage placement drives.",
    );
  }
}

export function canManagePlacementEligibility(roles: RoleCode[]) {
  return canManagePlacementMasters(roles);
}

export function assertCanManagePlacementEligibility(roles: RoleCode[]) {
  if (!canManagePlacementEligibility(roles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Placement Coordinator can manage placement eligibility.",
    );
  }
}

export function canViewPlacementRegistrations(roles: RoleCode[]) {
  return isPlacementOperator(roles);
}

export function assertCanViewPlacementRegistrations(roles: RoleCode[]) {
  if (!canViewPlacementRegistrations(roles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Placement Coordinator can view placement registrations.",
    );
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
  return isPlacementOperator(roles);
}

export function assertCanManagePlacementAttendance(roles: RoleCode[]) {
  if (!canManagePlacementAttendance(roles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Placement Coordinator can mark placement drive attendance.",
    );
  }
}

export function canViewPlacementAttendance(roles: RoleCode[]) {
  return isPlacementOperator(roles);
}

export function assertCanViewPlacementAttendance(roles: RoleCode[]) {
  if (!canViewPlacementAttendance(roles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Placement Coordinator can view placement drive attendance.",
    );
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
