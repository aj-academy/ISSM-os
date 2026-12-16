import "server-only";

import { AppError } from "@/lib/errors/app-error";
import type { AdmissionsAccessContext } from "@/server/authz/admissions";

type ApplicationVisibilityCtx = Pick<
  AdmissionsAccessContext,
  "canViewUnassignedLeads" | "session" | "admissionsRole"
>;

/**
 * Canonical application portfolio isolation.
 *
 * - Unassigned: Global Super Admin / Admissions Admin / Admissions Manager
 *   (`canViewUnassignedLeads`).
 * - Assigned: those portfolio roles institution-wide, otherwise only the current assignee.
 * - Reviewers, coordinators, auditors do NOT receive institution-wide portfolio browse.
 * - Created-by never grants visibility.
 * Fail closed when ownership is missing/unknown for non-portfolio roles.
 */
export function canAccessAssignedApplication(
  ctx: ApplicationVisibilityCtx,
  assignedToUserId: string | null | undefined,
): boolean {
  if (ctx.canViewUnassignedLeads) return true;
  const assigned = assignedToUserId ?? null;
  if (assigned == null) return false;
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
  return !ctx.canViewUnassignedLeads;
}

export type ApplicationOwnerScope = {
  forcedOwnerId: string | null;
  hideUnassigned: boolean;
};

/** Force non-portfolio list scope onto the current assignee. */
export function resolveApplicationListOwnerFilter(
  ctx: ApplicationVisibilityCtx,
  requestedAssignedToUserId?: string | null,
): ApplicationOwnerScope {
  if (mustForceApplicationPortfolioScope(ctx)) {
    return {
      forcedOwnerId: ctx.session.user.id,
      hideUnassigned: true,
    };
  }
  return {
    forcedOwnerId: requestedAssignedToUserId ?? null,
    hideUnassigned: false,
  };
}

/** Apply canonical application ownership isolation at the database query level. */
export function applyApplicationOwnerFilter<T>(
  query: T,
  ownerScope?: ApplicationOwnerScope | null,
): T {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- PostgREST filter builder chain
  const builder = query as any;
  if (ownerScope?.forcedOwnerId) {
    return builder.eq("assigned_to_user_id", ownerScope.forcedOwnerId) as T;
  }
  if (ownerScope?.hideUnassigned) {
    return builder.not("assigned_to_user_id", "is", null) as T;
  }
  return query;
}

export function isCounsellorApplicationScoped(
  ctx: Pick<AdmissionsAccessContext, "canViewUnassignedLeads" | "admissionsRole">,
): boolean {
  return !ctx.canViewUnassignedLeads;
}

/** True when the caller must not see or count unassigned applications. */
export function mustHideUnassignedApplications(ctx: ApplicationVisibilityCtx): boolean {
  return !ctx.canViewUnassignedLeads;
}
