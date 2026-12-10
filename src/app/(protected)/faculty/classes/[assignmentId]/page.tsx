import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { AcademicsDeskKpiChips } from "@/components/academics/desk/academics-desk-kpi-chips";
import { FacultyClassRosterDeskTable } from "@/components/academics/desk/faculty-class-roster-desk-table";
import { academicsPath } from "@/lib/modules/paths";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { resolveStudentsForAssignment } from "@/server/authz/academic-access";

export const dynamic = "force-dynamic";

export default async function FacultyClassStudentsPage({
  params,
}: {
  params: Promise<{ assignmentId: string }>;
}) {
  await guardRoleRoute(["FACULTY"]);
  const { assignmentId } = await params;
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let students: Array<{
    student_profile_id?: string;
    student_profiles?: { id?: string; register_number?: string; full_name?: string } | null;
  }> = [];

  if (configured) {
    try {
      const result = await resolveStudentsForAssignment(assignmentId);
      students = result.students as typeof students;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "This class is not available.";
    }
  }

  const deskRows = students.map((row, index) => ({
    id:
      String(row.student_profile_id ?? row.student_profiles?.id ?? "") ||
      `row-${index}-${row.student_profiles?.register_number ?? "unknown"}`,
    registerNumber: row.student_profiles?.register_number ?? "—",
    fullName: row.student_profiles?.full_name ?? "—",
  }));

  return (
    <AcademicsDeskPageChrome
      title="Class detail"
      backFallbackHref={academicsPath("/academics/faculty/classes")}
    >
      <div className="space-y-3">
        <AcademicsDeskKpiChips
          items={[{ key: "students", label: "Students", value: configured ? deskRows.length : null }]}
          unavailable={!configured}
          ariaLabel="Class roster counts"
        />
        {!configured ? <p className="text-muted-foreground">Database is not configured.</p> : null}
        {loadError ? <p className="text-destructive">{loadError}</p> : null}
        {configured && !loadError ? <FacultyClassRosterDeskTable rows={deskRows} /> : null}
      </div>
    </AcademicsDeskPageChrome>
  );
}
