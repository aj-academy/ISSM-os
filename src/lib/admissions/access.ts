import { AppError } from "@/lib/errors/app-error";
import type { RoleCode } from "@/types/roles";
import { hasAnyRole } from "@/types/roles";
import type { AdmissionsMembershipStatus } from "@/types/admissions";

export function canManageAdmissionsTeam(roles: RoleCode[], hasAdmissionsModule: boolean) {
  return hasAdmissionsModule && hasAnyRole(roles, ["SUPER_ADMIN"]);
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
    throw new AppError("FORBIDDEN", "Only a Super Admin can manage Admissions team access.");
  }
}
