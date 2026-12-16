import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { requireAcademicRole } from "@/server/authz/modules";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store, private" };

/** Soft JSON endpoint for Marks hub sheet rows (deferred off RSC first paint). */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const roleRaw = String(body.role ?? "ACADEMIC_ADMIN").toUpperCase();
    const role =
      roleRaw === "FACULTY_COORDINATOR" || roleRaw === "COORDINATOR"
        ? ("FACULTY_COORDINATOR" as const)
        : roleRaw === "FACULTY"
          ? ("FACULTY" as const)
          : ("ACADEMIC_ADMIN" as const);

    if (role === "FACULTY") {
      await requireAcademicRole(["FACULTY"]);
    } else if (role === "FACULTY_COORDINATOR") {
      await requireAcademicRole(["FACULTY_COORDINATOR"]);
    } else {
      await requireAcademicRole(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
    }

    const assessmentId =
      typeof body.assessmentId === "string" && body.assessmentId.trim()
        ? body.assessmentId.trim()
        : undefined;

    const { loadMarksHubSheetRows } = await import(
      "@/server/services/academic-marks/workspace"
    );
    const data = await loadMarksHubSheetRows({ assessmentId });
    return NextResponse.json(
      {
        ok: true as const,
        sheetRows: data.sheetRows,
        loadError: data.loadError,
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") logger.error("academics.marks.hub.page failed");
    return NextResponse.json(
      { ok: false as const, message: safe.message, code: safe.code },
      { status: safe.httpStatus, headers: NO_STORE },
    );
  }
}
