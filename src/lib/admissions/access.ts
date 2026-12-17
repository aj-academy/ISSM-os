import { AppError } from "@/lib/errors/app-error";
import type { ModuleRoleAssignment, RoleCode } from "@/types/roles";
import {
  hasModuleAdminFor,
  isGlobalSuperAdminRole,
  isModuleAdminRole,
} from "@/types/roles";
import {
  isAdmissionsApplicationsWriterRole,
  isAdmissionsDocumentsVerifierRole,
  isAdmissionsEligibilityReviewerRole,
  isAdmissionsInterviewManagerRole,
  isAdmissionsLeadsWriterRole,
  isAdmissionsPanelMemberRole,
  isAdmissionsSelectionManagerRole,
  type AdmissionsMembershipStatus,
} from "@/types/admissions";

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

export function canManageAdmissionsSetup(
  roles: RoleCode[],
  hasAdmissionsModule: boolean,
  moduleRoles: ModuleRoleAssignment[] = [],
  staffRole: string | null = null,
) {
  if (canManageAdmissionsTeam(roles, hasAdmissionsModule, moduleRoles)) {
    return true;
  }
  if (!hasAdmissionsModule) return false;
  return staffRole === "ADMISSIONS_ADMIN" || staffRole === "ADMISSIONS_MANAGER";
}

export function assertCanManageAdmissionsSetup(canManageSetup: boolean) {
  if (!canManageSetup) {
    throw new AppError(
      "FORBIDDEN",
      "Only a Global Super Admin, Admissions Admin, or Admissions Manager can manage Admissions Setup.",
    );
  }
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
      "Only a Global Super Admin or Admissions Module Admin can manage Admissions team access. Staff role Admissions Admin cannot invite or manage team members.",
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

/** Institution-wide application analytics are reserved for effective admin roles. */
export function canViewAdmissionsDashboardApplicationMetrics(
  admissionsRole: string | null | undefined,
): boolean {
  return (
    admissionsRole === "GLOBAL_SUPER_ADMIN" ||
    admissionsRole === "SUPER_ADMIN" ||
    admissionsRole === "MODULE_ADMIN" ||
    admissionsRole === "ADMISSIONS_ADMIN"
  );
}

export function canManageAdmissionsApplications(
  roles: RoleCode[],
  hasAdmissionsModule: boolean,
  moduleRoles: ModuleRoleAssignment[] = [],
  staffRole: string | null = null,
) {
  if (canManageAdmissionsTeam(roles, hasAdmissionsModule, moduleRoles)) {
    return true;
  }
  if (!hasAdmissionsModule) return false;
  return isAdmissionsApplicationsWriterRole(staffRole);
}

export function assertCanManageAdmissionsApplications(canManageApplications: boolean) {
  if (!canManageApplications) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to manage Admissions applicants or applications.",
    );
  }
}

export function canManageAdmissionsLeads(
  roles: RoleCode[],
  hasAdmissionsModule: boolean,
  moduleRoles: ModuleRoleAssignment[] = [],
  staffRole: string | null = null,
) {
  if (canManageAdmissionsTeam(roles, hasAdmissionsModule, moduleRoles)) {
    return true;
  }
  if (!hasAdmissionsModule) return false;
  return isAdmissionsLeadsWriterRole(staffRole);
}

export function assertCanManageAdmissionsLeads(canManageLeads: boolean) {
  if (!canManageLeads) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to manage Admissions leads.",
    );
  }
}

export function canVerifyAdmissionsDocuments(
  roles: RoleCode[],
  hasAdmissionsModule: boolean,
  moduleRoles: ModuleRoleAssignment[] = [],
  staffRole: string | null = null,
) {
  if (canManageAdmissionsTeam(roles, hasAdmissionsModule, moduleRoles)) {
    return true;
  }
  if (!hasAdmissionsModule) return false;
  return isAdmissionsDocumentsVerifierRole(staffRole);
}

export function assertCanVerifyAdmissionsDocuments(canVerifyDocuments: boolean) {
  if (!canVerifyDocuments) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to verify Admissions documents.",
    );
  }
}

export function canUploadAdmissionsDocuments(
  roles: RoleCode[],
  hasAdmissionsModule: boolean,
  moduleRoles: ModuleRoleAssignment[] = [],
  staffRole: string | null = null,
) {
  return canManageAdmissionsApplications(roles, hasAdmissionsModule, moduleRoles, staffRole);
}

