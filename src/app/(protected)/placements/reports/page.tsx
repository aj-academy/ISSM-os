import { ReportsWorkspace } from "@/components/placement/reports-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { PLACEMENTS_REPORTS } from "@/lib/placement/paths";
import { applyPlacementReportPeriod } from "@/lib/placement/reports-period";
import {
  parsePlacementReportsPageQuery,
  placementReportPeriodOnlyInput,
  placementReportServiceInput,
} from "@/lib/placement/reports-page-query";
import type {
  PlacementCompanyReportRow,
  PlacementDriveReportRow,
  PlacementReportFilterOptions,
  PlacementReportPeriodSummary,
  PlacementStudentJourneyRow,
} from "@/lib/placement/reports-types";
import { civilTodayInTimeZone } from "@/lib/timetable/day-of-week";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import {
  listPlacementReportFilterOptions,
  loadPlacementReportsScreen,
} from "@/server/services/placement/reports";
import { institutionCivilToday } from "@/server/services/timetable/timezone";

export const dynamic = "force-dynamic";

const EMPTY_FILTER_OPTIONS: PlacementReportFilterOptions = { companies: [], drives: [] };

export default async function PlacementsReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardModuleRoleRoute("PLACEMENTS", [
    "SUPER_ADMIN",
    "MODULE_ADMIN",
    "GLOBAL_SUPER_ADMIN",
    "PLACEMENT_COORDINATOR",
  ]);
  const parsed = parsePlacementReportsPageQuery(await searchParams);
  const configured = isPublicSupabaseConfigured();
  const todayCivil = configured
    ? ((await institutionCivilToday(session.user.institution_id)) ??
      civilTodayInTimeZone("UTC") ??
      "1970-01-01")
    : (civilTodayInTimeZone("UTC") ?? "1970-01-01");
  const query = applyPlacementReportPeriod(parsed, todayCivil);

  let companyRows: PlacementCompanyReportRow[] = [];
  let driveRows: PlacementDriveReportRow[] = [];
  let studentRows: PlacementStudentJourneyRow[] = [];
  let total = 0;
  let loadError: string | undefined;
  let filterOptions = EMPTY_FILTER_OPTIONS;
  let summary: PlacementReportPeriodSummary | null = null;

  if (configured && !query.dateError) {
    const screen = await loadPlacementReportsScreen({
      report: query.report,
      listInput: placementReportServiceInput(query),
      periodInput: placementReportPeriodOnlyInput(query, "drives"),
      needsOptions: query.report !== "companies",
    });
    companyRows = screen.companyRows;
    driveRows = screen.driveRows;
    studentRows = screen.studentRows;
    total = screen.total;
    summary = screen.summary;
    filterOptions = screen.filterOptions;
    loadError = screen.loadError;
  } else if (configured && query.report !== "companies") {
    filterOptions = await listPlacementReportFilterOptions().catch(() => EMPTY_FILTER_OPTIONS);
  }

  return (
    <>

      <ReportsWorkspace
        query={query}
        total={total}
        companyRows={companyRows}
        driveRows={driveRows}
        studentRows={studentRows}
        filterOptions={filterOptions}
        configured={configured}
        loadError={loadError}
        basePath={PLACEMENTS_REPORTS}
        summary={summary}
        todayCivil={todayCivil}
      />
    
    </>
  );
}
