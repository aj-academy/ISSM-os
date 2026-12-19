import { ShellPageChrome } from "@/components/layout/shell-page-chrome";
import { AdmissionsReportsWorkspace } from "@/components/admissions/reports-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseReportingFilters } from "@/lib/admissions/reporting-filters";
import { guardAdmissionsReportsRoute } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { listAwardingUniversities } from "@/server/services/admissions/awarding-universities";
import { listAssignableLeadStaff } from "@/server/services/admissions/leads";
import {
  ADMISSIONS_REPORT_IDS,
  getAdmissionsReport,
  isAdmissionsReportId,
  listSourceLeadFilterOptions,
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

  const teamOnlyReportIds = new Set([
    "APPLICATION",
    "INTERVIEW",
    "SELECTION",
    "OFFER",
    "CONFIRMED",
    "IMPORT",
  ]);
  const allowedReportIds = ctx.canViewTeamReports
    ? ADMISSIONS_REPORT_IDS
    : ADMISSIONS_REPORT_IDS.filter((id) => !teamOnlyReportIds.has(id));
  const requestedReport = first(params.report) ?? "FUNNEL";
  const reportId: AdmissionsReportId =
    isAdmissionsReportId(requestedReport) &&
    (allowedReportIds as readonly string[]).includes(requestedReport)
      ? requestedReport
      : "FUNNEL";
  const filters = parseReportingFilters(params);

  let loadError: string | undefined;
  let report: AdmissionsReportResult | null = null;
  let programmes: Array<{ id: string; code: string; name: string }> = [];
  let awardingUniversities: Array<{ id: string; code: string; name: string }> = [];
  let counsellors: Array<{ id: string; full_name: string; email: string; role_code: string }> = [];
  let sourceOptions: Array<{ code: string; name: string }> = [];
  let leadStatusOptions: Array<{ value: string; label: string }> = [];
  let callStatusOptions: Array<{ value: string; label: string }> = [];

  if (configured) {
    try {
      const supabase = await createAuthenticatedServerClient();
      const [reportResult, programmeRows, staff, universities, sourceLeadOptions] = await Promise.all([
        getAdmissionsReport(reportId, params),
        supabase
          .from("programmes")
          .select("id, code, name")
          .eq("institution_id", ctx.session.user.institution_id)
          .eq("status", "ACTIVE")
          .order("code"),
        ctx.canViewTeamReports ? listAssignableLeadStaff() : Promise.resolve([]),
        listAwardingUniversities({ status: "ACTIVE" }).catch(() => []),
        reportId === "SOURCE_LEAD"
          ? listSourceLeadFilterOptions().catch(() => ({
              sources: [],
              leadStatuses: [],
              callStatuses: [],
            }))
          : Promise.resolve({ sources: [], leadStatuses: [], callStatuses: [] }),
      ]);
      report = reportResult;
      programmes = (programmeRows.data ?? []) as typeof programmes;
      awardingUniversities = universities.map((row) => ({
        id: row.id,
        code: row.code,
        name: row.name,
      }));
      counsellors = staff;
      sourceOptions = sourceLeadOptions.sources;
      leadStatusOptions = sourceLeadOptions.leadStatuses;
      callStatusOptions = sourceLeadOptions.callStatuses;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "The report could not be loaded.";
    }
  }

  return (
    <>
      <ShellPageChrome pageTitle="Reports" />


      <AdmissionsReportsWorkspace
        reportId={reportId}
        reportIds={[...allowedReportIds]}
        report={report}
        filters={filters}
        programmes={programmes}
        awardingUniversities={awardingUniversities}
        counsellors={counsellors}
        canViewTeamReports={ctx.canViewTeamReports}
        configured={configured}
        loadError={loadError}
        sourceOptions={sourceOptions}
        leadStatusOptions={leadStatusOptions}
        callStatusOptions={callStatusOptions}
      />
    </>
  );
}
