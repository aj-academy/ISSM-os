import { AttendanceAdminOpsOverviewPanel } from "@/components/attendance/attendance-desk-data-tables";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { academicsPath } from "@/lib/modules/paths";
import { AttendanceReportsWorkspace } from "@/components/attendance/attendance-reports-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { resolveSoftDeskAuthStamp } from "@/server/academics/soft-desk-auth-stamp";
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
  const deskAuthPromise = resolveSoftDeskAuthStamp(session, { role: "MODULE_ADMIN" });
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

  const deskAuth = await deskAuthPromise;

  return (
    <AcademicsDeskPageChrome
      title="Attendance"
      backFallbackHref={academicsPath("/academics/admin")}
    >
      <div className="space-y-3">
        <p className="text-[13px] text-[var(--issm-muted)]">
          Operational attendance reports for your institution. Locked student attendance is not
          directly editable — use the correction workflow.
        </p>
        {!configured ? <p className="text-muted-foreground">This page cannot be loaded right now. Try again later or contact your administrator.</p> : null}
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
            metricsIncomplete={
              "metricsIncomplete" in report ? Boolean(report.metricsIncomplete) : false
            }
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
              tab === "ops" ? (
                <AttendanceAdminOpsOverviewPanel
                  today={today}
                  oversightRows={oversightRows}
                  collegeLeaveRows={collegeLeaveRows as Array<Record<string, unknown>>}
                />
              ) : null
            }
          />
        ) : null}
      </div>
    </AcademicsDeskPageChrome>
  );
}
