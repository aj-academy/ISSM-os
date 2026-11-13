import { StudentAssessmentDetailView } from "@/components/academic-assessments/student-assessment-views";
import { studentAccessNotice } from "@/lib/academic/assessment-student";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadStudentAssessmentDetailPage } from "@/server/services/academic-assessments/student-workspace";
import { readLocalDemoAssessmentDelivery } from "@/server/services/academic-assessments/questions";

export const dynamic = "force-dynamic";

export default async function StudentAssessmentDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await guardRoleRoute(["STUDENT"]);
  const { id } = await params;
  const { access, ...data } = await loadStudentAssessmentDetailPage(session, id);
  const delivery = data.assessment ? await readLocalDemoAssessmentDelivery(id) : null;

  return (
    <>

      <StudentAssessmentDetailView
        id={id}
        accessNotice={studentAccessNotice(access)}
        googleFormUrl={delivery?.googleFormUrl ?? null}
        {...data}
      />
    
    </>
  );
}
