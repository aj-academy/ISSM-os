import { DashboardShell } from "@/components/layout/dashboard-shell";
import { AttendanceWorkspace } from "@/components/placement/attendance-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseAttendanceRosterQuery } from "@/lib/placement/attendance-query";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import { placementStaffRoleLabel } from "@/lib/placement/staff-role-label";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import { listPlacementDriveAttendanceRoster } from "@/server/services/placement/attendance";
import { getPlacementDrive } from "@/server/services/placement/drives";

export const dynamic = "force-dynamic";

export default async function PlacementsAttendancePage({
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
  const query = parseAttendanceRosterQuery({
    page: queryParams.page,
    pageSize: queryParams.pageSize,
    search: queryParams.search,
    driveId,
    filter: queryParams.filter,
  });
  const configured = isPublicSupabaseConfigured();
  let drive: Record<string, unknown> | null = null;
  let rows: Array<{
    registration_id: string;
    student_id: string;
    register_number: string;
    full_name: string;
    registration_status: "REGISTERED";
    attendance_id: string | null;
    attendance_status: "PRESENT" | "ABSENT" | null;
    marked_at: string | null;
    marked_by_user_id: string | null;
    remarks: string | null;
  }> = [];
  let total = 0;
  let loadError: string | undefined;

  if (configured) {
    try {
      const [driveRow, roster] = await Promise.all([
        getPlacementDrive(driveId),
        listPlacementDriveAttendanceRoster(query),
      ]);
      drive = driveRow as unknown as Record<string, unknown>;
      rows = roster.items;
      total = roster.total;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Attendance could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="Drive attendance"
      roleLabel={placementStaffRoleLabel(session)}
      userName={session.user.full_name}
      sidebarCurrent="placement-drives"
      module="PLACEMENTS"
      pageSubtitle="Drive day attendance"
    >
      <div className="space-y-2">
        <p className="text-sm text-[var(--issm-muted)]">
          Mark attendance for REGISTERED students. This is separate from Academic attendance.
        </p>
        {drive ? (
          <AttendanceWorkspace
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
