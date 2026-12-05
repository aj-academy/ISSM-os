import { AcademicIconLink } from "@/components/academic/academic-icon-action";
import { AttendanceReportsWorkspace } from "@/components/attendance/attendance-reports-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import {
  listCollegeLeaveForDate,
  listOversightSessionsForDate,
  resolveAttendanceCivilDate,
} from "@/server/services/attendance";
import {
  ADMIN_REPORT_TABS,
  loadAttendanceReportWorkspace,
  parseAttendanceReportTab,
  tabToExportKind,
} from "@/server/services/attendance/report-workspace";

export const dynamic = "force-dynamic";

export default async function AdminAttendancePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
  const params = await searchParams;
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let today = "";
  let oversightRows: Awaited<ReturnType<typeof listOversightSessionsForDate>> = [];
  let collegeLeaveRows: Awaited<ReturnType<typeof listCollegeLeaveForDate>> = [];

  const tab = parseAttendanceReportTab(
    typeof params.tab === "string" ? params.tab : undefined,
    ADMIN_REPORT_TABS.map((t) => t.id),
    "overview",
  );

  let report: Awaited<ReturnType<typeof loadAttendanceReportWorkspace>> | null = null;

  if (configured) {
    try {
      today = await resolveAttendanceCivilDate(session.user.institution_id);
      report = await loadAttendanceReportWorkspace({
        searchParams: params,
        today,
        tab,
      });
      if (tab === "ops") {
        const settled = await Promise.allSettled([
          listOversightSessionsForDate(today),
          listCollegeLeaveForDate(today),
        ]);
        if (settled[0].status === "fulfilled") oversightRows = settled[0].value;
        if (settled[1].status === "fulfilled") {
          collegeLeaveRows = settled[1].value as typeof collegeLeaveRows;
        }
      }
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Attendance oversight could not be loaded.";
    }
  }

  return (
      <div className="space-y-3">
        <p className="text-[13px] text-[var(--issm-muted)]">
          Operational attendance reports for your institution. Locked student attendance is not
          directly editable — use the correction workflow.
        </p>
        {!configured ? <p className="text-muted-foreground">Database is not configured.</p> : null}
        {loadError ? <p className="text-destructive">{loadError}</p> : null}
        {configured && report ? (
          <AttendanceReportsWorkspace
            basePath="/academics/admin/attendance"
            roleLabel="Admin"
            tabs={ADMIN_REPORT_TABS}
            activeTab={tab}
            fromDate={report.filter.fromDate}
            toDate={report.filter.toDate}
            programmeId={report.filter.programmeId}
            batchId={report.filter.batchId}
            semesterId={report.filter.semesterId}
            sectionId={report.filter.sectionId}
            search={report.filter.search}
            filterOptions={report.filterOptions}
            metrics={report.metrics}
            columns={report.columns}
            rows={report.rows}
            emptyMessage={report.emptyMessage}
            total={report.total}
            page={report.page}
            pageCount={report.pageCount}
            exportKind={tabToExportKind(tab)}
            noDataCount={report.noDataCount}
            errorMessage={report.filterError}
            overviewPanel={
              tab === "ops" ? (
                <div className="space-y-3">
                  <p className="text-[12px] text-[var(--issm-muted)]">
                    Institution-local today: {today}
                  </p>
                  <div className="space-y-2">
                    <h2 className="text-[13px] font-semibold">Sessions</h2>
                    {oversightRows.length === 0 ? (
                      <p className="py-4 text-[13px] text-[var(--issm-muted)]">
                        No attendance sessions or College Leave for today.
                      </p>
                    ) : (
                      <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
                        <table className="academic-table min-w-[920px]">
                          <thead>
                            <tr>
                              <th>Programme</th>
                              <th>Section</th>
                              <th>Subject / Slot</th>
                              <th>Mode</th>
                              <th>Present</th>
                              <th>Absent</th>
                              <th>OD</th>
                              <th>Status</th>
                              <th className="w-[72px]">
                                <span className="sr-only">Open</span>
                              </th>
                            </tr>
                          </thead>
                          <tbody>
                            {oversightRows.map((row, index) => (
                              <tr key={`${row.sessionId ?? "leave"}:${index}`}>
                                <td>{row.programmeName}</td>
                                <td>{row.sectionName}</td>
                                <td>
                                  {row.subjectName ??
                                    (row.dailySlot === "AFTERNOON"
                                      ? "Afternoon"
                                      : row.dailySlot === "MORNING"
                                        ? "Morning"
                                        : "—")}
                                </td>
                                <td>
                                  {row.mode === "TWICE_DAILY" ? "Twice daily" : "Period-wise"}
                                </td>
                                <td>{row.sessionId ? row.presentCount : "—"}</td>
                                <td>{row.sessionId ? row.absentCount : "—"}</td>
                                <td>{row.sessionId ? row.odCount : "—"}</td>
                                <td>{row.displayStatus}</td>
                                <td>
                                  {row.sessionId ? (
                                    <AcademicIconLink
                                      label={`View session ${row.subjectName ?? row.sectionName}`}
                                      icon="view"
                                      href={`/academics/admin/attendance?tab=sessions&sessionId=${row.sessionId}`}
                                      data-action="VIEW"
                                      data-record-id={row.sessionId}
                                    />
                                  ) : (
                                    "—"
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                  <div className="space-y-2">
                    <h2 className="text-[13px] font-semibold">College Leave</h2>
                    {collegeLeaveRows.length === 0 ? (
                      <p className="text-[13px] text-[var(--issm-muted)]">
                        No College Leave declared today.
                      </p>
                    ) : (
                      <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
                        <table className="academic-table min-w-[560px]">
                          <thead>
                            <tr>
                              <th>Section</th>
                              <th>Reason</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(collegeLeaveRows as Array<Record<string, unknown>>).map((row) => {
                              const sections = row.sections as
                                | { name?: string }
                                | { name?: string }[]
                                | null;
                              const sectionName = Array.isArray(sections)
                                ? sections[0]?.name
                                : sections?.name;
                              return (
                                <tr key={String(row.id)}>
                                  <td>{sectionName ?? "—"}</td>
                                  <td>{String(row.reason ?? "—")}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              ) : null
            }
          />
        ) : null}
      </div>
  );
}
