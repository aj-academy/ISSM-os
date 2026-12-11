import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, private" };

/**
 * GSA dashboard overview (JSON) — campus-scoped KPIs for SoftDesk campus switches.
 * Secondary platform/storage panels load via `/dashboard/secondary`.
 */
export async function POST(request: Request) {
  const receivedAt = Date.now();
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const { getGlobalSuperAdminDashboard } = await import(
      "@/server/services/global-admin/dashboard"
    );
    const data = await getGlobalSuperAdminDashboard({
      expectedCampusId: body.expectedCampusId,
      expectAllCampuses: body.expectAllCampuses === true,
      debugTiming: body.debugTiming === true,
    });
    return NextResponse.json(
      {
        ok: true as const,
        ...data,
        routeTotalMs: Date.now() - receivedAt,
      },
      { status: 200, headers: NO_STORE },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("GSA dashboard overview API failed");
    }
    const status =
      safe.code === "UNAUTHENTICATED"
        ? 401
        : safe.code === "FORBIDDEN"
          ? 403
          : safe.code === "CONFLICT"
            ? 409
            : 400;
    return NextResponse.json(
      { ok: false as const, message: safe.message, routeTotalMs: Date.now() - receivedAt },
      { status, headers: NO_STORE },
    );
  }
}
