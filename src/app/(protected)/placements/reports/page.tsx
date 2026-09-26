import { DashboardShell } from "@/components/layout/dashboard-shell";
import { ReportsWorkspace } from "@/components/placement/reports-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { PLACEMENTS_REPORTS } from "@/lib/placement/paths";
import { parsePlacementReportsPageQuery } from "@/lib/placement/reports-page-query";
import type {
  PlacementCompanyReportRow,
  PlacementDriveReportRow,
  PlacementStudentJourneyRow,
} from "@/lib/placement/reports-types";
import { placementStaffRoleLabel } from "@/lib/placement/staff-role-label";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import {
  listPlacementCompanyReport,
  listPlacementDriveReport,
  listPlacementStudentJourneyReport,
} from "@/server/services/placement/reports";

export const dynamic = "force-dynamic";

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
  const params = await searchParams;
  const query = parsePlacementReportsPageQuery({
    report: params.report,
    page: params.page,
    pageSize: params.pageSize,
  });
  const configured = isPublicSupabaseConfigured();

  let companyRows: PlacementCompanyReportRow[] = [];
  let driveRows: PlacementDriveReportRow[] = [];
  let studentRows: PlacementStudentJourneyRow[] = [];
  let total = 0;
  let loadError: string | undefined;

  if (configured) {
    try {
      const filters = { page: query.page, pageSize: query.pageSize };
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
  }

  return (
    <DashboardShell
      title="Placement Reports"
      roleLabel={placementStaffRoleLabel(session)}
      userName={session.user.full_name}
      sidebarCurrent="placement-reports"
      module="PLACEMENTS"
      pageSubtitle="Review company, drive, and student placement outcomes."
    >
      <ReportsWorkspace
        report={query.report}
        page={query.page}
        pageSize={query.pageSize}
        total={total}
        companyRows={companyRows}
        driveRows={driveRows}
        studentRows={studentRows}
        configured={configured}
        loadError={loadError}
        basePath={PLACEMENTS_REPORTS}
      />
    </DashboardShell>
  );
}
