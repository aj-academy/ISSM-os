import { StudentAssessmentDetailView } from "@/components/academic-assessments/student-assessment-views";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { studentAccessNotice } from "@/lib/academic/assessment-student";
import { studentAssessmentsSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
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
    <AcademicsDeskPageChrome
      title="Assessment"
      showBack={false}
      backFallbackHref={academicsPath("/academics/student")}
      subnavItems={studentAssessmentsSubnav()}
      subnavAriaLabel="Assessments"
    >
      <StudentAssessmentDetailView
        id={id}
        accessNotice={studentAccessNotice(access)}
        googleFormUrl={delivery?.googleFormUrl ?? null}
        {...data}
      />
    </AcademicsDeskPageChrome>
  );
}
