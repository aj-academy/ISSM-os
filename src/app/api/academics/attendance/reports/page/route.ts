import { NextResponse } from "next/server";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  loadAttendanceReportWorkspace,
  parseAttendanceReportTab,
  tabToExportKind,
  ADMIN_REPORT_TABS,
  COORDINATOR_REPORT_TABS,
} from "@/server/services/attendance/report-workspace";
import { resolveAttendanceCivilDate } from "@/server/services/attendance";
import { requireAcademicRole } from "@/server/authz/modules";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store, private" };

/**
 * Attendance report page (JSON) — soft pagination/tab switch without RSC remount.
 * Authz and campus scope stay inside requireAcademicRole / loadAttendanceReportWorkspace / RLS.
 */
export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const role = typeof body.role === "string" ? body.role.toUpperCase() : "ADMIN";
    const session =
      role === "COORDINATOR"
        ? await requireAcademicRole(["FACULTY_COORDINATOR"])
        : await requireAcademicRole(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
    const allowed =
      role === "COORDINATOR"
        ? COORDINATOR_REPORT_TABS.map((t) => t.id)
        : ADMIN_REPORT_TABS.map((t) => t.id);
    const tab = parseAttendanceReportTab(
      typeof body.tab === "string" ? body.tab : undefined,
      allowed,
      "shortage",
    );
    const today = await resolveAttendanceCivilDate(session.user.institution_id);
    const searchParams: Record<string, string | string[] | undefined> = {
      tab,
      from: typeof body.from === "string" ? body.from : undefined,
      to: typeof body.to === "string" ? body.to : undefined,
      programmeId: typeof body.programmeId === "string" ? body.programmeId : undefined,
      batchId: typeof body.batchId === "string" ? body.batchId : undefined,
      semesterId: typeof body.semesterId === "string" ? body.semesterId : undefined,
      sectionId: typeof body.sectionId === "string" ? body.sectionId : undefined,
      q: typeof body.q === "string" ? body.q : undefined,
      page: body.page != null ? String(body.page) : "1",
      pageSize: body.pageSize != null ? String(body.pageSize) : undefined,
    };
    const includeShortage =
      tab === "overview" &&
      (body.includeShortage === true || body.enrichShortage === true);
    const report = await loadAttendanceReportWorkspace({
      searchParams,
      today,
      tab,
      includeShortage,
    });
    return NextResponse.json(
      {
        ok: true as const,
        tab,
        columns: report.columns,
        rows: report.rows,
        total: report.total,
        totalExact: true,
        page: report.page,
        pageSize: report.filter.pageSize,
        pageCount: report.pageCount,
        metrics: report.metrics,
        metricsIncomplete:
          "metricsIncomplete" in report ? Boolean(report.metricsIncomplete) : false,
        emptyMessage: report.emptyMessage,
        filterError: report.filterError ?? null,
        exportKind: tabToExportKind(tab),
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    const safe = toSafeClientError(error);
    logger.warn("academics.attendance.reports.page failed", { code: safe.code });
    return NextResponse.json(
      { ok: false as const, message: safe.message, code: safe.code },
      { status: safe.httpStatus, headers: NO_STORE },
    );
  }
}
