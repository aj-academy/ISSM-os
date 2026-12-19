import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = { "Cache-Control": "no-store, private" };

/**
 * Application detail tab payload (JSON) — tab open without full RSC remount.
 * Authz + tenant isolation stay inside loadApplicationDetailTab services.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ applicationId: string }> },
) {
  try {
    const { applicationId } = await context.params;
    const body = (await request.json()) as { tab?: string };
    const tab = typeof body.tab === "string" ? body.tab : "";
    const { loadApplicationDetailTab } = await import(
      "@/server/services/admissions/application-detail-tab"
    );
    const result = await loadApplicationDetailTab(applicationId, tab);
    return NextResponse.json(
      {
        ok: true as const,
        tab: result.tab,
        payload: result.payload,
      },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Application detail tab API failed");
    }
    const status =
      safe.code === "UNAUTHENTICATED"
        ? 401
        : safe.code === "FORBIDDEN"
          ? 403
          : safe.code === "NOT_FOUND" || safe.code === "VALIDATION_ERROR"
            ? 404
            : 500;
    return NextResponse.json(
      {
        ok: false as const,
        code: safe.code,
        message: safe.message,
        tab: null,
        payload: null,
      },
      { status, headers: NO_STORE_HEADERS },
    );
  }
}
