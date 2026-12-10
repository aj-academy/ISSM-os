import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAcademicRole } from "@/server/authz/modules";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store, private" };

/** Soft JSON endpoint for Academics marks report kind switching and assessment filtering. */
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

    const searchParams: Record<string, string | string[] | undefined> = {};
    if (typeof body.kind === "string" && body.kind.trim()) searchParams.kind = body.kind.trim();
    if (typeof body.assessmentId === "string" && body.assessmentId.trim()) {
      searchParams.assessmentId = body.assessmentId.trim();
    }

    const { loadMarksReportsPage } = await import(
      "@/server/services/academic-marks/workspace"
    );
    const data = await loadMarksReportsPage(session, role, searchParams);
    return NextResponse.json(
      {
        ok: true as const,
        kind: data.kind,
        assessmentId: data.assessmentId,
        rows: data.rows,
        summary: data.summary,
        csv: data.csv,
        loadError: data.loadError,
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") logger.error("academics.marks.reports.page failed");
    return NextResponse.json(
      { ok: false as const, message: safe.message, code: safe.code },
      { status: safe.httpStatus, headers: NO_STORE },
    );
  }
}
