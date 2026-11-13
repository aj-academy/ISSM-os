import "server-only";

import { AppError } from "@/lib/errors/app-error";
import type { AdmissionsAccessContext } from "@/server/authz/admissions";

/**
 * Canonical counsellor lead isolation.
 *
 * Lead-ops managers (Admissions Admin / Manager / module admin / GSA) may access
 * all institution-authorized leads. Counsellors and other non–lead-ops writers
 * may access only leads where `assigned_to_user_id` matches the authenticated
 * session user. Unassigned leads are admin-only.
 */
export function canAccessAssignedLead(
  ctx: Pick<AdmissionsAccessContext, "canManageLeadOps" | "session">,
  assignedToUserId: string | null | undefined,
): boolean {
  if (ctx.canManageLeadOps) return true;
  return Boolean(assignedToUserId) && assignedToUserId === ctx.session.user.id;
}

export function assertCanAccessAssignedLead(
  ctx: Pick<AdmissionsAccessContext, "canManageLeadOps" | "session">,
  assignedToUserId: string | null | undefined,
  notFoundMessage = "Lead was not found.",
): void {
  if (canAccessAssignedLead(ctx, assignedToUserId)) return;
  // Hide existence of out-of-scope leads from counsellors (no enumeration).
  throw new AppError("NOT_FOUND", notFoundMessage);
}

/** Force counsellor list/search scope onto the current assignee. */
export function resolveCounsellorListOwnerFilter(
  ctx: Pick<AdmissionsAccessContext, "canManageLeadOps" | "session">,
  requestedAssignedToUserId?: string | null,
): { forcedOwnerId: string | null; rejectUnassignedQueue: boolean } {
  if (ctx.canManageLeadOps) {
    return {
      forcedOwnerId: requestedAssignedToUserId ?? null,
      rejectUnassignedQueue: false,
    };
  }
  return {
    forcedOwnerId: ctx.session.user.id,
    rejectUnassignedQueue: true,
  };
}

export function isCounsellorLeadScoped(
  ctx: Pick<AdmissionsAccessContext, "canManageLeadOps">,
): boolean {
  return !ctx.canManageLeadOps;
}
