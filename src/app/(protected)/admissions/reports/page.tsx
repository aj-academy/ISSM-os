import { DashboardShell } from "@/components/layout/dashboard-shell";
import { AdmissionsReportsWorkspace } from "@/components/admissions/reports-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseReportingFilters } from "@/lib/admissions/reporting-filters";
import { ADMISSIONS_STAFF_ROLE_LABELS } from "@/types/admissions";
import { guardAdmissionsReportsRoute } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { listAssignableLeadStaff } from "@/server/services/admissions/leads";
import {
  ADMISSIONS_REPORT_IDS,
  getAdmissionsReport,
  isAdmissionsReportId,
  type AdmissionsReportId,
  type AdmissionsReportResult,
} from "@/server/services/admissions/reporting";

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

export default async function AdmissionsReportsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const ctx = await guardAdmissionsReportsRoute();
  const configured = isPublicSupabaseConfigured();
  const params = await searchParams;

  const requestedReport = first(params.report) ?? "FUNNEL";
  const reportId: AdmissionsReportId = isAdmissionsReportId(requestedReport)
    ? requestedReport
    : "FUNNEL";
  const filters = parseReportingFilters(params);

  let loadError: string | undefined;
  let report: AdmissionsReportResult | null = null;
  let programmes: Array<{ id: string; code: string; name: string }> = [];
  let counsellors: Array<{ id: string; full_name: string; email: string; role_code: string }> = [];

  if (configured) {
    try {
      const supabase = await createAuthenticatedServerClient();
      const [reportResult, programmeRows, staff] = await Promise.all([
        getAdmissionsReport(reportId, params),
        supabase
          .from("programmes")
          .select("id, code, name")
          .eq("institution_id", ctx.session.user.institution_id)
          .eq("status", "ACTIVE")
          .order("code"),
        ctx.canViewTeamReports ? listAssignableLeadStaff() : Promise.resolve([]),
      ]);
      report = reportResult;
      programmes = (programmeRows.data ?? []) as typeof programmes;
      counsellors = staff;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "The report could not be loaded.";
    }
  }

  const roleLabel =
    ctx.admissionsRole === "GLOBAL_SUPER_ADMIN" || ctx.admissionsRole === "SUPER_ADMIN"
      ? "Global Super Admin"
      : ctx.admissionsRole === "MODULE_ADMIN"
        ? "Admin"
        : ADMISSIONS_STAFF_ROLE_LABELS[ctx.admissionsRole];

  return (
    <DashboardShell
      title="Reports"
      roleLabel={roleLabel}
      userName={ctx.session.user.full_name}
      sidebarCurrent="reports"
      module="ADMISSIONS"
      pageSubtitle="Admissions MIS + Performance Reports"
    >
      <AdmissionsReportsWorkspace
        reportId={reportId}
        reportIds={[...ADMISSIONS_REPORT_IDS]}
        report={report}
        filters={filters}
        programmes={programmes}
        counsellors={counsellors}
        canViewTeamReports={ctx.canViewTeamReports}
        configured={configured}
        loadError={loadError}
      />
    </DashboardShell>
  );
}
