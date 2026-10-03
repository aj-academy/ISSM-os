import { StudentAssessmentListView } from "@/components/academic-assessments/student-assessment-views";
import { studentAccessNotice } from "@/lib/academic/assessment-student";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadStudentAssessmentListPage } from "@/server/services/academic-assessments/student-workspace";

export const dynamic = "force-dynamic";

export default async function StudentAssessmentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["STUDENT"]);
  const { access, ...data } = await loadStudentAssessmentListPage(session, await searchParams);

  return (
    <>

      <StudentAssessmentListView
        accessNotice={studentAccessNotice(access)}
        enrolment={access?.state === "READY" ? access.enrolment : null}
        {...data}
      />
    
    </>
  );
}
