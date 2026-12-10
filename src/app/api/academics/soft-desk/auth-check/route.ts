import { NextResponse } from "next/server";
import { parseCampusIdFromSoftDeskAuthKey } from "@/lib/academics/soft-desk-page-cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { parseExpectedCampusId } from "@/server/academics/assert-soft-desk-campus-scope";
import { resolveSoftDeskAuthStamp } from "@/server/academics/soft-desk-auth-stamp";
import { requireActiveUser } from "@/server/authz/require-user";
import { isGlobalSuperAdminRole } from "@/types/roles";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, private" };

function resolveModuleCode(bodyModule: unknown, expectedAuthKey: string | null): string {
  if (typeof bodyModule === "string" && bodyModule.trim()) {
    return bodyModule.trim().toUpperCase();
  }
  if (expectedAuthKey) {
    const parts = expectedAuthKey.split(":");
    if (parts.length >= 6 && parts[5]?.trim()) {
      return parts[5].trim().toUpperCase();
    }
  }
  return "ACADEMICS";
}

/**
 * Authoritative live check for cached SoftDesk views (cross-session revocation / campus switch).
 * Uses canonical requireActiveUser() + resolveSoftDeskAuthStamp() — never weakens auth or RLS.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const expectedAuthKey =
      typeof body.expectedAuthKey === "string" ? body.expectedAuthKey.trim() : null;
    const expectedCampus =
      parseExpectedCampusId(body.expectedCampusId) ??
      parseCampusIdFromSoftDeskAuthKey(expectedAuthKey);

    const session = await requireActiveUser();
    const moduleCode = resolveModuleCode(body.module, expectedAuthKey);
    const stamp = await resolveSoftDeskAuthStamp(session, { module: moduleCode });

    if (!isGlobalSuperAdminRole(session.roles)) {
      const authorizedIds = session.activeCampusIds ?? [];
      if (authorizedIds.length === 0 || (expectedCampus && !authorizedIds.includes(expectedCampus))) {
        return NextResponse.json(
          {
            ok: false as const,
            code: "CAMPUS_ACCESS_REVOKED",
            message: "Your campus access has changed. Refreshing workspace.",
            currentCampusId: stamp.campusId,
          },
          { status: 403, headers: NO_STORE },
        );
      }
    }

    if (expectedAuthKey && expectedAuthKey !== "session" && stamp.authKey !== expectedAuthKey) {
      return NextResponse.json(
        {
          ok: false as const,
          code: "AUTH_SCOPE_CHANGED",
          message: "Your session or campus scope changed. Refreshing workspace.",
          currentCampusId: stamp.campusId,
        },
        { status: 403, headers: NO_STORE },
      );
    }

    return NextResponse.json(
      {
        ok: true as const,
        authKey: stamp.authKey,
        campusId: stamp.campusId,
      },
      { status: 200, headers: NO_STORE },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("SoftDesk auth-check failed");
    }
    const status =
      safe.code === "UNAUTHENTICATED" ? 401 : safe.code === "FORBIDDEN" ? 403 : 500;
    return NextResponse.json(
      {
        ok: false as const,
        code: safe.code,
        message: safe.message,
      },
      { status, headers: NO_STORE },
    );
  }
}

