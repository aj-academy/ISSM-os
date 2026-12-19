import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { parseComplianceRequirementsQuery } from "@/lib/academic/document-compliance-query";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, private" };

/**
 * Soft JSON page for Academics document compliance requirements (admin/coordinator).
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
    const query = parseComplianceRequirementsQuery({
      page: body.page != null ? String(body.page) : undefined,
      pageSize: body.pageSize != null ? String(body.pageSize) : undefined,
      q: body.q != null ? String(body.q) : body.search != null ? String(body.search) : undefined,
      category: body.category != null ? String(body.category) : undefined,
      level: body.level != null ? String(body.level) : undefined,
      status: body.status != null ? String(body.status) : undefined,
      campusId: body.campusId != null ? String(body.campusId) : undefined,
      programmeId: body.programmeId != null ? String(body.programmeId) : undefined,
      academicYearId: body.academicYearId != null ? String(body.academicYearId) : undefined,
      tab: "requirements",
    });

    const { listAcademicDocumentRequirements } = await import(
      "@/server/services/academic-document-compliance/requirements"
    );
    const list = await listAcademicDocumentRequirements(role, query);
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
      logger.error("Academics documents requirements page API failed");
    }
    const status =
      safe.code === "UNAUTHENTICATED" ? 401 : safe.code === "FORBIDDEN" ? 403 : 400;
    return NextResponse.json(
      { ok: false as const, message: safe.message, routeTotalMs: Date.now() - receivedAt },
      { status, headers: NO_STORE },
    );
  }
}