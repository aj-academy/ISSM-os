import { AppError } from "@/lib/errors/app-error";
import type { ModuleRoleAssignment, RoleCode } from "@/types/roles";
import {
  hasModuleAdminFor,
  isGlobalSuperAdminRole,
  isModuleAdminRole,
} from "@/types/roles";
import type { AdmissionsMembershipStatus } from "@/types/admissions";

export function canManageAdmissionsTeam(
  roles: RoleCode[],
  hasAdmissionsModule: boolean,
  moduleRoles: ModuleRoleAssignment[] = [],
) {
  if (!hasAdmissionsModule) return false;
  if (isGlobalSuperAdminRole(roles)) return true;
  if (hasModuleAdminFor(moduleRoles, "ADMISSIONS")) return true;
  // Synthesized MODULE_ADMIN in roles alone is insufficient without module assignment,
  // but keep SUPER_ADMIN legacy covered by isGlobalSuperAdminRole.
  return false;
}

export function canAccessAdmissionsStaff(input: {
  hasAdmissionsModule: boolean;
  isSuperAdmin: boolean;
  membershipStatus: AdmissionsMembershipStatus | null;
  membershipInstitutionId: string | null;
  sessionInstitutionId: string;
}) {
  if (!input.hasAdmissionsModule) {
    return false;
  }
  if (input.isSuperAdmin) {
    return input.sessionInstitutionId.length > 0;
  }
  if (!input.membershipStatus || input.membershipStatus !== "ACTIVE") {
    return false;
  }
  return input.membershipInstitutionId === input.sessionInstitutionId;
}

export function assertCanManageAdmissionsTeam(canManageTeam: boolean) {
  if (!canManageTeam) {
    throw new AppError(
      "FORBIDDEN",
      "Only a Global Super Admin or Admissions Admin can manage Admissions team access.",
    );
  }
}

export function isAdmissionsAdminRoles(
  roles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
) {
  return (
    isGlobalSuperAdminRole(roles) ||
    hasModuleAdminFor(moduleRoles, "ADMISSIONS") ||
    (isModuleAdminRole(roles) && hasModuleAdminFor(moduleRoles, "ADMISSIONS"))
  );
}
