import { DashboardShell } from "@/components/layout/dashboard-shell";
import { SuperAdminNav } from "@/components/layout/super-admin-nav";
import { DriveWorkspace } from "@/components/placement/drive-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseDriveListQuery } from "@/lib/placement/drive-query";
import { guardRoleRoute } from "@/server/authz/guard-route";
import {
  listActivePlacementCompanyOptions,
  listPlacementDrives,
} from "@/server/services/placement/drives";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";

export const dynamic = "force-dynamic";

export default async function PlacementDrivesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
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
      const [list, options, zone] = await Promise.all([
        listPlacementDrives(query),
        listActivePlacementCompanyOptions(),
        getInstitutionTimezone(session.user.institution_id),
      ]);
      rows = list.items as unknown as Record<string, unknown>[];
      total = list.total;
      companies = options;
      timeZone = zone;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Drives could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="Drive Master"
      roleLabel="Super Admin"
      userName={session.user.full_name}
      nav={<SuperAdminNav current="placement-drives" />}
    >
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">
          Maintain Placement drives for this institution. Eligibility, student registration, and
          invitations are not in this phase.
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
        />
      </div>
    </DashboardShell>
  );
}
