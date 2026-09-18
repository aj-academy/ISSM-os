import { DashboardShell } from "@/components/layout/dashboard-shell";
import { RegistrationWorkspace } from "@/components/placement/registration-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseRegistrationListQuery } from "@/lib/placement/registration-query";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import { placementStaffRoleLabel } from "@/lib/placement/staff-role-label";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import { getPlacementDrive } from "@/server/services/placement/drives";
import { listPlacementRegistrations } from "@/server/services/placement/registrations";
import type { PlacementRegistrationListItem } from "@/types/placement";

export const dynamic = "force-dynamic";

export default async function PlacementsRegistrationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ driveId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardModuleRoleRoute("PLACEMENTS", [
    "SUPER_ADMIN",
    "MODULE_ADMIN",
    "GLOBAL_SUPER_ADMIN",
    "PLACEMENT_COORDINATOR",
  ]);
  const { driveId } = await params;
  const queryParams = await searchParams;
  const query = parseRegistrationListQuery({
    page: queryParams.page,
    pageSize: queryParams.pageSize,
    search: queryParams.search,
    driveId,
    filter: queryParams.filter,
  });
  const configured = isPublicSupabaseConfigured();
  let drive: Record<string, unknown> | null = null;
  let rows: PlacementRegistrationListItem[] = [];
  let total = 0;
  let loadError: string | undefined;

  if (configured) {
    try {
      const [driveRow, list] = await Promise.all([
        getPlacementDrive(driveId),
        listPlacementRegistrations(query),
      ]);
      drive = driveRow as unknown as Record<string, unknown>;
      rows = list.items;
      total = list.total;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Registrations could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="Drive registrations"
      roleLabel={placementStaffRoleLabel(session)}
      userName={session.user.full_name}
      sidebarCurrent="placement-drives"
      module="PLACEMENTS"
      pageSubtitle="Student responses"
    >
      <div className="space-y-2">
        <p className="text-sm text-[var(--issm-muted)]">
          Review student responses for this drive. Students respond from My drives when the drive is
          open.
        </p>
        {drive ? (
          <RegistrationWorkspace
            drive={drive}
            rows={rows}
            total={total}
            page={query.page}
            pageSize={query.pageSize}
            search={query.search}
            filter={query.filter}
            configured={configured}
            loadError={loadError}
            basePath={PLACEMENTS_DRIVES}
          />
        ) : (
          <p className="text-sm text-[var(--issm-muted)]">
            {loadError ?? (configured ? "Drive was not found." : "Database is not configured.")}
          </p>
        )}
      </div>
    </DashboardShell>
  );
}
