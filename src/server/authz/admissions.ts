import "server-only";

import { cache } from "react";
import { AppError } from "@/lib/errors/app-error";
import {
  assertCanEvaluateAdmissionsAssessments,
  assertCanEvaluateAssignedAdmissionsInterviews,
  assertCanManageAdmissionsApplications,
  assertCanManageAdmissionsCrmOperations,
  assertCanViewAdmissionsReports,
  assertCanManageAdmissionsInterviews,
  assertCanManageAdmissionsLeadOps,
  assertCanBulkImportAdmissionsLeads,
  assertCanAssignLeads,
  assertCanReassignLeads,
  assertCanAccessAdmissionsDeletionRequests,
  assertCanManageAdmissionsLeads,
  assertCanManageAdmissionsOffers,
  assertCanManageAdmissionsConfirmations,
  assertCanManageAdmissionsSelection,
  assertCanManageAdmissionsSetup,
  assertCanManageAdmissionsTeam,
  assertCanReviewAdmissionsEligibility,
  assertCanScheduleAdmissionsAssessments,
  assertCanScheduleAdmissionsInterviews,
  assertCanUploadAdmissionsDocuments,
  assertCanVerifyAdmissionsDocuments,
  canEvaluateAdmissionsAssessments,
  canEvaluateAssignedAdmissionsInterviews,
  canManageAdmissionsApplications,
  canManageAdmissionsConfirmations,
  canManageAdmissionsCrmOperations,
  canManageAdmissionsInterviews,
  canManageAdmissionsLeadOps,
  canBulkImportAdmissionsLeads,
  canAssignOrReassignAdmissionsLeads,
  canManageAdmissionsLeadSources,
  canManageAdmissionsLeads,
  canManageAdmissionsOffers,
  canManageAdmissionsSelection,
  canManageAdmissionsSetup,
  canManageAdmissionsTeam,
  canReviewAdmissionsEligibility,
  canScheduleAdmissionsAssessments,
  canScheduleAdmissionsInterviews,
  canUploadAdmissionsDocuments,
  canVerifyAdmissionsDocuments,
  canViewAdmissionsReports,
  canViewAdmissionsTeamReports,
  canViewUnassignedAdmissionsLeads,
  isAdmissionsAdminRoles,
} from "@/lib/admissions/access";
import { requireModule } from "@/server/authz/modules";
import { settleRouteAuthFailure } from "@/server/authz/settle-auth-failure";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type { SessionUser } from "@/server/authz/require-user";
import {
  resolveStudentCommunicationCapabilities,
  type StudentCommunicationCapabilities,
} from "@/lib/admissions/student-communication-permissions";
import {
  isAdmissionsStaffRole,
  type AdmissionsStaffMembership,
  type AdmissionsStaffRole,
} from "@/types/admissions";
import { isGlobalSuperAdminRole } from "@/types/roles";

export type AdmissionsAccessContext = {
  session: SessionUser;
  membership: AdmissionsStaffMembership | null;
  admissionsRole: AdmissionsStaffRole | "SUPER_ADMIN" | "MODULE_ADMIN" | "GLOBAL_SUPER_ADMIN";
  canManageTeam: boolean;
  canManageSetup: boolean;
  canManageApplications: boolean;
  canManageLeads: boolean;
  canUploadDocuments: boolean;
  canVerifyDocuments: boolean;
  canReviewEligibility: boolean;
  canScheduleAssessments: boolean;
  canEvaluateAssessments: boolean;
  canManageInterviews: boolean;
  canScheduleInterviews: boolean;
  canEvaluateInterviews: boolean;
  canManageSelection: boolean;
  canManageOffers: boolean;
  canManageConfirmations: boolean;
  canManageLeadOps: boolean;
  /**
   * Bulk lead import workflow (upload/preview/confirm/history for own batches).
   * True for Lead Ops managers, or staff with an allowed bulk_lead_import override.
   */
  canBulkImportLeads: boolean;
  /** Assign / reassign lead ownership — GSA / MODULE_ADMIN / ADMISSIONS_ADMIN / ADMISSIONS_MANAGER. */
  canAssignLeads: boolean;
  canReassignLeads: boolean;
  /** Unassigned lead visibility — GSA / MODULE_ADMIN / ADMISSIONS_ADMIN / ADMISSIONS_MANAGER. */
  canViewUnassignedLeads: boolean;
  canAccessDeletionRequests: boolean;
  /** Super Admin / MODULE_ADMIN / ADMISSIONS_ADMIN — Lead Source catalogue only. */
  canManageLeadSources: boolean;
  canManageCrmOperations: boolean;
  canViewReports: boolean;
  canViewTeamReports: boolean;
  /** Deny-by-default student-record email hub capabilities (Wave 1 role defaults). */
  studentCommunication: StudentCommunicationCapabilities;
};

