import { NextResponse } from "next/server";
import { AppError, toSafeClientError } from "@/lib/errors/app-error";
import { parseUuid } from "@/lib/ids/uuid";
import { logger } from "@/lib/logger/logger";
import { requireActiveUser } from "@/server/authz/require-user";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, private" };

/**
 * Academics Admin dashboard secondary widgets (JSON) —
 * structure bars, marks workflow, today's classes, recent activity.
 */
export async function POST(request: Request) {
  const receivedAt = Date.now();
  try {
    await requireActiveUser();
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (
      body.expectedCampusId !== undefined &&
      body.expectedCampusId !== null &&
      !parseUuid(body.expectedCampusId)
    ) {
      throw new AppError("VALIDATION_ERROR", "Select a valid campus.");
    }
    const debugTiming = body.debugTiming === true;
    const { getSuperAdminDashboardWidgets } = await import(
      "@/server/services/dashboard/super-admin-dashboard"
    );
    const widgets = await getSuperAdminDashboardWidgets(undefined, {
      debugTiming,
      expectedCampusId: body.expectedCampusId,
    });
    return NextResponse.json(
      {
        ok: true as const,
        ...widgets,
        ...(debugTiming
          ? {
              timings: {
                ...(widgets.timings ?? {}),
                routeTotalMs: Date.now() - receivedAt,
              },
            }
          : {}),
      },
      { status: 200, headers: NO_STORE },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Academics dashboard widgets API failed");
    }
    const status =
      safe.code === "UNAUTHENTICATED" ? 401 : safe.code === "FORBIDDEN" ? 403 : 400;
    return NextResponse.json(
      { ok: false as const, message: safe.message, routeTotalMs: Date.now() - receivedAt },
      { status, headers: NO_STORE },
    );
  }
}
