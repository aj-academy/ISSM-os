import { AppError } from "@/lib/errors/app-error";
import type { ModuleRoleAssignment, RoleCode } from "@/types/roles";
import {
  hasAnyRole,
  hasModuleAdminFor,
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

export function canManagePlacementAssessments(roles: RoleCode[]) {
  return isPlacementOperator(roles);
}

export function assertCanManagePlacementAssessments(roles: RoleCode[]) {
  if (!canManagePlacementAssessments(roles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Placement Coordinator can manage placement assessments.",
    );
  }
}

export function canManagePlacementAssessmentResults(roles: RoleCode[]) {
  return isPlacementOperator(roles);
}

export function assertCanManagePlacementAssessmentResults(roles: RoleCode[]) {
  if (!canManagePlacementAssessmentResults(roles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Placement Coordinator can enter placement assessment results.",
    );
  }
}

export function canPublishPlacementAssessmentResults(
  roles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
) {
  return (
    isGlobalSuperAdminRole(roles) ||
    isModuleAdminRole(roles) ||
    hasModuleAdminFor(moduleRoles, "PLACEMENTS")
  );
}

export function assertCanPublishPlacementAssessmentResults(
  roles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
) {
  if (!canPublishPlacementAssessmentResults(roles, moduleRoles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Global Super Admin can publish placement assessment results.",
    );
  }
}

export function canViewOwnPlacementAssessments(roles: RoleCode[]) {
  return hasAnyRole(roles, ["STUDENT"]);
}

export function assertCanViewOwnPlacementAssessments(roles: RoleCode[]) {
  if (!canViewOwnPlacementAssessments(roles)) {
    throw new AppError("FORBIDDEN", "Only a student can view their own placement assessments.");
  }
}

export function canManagePlacementSelectionStages(roles: RoleCode[]) {
  return isPlacementOperator(roles);
}

export function assertCanManagePlacementSelectionStages(roles: RoleCode[]) {
  if (!canManagePlacementSelectionStages(roles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Placement Coordinator can manage selection stages.",
    );
  }
}

export function canManagePlacementSelectionDecisions(roles: RoleCode[]) {
  return isPlacementOperator(roles);
}

export function assertCanManagePlacementSelectionDecisions(roles: RoleCode[]) {
  if (!canManagePlacementSelectionDecisions(roles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Placement Coordinator can enter selection decisions.",
    );
  }
}

export function canPublishPlacementSelectionResults(
  roles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
) {
  return (
    isGlobalSuperAdminRole(roles) ||
    isModuleAdminRole(roles) ||
    hasModuleAdminFor(moduleRoles, "PLACEMENTS")
  );
}

export function assertCanPublishPlacementSelectionResults(
  roles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
) {
  if (!canPublishPlacementSelectionResults(roles, moduleRoles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Global Super Admin can publish selection stage results.",
    );
  }
}

export function canViewOwnPlacementSelectionStatus(roles: RoleCode[]) {
  return hasAnyRole(roles, ["STUDENT"]);
}

export function assertCanViewOwnPlacementSelectionStatus(roles: RoleCode[]) {
  if (!canViewOwnPlacementSelectionStatus(roles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only a student can view their own placement selection status.",
    );
  }
}

export function canManagePlacementInterviews(roles: RoleCode[]) {
  return isPlacementOperator(roles);
}

export function assertCanManagePlacementInterviews(roles: RoleCode[]) {
  if (!canManagePlacementInterviews(roles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Placement Coordinator can manage placement interviews.",
    );
  }
}

export function canViewOwnPlacementInterviewSchedule(roles: RoleCode[]) {
  return hasAnyRole(roles, ["STUDENT"]);
}

export function assertCanViewOwnPlacementInterviewSchedule(roles: RoleCode[]) {
  if (!canViewOwnPlacementInterviewSchedule(roles)) {
    throw new AppError("FORBIDDEN", "Only a student can view their own interview schedule.");
  }
}

export function canManagePlacementFinalSelection(roles: RoleCode[]) {
  return isPlacementOperator(roles);
}

export function assertCanManagePlacementFinalSelection(roles: RoleCode[]) {
  if (!canManagePlacementFinalSelection(roles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Placement Coordinator can manage final selection.",
    );
  }
}

export function canPublishPlacementFinalSelection(
  roles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
) {
  return (
    isGlobalSuperAdminRole(roles) ||
    isModuleAdminRole(roles) ||
    hasModuleAdminFor(moduleRoles, "PLACEMENTS")
  );
}

export function assertCanPublishPlacementFinalSelection(
  roles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
) {
  if (!canPublishPlacementFinalSelection(roles, moduleRoles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Global Super Admin can publish final selection results.",
    );
  }
}

export function canCorrectPlacementFinalSelection(
  roles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
) {
  return canPublishPlacementFinalSelection(roles, moduleRoles);
}

export function assertCanCorrectPlacementFinalSelection(
  roles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
) {
  if (!canCorrectPlacementFinalSelection(roles, moduleRoles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Global Super Admin can correct published final selection results.",
    );
  }
}

export function canViewOwnPlacementFinalSelection(roles: RoleCode[]) {
  return hasAnyRole(roles, ["STUDENT"]);
}

export function assertCanViewOwnPlacementFinalSelection(roles: RoleCode[]) {
  if (!canViewOwnPlacementFinalSelection(roles)) {
    throw new AppError("FORBIDDEN", "Only a student can view their own final selection result.");
  }
}

// ---------------------------------------------------------------------------
// Phase 10 — Placement Offers
// ---------------------------------------------------------------------------

export function canManagePlacementOffer(roles: RoleCode[]) {
  return isPlacementOperator(roles);
}

export function assertCanManagePlacementOffer(roles: RoleCode[]) {
  if (!canManagePlacementOffer(roles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Placement Coordinator can manage placement offers.",
    );
  }
}

export function canPublishPlacementOffer(
  roles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
) {
  return (
    isGlobalSuperAdminRole(roles) ||
    isModuleAdminRole(roles) ||
    hasModuleAdminFor(moduleRoles, "PLACEMENTS")
  );
}

export function assertCanPublishPlacementOffer(
  roles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
) {
  if (!canPublishPlacementOffer(roles, moduleRoles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Global Super Admin can publish placement offers.",
    );
  }
}

export function canCorrectPlacementOffer(
  roles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
) {
  return canPublishPlacementOffer(roles, moduleRoles);
}

export function assertCanCorrectPlacementOffer(
  roles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
) {
  if (!canCorrectPlacementOffer(roles, moduleRoles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Global Super Admin can correct published placement offers.",
    );
  }
}

export function canWithdrawPlacementOffer(
  roles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
) {
  return canPublishPlacementOffer(roles, moduleRoles);
}

export function assertCanWithdrawPlacementOffer(
  roles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
) {
  if (!canWithdrawPlacementOffer(roles, moduleRoles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Global Super Admin can withdraw placement offers.",
    );
  }
}

export function canViewOwnPlacementOffer(roles: RoleCode[]) {
  return hasAnyRole(roles, ["STUDENT"]);
}

export function assertCanViewOwnPlacementOffer(roles: RoleCode[]) {
  if (!canViewOwnPlacementOffer(roles)) {
    throw new AppError("FORBIDDEN", "Only a student can view their own placement offers.");
  }
}

/** @deprecated Student self-service accept/decline is disabled. Always false. */
export function canDecideOwnPlacementOffer(_roles: RoleCode[]) {
  return false;
}

export function assertCanDecideOwnPlacementOffer(_roles: RoleCode[]) {
  throw new AppError(
    "FORBIDDEN",
    "Students cannot accept or decline placement offers. Placement Admin records decisions.",
  );
}

/** Placement Admin (Head / GSA / module admin) records Accepted/Declined. */
export function canRecordPlacementOfferDecision(
  roles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
) {
  return canPublishPlacementOffer(roles, moduleRoles);
}

export function assertCanRecordPlacementOfferDecision(
  roles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
) {
  if (!canRecordPlacementOfferDecision(roles, moduleRoles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Global Super Admin can record offer accept/decline decisions.",
    );
  }
}

// ---------------------------------------------------------------------------
// Phase 11 — Placement Joinings
// ---------------------------------------------------------------------------

export function canManagePlacementJoining(roles: RoleCode[]) {
  return isPlacementOperator(roles);
}

export function assertCanManagePlacementJoining(roles: RoleCode[]) {
  if (!canManagePlacementJoining(roles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Placement Coordinator can manage placement joinings.",
    );
  }
}

export function canFinalizePlacementJoining(
  roles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
) {
  return (
    isGlobalSuperAdminRole(roles) ||
    isModuleAdminRole(roles) ||
    hasModuleAdminFor(moduleRoles, "PLACEMENTS")
  );
}

export function assertCanFinalizePlacementJoining(
  roles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
) {
  if (!canFinalizePlacementJoining(roles, moduleRoles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Global Super Admin can finalize placement joinings.",
    );
  }
}

export function canCorrectPlacementJoining(
  roles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
) {
  return canFinalizePlacementJoining(roles, moduleRoles);
}

export function assertCanCorrectPlacementJoining(
  roles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
) {
  if (!canCorrectPlacementJoining(roles, moduleRoles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Global Super Admin can correct finalized placement joinings.",
    );
  }
}

export function canViewOwnPlacementJoining(roles: RoleCode[]) {
  return hasAnyRole(roles, ["STUDENT"]);
}

export function assertCanViewOwnPlacementJoining(roles: RoleCode[]) {
  if (!canViewOwnPlacementJoining(roles)) {
    throw new AppError("FORBIDDEN", "Only a student can view their own placement joinings.");
  }
}

// ---------------------------------------------------------------------------
// Phase 12 — Placement Reports / Analytics (read-only)
// ---------------------------------------------------------------------------

/** Staff analytics/reports: Placement Head / Coordinator / GSA — not module access alone. */
export function canViewPlacementReports(
  roles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
) {
  return (
    isGlobalSuperAdminRole(roles) ||
    isModuleAdminRole(roles) ||
    hasModuleAdminFor(moduleRoles, "PLACEMENTS") ||
    roles.includes("PLACEMENT_COORDINATOR") ||
    moduleRoles.some(
      (row) => row.module.toUpperCase() === "PLACEMENTS" && row.role === "PLACEMENT_COORDINATOR",
    )
  );
}

export function assertCanViewPlacementReports(
  roles: RoleCode[],
  moduleRoles: ModuleRoleAssignment[] = [],
) {
  if (!canViewPlacementReports(roles, moduleRoles)) {
    throw new AppError(
      "FORBIDDEN",
      "Only Placement Head or Placement Coordinator can view placement reports.",
    );
  }
}