export {
  assertCanEvaluateAdmissionsAssessments,
  assertCanEvaluateAssignedAdmissionsInterviews,
  assertCanManageAdmissionVendors,
  assertCanManageAdmissionsApplications,
  assertCanManageAdmissionsConfirmations,
  assertCanManageAdmissionsCrmOperations,
  assertCanManageAdmissionsInterviews,
  assertCanManageAdmissionsLeadOps,
  assertCanBulkImportAdmissionsLeads,
  assertCanAssignLeads,
  assertCanReassignLeads,
  assertCanAccessAdmissionsDeletionRequests,
  assertCanManageAdmissionsLeads,
  assertCanManageAdmissionsOffers,
  assertCanManageAdmissionsSelection,
  assertCanManageAdmissionsSetup,
  assertCanManageAdmissionsTeam,
  assertCanReviewAdmissionsEligibility,
  assertCanScheduleAdmissionsAssessments,
  assertCanScheduleAdmissionsInterviews,
  assertCanUploadAdmissionsDocuments,
  assertCanVerifyAdmissionsDocuments,
  assertCanViewAdmissionsReports,
  canAccessAdmissionsStaff,
  canAssignAdmissionsCrmTask,
  canAssignLeads,
  canReassignLeads,
  canAccessAdmissionsDeletionRequests,
  canEvaluateAdmissionsAssessments,
  canEvaluateAssignedAdmissionsInterviews,
  canManageAdmissionVendors,
  canManageAdmissionsApplications,
  canManageAdmissionsConfirmations,
  canManageAdmissionsCrmOperations,
  canManageAdmissionsInterviews,
  canManageAdmissionsLeadOps,
  canBulkImportAdmissionsLeads,
  canAssignOrReassignAdmissionsLeads,
  canManageAdmissionsLeadSources,
  canManageAdmissionsLeads,
  canManageAdmissionsOffers,
  canManageAdmissionsSelection,
  canManageAdmissionsSetup,
  canManageAdmissionsTeam,
  canReviewAdmissionsEligibility,
  canScheduleAdmissionsAssessments,
  canScheduleAdmissionsInterviews,
  canUploadAdmissionsDocuments,
  canVerifyAdmissionsDocuments,
  canViewAdmissionsReports,
  canViewAdmissionsTeamReports,
  canViewUnassignedAdmissionsLeads,
} from "@/lib/admissions/access";

function adminContext(session: SessionUser, canManageTeam: boolean): AdmissionsAccessContext {
  return {
    session,
    membership: null,
    admissionsRole: isGlobalSuperAdminRole(session.roles)
      ? "GLOBAL_SUPER_ADMIN"
      : "MODULE_ADMIN",
    canManageTeam,
    canManageSetup: true,
    canManageApplications: true,
    canManageLeads: true,
    canUploadDocuments: true,
    canVerifyDocuments: true,
    canReviewEligibility: true,
    canScheduleAssessments: true,
    canEvaluateAssessments: true,
    canManageInterviews: true,
    canScheduleInterviews: true,
    canEvaluateInterviews: true,
    canManageSelection: true,
    canManageOffers: true,
    canManageConfirmations: true,
    canManageLeadOps: true,
    canBulkImportLeads: true,
    canAssignLeads: true,
    canReassignLeads: true,
    canViewUnassignedLeads: true,
    canAccessDeletionRequests: isGlobalSuperAdminRole(session.roles),
    canManageLeadSources: true,
    canManageCrmOperations: true,
    canViewReports: true,
    canViewTeamReports: true,
    studentCommunication: resolveStudentCommunicationCapabilities({ canManageLeadOps: true }),
  };
}