export function assertCanUploadAdmissionsDocuments(canUploadDocuments: boolean) {
  if (!canUploadDocuments) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to upload Admissions documents.",
    );
  }
}

export function canReviewAdmissionsEligibility(
  roles: RoleCode[],
  hasAdmissionsModule: boolean,
  moduleRoles: ModuleRoleAssignment[] = [],
  staffRole: string | null = null,
) {
  if (canManageAdmissionsTeam(roles, hasAdmissionsModule, moduleRoles)) {
    return true;
  }
  if (!hasAdmissionsModule) return false;
  return isAdmissionsEligibilityReviewerRole(staffRole);
}

export function assertCanReviewAdmissionsEligibility(canReviewEligibility: boolean) {
  if (!canReviewEligibility) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to review Admissions eligibility.",
    );
  }
}

export function canScheduleAdmissionsAssessments(
  roles: RoleCode[],
  hasAdmissionsModule: boolean,
  moduleRoles: ModuleRoleAssignment[] = [],
  staffRole: string | null = null,
) {
  return canManageAdmissionsApplications(roles, hasAdmissionsModule, moduleRoles, staffRole);
}

export function assertCanScheduleAdmissionsAssessments(canScheduleAssessments: boolean) {
  if (!canScheduleAssessments) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to schedule Admissions assessments.",
    );
  }
}

export function canEvaluateAdmissionsAssessments(
  roles: RoleCode[],
  hasAdmissionsModule: boolean,
  moduleRoles: ModuleRoleAssignment[] = [],
  staffRole: string | null = null,
) {
  return canReviewAdmissionsEligibility(roles, hasAdmissionsModule, moduleRoles, staffRole);
}

export function assertCanEvaluateAdmissionsAssessments(canEvaluateAssessments: boolean) {
  if (!canEvaluateAssessments) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to evaluate Admissions assessments.",
    );
  }
}

export function assertCanViewAssessmentMonitoringSummary(canViewSummary: boolean) {
  if (!canViewSummary) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to view assessment monitoring summaries.",
    );
  }
}

export function assertCanReviewAssessmentMonitoring(canReviewEvidence: boolean) {
  if (!canReviewEvidence) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to review assessment monitoring evidence.",
    );
  }
}

export function assertCanViewAssessmentMonitoringSnapshots(canViewSnapshots: boolean) {
  if (!canViewSnapshots) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to view assessment monitoring snapshots.",
    );
  }
}

export function canManageAdmissionsInterviews(
  roles: RoleCode[],
  hasAdmissionsModule: boolean,
  moduleRoles: ModuleRoleAssignment[] = [],
  staffRole: string | null = null,
) {
  if (canManageAdmissionsTeam(roles, hasAdmissionsModule, moduleRoles)) {
    return true;
  }
  if (!hasAdmissionsModule) return false;
  return isAdmissionsInterviewManagerRole(staffRole);
}

export function assertCanManageAdmissionsInterviews(canManageInterviews: boolean) {
  if (!canManageInterviews) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to manage Admissions interviews.",
    );
  }
}

export function canScheduleAdmissionsInterviews(
  roles: RoleCode[],
  hasAdmissionsModule: boolean,
  moduleRoles: ModuleRoleAssignment[] = [],
  staffRole: string | null = null,
) {
  return canManageAdmissionsApplications(roles, hasAdmissionsModule, moduleRoles, staffRole);
}

export function assertCanScheduleAdmissionsInterviews(canScheduleInterviews: boolean) {
  if (!canScheduleInterviews) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to schedule Admissions interviews.",
    );
  }
}

export function canEvaluateAssignedAdmissionsInterviews(
  roles: RoleCode[],
  hasAdmissionsModule: boolean,
  moduleRoles: ModuleRoleAssignment[] = [],
  staffRole: string | null = null,
) {
  if (canManageAdmissionsInterviews(roles, hasAdmissionsModule, moduleRoles, staffRole)) {
    return true;
  }
  if (!hasAdmissionsModule) return false;
  return isAdmissionsPanelMemberRole(staffRole);
}

export function assertCanEvaluateAssignedAdmissionsInterviews(canEvaluateInterviews: boolean) {
  if (!canEvaluateInterviews) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to evaluate assigned Admissions interviews.",
    );
  }
}

