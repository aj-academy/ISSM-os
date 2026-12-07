import "server-only";

import { AppError } from "@/lib/errors/app-error";
import type { AdmissionsAccessContext } from "@/server/authz/admissions";

type ApplicationVisibilityCtx = Pick<
  AdmissionsAccessContext,
  "canManageLeadOps" | "canViewUnassignedLeads" | "session" | "admissionsRole"
>;

const WORKFLOW_PORTFOLIO_ROLES = new Set([
  "APPLICATION_REVIEWER",
  "SELECTION_COORDINATOR",
  "ADMISSIONS_AUDITOR",
]);

/**
 * Canonical application portfolio isolation (mirrors lead-access).
 *
 * - Unassigned applications: Super Admin / Admissions Admin only (`canViewUnassignedLeads`).
 * - Assigned applications: lead-ops managers and workflow readers (reviewer / coordinator /
 *   auditor) may access institution-wide; counsellors and other non–lead-ops readers only when
 *   assigned_to_user_id matches.
 * - Created-by never grants visibility.
 * Fail closed: missing/unknown assignment never grants access for non-admins.
 */
export function canAccessAssignedApplication(
  ctx: ApplicationVisibilityCtx,
  assignedToUserId: string | null | undefined,
): boolean {
  const assigned = assignedToUserId ?? null;
  if (assigned == null) {
    return Boolean(ctx.canViewUnassignedLeads);
  }
  if (ctx.admissionsRole === "COUNSELLOR") {
    return assigned === ctx.session.user.id;
  }
  if (ctx.canManageLeadOps) return true;
  if (WORKFLOW_PORTFOLIO_ROLES.has(String(ctx.admissionsRole))) return true;
  return assigned === ctx.session.user.id;
}

export function assertCanAccessAssignedApplication(
  ctx: ApplicationVisibilityCtx,
  assignedToUserId: string | null | undefined,
  notFoundMessage = "Application was not found.",
): void {
  if (canAccessAssignedApplication(ctx, assignedToUserId)) return;
  throw new AppError("NOT_FOUND", notFoundMessage);
}

function mustForceApplicationPortfolioScope(ctx: ApplicationVisibilityCtx): boolean {
  if (ctx.admissionsRole === "COUNSELLOR") return true;
  if (ctx.canManageLeadOps) return false;
  if (WORKFLOW_PORTFOLIO_ROLES.has(String(ctx.admissionsRole))) return false;
  return true;
}

/** Force counsellor/portfolio list scope onto the current assignee. */
export function resolveApplicationListOwnerFilter(
  ctx: ApplicationVisibilityCtx,
  requestedAssignedToUserId?: string | null,
): { forcedOwnerId: string | null; hideUnassigned: boolean } {
  if (mustForceApplicationPortfolioScope(ctx)) {
    return {
      forcedOwnerId: ctx.session.user.id,
      hideUnassigned: true,
    };
  }
  return {
    forcedOwnerId: requestedAssignedToUserId ?? null,
    hideUnassigned: !ctx.canViewUnassignedLeads,
  };
}

export function isCounsellorApplicationScoped(
  ctx: Pick<AdmissionsAccessContext, "canManageLeadOps" | "admissionsRole">,
): boolean {
  return mustForceApplicationPortfolioScope(ctx as ApplicationVisibilityCtx);
}

/** True when the caller must not see or count unassigned applications. */
export function mustHideUnassignedApplications(ctx: ApplicationVisibilityCtx): boolean {
  return !ctx.canViewUnassignedLeads;
}