async function loadBulkImportCapabilityOverride(
  institutionId: string,
  staffUserId: string,
): Promise<boolean> {
  try {
    const supabase = await createAuthenticatedServerClient();
    const { data, error } = await supabase
      .from("admission_staff_capability_overrides")
      .select("allowed")
      .eq("institution_id", institutionId)
      .eq("staff_user_id", staffUserId)
      .eq("capability", "bulk_lead_import")
      .maybeSingle();
    if (error || !data) return false;
    return data.allowed === true;
  } catch {
    // Table may not exist until the capability migration is applied.
    return false;
  }
}

async function withStoredCapabilityOverrides(
  ctx: AdmissionsAccessContext,
): Promise<AdmissionsAccessContext> {
  const { loadStaffCommunicationOverrides } = await import(
    "@/server/services/admissions/communications/staff-communication-overrides"
  );
  const [overrides, hasBulkImportCapability] = await Promise.all([
    loadStaffCommunicationOverrides(ctx.session.user.institution_id, ctx.session.user.id),
    ctx.canManageLeadOps
      ? Promise.resolve(false)
      : loadBulkImportCapabilityOverride(ctx.session.user.institution_id, ctx.session.user.id),
  ]);
  return {
    ...ctx,
    canBulkImportLeads: canBulkImportAdmissionsLeads({
      canManageLeadOps: ctx.canManageLeadOps,
      hasBulkImportCapability,
    }),
    studentCommunication: resolveStudentCommunicationCapabilities({
      canManageLeadOps: ctx.canManageLeadOps,
      overrides,
    }),
  };
}

/**
 * Request-scoped Admissions authz (React cache).
 * Collapses layout + page + chrome re-entry without cross-request caching.
 */
