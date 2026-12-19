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

const METADATA_CACHE_TTL_MS = 60_000;
type ReportFilterMetadata = {
  programmes: Array<{ id: string; code: string; name: string }>;
  awardingUniversities: Array<{ id: string; code: string; name: string }>;
  counsellors: Array<{ id: string; full_name: string; email: string; role_code: string }>;
};
const reportMetadataCache = new Map<string, { at: number; data: ReportFilterMetadata }>();

async function loadReportFilterMetadata(
  institutionId: string,
  canViewTeamReports: boolean,
): Promise<ReportFilterMetadata> {
  const key = `${institutionId}:${canViewTeamReports ? "team" : "self"}`;
  const cached = reportMetadataCache.get(key);
  if (cached && Date.now() - cached.at <= METADATA_CACHE_TTL_MS) {
    return cached.data;
  }

  const supabase = await createAuthenticatedServerClient();
  const [programmeRows, staff, universities] = await Promise.all([
    supabase
      .from("programmes")
      .select("id, code, name")
      .eq("institution_id", institutionId)
      .eq("status", "ACTIVE")
      .order("code"),
    canViewTeamReports
      ? listAssignableLeadStaff({ includeWorkloadCounts: false })
      : Promise.resolve([]),
    listAwardingUniversities({ status: "ACTIVE" }).catch(() => []),
  ]);

  const data: ReportFilterMetadata = {
    programmes: (programmeRows.data ?? []) as ReportFilterMetadata["programmes"],
    awardingUniversities: universities.map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
    })),
    counsellors: staff,
  };
  if (reportMetadataCache.size > 100) {
    const now = Date.now();
    for (const [k, entry] of reportMetadataCache.entries()) {
      if (now - entry.at > METADATA_CACHE_TTL_MS) reportMetadataCache.delete(k);
    }
  }
  reportMetadataCache.set(key, { at: Date.now(), data });
  return data;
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
      const [reportResult, metadata, sourceLeadOptions] = await Promise.all([
        getAdmissionsReport(reportId, params),
        loadReportFilterMetadata(ctx.session.user.institution_id, ctx.canViewTeamReports),
        reportId === "SOURCE_LEAD"
          ? listSourceLeadFilterOptions().catch(() => ({
              sources: [],
              leadStatuses: [],
              callStatuses: [],
            }))
          : Promise.resolve({ sources: [], leadStatuses: [], callStatuses: [] }),
      ]);
      report = reportResult;
      programmes = metadata.programmes;
      awardingUniversities = metadata.awardingUniversities;
      counsellors = metadata.counsellors;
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
