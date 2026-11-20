import "server-only";

import { AppError } from "@/lib/errors/app-error";
import type { AdmissionsAccessContext } from "@/server/authz/admissions";

/**
 * Canonical counsellor lead isolation.
 *
 * Lead-ops managers (Admissions Admin / Manager / module admin / GSA) may access
 * all institution-authorized leads — unless the account's active staff membership
 * is COUNSELLOR (forced assignment scope; see requireAdmissionsUser).
 *
 * Non–lead-ops readers may access only leads where `assigned_to_user_id` matches
 * the authenticated session user. Unassigned leads are lead-ops only.
 * Fail closed: missing/unknown assignment never grants access.
 */
export function canAccessAssignedLead(
  ctx: Pick<AdmissionsAccessContext, "canManageLeadOps" | "session" | "admissionsRole">,
  assignedToUserId: string | null | undefined,
): boolean {
  // Belt-and-suspenders: COUNSELLOR staff role never receives institution-wide lead access.
  if (ctx.admissionsRole === "COUNSELLOR" || !ctx.canManageLeadOps) {
    return Boolean(assignedToUserId) && assignedToUserId === ctx.session.user.id;
  }
  return true;
}

export function assertCanAccessAssignedLead(
  ctx: Pick<AdmissionsAccessContext, "canManageLeadOps" | "session" | "admissionsRole">,
  assignedToUserId: string | null | undefined,
  notFoundMessage = "Lead was not found.",
): void {
  if (canAccessAssignedLead(ctx, assignedToUserId)) return;
  // Hide existence of out-of-scope leads from counsellors (no enumeration).
  throw new AppError("NOT_FOUND", notFoundMessage);
}

function mustForceCounsellorScope(
  ctx: Pick<AdmissionsAccessContext, "canManageLeadOps" | "admissionsRole">,
): boolean {
  return ctx.admissionsRole === "COUNSELLOR" || !ctx.canManageLeadOps;
}

/** Force counsellor list/search scope onto the current assignee. */
export function resolveCounsellorListOwnerFilter(
  ctx: Pick<AdmissionsAccessContext, "canManageLeadOps" | "session" | "admissionsRole">,
  requestedAssignedToUserId?: string | null,
): { forcedOwnerId: string | null; rejectUnassignedQueue: boolean } {
  if (!mustForceCounsellorScope(ctx)) {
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
  ctx: Pick<AdmissionsAccessContext, "canManageLeadOps" | "admissionsRole">,
): boolean {
  return mustForceCounsellorScope(ctx);
}