export const requireAdmissionsUser = cache(async (): Promise<AdmissionsAccessContext> => {
  const session = await requireModule("ADMISSIONS");
  const canManageTeam = canManageAdmissionsTeam(
    session.roles,
    true,
    session.moduleRoles,
  );

  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admissions_staff_memberships")
    .select(
      "id, institution_id, user_id, role_code, status, created_at, updated_at, created_by, updated_by",
    )
    .eq("user_id", session.user.id)
    .eq("institution_id", session.user.institution_id)
    .eq("status", "ACTIVE")
    .maybeSingle();

  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }

  // Fail closed for lead portfolio isolation: an active COUNSELLOR staff
  // membership always wins over MODULE_ADMIN / GSA platform roles. Otherwise a
  // mis-tagged counsellor could inherit institution-wide lead ops via the
  // admin short-circuit below and see every college lead.
  const forceCounsellorLeadScope =
    Boolean(data) &&
    data!.status === "ACTIVE" &&
    data!.role_code === "COUNSELLOR" &&
    data!.institution_id === session.user.institution_id;

  if (!forceCounsellorLeadScope && isAdmissionsAdminRoles(session.roles, session.moduleRoles)) {
    return withStoredCapabilityOverrides(adminContext(session, canManageTeam));
  }

  if (!data || data.status !== "ACTIVE") {
    throw new AppError("FORBIDDEN", "You do not have an active Admissions staff membership.");
  }
  if (data.institution_id !== session.user.institution_id) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  if (!isAdmissionsStaffRole(data.role_code)) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }

  const canManageLeadOps = forceCounsellorLeadScope
    ? false
    : canManageAdmissionsLeadOps(
        session.roles,
        true,
        session.moduleRoles,
        data.role_code,
      );

  const canAssign = forceCounsellorLeadScope
    ? false
    : canAssignOrReassignAdmissionsLeads(
        session.roles,
        true,
        session.moduleRoles,
        data.role_code,
      );

  const canViewUnassigned = forceCounsellorLeadScope
    ? false
    : canViewUnassignedAdmissionsLeads(
        session.roles,
        true,
        session.moduleRoles,
        data.role_code,
      );

  const staff: AdmissionsAccessContext = {
    session,
    membership: data as AdmissionsStaffMembership,
    admissionsRole: data.role_code,
    canManageTeam: false,
    canManageSetup: canManageAdmissionsSetup(
      session.roles,
      true,
      session.moduleRoles,
      data.role_code,
    ),
    canManageApplications: canManageAdmissionsApplications(
      session.roles,
      true,
      session.moduleRoles,
      data.role_code,
    ),
    canManageLeads: canManageAdmissionsLeads(
      session.roles,
      true,
      session.moduleRoles,
      data.role_code,
    ),
    canUploadDocuments: canUploadAdmissionsDocuments(
      session.roles,
      true,
      session.moduleRoles,
      data.role_code,
    ),
    canVerifyDocuments: canVerifyAdmissionsDocuments(
      session.roles,
      true,
      session.moduleRoles,
      data.role_code,
    ),
    canReviewEligibility: canReviewAdmissionsEligibility(
      session.roles,
      true,
      session.moduleRoles,
      data.role_code,
    ),
    canScheduleAssessments: canScheduleAdmissionsAssessments(
      session.roles,
      true,
      session.moduleRoles,
      data.role_code,
    ),
    canEvaluateAssessments: canEvaluateAdmissionsAssessments(
      session.roles,
      true,
      session.moduleRoles,
      data.role_code,
    ),
    canManageInterviews: canManageAdmissionsInterviews(
      session.roles,
      true,
      session.moduleRoles,
      data.role_code,
    ),
    canScheduleInterviews: canScheduleAdmissionsInterviews(
      session.roles,
      true,
      session.moduleRoles,
      data.role_code,
    ),
    canEvaluateInterviews: canEvaluateAssignedAdmissionsInterviews(
      session.roles,
      true,
      session.moduleRoles,
      data.role_code,
    ),
    canManageSelection: canManageAdmissionsSelection(
      session.roles,
      true,
      session.moduleRoles,
      data.role_code,
    ),
    canManageOffers: canManageAdmissionsOffers(
      session.roles,
      true,
      session.moduleRoles,
      data.role_code,
    ),
    canManageConfirmations: canManageAdmissionsConfirmations(
      session.roles,
      true,
      session.moduleRoles,
      data.role_code,
    ),
    canManageLeadOps,
    canBulkImportLeads: canManageLeadOps,
    canAssignLeads: canAssign,
    canReassignLeads: canAssign,
    canViewUnassignedLeads: canViewUnassigned,
    canAccessDeletionRequests: isGlobalSuperAdminRole(session.roles),
    canManageLeadSources: canManageAdmissionsLeadSources(
      session.roles,
      true,
      session.moduleRoles,
      data.role_code,
    ),
    canManageCrmOperations: canManageAdmissionsCrmOperations(
      session.roles,
      true,
      session.moduleRoles,
      data.role_code,
    ),
    canViewReports: canViewAdmissionsReports(true),
    canViewTeamReports: canViewAdmissionsTeamReports(
      session.roles,
      true,
      session.moduleRoles,
      data.role_code,
    ),
    studentCommunication: resolveStudentCommunicationCapabilities({
      canManageLeadOps,
      isAdmissionsCounsellor: data.role_code === "COUNSELLOR",
    }),
  };
  return withStoredCapabilityOverrides(staff);
});

export async function requireAdmissionsRole(
  allowedRoles: AdmissionsStaffRole[],
): Promise<AdmissionsAccessContext> {
  const ctx = await requireAdmissionsUser();
  if (
    ctx.admissionsRole === "SUPER_ADMIN" ||
    ctx.admissionsRole === "GLOBAL_SUPER_ADMIN" ||
    ctx.admissionsRole === "MODULE_ADMIN"
  ) {
    return ctx;
  }
  if (!allowedRoles.includes(ctx.admissionsRole)) {
    throw new AppError("FORBIDDEN", "You do not have access.");
  }
  return ctx;
}

export async function requireAdmissionsSuperAdmin(): Promise<AdmissionsAccessContext> {
  const ctx = await requireAdmissionsUser();
  assertCanManageAdmissionsTeam(ctx.canManageTeam);
  return ctx;
}

export async function requireAdmissionsSetupManager(): Promise<AdmissionsAccessContext> {
  const ctx = await requireAdmissionsUser();
  assertCanManageAdmissionsSetup(ctx.canManageSetup);
  return ctx;
}

export async function requireAdmissionsApplicationsWriter(): Promise<AdmissionsAccessContext> {
  const ctx = await requireAdmissionsUser();
  assertCanManageAdmissionsApplications(ctx.canManageApplications);
  return ctx;
}

