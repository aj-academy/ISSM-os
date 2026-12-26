import { AttendanceWorkspace } from "@/components/placement/attendance-workspace";
import { DriveWorkspaceChrome } from "@/components/placement/drive-workspace-chrome";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { parseAttendanceRosterQuery } from "@/lib/placement/attendance-query";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import {
  listPlacementDriveAttendanceRoster,
  summarizePlacementDriveAttendance,
} from "@/server/services/placement/attendance";
import type { PlacementAttendanceSummary } from "@/lib/placement/hiring-flow";
import { getPlacementDrive } from "@/server/services/placement/drives";
import { listPlacementStudentDataset } from "@/server/services/placement/student-dataset";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";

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
  let timeZone: string | null = null;
  let summary: PlacementAttendanceSummary | null = null;
  let enrichedRows: Array<(typeof rows)[number] & { campus?: string | null; specialization?: string | null }> =
    [];

  if (configured) {
    try {
      const [driveRow, roster, attendanceSummary, tz, dataset] = await Promise.all([
        getPlacementDrive(driveId),
        listPlacementDriveAttendanceRoster(query),
        summarizePlacementDriveAttendance(driveId),
        getInstitutionTimezone(session.user.institution_id).catch(() => null),
        listPlacementStudentDataset().catch(() => []),
      ]);
      drive = driveRow as unknown as Record<string, unknown>;
      rows = roster.items;
      total = roster.total;
      timeZone = tz;
      summary = attendanceSummary;
      const byId = new Map(dataset.map((student) => [student.studentId, student]));
      enrichedRows = rows.map((row) => {
        const profile = byId.get(row.student_id);
        return {
          ...row,
          campus: profile?.campus ?? null,
          specialization: profile?.specialization ?? null,
        };
      });
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Attendance could not be loaded.";
    }
  }

  if (enrichedRows.length === 0 && rows.length > 0) {
    enrichedRows = rows;
  }

  return (
    <>
      {drive ? (
        <DriveWorkspaceChrome
          drive={drive}
          driveId={driveId}
          activeTab="attendance"
          timeZone={timeZone}
          basePath={PLACEMENTS_DRIVES}
        >
          <AttendanceWorkspace
            drive={drive}
            rows={enrichedRows}
            total={total}
            page={query.page}
            pageSize={query.pageSize}
            search={query.search}
            filter={query.filter}
            configured={configured}
            loadError={loadError}
            summary={summary}
            basePath={PLACEMENTS_DRIVES}
          />
        </DriveWorkspaceChrome>
      ) : (
        <p className="text-sm text-[var(--issm-muted)]">
          {loadError ?? (configured ? "Drive was not found." : "This page cannot be loaded right now. Try again later or contact your administrator.")}
        </p>
      )}
    
    </>
  );
}
