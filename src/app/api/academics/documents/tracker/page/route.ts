import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { parseComplianceTrackerQuery } from "@/lib/academic/document-compliance-query";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, private" };

/**
 * Soft JSON page for Academics document compliance tracker (admin/coordinator).
 * Avoids full RSC remount on Next/Previous.
 */
export async function POST(request: Request) {
  const receivedAt = Date.now();
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const roleRaw = String(body.role ?? "ACADEMIC_ADMIN").toUpperCase();
    const role =
      roleRaw === "FACULTY_COORDINATOR" || roleRaw === "COORDINATOR"
        ? ("FACULTY_COORDINATOR" as const)
        : ("ACADEMIC_ADMIN" as const);
    const query = parseComplianceTrackerQuery({
      page: body.page != null ? String(body.page) : undefined,
      pageSize: body.pageSize != null ? String(body.pageSize) : undefined,
      q: body.q != null ? String(body.q) : body.search != null ? String(body.search) : undefined,
      status: body.status != null ? String(body.status) : undefined,
      requirementId: body.requirementId != null ? String(body.requirementId) : undefined,
      campusId: body.campusId != null ? String(body.campusId) : undefined,
      sectionId: body.sectionId != null ? String(body.sectionId) : undefined,
      overdue: body.overdue != null ? String(body.overdue) : undefined,
      tab: "tracker",
    });

    const { listAcademicDocumentComplianceTracker } = await import(
      "@/server/services/academic-document-compliance/submissions"
    );
    const list = await listAcademicDocumentComplianceTracker(role, query);
    return NextResponse.json(
      {
        ok: true as const,
        rows: list.items,
        total: list.total,
        query,
        persistence: list.persistence,
        message: list.message,
        routeTotalMs: Date.now() - receivedAt,
      },
      { status: 200, headers: NO_STORE },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Academics documents tracker page API failed");
    }
    const status =
      safe.code === "UNAUTHENTICATED" ? 401 : safe.code === "FORBIDDEN" ? 403 : 400;
    return NextResponse.json(
      { ok: false as const, message: safe.message, routeTotalMs: Date.now() - receivedAt },
      { status, headers: NO_STORE },
    );
  }
}