export async function requireAdmissionsLeadsWriter(): Promise<AdmissionsAccessContext> {
  const ctx = await requireAdmissionsUser();
  assertCanManageAdmissionsLeads(ctx.canManageLeads);
  return ctx;
}

export async function requireAdmissionsDocumentsUploader(): Promise<AdmissionsAccessContext> {
  const ctx = await requireAdmissionsUser();
  assertCanUploadAdmissionsDocuments(ctx.canUploadDocuments);
  return ctx;
}

export async function requireAdmissionsDocumentsVerifier(): Promise<AdmissionsAccessContext> {
  const ctx = await requireAdmissionsUser();
  assertCanVerifyAdmissionsDocuments(ctx.canVerifyDocuments);
  return ctx;
}

export async function requireAdmissionsEligibilityReviewer(): Promise<AdmissionsAccessContext> {
  const ctx = await requireAdmissionsUser();
  assertCanReviewAdmissionsEligibility(ctx.canReviewEligibility);
  return ctx;
}

export async function requireAdmissionsAssessmentScheduler(): Promise<AdmissionsAccessContext> {
  const ctx = await requireAdmissionsUser();
  assertCanScheduleAdmissionsAssessments(ctx.canScheduleAssessments);
  return ctx;
}

export async function requireAdmissionsAssessmentEvaluator(): Promise<AdmissionsAccessContext> {
  const ctx = await requireAdmissionsUser();
  assertCanEvaluateAdmissionsAssessments(ctx.canEvaluateAssessments);
  return ctx;
}

export async function requireAdmissionsInterviewManager(): Promise<AdmissionsAccessContext> {
  const ctx = await requireAdmissionsUser();
  assertCanManageAdmissionsInterviews(ctx.canManageInterviews);
  return ctx;
}

export async function requireAdmissionsInterviewScheduler(): Promise<AdmissionsAccessContext> {
  const ctx = await requireAdmissionsUser();
  assertCanScheduleAdmissionsInterviews(ctx.canScheduleInterviews);
  return ctx;
}

export async function requireAdmissionsInterviewEvaluator(): Promise<AdmissionsAccessContext> {
  const ctx = await requireAdmissionsUser();
  assertCanEvaluateAssignedAdmissionsInterviews(ctx.canEvaluateInterviews);
  return ctx;
}

export async function requireAdmissionsSelectionManager(): Promise<AdmissionsAccessContext> {
  const ctx = await requireAdmissionsUser();
  assertCanManageAdmissionsSelection(ctx.canManageSelection);
  return ctx;
}

export async function requireAdmissionsOfferManager(): Promise<AdmissionsAccessContext> {
  const ctx = await requireAdmissionsUser();
  assertCanManageAdmissionsOffers(ctx.canManageOffers);
  return ctx;
}

export async function requireAdmissionsConfirmationManager(): Promise<AdmissionsAccessContext> {
  const ctx = await requireAdmissionsUser();
  assertCanManageAdmissionsConfirmations(ctx.canManageConfirmations);
  return ctx;
}

export async function requireAdmissionsLeadOpsManager(
  context: "assign" | "reassign" | "settings" | "default" = "default",
): Promise<AdmissionsAccessContext> {
  const ctx = await requireAdmissionsUser();
  assertCanManageAdmissionsLeadOps(ctx.canManageLeadOps, context);
  return ctx;
}

export async function requireAdmissionsBulkLeadImporter(): Promise<AdmissionsAccessContext> {
  const ctx = await requireAdmissionsUser();
  assertCanBulkImportAdmissionsLeads(ctx.canBulkImportLeads);
  return ctx;
}

export function canDeleteAdmissionsImportHistory(ctx: AdmissionsAccessContext) {
  return ctx.canManageLeadOps && (ctx.canManageTeam || ctx.admissionsRole === "ADMISSIONS_ADMIN");
}

export async function requireAdmissionsImportHistoryAdmin() {
  const ctx = await requireAdmissionsUser();
  if (!canDeleteAdmissionsImportHistory(ctx)) {
    throw new AppError("FORBIDDEN", "Only a Global Super Admin or Admissions Admin can delete import history.");
  }
  return ctx;
}

