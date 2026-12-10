import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { parseListQuery } from "@/lib/pagination";
import type { AcademicsHandoverWorkspaceStatus } from "@/types/academics-admission-handover";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, private" };

function parseWorkspaceStatus(value: unknown): AcademicsHandoverWorkspaceStatus {
  const raw = String(value ?? "READY");
  if (
    raw === "AWAITING_SETUP" ||
    raw === "READY" ||
    raw === "ACTIVATED" ||
    raw === "EXCEPTIONS"
  ) {
    return raw;
  }
  return "READY";
}

/**
 * Soft JSON page for Academics Admissions handover — avoids RSC remount on Next/Previous.
 */
export async function POST(request: Request) {
  const receivedAt = Date.now();
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const query = parseListQuery({
      page: body.page,
      pageSize: body.pageSize,
      search: body.search,
    });
    const workspaceStatus = parseWorkspaceStatus(body.status);
    const { listAcademicsAdmissionsHandovers } = await import(
      "@/server/services/academic-mapping/admissions-handover"
    );
    const list = await listAcademicsAdmissionsHandovers({
      workspaceStatus,
      search: query.search,
      page: query.page,
      pageSize: query.pageSize,
      expectedCampusId: body.expectedCampusId,
    });
    return NextResponse.json(
      {
        ok: true as const,
        rows: list.items,
        total: list.total,
        page: list.page,
        pageSize: list.pageSize,
        status: workspaceStatus,
        search: query.search,
        routeTotalMs: Date.now() - receivedAt,
      },
      { status: 200, headers: NO_STORE },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Academics handover page API failed");
    }
    const status =
      safe.code === "UNAUTHENTICATED" ? 401 : safe.code === "FORBIDDEN" ? 403 : 400;
    return NextResponse.json(
      { ok: false as const, message: safe.message, routeTotalMs: Date.now() - receivedAt },
      { status, headers: NO_STORE },
    );
  }
}
