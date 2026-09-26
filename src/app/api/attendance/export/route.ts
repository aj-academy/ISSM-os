import { NextResponse } from "next/server";
import {
  ATTENDANCE_REPORT_KINDS,
  type AttendanceReportKind,
  parseAttendanceReportFilters,
} from "@/lib/attendance/report-query";
import { isAppError, toSafeClientError } from "@/lib/errors/app-error";
import { exportAttendanceReportCsv } from "@/server/services/attendance/exports";
import { resolveAttendanceCivilDate } from "@/server/services/attendance/sessions";
import { requireReportViewer } from "@/server/services/attendance/reports";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const session = await requireReportViewer();
    const url = new URL(request.url);
    const kindRaw = url.searchParams.get("kind") ?? "";
    if (!ATTENDANCE_REPORT_KINDS.includes(kindRaw as AttendanceReportKind)) {
      return NextResponse.json({ message: "Unknown attendance report." }, { status: 400 });
    }
    const kind = kindRaw as AttendanceReportKind;
    const today = await resolveAttendanceCivilDate(session.user.institution_id);
    const raw: Record<string, string | undefined> = {};
    url.searchParams.forEach((value, key) => {
      raw[key] = value;
    });
    const filter = parseAttendanceReportFilters(raw, { fromDate: today, toDate: today });
    const result = await exportAttendanceReportCsv({ kind, filter });
    return new NextResponse(result.csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${result.filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    if (isAppError(error) && error.code === "UNAUTHENTICATED") {
      return NextResponse.redirect(new URL("/academics/login", request.url));
    }
    if (error instanceof Error && !isAppError(error)) {
      return NextResponse.json({ message: error.message }, { status: 400 });
    }
    const safe = toSafeClientError(error);
    return NextResponse.json({ message: safe.message }, { status: safe.httpStatus });
  }
}
