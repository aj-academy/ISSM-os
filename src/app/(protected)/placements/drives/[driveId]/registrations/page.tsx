import { DriveStudentsPanel } from "@/components/placement/drive-students-panel";
import { DriveWorkspaceChrome } from "@/components/placement/drive-workspace-chrome";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import {
  candidateOnlyJourneyRow,
  consolidatedDriveRosterRow,
  matchesDriveStudentFilter,
  paginateDriveStudents,
  parseDriveStudentFilter,
  type StudentRoundContext,
} from "@/lib/placement/drive-student-journey";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import type { PlacementStudentJourneyRow } from "@/lib/placement/reports-types";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import { getPlacementDrive } from "@/server/services/placement/drives";
import {
  listCandidateEntryMarks,
  listPlacementCandidatePool,
} from "@/server/services/placement/candidate-pool";
import {
  loadDriveRoundRoster,
  studentRoundsFromRoster,
} from "@/server/services/placement/drive-round-roster";
import { collectPlacementStudentJourneyReportRows } from "@/server/services/placement/reports";
import { listDriveCompanyFormOpenedStudentIds } from "@/server/services/placement/registrations";
import { listPlacementStudentDataset } from "@/server/services/placement/student-dataset";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";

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
  const studentFilter = parseDriveStudentFilter(queryParams.studentsFilter);
  const studentSearchRaw = Array.isArray(queryParams.studentsQ)
    ? queryParams.studentsQ[0]
    : queryParams.studentsQ;
  const studentSearch = typeof studentSearchRaw === "string" ? studentSearchRaw.trim() : "";
  const studentPageRaw = Array.isArray(queryParams.studentsPage)
    ? queryParams.studentsPage[0]
    : queryParams.studentsPage;
  const studentPage = Number(studentPageRaw) || 1;
  const configured = isPublicSupabaseConfigured();
  let drive: Record<string, unknown> | null = null;
  let loadError: string | undefined;
  let timeZone: string | null = null;
  let programmes: Record<string, string> = {};
  let studentRows: PlacementStudentJourneyRow[] = [];
  let studentTotal = 0;
  let studentPageCount = 1;
  let studentPageSafe = 1;
  let studentError: string | undefined;
  let studentRounds: StudentRoundContext[] = [];
  let studentMetrics = { candidates: 0, participating: 0, present: 0, selected: 0 };
  let eligibleIds: string[] = [];
  let manualIds: string[] = [];
  let companyFormOpenedStudentIds: string[] = [];
  let attendanceRows: PlacementStudentJourneyRow[] = [];
  let dataset: Awaited<ReturnType<typeof listPlacementStudentDataset>> = [];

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

    try {
      dataset = await listPlacementStudentDataset();
    } catch {
      dataset = [];
    }

    if (drive) {
      try {
        const journey = await collectPlacementStudentJourneyReportRows(
          {
            driveId,
            search: studentSearch,
          },
          { finalSelectionVisibility: "operational" },
        );
        let poolIds = new Set<string>();
        let entryMarks = { eligibleIds: [] as string[], manualIds: [] as string[] };
        try {
          const [pool, marks] = await Promise.all([
            listPlacementCandidatePool(driveId),
            listCandidateEntryMarks(driveId),
          ]);
          entryMarks = marks;
          if (pool.available && drive) {
            poolIds = new Set(pool.students.map((student) => student.student_id));
            const nested = drive.placement_companies;
            const company = (Array.isArray(nested) ? nested[0] : nested) as
              | { company_name?: string }
              | undefined;
            const known = new Map(journey.map((row) => [row.student_id, row]));
            programmes = Object.fromEntries(
              pool.students
                .filter((student) => student.programme_name)
                .map((student) => [student.student_id, student.programme_name as string]),
            );
            for (const student of pool.students) {
              const existing = known.get(student.student_id);
              if (existing) {
                if (existing.registration === "NONE") existing.eligibility = "ELIGIBLE";
                if (!existing.full_name.trim()) existing.full_name = student.full_name;
                if (!existing.register_number.trim()) existing.register_number = student.register_number;
                continue;
              }
              journey.push(
                candidateOnlyJourneyRow({
                  studentId: student.student_id,
                  fullName: student.full_name,
                  registerNumber: student.register_number,
                  driveId,
                  driveCode: String(drive.drive_code ?? ""),
                  driveTitle: String(drive.title ?? ""),
                  companyId: String(drive.company_id ?? ""),
                  companyName: String(company?.company_name ?? ""),
                }),
              );
            }
          }
        } catch {
          // Pool read is unavailable until the candidate migration is applied.
        }
        const seen = new Set<string>();
        const roster = journey.filter((row) => {
          if (!consolidatedDriveRosterRow(row, poolIds) || seen.has(row.student_id)) return false;
          seen.add(row.student_id);
          return true;
        });
        eligibleIds = entryMarks.eligibleIds;
        manualIds = entryMarks.manualIds;
        attendanceRows = roster.filter((row) => row.registration === "REGISTERED");
        studentMetrics = {
          candidates: poolIds.size,
          participating: roster.filter((row) => row.registration === "REGISTERED").length,
          present: roster.filter((row) => row.attendance === "PRESENT").length,
          selected: roster.filter((row) => row.final_selection === "SELECTED").length,
        };
        const term = studentSearch.toLowerCase();
        const filtered = roster.filter((row) => {
          if (!matchesDriveStudentFilter(row, studentFilter)) return false;
          if (!term) return true;
          return (
            row.full_name.toLowerCase().includes(term) ||
            row.register_number.toLowerCase().includes(term)
          );
        });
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

      try {
        companyFormOpenedStudentIds = await listDriveCompanyFormOpenedStudentIds(driveId);
      } catch {
        companyFormOpenedStudentIds = [];
      }
    }
  }

  return (
    <>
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
              attendanceRows={attendanceRows}
              rounds={studentRounds}
              programmes={programmes}
              total={studentTotal}
              page={studentPageSafe}
              pageCount={studentPageCount}
              filter={studentFilter}
              search={studentSearch}
              metrics={studentMetrics}
              eligibleIds={eligibleIds}
              manualIds={manualIds}
              applicationMethod={String(drive.application_method ?? "ISSM")}
              companyFormOpenedStudentIds={companyFormOpenedStudentIds}
              loadError={studentError}
              dataset={dataset}
              basePath={PLACEMENTS_DRIVES}
            />
          </div>
        </DriveWorkspaceChrome>
      ) : (
        <p className="text-sm text-[var(--issm-muted)]">
          {loadError ?? (configured ? "Drive was not found." : "Database is not configured.")}
        </p>
      )}
    
    </>
  );
}
