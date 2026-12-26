import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { AttendanceOversightSessionsDeskTable } from "@/components/attendance/attendance-desk-data-tables";
import { AttendanceReportsWorkspace } from "@/components/attendance/attendance-reports-workspace";
import { academicsPath } from "@/lib/modules/paths";
import { CoordinatorAttendanceWorkspace } from "@/components/attendance/coordinator-attendance-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { resolveSoftDeskAuthStamp } from "@/server/academics/soft-desk-auth-stamp";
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
  const deskAuthPromise = resolveSoftDeskAuthStamp(session, { role: "FACULTY_COORDINATOR" });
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

  const deskAuth = await deskAuthPromise;

  return (
    <AcademicsDeskPageChrome
      title="Attendance"
      backFallbackHref={academicsPath("/academics/coordinator")}
    >
      <div className="space-y-3">
      {!configured ? <p className="text-muted-foreground">This page cannot be loaded right now. Try again later or contact your administrator.</p> : null}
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
            deskAuthKey={deskAuth.authKey}
            overviewPanel={opsWorkspace}
          />
        ) : (
          <div className="space-y-3">
            {reportError ? (
              <p role="alert" className="text-[13px] text-destructive">
                {reportError} Pending corrections below are still available.
              </p>
            ) : null}
            <h2 className="text-[18px] font-semibold text-[var(--issm-ink)]">
              Pending attendance corrections
            </h2>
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
          pageSize={report.filter.pageSize}
          pageCount={report.pageCount}
          exportKind={tabToExportKind(tab)}
          noDataCount={report.noDataCount}
          errorMessage={report.filterError}
          deskAuthKey={deskAuth.authKey}
          overviewPanel={
            tab === "overview" ? (
              <div className="space-y-3">
                {oversightRows.length === 0 ? (
                  <p className="text-[13px] text-[var(--issm-muted)]">
                    No attendance sessions or College Leave for today.
                  </p>
                ) : (
                  <AttendanceOversightSessionsDeskTable rows={oversightRows} variant="compact" />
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
    </AcademicsDeskPageChrome>
  );
}