export function canManageAdmissionsSelection(
  roles: RoleCode[],
  hasAdmissionsModule: boolean,
  moduleRoles: ModuleRoleAssignment[] = [],
  staffRole: string | null = null,
) {
  if (canManageAdmissionsTeam(roles, hasAdmissionsModule, moduleRoles)) {
    return true;
  }
  if (!hasAdmissionsModule) return false;
  return isAdmissionsSelectionManagerRole(staffRole);
}

export function assertCanManageAdmissionsSelection(canManageSelection: boolean) {
  if (!canManageSelection) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to make Admissions selection decisions.",
    );
  }
}

export function canManageAdmissionsOffers(
  roles: RoleCode[],
  hasAdmissionsModule: boolean,
  moduleRoles: ModuleRoleAssignment[] = [],
  staffRole: string | null = null,
) {
  return canManageAdmissionsSelection(roles, hasAdmissionsModule, moduleRoles, staffRole);
}

export function assertCanManageAdmissionsOffers(canManageOffers: boolean) {
  if (!canManageOffers) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to manage Admissions offers.",
    );
  }
}

export function canManageAdmissionsConfirmations(
  roles: RoleCode[],
  hasAdmissionsModule: boolean,
  moduleRoles: ModuleRoleAssignment[] = [],
  staffRole: string | null = null,
) {
  return canManageAdmissionsSelection(roles, hasAdmissionsModule, moduleRoles, staffRole);
}

export function assertCanManageAdmissionsConfirmations(canManageConfirmations: boolean) {
  if (!canManageConfirmations) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to confirm or cancel Admissions.",
    );
  }
}

/**
 * Lead Source catalogue management (create / edit / deactivate).
 * Business: Super Admin + Admissions Head only.
 * Mapped to: Global Super Admin / ADMISSIONS MODULE_ADMIN / ADMISSIONS_ADMIN.
 * Managers and counsellors may select active sources but cannot manage the master.
 */
export function canManageAdmissionsLeadSources(
  roles: RoleCode[],
  hasAdmissionsModule: boolean,
  moduleRoles: ModuleRoleAssignment[] = [],
  staffRole: string | null = null,
) {
  if (!hasAdmissionsModule) return false;
  if (canManageAdmissionsTeam(roles, hasAdmissionsModule, moduleRoles)) return true;
  return staffRole === "ADMISSIONS_ADMIN";
}

/** Admissions Admin, module admin, or global super admin. Managers cannot waive R1. */
/**
 * Admissions Head (module admin), Admissions Admin, and Super Admin.
 * Managers, counsellors, and reviewers cannot move a stage by exception.
 */
export function canManageAdmissionStages(input: {
  canManageTeam: boolean;
  admissionsRole: string;
}) {
  if (input.canManageTeam) return true;
  return input.admissionsRole === "ADMISSIONS_ADMIN";
}

export function assertCanManageAdmissionStages(allowed: boolean) {
  if (!allowed) {
    throw new AppError(
      "FORBIDDEN",
      "Only an Admissions Head, Admissions Admin, or Super Admin can manage an admission stage.",
    );
  }
}

export function canWaiveAdmissionR1(input: { canManageTeam: boolean; admissionsRole: string }) {
  if (input.canManageTeam) return true;
  return input.admissionsRole === "ADMISSIONS_ADMIN";
}

export function assertCanWaiveAdmissionR1(allowed: boolean) {
  if (!allowed) {
    throw new AppError(
      "FORBIDDEN",
      "Only an Admissions Admin can mark R1 as not required.",
    );
  }
}

export function assertCanManageAdmissionsLeadSources(canManage: boolean) {
  if (!canManage) {
    throw new AppError(
      "FORBIDDEN",
      "Only a Global Super Admin or Admissions Admin can manage the Lead Source catalogue.",
    );
  }
}

/**
 * Bulk lead import + assignment configuration is a manager/admin capability.
 * Counsellors can work leads assigned to them but cannot import batches,
 * configure assignment routing, or reassign other counsellors' leads.
 */
export function canManageAdmissionsLeadOps(
  roles: RoleCode[],
  hasAdmissionsModule: boolean,
  moduleRoles: ModuleRoleAssignment[] = [],
  staffRole: string | null = null,
) {
  if (canManageAdmissionsTeam(roles, hasAdmissionsModule, moduleRoles)) {
    return true;
  }
  if (!hasAdmissionsModule) return false;
  return staffRole === "ADMISSIONS_ADMIN" || staffRole === "ADMISSIONS_MANAGER";
}

