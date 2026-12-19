import { NextResponse } from "next/server";
import { parseAcademicStaffView } from "@/lib/academics/academic-staff-directory";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { parseListQuery } from "@/lib/pagination";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, private" };

/**
 * Academics admin staff & faculty directory page (JSON) — soft pagination/search/view
 * without full RSC remount.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const query = parseListQuery({
      page: body.page,
      pageSize: body.pageSize,
      search: body.search,
      status: body.status,
    });
    const view = parseAcademicStaffView(body.view);
    const { listAcademicStaffDirectory } = await import(
      "@/server/services/faculty-management/faculty"
    );
    const list = await listAcademicStaffDirectory(
      { ...query, view },
      { expectedCampusId: body.expectedCampusId },
    );
    return NextResponse.json(
      {
        ok: true as const,
        rows: list.items,
        total: list.total,
        counts: list.counts,
        view: list.view,
        totalExact: true,
        page: query.page,
        pageSize: query.pageSize,
        search: query.search,
        status: query.status,
      },
      { status: 200, headers: NO_STORE },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Academics faculty page API failed");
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
        page: 1,
        pageSize: 25,
      },
      { status, headers: NO_STORE },
    );
  }
}
