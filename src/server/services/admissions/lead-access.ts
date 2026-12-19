import "server-only";

import { AppError } from "@/lib/errors/app-error";
import type { AdmissionsAccessContext } from "@/server/authz/admissions";

type LeadVisibilityCtx = Pick<
  AdmissionsAccessContext,
  "canViewUnassignedLeads" | "session" | "admissionsRole"
>;

/**
 * Canonical lead portfolio isolation.
 *
 * - Unassigned leads: Super Admin / Admissions Admin / Admissions Manager
 *   (`canViewUnassignedLeads`).
 * - Assigned leads: those portfolio roles institution-wide; everyone else only
 *   when assignee matches.
 * - Officers / reviewers do NOT receive institution-wide assigned portfolio browse.
 * - Imported-by / created-by never grants visibility.
 * Fail closed: missing/unknown assignment never grants access for non-portfolio roles.
 */
export function canAccessAssignedLead(
  ctx: LeadVisibilityCtx,
  assignedToUserId: string | null | undefined,
): boolean {
  if (ctx.canViewUnassignedLeads) return true;
  const assigned = assignedToUserId ?? null;
  if (assigned == null) return false;
  return assigned === ctx.session.user.id;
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
  return !ctx.canViewUnassignedLeads;
}

/** Force non-portfolio list scope onto the current assignee. */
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
    rejectUnassignedQueue: false,
  };
}

export function isCounsellorLeadScoped(
  ctx: Pick<AdmissionsAccessContext, "canViewUnassignedLeads" | "admissionsRole">,
): boolean {
  return !ctx.canViewUnassignedLeads;
}

/** True when the caller must not see or count unassigned leads. */
export function mustHideUnassignedLeads(ctx: LeadVisibilityCtx): boolean {
  return !ctx.canViewUnassignedLeads;
}