/** Lead Ops managers always import; others need an explicit capability grant. */
export function canBulkImportAdmissionsLeads(input: {
  canManageLeadOps: boolean;
  hasBulkImportCapability: boolean;
}) {
  return input.canManageLeadOps || input.hasBulkImportCapability;
}

export function assertCanBulkImportAdmissionsLeads(canBulkImportLeads: boolean) {
  if (!canBulkImportLeads) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to bulk import leads.",
    );
  }
}

/**
 * Assign / reassign is Admin + Manager + GSA / Admissions module admin.
 * Counsellors and other staff cannot change lead ownership.
 */
export function canAssignOrReassignAdmissionsLeads(
  roles: RoleCode[],
  hasAdmissionsModule: boolean,
  moduleRoles: ModuleRoleAssignment[] = [],
  staffRole: string | null = null,
) {
  if (canManageAdmissionsTeam(roles, hasAdmissionsModule, moduleRoles)) {
    return true;
  }
  if (!hasAdmissionsModule) return false;
  return staffRole === "ADMISSIONS_ADMIN" || staffRole === "ADMISSIONS_MANAGER";
}

/**
 * Unassigned-lead visibility matches assign/reassign portfolio authority:
 * Super Admin / Admissions Admin / Admissions Manager.
 * Counsellors, officers, and other staff see zero unassigned leads until
 * an authorized assign operation grants portfolio ownership.
 */
export function canViewUnassignedAdmissionsLeads(
  roles: RoleCode[],
  hasAdmissionsModule: boolean,
  moduleRoles: ModuleRoleAssignment[] = [],
  staffRole: string | null = null,
) {
  return canAssignOrReassignAdmissionsLeads(
    roles,
    hasAdmissionsModule,
    moduleRoles,
    staffRole,
  );
}

export function assertCanManageAdmissionsLeadOps(
  canManageLeadOps: boolean,
  context: "assign" | "reassign" | "settings" | "default" = "default",
) {
  if (!canManageLeadOps) {
    if (context === "assign" || context === "reassign") {
      throw new AppError(
        "FORBIDDEN",
        "Only a Global Super Admin, Admissions Admin, or Admissions Manager can assign or reassign leads.",
      );
    }
    throw new AppError(
      "FORBIDDEN",
      "Only a Global Super Admin, Admissions Admin, or Admissions Manager can manage lead import and assignment settings.",
    );
  }
}

/**
 * Lead assignment and reassignment:
 * Super Admin, Admissions MODULE_ADMIN, ADMISSIONS_ADMIN, and ADMISSIONS_MANAGER.
 * Counsellors and other non-portfolio staff roles are denied.
 */
export function canAssignLeads(
  roles?: RoleCode[],
  hasAdmissionsModule: boolean = true,
  moduleRoles: ModuleRoleAssignment[] = [],
  staffRole: string | null = null,
): boolean {
  if (!roles || !Array.isArray(roles)) return false;
  if (!hasAdmissionsModule) return false;
  if (isGlobalSuperAdminRole(roles)) return true;
  if (hasModuleAdminFor(moduleRoles, "ADMISSIONS")) return true;
  if (roles.includes("ADMISSIONS_ADMIN" as RoleCode)) return true;
  if (roles.includes("ADMISSIONS_MANAGER" as RoleCode)) return true;
  return staffRole === "ADMISSIONS_ADMIN" || staffRole === "ADMISSIONS_MANAGER";
}

export function canReassignLeads(
  roles?: RoleCode[],
  hasAdmissionsModule: boolean = true,
  moduleRoles: ModuleRoleAssignment[] = [],
  staffRole: string | null = null,
): boolean {
  return canAssignLeads(roles, hasAdmissionsModule, moduleRoles, staffRole);
}

export function assertCanAssignLeads(canAssign: boolean) {
  if (!canAssign) {
    throw new AppError(
      "FORBIDDEN",
      "Only a Super Admin, Admissions Admin, or Admissions Manager can assign leads.",
    );
  }
}

export function assertCanReassignLeads(canReassign: boolean) {
  if (!canReassign) {
    throw new AppError(
      "FORBIDDEN",
      "Only a Super Admin, Admissions Admin, or Admissions Manager can reassign leads.",
    );
  }
}

