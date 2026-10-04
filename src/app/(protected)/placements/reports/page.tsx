import { DashboardShell } from "@/components/layout/dashboard-shell";
import { ReportsWorkspace } from "@/components/placement/reports-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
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
import { placementStaffRoleLabel } from "@/lib/placement/staff-role-label";
import { civilTodayInTimeZone } from "@/lib/timetable/day-of-week";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import {
  listPlacementCompanyReport,
  listPlacementDriveReport,
  listPlacementReportFilterOptions,
  listPlacementStudentJourneyReport,
  summarizePlacementReportPeriod,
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

  if (configured) {
    const needsOptions = query.report !== "companies";
    const optionsPromise = needsOptions
      ? listPlacementReportFilterOptions().catch(() => EMPTY_FILTER_OPTIONS)
      : Promise.resolve(EMPTY_FILTER_OPTIONS);

    if (!query.dateError) {
      try {
        const filters = placementReportServiceInput(query);
        if (query.report === "companies") {
          const result = await listPlacementCompanyReport(filters);
          companyRows = result.items;
          total = result.total;
        } else if (query.report === "drives") {
          const result = await listPlacementDriveReport(filters);
          driveRows = result.items;
          total = result.total;
        } else {
          const result = await listPlacementStudentJourneyReport(filters);
          studentRows = result.items;
          total = result.total;
        }
      } catch (error) {
        loadError = isAppError(error) ? error.safeMessage : "Placement report could not be loaded.";
      }
      try {
        summary = await summarizePlacementReportPeriod(placementReportPeriodOnlyInput(query, "drives"));
      } catch {
        summary = null;
      }
    }
    filterOptions = await optionsPromise;
  }

  return (
    <DashboardShell
      title="Placement Reports"
      roleLabel={placementStaffRoleLabel(session)}
      userName={session.user.full_name}
      sidebarCurrent="placement-reports"
      module="PLACEMENTS"
    >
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
    </DashboardShell>
  );
}
