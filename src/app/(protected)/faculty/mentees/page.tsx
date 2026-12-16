import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { AcademicsDeskKpiChips } from "@/components/academics/desk/academics-desk-kpi-chips";
import { FacultyScopedStudentRosterTable } from "@/components/academic/faculty-scoped-student-roster";
import { academicsPath } from "@/lib/modules/paths";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { listOwnMenteeRosters } from "@/server/services/academic-mapping/house-and-class-rosters";
import type { FacultyMenteeRoster } from "@/types/academic-campus-setup";

export const dynamic = "force-dynamic";

export default async function FacultyMenteesPage() {
  await guardRoleRoute(["FACULTY"]);
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let rosters: FacultyMenteeRoster[] = [];

  if (configured) {
    try {
      rosters = await listOwnMenteeRosters();
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "My mentees could not be loaded.";
    }
  }

  const rows = rosters.flatMap((roster) =>
    roster.students.map((student) => ({
      id: student.studentProfileId,
      registerNumber: student.registerNumber,
      fullName: student.fullName,
      groupLabel: `${roster.houseCode ? `${roster.houseCode} · ` : ""}${roster.houseName} · ${roster.campusName}`,
    })),
  );
  const studentCount = rows.length;
  const houseCount = rosters.length;

  return (
    <AcademicsDeskPageChrome
      showBack={false}
      title="My Mentees"
      backFallbackHref={academicsPath("/academics/faculty")}
    >
      <div className="space-y-3">
        <p className="text-sm text-[var(--issm-muted)]">
          Students allocated to academic houses where you are the active mentor.
        </p>
        <AcademicsDeskKpiChips
          items={[
            { key: "houses", label: "Houses", value: configured ? houseCount : null },
            { key: "mentees", label: "Mentees", value: configured ? studentCount : null },
          ]}
          unavailable={!configured}
          ariaLabel="Mentor mentee counts"
        />
        {configured && !loadError && rosters.length > 0 ? (
          <ul className="space-y-1 text-sm text-[var(--issm-muted)]">
            {rosters.map((roster) => (
              <li key={roster.mentorAssignmentId}>
                <span className="font-medium text-[var(--issm-ink)]">
                  {roster.houseCode ? `${roster.houseCode} · ` : ""}
                  {roster.houseName}
                </span>
                {" · "}
                {roster.campusName}
                {" · "}
                {roster.studentCount} mentee{roster.studentCount === 1 ? "" : "s"}
              </li>
            ))}
          </ul>
        ) : null}
        {!configured ? <p className="text-muted-foreground">Database is not configured.</p> : null}
        {loadError ? <p className="text-destructive">{loadError}</p> : null}
        {configured && !loadError ? (
          <FacultyScopedStudentRosterTable
            tableId="faculty-mentees"
            rows={rows}
            groupHeader="House"
            emptyMessage="You are not assigned as mentor for any active house, or those houses have no allocated students yet."
          />
        ) : null}
      </div>
    </AcademicsDeskPageChrome>
  );
}
