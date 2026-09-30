import { DashboardShell } from "@/components/layout/dashboard-shell";
import { DriveStudentsPanel } from "@/components/placement/drive-students-panel";
import { DriveWorkspaceChrome } from "@/components/placement/drive-workspace-chrome";
import { RegistrationWorkspace } from "@/components/placement/registration-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import {
  matchesDriveStudentFilter,
  paginateDriveStudents,
  parseDriveStudentFilter,
  type StudentRoundContext,
} from "@/lib/placement/drive-student-journey";
import { parseRegistrationListQuery } from "@/lib/placement/registration-query";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import { placementStaffRoleLabel } from "@/lib/placement/staff-role-label";
import type { PlacementStudentJourneyRow } from "@/lib/placement/reports-types";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import { getPlacementDrive } from "@/server/services/placement/drives";
import { listPlacementRegistrations } from "@/server/services/placement/registrations";
import {
  loadDriveRoundRoster,
  studentRoundsFromRoster,
} from "@/server/services/placement/drive-round-roster";
import { collectPlacementStudentJourneyReportRows } from "@/server/services/placement/reports";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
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
  const studentFilter = parseDriveStudentFilter(queryParams.studentsFilter);
  const studentSearchRaw = Array.isArray(queryParams.studentsQ)
    ? queryParams.studentsQ[0]
    : queryParams.studentsQ;
  const studentSearch = typeof studentSearchRaw === "string" ? studentSearchRaw.trim() : "";
  const studentPageRaw = Array.isArray(queryParams.studentsPage)
    ? queryParams.studentsPage[0]
    : queryParams.studentsPage;
  const studentPage = Number(studentPageRaw) || 1;
  const registrationDetail = queryParams.registrationDetail === "1";
  const configured = isPublicSupabaseConfigured();
  let drive: Record<string, unknown> | null = null;
  let rows: PlacementRegistrationListItem[] = [];
  let total = 0;
  let loadError: string | undefined;
  let timeZone: string | null = null;
  let studentRows: PlacementStudentJourneyRow[] = [];
  let studentTotal = 0;
  let studentPageCount = 1;
  let studentPageSafe = 1;
  let studentError: string | undefined;
  let studentRounds: StudentRoundContext[] = [];

  if (configured) {
    try {
      const [driveRow, tz] = await Promise.all([
        getPlacementDrive(driveId),
        getInstitutionTimezone(session.user.institution_id).catch(() => null),
      ]);
      drive = driveRow as unknown as Record<string, unknown>;
      timeZone = tz;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Registrations could not be loaded.";
    }

    if (drive) {
      if (registrationDetail) {
        try {
          const list = await listPlacementRegistrations(query);
          rows = list.items;
          total = list.total;
        } catch (error) {
          loadError = isAppError(error) ? error.safeMessage : "Registrations could not be loaded.";
        }
      }

      try {
        const journey = await collectPlacementStudentJourneyReportRows({
          driveId,
          search: studentSearch,
        });
        const filtered = journey.filter((row) => matchesDriveStudentFilter(row, studentFilter));
        const paged = paginateDriveStudents(filtered, studentPage);
        studentRows = paged.items;
        studentTotal = paged.total;
        studentPageCount = paged.pageCount;
        studentPageSafe = paged.page;
      } catch (error) {
        studentError = isAppError(error) ? error.safeMessage : "Students could not be loaded.";
      }

      try {
        studentRounds = studentRoundsFromRoster(await loadDriveRoundRoster(driveId));
      } catch {
        studentRounds = [];
      }
    }
  }

  return (
    <DashboardShell
      title="Registrations"
      roleLabel={placementStaffRoleLabel(session)}
      userName={session.user.full_name}
      sidebarCurrent="placement-drives"
      module="PLACEMENTS"
    >
      {drive ? (
        <DriveWorkspaceChrome
          drive={drive}
          driveId={driveId}
          activeTab="registrations"
          timeZone={timeZone}
          basePath={PLACEMENTS_DRIVES}
        >
          <div className="space-y-8">
            <DriveStudentsPanel
              driveId={driveId}
              driveStatus={String(drive.status ?? "")}
              rows={studentRows}
              rounds={studentRounds}
              total={studentTotal}
              page={studentPageSafe}
              pageCount={studentPageCount}
              filter={studentFilter}
              search={studentSearch}
              registrationDetail={registrationDetail}
              loadError={studentError}
              basePath={PLACEMENTS_DRIVES}
            />
            {registrationDetail ? (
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
            ) : null}
          </div>
        </DriveWorkspaceChrome>
      ) : (
        <p className="text-sm text-[var(--issm-muted)]">
          {loadError ?? (configured ? "Drive was not found." : "Database is not configured.")}
        </p>
      )}
    </DashboardShell>
  );
}