/**
 * Deletion Requests module:
 * Restricted strictly to Super Admin (GLOBAL_SUPER_ADMIN or SUPER_ADMIN).
 * Admissions Admin, Admissions Manager, Counsellors, and all other non-Super-Admin
 * roles are completely denied.
 */
export function canAccessAdmissionsDeletionRequests(
  roles?: RoleCode[],
): boolean {
  return Boolean(roles && isGlobalSuperAdminRole(roles));
}

export function assertCanAccessAdmissionsDeletionRequests(allowedOrRoles: boolean | RoleCode[]) {
  const allowed =
    typeof allowedOrRoles === "boolean"
      ? allowedOrRoles
      : canAccessAdmissionsDeletionRequests(allowedOrRoles);
  if (!allowed) {
    throw new AppError(
      "FORBIDDEN",
      "Only a Super Admin can access or review admissions deletion requests.",
    );
  }
}

/**
 * Vendor master + login provisioning.
 * Admissions Head in product terms = Admissions MODULE_ADMIN (and GSA).
 * Also allow staff ADMISSIONS_ADMIN. Do not allow ADMISSIONS_MANAGER / officers / counsellors.
 */
export function canManageAdmissionVendors(
  roles: RoleCode[],
  hasAdmissionsModule: boolean,
  moduleRoles: ModuleRoleAssignment[] = [],
  staffRole: string | null = null,
) {
  if (canManageAdmissionsTeam(roles, hasAdmissionsModule, moduleRoles)) {
    return true;
  }
  if (!hasAdmissionsModule) return false;
  return staffRole === "ADMISSIONS_ADMIN";
}

export function assertCanManageAdmissionVendors(canManage: boolean) {
  if (!canManage) {
    throw new AppError(
      "FORBIDDEN",
      "Only a Global Super Admin or Admissions Head (Admissions Admin) can manage vendors and vendor logins.",
    );
  }
}

/**
 * CRM Operations (follow-ups, calls, tasks) reuses the leads writer capability:
 * anyone who can work leads can log calls, schedule/complete follow-ups, and
 * create tasks. Viewing another counsellor's work queue ("Team Work") requires
 * canManageAdmissionsLeadOps.
 */
export function canManageAdmissionsCrmOperations(
  roles: RoleCode[],
  hasAdmissionsModule: boolean,
  moduleRoles: ModuleRoleAssignment[] = [],
  staffRole: string | null = null,
) {
  return canManageAdmissionsLeads(roles, hasAdmissionsModule, moduleRoles, staffRole);
}

export function assertCanManageAdmissionsCrmOperations(canManageCrmOperations: boolean) {
  if (!canManageCrmOperations) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to manage Admissions follow-ups, calls, or tasks.",
    );
  }
}

/**
 * A CRM task may be assigned to yourself, or (for managers/admins) to any
 * counsellor on the team. Reassigning to someone else always requires
 * canManageAdmissionsLeadOps.
 */
export function canAssignAdmissionsCrmTask(
  canManageLeadOps: boolean,
  assigneeUserId: string,
  actingUserId: string,
) {
  return canManageLeadOps || assigneeUserId === actingUserId;
}

/**
 * MIS + Performance Reports: any active Admissions staff member (the same
 * "leads reader" rule as `is_admissions_leads_reader()` in the database —
 * see supabase/migrations/20260925130000_admissions_lead_enquiry_crm.sql) can
 * open the Reports workspace. Individual reports self-scope a counsellor to
 * their own data server-side; only team-wide report views require
 * canManageAdmissionsLeadOps.
 */
export function canViewAdmissionsReports(hasAdmissionsModule: boolean) {
  return hasAdmissionsModule;
}

export function assertCanViewAdmissionsReports(canView: boolean) {
  if (!canView) {
    throw new AppError("FORBIDDEN", "You do not have permission to view Admissions reports.");
  }
}

/**
 * Team-wide reports (all counsellors, all leads/applications) require the
 * same lead-ops manager capability as bulk import/assignment settings.
 * Counsellors may still view the same report types, but scoped to
 * themselves — enforced in the reporting service, not here.
 */
export function canViewAdmissionsTeamReports(
  roles: RoleCode[],
  hasAdmissionsModule: boolean,
  moduleRoles: ModuleRoleAssignment[] = [],
  staffRole: string | null = null,
) {
  return canManageAdmissionsLeadOps(roles, hasAdmissionsModule, moduleRoles, staffRole);
}
