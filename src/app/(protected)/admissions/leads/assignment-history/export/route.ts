import { NextResponse } from "next/server";
import {
  assignmentHistoryExportFilename,
  buildAssignmentHistoryCsv,
} from "@/lib/admissions/assignment-history-export";
import { toSafeClientError } from "@/lib/errors/app-error";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { listRecentAssignmentHistory } from "@/server/services/admissions/lead-assignment";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";

export const dynamic = "force-dynamic";

/**
 * Assignment History CSV export.
 * Gated by requireAdmissionsLeadOpsManager (Admins / Managers only; fail-closed for counsellors).
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawLimit = Number(url.searchParams.get("limit") ?? "500");
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 1000) : 500;
  const eventType =
    url.searchParams.get("eventType") === "LEAD_REASSIGNED" ? "LEAD_REASSIGNED" : undefined;

  try {
    const ctx = await requireAdmissionsLeadOpsManager();
    const [events, timeZone] = await Promise.all([
      listRecentAssignmentHistory(limit, eventType),
      getInstitutionTimezone(ctx.session.user.institution_id).catch(() => null),
    ]);
    const csv = buildAssignmentHistoryCsv(events, timeZone);
    const filename = assignmentHistoryExportFilename();

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const safe = toSafeClientError(error);
    return NextResponse.json({ message: safe.message }, { status: safe.httpStatus });
  }
}
