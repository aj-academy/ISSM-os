import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { AttendanceWorkspace } from "@/components/placement/attendance-workspace";
import { adminPlacementSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseAttendanceRosterQuery } from "@/lib/placement/attendance-query";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listPlacementDriveAttendanceRoster } from "@/server/services/placement/attendance";
import { getPlacementDrive } from "@/server/services/placement/drives";

export const dynamic = "force-dynamic";

export default async function PlacementAttendancePage({
  params,
  searchParams,
}: {
  params: Promise<{ driveId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await guardRoleRoute(["SUPER_ADMIN"]);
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
    <AcademicsDeskPageChrome
      title="Drive Attendance"
      backFallbackHref={academicsPath("/academics/admin/placement/drives")}
      subnavItems={adminPlacementSubnav()}
      subnavAriaLabel="Placement"
    >
      <div className="space-y-2">
        <p className="text-sm text-muted-foreground">
          Mark Placement Drive attendance for REGISTERED students. This is separate from Academic
          attendance.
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
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            {loadError ?? (configured ? "Drive was not found." : "This page cannot be loaded right now. Try again later or contact your administrator.")}
          </p>
        )}
      </div>
    </AcademicsDeskPageChrome>
  );
}
