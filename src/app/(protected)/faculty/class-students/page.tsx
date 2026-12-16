import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { AcademicsDeskKpiChips } from "@/components/academics/desk/academics-desk-kpi-chips";
import { FacultyScopedStudentRosterTable } from "@/components/academic/faculty-scoped-student-roster";
import { FacultyClassStudentsAttendance } from "@/components/attendance/faculty-class-students-attendance";
import { academicsPath } from "@/lib/modules/paths";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { requireRole } from "@/server/authz/require-user";
import { listOwnClassTeacherRosters } from "@/server/services/academic-mapping/house-and-class-rosters";
import {
  listFacultyTwiceDailySummaries,
  resolveAttendanceCivilDate,
} from "@/server/services/attendance";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import type { FacultyClassTeacherSectionRoster } from "@/types/academic-campus-setup";

export const dynamic = "force-dynamic";

export default async function FacultyClassStudentsPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  await guardRoleRoute(["FACULTY"]);
  const params = await searchParams;
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let attendanceError: string | undefined;
  let rosters: FacultyClassTeacherSectionRoster[] = [];
  let today = "";
  let attendanceDate = "";
  let morning: Awaited<ReturnType<typeof listFacultyTwiceDailySummaries>> = [];
  let afternoon: Awaited<ReturnType<typeof listFacultyTwiceDailySummaries>> = [];
  let institutionTimeZone: string | null = null;

  if (configured) {
    try {
      const actor = await requireRole(["FACULTY"]);
      institutionTimeZone = await getInstitutionTimezone(actor.user.institution_id);
      today = await resolveAttendanceCivilDate(actor.user.institution_id);
      attendanceDate =
        params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : today;
      if (attendanceDate > today) {
        attendanceError = "Future attendance dates are not allowed.";
        attendanceDate = today;
      }
      const [rosterResult, morningResult, afternoonResult] = await Promise.allSettled([
        listOwnClassTeacherRosters(),
        listFacultyTwiceDailySummaries({
          attendanceDate,
          dailySlot: "MORNING",
          classTeacherOnly: true,
        }),
        listFacultyTwiceDailySummaries({
          attendanceDate,
          dailySlot: "AFTERNOON",
          classTeacherOnly: true,
        }),
      ]);
      if (rosterResult.status === "fulfilled") {
        rosters = rosterResult.value;
      } else {
        loadError = "My class students could not be loaded.";
      }
      if (morningResult.status === "fulfilled") morning = morningResult.value;
      else if (!attendanceError) attendanceError = "Morning attendance could not be loaded.";
      if (afternoonResult.status === "fulfilled") afternoon = afternoonResult.value;
      else if (!attendanceError) attendanceError = "Afternoon attendance could not be loaded.";
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "My class students could not be loaded.";
    }
  }

  const rows = rosters.flatMap((roster) =>
    roster.students.map((student) => ({
      id: student.studentProfileId,
      registerNumber: student.registerNumber,
      fullName: student.fullName,
      groupLabel: `${roster.label} · ${roster.campusName}`,
    })),
  );
  const studentCount = rows.length;
  const sectionCount = rosters.length;

  return (
    <AcademicsDeskPageChrome
      showBack={false}
      title="My Class Students"
      backFallbackHref={academicsPath("/academics/faculty")}
    >
      <div className="space-y-3">
        <p className="text-sm text-[var(--issm-muted)]">
          Class-teacher responsibilities: section roster plus Morning and Afternoon attendance.
          Subject period attendance stays on Attendance.
        </p>
        <AcademicsDeskKpiChips
          items={[
            { key: "sections", label: "Sections", value: configured ? sectionCount : null },
            { key: "students", label: "Students", value: configured ? studentCount : null },
          ]}
          unavailable={!configured}
          ariaLabel="Class teacher student counts"
        />
        {configured && !loadError && rosters.length > 0 ? (
          <ul className="space-y-1 text-sm text-[var(--issm-muted)]">
            {rosters.map((roster) => (
              <li key={roster.classTeacherAssignmentId}>
                <span className="font-medium text-[var(--issm-ink)]">{roster.label}</span>
                {" · "}
                {roster.campusName}
                {" · "}
                {roster.studentCount} student{roster.studentCount === 1 ? "" : "s"}
              </li>
            ))}
          </ul>
        ) : null}
        {!configured ? <p className="text-muted-foreground">Database is not configured.</p> : null}
        {loadError ? <p className="text-destructive">{loadError}</p> : null}
        {configured ? (
          <FacultyClassStudentsAttendance
            today={today || attendanceDate}
            initialDate={attendanceDate || today}
            morning={morning}
            afternoon={afternoon}
            institutionTimeZone={institutionTimeZone}
            dateError={attendanceError}
          />
        ) : null}
        {configured && !loadError ? (
          <FacultyScopedStudentRosterTable
            tableId="faculty-class-students"
            rows={rows}
            groupHeader="Programme · Batch · Semester · Section"
            emptyMessage="You are not assigned as class teacher for any active section, or those sections have no enrolled students yet."
          />
        ) : null}
      </div>
    </AcademicsDeskPageChrome>
  );
}
