import { DashboardShell } from "@/components/layout/dashboard-shell";
import { DriveOverview } from "@/components/placement/drive-overview";
import { DriveWorkspaceChrome } from "@/components/placement/drive-workspace-chrome";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import { placementStaffRoleLabel } from "@/lib/placement/staff-role-label";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import { getPlacementDrive } from "@/server/services/placement/drives";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";

export const dynamic = "force-dynamic";

export default async function PlacementsDriveOverviewPage({
  params,
}: {
  params: Promise<{ driveId: string }>;
}) {
  const session = await guardModuleRoleRoute("PLACEMENTS", [
    "SUPER_ADMIN",
    "MODULE_ADMIN",
    "GLOBAL_SUPER_ADMIN",
    "PLACEMENT_COORDINATOR",
  ]);
  const { driveId } = await params;
  const configured = isPublicSupabaseConfigured();
  let drive: Record<string, unknown> | null = null;
  let timeZone: string | null = null;
  let loadError: string | undefined;

  if (configured) {
    try {
      const [driveRow, tz] = await Promise.all([
        getPlacementDrive(driveId),
        getInstitutionTimezone(session.user.institution_id),
      ]);
      drive = driveRow as unknown as Record<string, unknown>;
      timeZone = tz;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Drive could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="Drive workspace"
      roleLabel={placementStaffRoleLabel(session)}
      userName={session.user.full_name}
      sidebarCurrent="placement-drives"
      module="PLACEMENTS"
      pageSubtitle="Drive overview"
    >
      {!configured ? (
        <p className="text-sm text-[var(--issm-muted)]">Database is not configured.</p>
      ) : drive ? (
        <DriveWorkspaceChrome
          drive={drive}
          driveId={driveId}
          activeTab="overview"
          timeZone={timeZone}
          basePath={PLACEMENTS_DRIVES}
        >
          <DriveOverview
            drive={drive}
            driveId={driveId}
            timeZone={timeZone}
            basePath={PLACEMENTS_DRIVES}
          />
        </DriveWorkspaceChrome>
      ) : (
        <p className="text-sm text-[var(--issm-muted)]">
          {loadError ?? "Drive was not found."}
        </p>
      )}
    </DashboardShell>
  );
}
