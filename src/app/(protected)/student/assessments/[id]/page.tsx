import { StudentAssessmentDetailView } from "@/components/academic-assessments/student-assessment-views";
import { studentAccessNotice } from "@/lib/academic/assessment-student";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadStudentAssessmentDetailPage } from "@/server/services/academic-assessments/student-workspace";

export const dynamic = "force-dynamic";

export default async function StudentAssessmentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await guardRoleRoute(["STUDENT"]);
  const { id } = await params;
  const { access, ...data } = await loadStudentAssessmentDetailPage(session, id);

  return (
    <>

      <StudentAssessmentDetailView id={id} accessNotice={studentAccessNotice(access)} {...data} />
    
    </>
  );
}
