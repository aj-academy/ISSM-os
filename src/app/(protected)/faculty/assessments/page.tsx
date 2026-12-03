import { AssessmentListView } from "@/components/academic-assessments/assessment-views";
import { facultyAccessNotice, facultyAssignmentsOf } from "@/lib/academic/assessment-faculty";
import { FACULTY_ASSESSMENTS_PATH } from "@/lib/academic/assessment-ui";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadFacultyAssessmentListPage } from "@/server/services/academic-assessments/faculty-workspace";

export const dynamic = "force-dynamic";

export default async function FacultyAssessmentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["FACULTY"]);
  const { access, ...data } = await loadFacultyAssessmentListPage(session, await searchParams);

  return (
    <>
      <AssessmentListView
        role="FACULTY"
        basePath={FACULTY_ASSESSMENTS_PATH}
        canCreate={access?.state === "READY"}
        facultyAssignments={facultyAssignmentsOf(access)}
        accessNotice={facultyAccessNotice(access)}
        {...data}
      />
    </>
  );
}