export function assertLeadAssignmentActorMatchesSession(
  ctx: AdmissionsAccessContext,
  expectedActorUserId?: string | null,
) {
  if (!expectedActorUserId || expectedActorUserId === ctx.session.user.id) {
    return;
  }
  if (!ctx.canAssignLeads) {
    throw new AppError(
      "FORBIDDEN",
      "Your active session switched to another account without lead assignment permission. Refresh this page and sign in as a Super Admin or Admissions Admin.",
    );
  }
  throw new AppError(
    "CONFLICT",
    "Your active session switched to another account in another tab. Refresh this page before continuing.",
  );
}

export async function requireAdmissionsAssignLeads(
  expectedActorUserId?: string | null,
): Promise<AdmissionsAccessContext> {
  const ctx = await requireAdmissionsUser();
  assertLeadAssignmentActorMatchesSession(ctx, expectedActorUserId);
  assertCanAssignLeads(ctx.canAssignLeads);
  return ctx;
}

export async function requireAdmissionsReassignLeads(
  expectedActorUserId?: string | null,
): Promise<AdmissionsAccessContext> {
  const ctx = await requireAdmissionsUser();
  assertLeadAssignmentActorMatchesSession(ctx, expectedActorUserId);
  assertCanReassignLeads(ctx.canAssignLeads);
  return ctx;
}

export async function requireAdmissionsDeletionRequests(): Promise<AdmissionsAccessContext> {
  const ctx = await requireAdmissionsUser();
  assertCanAccessAdmissionsDeletionRequests(ctx.canAccessDeletionRequests);
  return ctx;
}

export async function guardAdmissionsDeletionRequestsRoute() {
  try {
    return await requireAdmissionsDeletionRequests();
  } catch (error) {
    return settleRouteAuthFailure(error, "ADMISSIONS");
  }
}

export async function requireAdmissionsCrmWriter(): Promise<AdmissionsAccessContext> {
  const ctx = await requireAdmissionsUser();
  assertCanManageAdmissionsCrmOperations(ctx.canManageCrmOperations);
  return ctx;
}

export async function requireAdmissionsReportsViewer(): Promise<AdmissionsAccessContext> {
  const ctx = await requireAdmissionsUser();
  assertCanViewAdmissionsReports(ctx.canViewReports);
  return ctx;
}

export async function guardAdmissionsSetupRoute() {
  try {
    return await requireAdmissionsSetupManager();
  } catch (error) {
    // Prefer main's settle helper: transient failures must not look like denial.
    return settleRouteAuthFailure(error, "ADMISSIONS");
  }
}

export async function guardAdmissionsStaffRoute() {
  try {
    return await requireAdmissionsUser();
  } catch (error) {
    return settleRouteAuthFailure(error, "ADMISSIONS");
  }
}

export async function guardAdmissionsApplicationsWriterRoute() {
  try {
    return await requireAdmissionsApplicationsWriter();
  } catch (error) {
    return settleRouteAuthFailure(error, "ADMISSIONS");
  }
}

export async function guardAdmissionsSuperAdminRoute() {
  try {
    return await requireAdmissionsSuperAdmin();
  } catch (error) {
    return settleRouteAuthFailure(error, "ADMISSIONS");
  }
}

export async function guardAdmissionsTeamRoute() {
  return guardAdmissionsSuperAdminRoute();
}

export async function guardAdmissionsReportsRoute() {
  try {
    return await requireAdmissionsReportsViewer();
  } catch (error) {
    return settleRouteAuthFailure(error, "ADMISSIONS");
  }
}

export async function requireAdmissionsDeletedLeadsMonitor(): Promise<AdmissionsAccessContext> {
  const ctx = await requireAdmissionsUser();
  if (
    ctx.admissionsRole === "GLOBAL_SUPER_ADMIN" ||
    ctx.admissionsRole === "SUPER_ADMIN" ||
    ctx.admissionsRole === "MODULE_ADMIN" ||
    ctx.admissionsRole === "ADMISSIONS_ADMIN"
  ) {
    return ctx;
  }
  throw new AppError(
    "FORBIDDEN",
    "Deleted Leads monitoring is available to Admissions Admin and Super Admin only.",
  );
}

export async function guardAdmissionsDeletedLeadsMonitorRoute() {
  try {
    return await requireAdmissionsDeletedLeadsMonitor();
  } catch (error) {
    return settleRouteAuthFailure(error, "ADMISSIONS");
  }
}
