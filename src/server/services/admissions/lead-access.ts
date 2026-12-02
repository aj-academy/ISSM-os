import "server-only";

import { AppError } from "@/lib/errors/app-error";
import type { AdmissionsAccessContext } from "@/server/authz/admissions";

type LeadVisibilityCtx = Pick<
  AdmissionsAccessContext,
  "canManageLeadOps" | "canViewUnassignedLeads" | "session" | "admissionsRole"
>;

/**
 * Canonical lead isolation.
 *
 * - Unassigned leads: Super Admin / Admissions Admin only (`canViewUnassignedLeads`).
 * - Assigned leads: lead-ops managers (Admin + Manager) may access institution-wide;
 *   counsellors and other non–lead-ops readers only when assigned_to_user_id matches.
 * - Imported-by / created-by never grants visibility.
 * Fail closed: missing/unknown assignment never grants access for non-admins.
 */
export function canAccessAssignedLead(
  ctx: LeadVisibilityCtx,
  assignedToUserId: string | null | undefined,
): boolean {
  const assigned = assignedToUserId ?? null;
  if (assigned == null) {
    return Boolean(ctx.canViewUnassignedLeads);
  }
  // Belt-and-suspenders: COUNSELLOR staff role never receives institution-wide lead access.
  if (ctx.admissionsRole === "COUNSELLOR" || !ctx.canManageLeadOps) {
    return assigned === ctx.session.user.id;
  }
  return true;
}

export function assertCanAccessAssignedLead(
  ctx: LeadVisibilityCtx,
  assignedToUserId: string | null | undefined,
  notFoundMessage = "Lead was not found.",
): void {
  if (canAccessAssignedLead(ctx, assignedToUserId)) return;
  // Hide existence of out-of-scope leads (no enumeration).
  throw new AppError("NOT_FOUND", notFoundMessage);
}

function mustForcePortfolioScope(ctx: LeadVisibilityCtx): boolean {
  return ctx.admissionsRole === "COUNSELLOR" || !ctx.canManageLeadOps;
}

/** Force counsellor/portfolio list scope onto the current assignee. */
export function resolveCounsellorListOwnerFilter(
  ctx: LeadVisibilityCtx,
  requestedAssignedToUserId?: string | null,
): { forcedOwnerId: string | null; rejectUnassignedQueue: boolean } {
  if (mustForcePortfolioScope(ctx)) {
    return {
      forcedOwnerId: ctx.session.user.id,
      rejectUnassignedQueue: true,
    };
  }
  return {
    forcedOwnerId: requestedAssignedToUserId ?? null,
    rejectUnassignedQueue: !ctx.canViewUnassignedLeads,
  };
}

export function isCounsellorLeadScoped(
  ctx: Pick<AdmissionsAccessContext, "canManageLeadOps" | "admissionsRole">,
): boolean {
  return ctx.admissionsRole === "COUNSELLOR" || !ctx.canManageLeadOps;
}

/** True when the caller must not see or count unassigned leads. */
export function mustHideUnassignedLeads(ctx: LeadVisibilityCtx): boolean {
  return !ctx.canViewUnassignedLeads;
}
