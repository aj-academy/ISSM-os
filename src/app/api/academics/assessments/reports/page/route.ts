import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAcademicRole } from "@/server/authz/modules";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store, private" };

function toReportSearchParams(body: Record<string, unknown>) {
  const searchParams: Record<string, string | string[] | undefined> = {};
  for (const [key, value] of Object.entries(body)) {
    if (value == null || key === "role") continue;
    searchParams[key] = String(value);
  }
  if (body.search != null && searchParams.q == null) searchParams.q = String(body.search);
  if (body.assessmentType != null && searchParams.type == null) {
    searchParams.type = String(body.assessmentType);
  }
  if (body.fromDate != null && searchParams.from == null) searchParams.from = String(body.fromDate);
  if (body.toDate != null && searchParams.to == null) searchParams.to = String(body.toDate);
  return searchParams;
}

/** Soft JSON endpoint for Academics assessment reports filter Apply / tab switch. */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const roleRaw = String(body.role ?? "ACADEMIC_ADMIN").toUpperCase();
    const role =
      roleRaw === "FACULTY_COORDINATOR" || roleRaw === "COORDINATOR"
        ? ("FACULTY_COORDINATOR" as const)
        : roleRaw === "FACULTY"
          ? ("FACULTY" as const)
          : ("ACADEMIC_ADMIN" as const);

    const session =
      role === "FACULTY"
        ? await requireAcademicRole(["FACULTY"])
        : role === "FACULTY_COORDINATOR"
          ? await requireAcademicRole(["FACULTY_COORDINATOR"])
          : await requireAcademicRole(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);

    const searchParams = toReportSearchParams(body);
    const { loadAssessmentReportsPage, loadFacultyAssessmentReportsPage } = await import(
      "@/server/services/academic-assessments/reports-workspace"
    );
    const page =
      role === "FACULTY"
        ? await loadFacultyAssessmentReportsPage(session, searchParams)
        : await loadAssessmentReportsPage(session, role, searchParams);

    return NextResponse.json(
      {
        ok: true as const,
        report: page.report,
        filterError: page.filterError,
        loadError: page.loadError,
        accessNotice: page.accessNotice,
        persistence: page.persistence,
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") logger.error("academics.assessments.reports.page failed");
    return NextResponse.json(
      { ok: false as const, message: safe.message, code: safe.code },
      { status: safe.httpStatus, headers: NO_STORE },
    );
  }
}
