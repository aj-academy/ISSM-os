import { DashboardShell } from "@/components/layout/dashboard-shell";
import { DriveWorkspace } from "@/components/placement/drive-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseDriveListQuery } from "@/lib/placement/drive-query";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import { placementStaffRoleLabel } from "@/lib/placement/staff-role-label";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import {
  listActivePlacementCompanyOptions,
  listPlacementDrives,
} from "@/server/services/placement/drives";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";

export const dynamic = "force-dynamic";

export default async function PlacementsDrivesPage({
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
  const query = parseDriveListQuery({
    page: params.page,
    pageSize: params.pageSize,
    search: params.search,
    status: params.status,
    companyId: params.companyId,
  });
  const configured = isPublicSupabaseConfigured();
  let rows: Record<string, unknown>[] = [];
  let total = 0;
  let companies: Array<{ id: string; label: string }> = [];
  let loadError: string | undefined;
  let timeZone: string | null = null;

  if (configured) {
    try {
      timeZone = await getInstitutionTimezone(session.user.institution_id);
    } catch {
      timeZone = null;
    }

    try {
      const [list, options] = await Promise.all([
        listPlacementDrives(query),
        listActivePlacementCompanyOptions(),
      ]);
      rows = list.items as unknown as Record<string, unknown>[];
      total = list.total;
      companies = options;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Drives could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="Drives"
      roleLabel={placementStaffRoleLabel(session)}
      userName={session.user.full_name}
      sidebarCurrent="placement-drives"
      module="PLACEMENTS"
      pageSubtitle="Placement drives"
    >
      <div className="space-y-2">
        <p className="text-sm text-[var(--issm-muted)]">
          Open a drive workspace for eligibility, registrations, attendance, assessments, and
          selection stages.
        </p>
        <DriveWorkspace
          rows={rows}
          total={total}
          page={query.page}
          pageSize={query.pageSize}
          search={query.search}
          status={query.status}
          companyId={query.companyId ?? ""}
          companies={companies}
          configured={configured}
          loadError={loadError}
          timeZone={timeZone}
          basePath={PLACEMENTS_DRIVES}
        />
      </div>
    </DashboardShell>
  );
}
