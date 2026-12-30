import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { AcademicBackLink } from "@/components/academic/academic-back-link";
import { FacultyAssignmentsEditorTrigger } from "@/components/academic/faculty-assignments-editor-trigger";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { academicsPath } from "@/lib/modules/paths";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { getFacultyById } from "@/server/services/faculty-management/faculty";
import { loadFacultyAssignmentsEditorContext } from "@/server/services/academic-mapping/faculty-assignments-editor";

export const dynamic = "force-dynamic";

export default async function FacultyProfileAdminPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await guardRoleRoute(["SUPER_ADMIN"]);
  const { id } = await params;
  const configured = isPublicSupabaseConfigured();
  let loadError: string | undefined;
  let faculty = null;
  let assignmentsSummary: {
    campusName: string;
    activeSubjects: number;
    activeClassTeachers: number;
    activeMentors: number;
  } | null = null;

  if (configured) {
    try {
      faculty = await getFacultyById(id);
      const editorCtx = await loadFacultyAssignmentsEditorContext(id).catch(() => null);
      if (editorCtx) {
        assignmentsSummary = {
          campusName: editorCtx.campus.name,
          activeSubjects: editorCtx.subjectAssignments.filter((a) => a.status === "ACTIVE").length,
          activeClassTeachers: editorCtx.classTeacherAssignments.filter((a) => a.status === "ACTIVE")
            .length,
          activeMentors: editorCtx.mentorAssignments.filter((a) => a.status === "ACTIVE").length,
        };
      }
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Faculty profile could not be loaded.";
    }
  }

  return (
    <AcademicsDeskPageChrome
      title={faculty?.full_name ?? "Faculty profile"}
      backFallbackHref={academicsPath("/academics/admin/faculty")}
    >
      <div className="space-y-4">
        {/* Nested profile: no faculty subnav on this route, so keep a parent return. */}
        <AcademicBackLink
          href={academicsPath("/academics/admin/faculty")}
          label="Back to Faculty"
        />
        {!configured ? (
          <Card>
            <CardHeader>
              <CardTitle>This page is unavailable</CardTitle>
              <CardDescription>This page cannot be loaded right now. Try again later or contact your administrator.</CardDescription>
            </CardHeader>
          </Card>
        ) : null}
        {loadError ? (
          <Card>
            <CardHeader>
              <CardTitle>Unable to load profile</CardTitle>
              <CardDescription>{loadError}</CardDescription>
            </CardHeader>
          </Card>
        ) : null}
        {faculty ? (
          <Card>
            <CardHeader>
              <CardTitle>{faculty.full_name}</CardTitle>
              <CardDescription>{faculty.status === "ACTIVE" ? "Active" : "Inactive"}</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
              <p>
                <span className="text-muted-foreground">Employee ID</span>
                <br />
                {faculty.employee_id}
              </p>
              <p>
                <span className="text-muted-foreground">Official email</span>
                <br />
                {faculty.official_email}
              </p>
              <p>
                <span className="text-muted-foreground">Phone</span>
                <br />
                {faculty.phone ?? "—"}
              </p>
              <p>
                <span className="text-muted-foreground">Department</span>
                <br />
                {faculty.department ?? "—"}
              </p>
              <p>
                <span className="text-muted-foreground">Designation</span>
                <br />
                {faculty.designation ?? "—"}
              </p>
              <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 rounded-md border border-[var(--issm-line)] bg-[#f8fafc] p-3">
                <div className="text-xs text-[var(--issm-muted)]">
                  <p className="font-semibold text-[var(--issm-ink)]">
                    Academic Assignments{assignmentsSummary ? ` (${assignmentsSummary.campusName})` : ""}
                  </p>
                  <p className="mt-0.5">
                    {assignmentsSummary
                      ? `${assignmentsSummary.activeSubjects} subject teaching · ${assignmentsSummary.activeClassTeachers} class teacher · ${assignmentsSummary.activeMentors} mentorship active`
                      : "Manage teaching, class teacher, and mentorship responsibilities independently of this profile."}
                  </p>
                </div>
                <FacultyAssignmentsEditorTrigger
                  facultyId={faculty.id}
                  facultyName={faculty.full_name}
                />
              </div>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </AcademicsDeskPageChrome>
  );
}
