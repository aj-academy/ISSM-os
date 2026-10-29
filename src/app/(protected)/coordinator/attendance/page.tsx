import { AttendanceReportsWorkspace } from "@/components/attendance/attendance-reports-workspace";
import { CoordinatorAttendanceWorkspace } from "@/components/attendance/coordinator-attendance-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import {
  listAttendanceCorrectionsForReview,
  listCollegeLeaveForDate,
  listCoordinatorCollegeLeaveSectionOptions,
  listOversightSessionsForDate,
  resolveAttendanceCivilDate,
} from "@/server/services/attendance";
import {
  COORDINATOR_REPORT_TABS,
  loadAttendanceReportWorkspace,
  parseAttendanceReportTab,
  tabToExportKind,
} from "@/server/services/attendance/report-workspace";

export const dynamic = "force-dynamic";

export default async function CoordinatorAttendancePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const params = await searchParams;
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let reportError: string | undefined;
  let today = "";
  let oversightRows: Awaited<ReturnType<typeof listOversightSessionsForDate>> = [];
  let collegeLeaveRows: Awaited<ReturnType<typeof listCollegeLeaveForDate>> = [];
  let sectionOptions: Awaited<ReturnType<typeof listCoordinatorCollegeLeaveSectionOptions>> = [];
  let correctionRows: Awaited<ReturnType<typeof listAttendanceCorrectionsForReview>> = [];

  const tab = parseAttendanceReportTab(
    typeof params.tab === "string" ? params.tab : undefined,
    COORDINATOR_REPORT_TABS.map((t) => t.id),
    "overview",
  );

  let report: Awaited<ReturnType<typeof loadAttendanceReportWorkspace>> | null = null;

  if (configured) {
    try {
      today = await resolveAttendanceCivilDate(session.user.institution_id);
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Attendance date could not be resolved.";
    }
    if (today) {
      try {
        report = await loadAttendanceReportWorkspace({
          searchParams: params,
          today,
          tab: tab === "ops" ? "overview" : tab,
        });
      } catch (error) {
        report = null;
        reportError = isAppError(error)
          ? error.safeMessage
          : "Attendance reports could not be loaded.";
      }

      if (tab === "ops" || tab === "overview") {
        const settled = await Promise.allSettled([
          listOversightSessionsForDate(today),
          listCollegeLeaveForDate(today),
          listCoordinatorCollegeLeaveSectionOptions(),
          listAttendanceCorrectionsForReview({ status: "PENDING" }),
        ]);
        if (settled[0].status === "fulfilled") oversightRows = settled[0].value;
        if (settled[1].status === "fulfilled") {
          collegeLeaveRows = settled[1].value as typeof collegeLeaveRows;
        }
        if (settled[2].status === "fulfilled") sectionOptions = settled[2].value;
        if (settled[3].status === "fulfilled") correctionRows = settled[3].value;
      }
    }
  }

  const opsWorkspace = (
    <CoordinatorAttendanceWorkspace
      today={today}
      oversightRows={oversightRows}
      collegeLeaveRows={collegeLeaveRows as Array<Record<string, unknown>>}
      sectionOptions={sectionOptions}
      correctionRows={correctionRows}
      initialTab="corrections"
      hideTabStrip
    />
  );

  return (
    <div className="space-y-3">
      {!configured ? <p className="text-muted-foreground">Database is not configured.</p> : null}
      {loadError ? <p className="text-destructive">{loadError}</p> : null}
      {configured && today && tab === "ops" ? (
        report ? (
          <AttendanceReportsWorkspace
            basePath="/academics/coordinator/attendance"
            roleLabel="Coordinator"
            tabs={COORDINATOR_REPORT_TABS}
            activeTab={tab}
            fromDate={report.filter.fromDate}
            toDate={report.filter.toDate}
            filterOptions={report.filterOptions}
            columns={[]}
            rows={[]}
            emptyMessage=""
            total={0}
            page={1}
            pageCount={1}
            overviewPanel={opsWorkspace}
          />
        ) : (
          <div className="space-y-3">
            {reportError ? (
              <p role="alert" className="text-[13px] text-destructive">
                {reportError} Pending corrections below are still available.
              </p>
            ) : null}
            <h1 className="text-[18px] font-semibold text-[var(--issm-ink)]">
              Pending attendance corrections
            </h1>
            {opsWorkspace}
          </div>
        )
      ) : null}
      {configured && today && tab !== "ops" && report ? (
        <AttendanceReportsWorkspace
          basePath="/academics/coordinator/attendance"
          roleLabel="Coordinator"
          tabs={COORDINATOR_REPORT_TABS}
          activeTab={tab}
          fromDate={report.filter.fromDate}
          toDate={report.filter.toDate}
          programmeId={report.filter.programmeId}
          batchId={report.filter.batchId}
          semesterId={report.filter.semesterId}
          sectionId={report.filter.sectionId}
          search={report.filter.search}
          filterOptions={report.filterOptions}
          metrics={tab === "overview" ? report.metrics : undefined}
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
            tab === "overview" ? (
              <div className="space-y-2">
                <h2 className="text-[13px] font-semibold">Today&apos;s sessions</h2>
                {oversightRows.length === 0 ? (
                  <p className="text-[13px] text-[var(--issm-muted)]">
                    No attendance sessions or College Leave for today.
                  </p>
                ) : (
                  <div className="academic-table-wrap issm-table-scroll scrollbar-hidden">
                    <table className="academic-table min-w-[640px]">
                      <thead>
                        <tr>
                          <th>Programme</th>
                          <th>Section</th>
                          <th>Subject / Slot</th>
                          <th>Status</th>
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
                            <td>{row.displayStatus}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <p className="text-[12px] text-[var(--issm-muted)]">
                  Pending corrections: {correctionRows.length}. Open the Pending review tab to
                  approve or reject.
                </p>
              </div>
            ) : null
          }
        />
      ) : null}
      {configured && today && tab !== "ops" && !report ? (
        <p role="alert" className="text-[13px] text-destructive">
          {reportError ?? "Attendance reports could not be loaded."}
        </p>
      ) : null}
    </div>
  );
}
