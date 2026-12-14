import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { AcademicsDeskKpiChips } from "@/components/academics/desk/academics-desk-kpi-chips";
import { FacultyScopedStudentRosterTable } from "@/components/academic/faculty-scoped-student-roster";
import { academicsPath } from "@/lib/modules/paths";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listOwnClassTeacherRosters } from "@/server/services/academic-mapping/house-and-class-rosters";
import type { FacultyClassTeacherSectionRoster } from "@/types/academic-campus-setup";

export const dynamic = "force-dynamic";

export default async function FacultyClassStudentsPage() {
  await guardRoleRoute(["FACULTY"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let rosters: FacultyClassTeacherSectionRoster[] = [];

  if (configured) {
    try {
      rosters = await listOwnClassTeacherRosters();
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
      title="My Class Students"
      backFallbackHref={academicsPath("/academics/faculty")}
    >
      <div className="space-y-3">
        <p className="text-sm text-[var(--issm-muted)]">
          Students in sections where you are the active class teacher.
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
