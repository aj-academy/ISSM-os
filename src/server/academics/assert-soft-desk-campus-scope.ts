import "server-only";

import { AppError } from "@/lib/errors/app-error";
import type { SessionUser } from "@/server/authz/require-user";
import { isGlobalSuperAdminRole } from "@/types/roles";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function parseExpectedCampusId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return UUID_RE.test(trimmed) ? trimmed : null;
}

/**
 * Verifies that a client's stamped single campus still belongs to the actor's
 * live ACTIVE campus memberships before returning SoftDesk page data.
 */
export async function assertExpectedSoftDeskCampusScope(
  session: SessionUser,
  expectedCampusId: unknown,
): Promise<void> {
  const campusId = parseExpectedCampusId(expectedCampusId);
  if (!campusId || isGlobalSuperAdminRole(session.roles)) {
    return;
  }

  let authorizedIds = Array.isArray(session.activeCampusIds)
    ? session.activeCampusIds.filter(Boolean)
    : null;

  if (authorizedIds === null) {
    const { loadActiveCampusAccessRowsForUser } = await import(
      "@/server/services/campuses/session-campus-prefetch"
    );
    const prefetched = await loadActiveCampusAccessRowsForUser(session.user.id);
    if (prefetched.errorCode) {
      throw new AppError("FORBIDDEN", "Your campus access could not be verified.");
    }
    authorizedIds = prefetched.rows
      .filter((row) => row.institution_id === session.user.institution_id)
      .map((row) => row.campus_id)
      .filter(Boolean);
  }

  if (!authorizedIds.includes(campusId)) {
    throw new AppError("FORBIDDEN", "Your campus access has changed. Refresh the page to continue.");
  }
}

