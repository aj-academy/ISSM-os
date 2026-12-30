import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { parseListQuery } from "@/lib/pagination";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, private" };

/**
 * Academics admin students page (JSON) — search/pagination without full RSC remount.
 * Authz stays inside listStudents → requireAcademicAdmin + RLS.
 *
 * Body flags:
 * - includeCount: default true. Set false for Next/Previous when knownTotalExact is held.
 * - knownTotal / knownTotalExact: reuse prior exact total for unchanged filters.
 * - resetCountBackoff: one-shot clear of process RPC miss backoff (do not send every page).
 * - debugTiming: QA-only phase timings in the JSON response.
 */
export async function POST(request: Request) {
  const receivedAt = Date.now();
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const parseMs = Date.now() - receivedAt;
    const query = parseListQuery({
      page: body.page,
      pageSize: body.pageSize,
      search: body.search,
      status: body.status,
    });
    const { listStudents } = await import("@/server/services/student-management/students");
    const { resetCampusStudentCountRuntimeState, getCampusStudentCountCacheStats } = await import(
      "@/server/services/people/campus-scoped-counts"
    );
    if (body.resetCountBackoff === true) {
      resetCampusStudentCountRuntimeState();
    }
    const includeCount = body.includeCount !== false;
    const knownTotal =
      typeof body.knownTotal === "number" && Number.isFinite(body.knownTotal)
        ? Number(body.knownTotal)
        : undefined;
    const knownTotalExact = body.knownTotalExact === true;
    const pageBoundaryAfterId =
      typeof body.pageBoundaryAfterId === "string" ? body.pageBoundaryAfterId : null;
    const pageBoundaryPage =
      typeof body.pageBoundaryPage === "number" && Number.isFinite(body.pageBoundaryPage)
        ? Number(body.pageBoundaryPage)
        : undefined;
    const nearestBoundaryAfterId =
      typeof body.nearestBoundaryAfterId === "string" ? body.nearestBoundaryAfterId : null;
    const nearestBoundarySkipped =
      typeof body.nearestBoundarySkipped === "number" &&
      Number.isFinite(body.nearestBoundarySkipped)
        ? Number(body.nearestBoundarySkipped)
        : undefined;
    const debugTiming = body.debugTiming === true;
    const list = await listStudents(query, {
      includeCount,
      knownTotal,
      knownTotalExact,
      pageBoundaryAfterId,
      pageBoundaryPage,
      nearestBoundaryAfterId,
      nearestBoundarySkipped,
      debugTiming,
      expectedCampusId: body.expectedCampusId,
    });
    const serializeStarted = Date.now();
    const payload = {
      ok: true as const,
      rows: list.items,
      total: list.total,
      totalExact: !("countIncomplete" in list && list.countIncomplete),
      countIncomplete: Boolean("countIncomplete" in list && list.countIncomplete),
      countErrorMessage:
        "countErrorMessage" in list ? list.countErrorMessage ?? null : null,
      pageBoundaryId: "pageBoundaryId" in list ? list.pageBoundaryId ?? null : null,
      summary: "summary" in list ? list.summary ?? null : null,
      page: query.page,
      pageSize: query.pageSize,
      search: query.search,
      status: query.status,
      counted: includeCount,
      ...(debugTiming
        ? {
            timings: {
              routeParseMs: parseMs,
              ...("timings" in list && list.timings ? list.timings : {}),
              serializeMs: 0,
              routeTotalMs: 0,
              countCacheStats: getCampusStudentCountCacheStats(),
            },
          }
        : {}),
    };
    if (debugTiming && payload.timings) {
      payload.timings.serializeMs = Date.now() - serializeStarted;
      payload.timings.routeTotalMs = Date.now() - receivedAt;
    }
    return NextResponse.json(payload, { status: 200, headers: NO_STORE });
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Academics students page API failed");
    }
    const status =
      safe.code === "UNAUTHENTICATED" ? 401 : safe.code === "FORBIDDEN" ? 403 : 400;
    return NextResponse.json(
      {
        ok: false as const,
        message: safe.message,
        rows: [],
        total: 0,
        totalExact: false,
        countIncomplete: true,
        page: 1,
        pageSize: 25,
        routeTotalMs: Date.now() - receivedAt,
      },
      { status, headers: NO_STORE },
    );
  }
}
