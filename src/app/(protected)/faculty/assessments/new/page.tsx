import { AssessmentCreateView } from "@/components/academic-assessments/assessment-views";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { facultyAccessNotice, facultyAssignmentsOf } from "@/lib/academic/assessment-faculty";
import { FACULTY_ASSESSMENTS_PATH } from "@/lib/academic/assessment-ui";
import { submitFacultyAssessmentFormAction } from "@/server/actions/academic-assessments";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadFacultyAssessmentCreatePage } from "@/server/services/academic-assessments/faculty-workspace";

export const dynamic = "force-dynamic";

export default async function FacultyCreateAssessmentPage() {
  const session = await guardRoleRoute(["FACULTY"]);
  const { access, ...data } = await loadFacultyAssessmentCreatePage(session);

  return (
    <DashboardShell
      title="Create Assessment"
      roleLabel="Faculty"
      userName={session.user.full_name}
      sidebarCurrent="assessments"
    >
      <AssessmentCreateView
        basePath={FACULTY_ASSESSMENTS_PATH}
        facultyAssignments={facultyAssignmentsOf(access)}
        accessNotice={facultyAccessNotice(access)}
        onSubmit={submitFacultyAssessmentFormAction}
        {...data}
      />
    </DashboardShell>
  );
}
