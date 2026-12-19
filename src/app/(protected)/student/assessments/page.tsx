import { StudentAssessmentListView } from "@/components/academic-assessments/student-assessment-views";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { studentAccessNotice } from "@/lib/academic/assessment-student";
import { studentAssessmentsSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadStudentAssessmentListPage } from "@/server/services/academic-assessments/student-workspace";

export const dynamic = "force-dynamic";

export default async function StudentAssessmentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [session, params] = await Promise.all([guardRoleRoute(["STUDENT"]), searchParams]);
  const { access, ...data } = await loadStudentAssessmentListPage(session, params);

  return (
    <AcademicsDeskPageChrome
      title="Assessments"
      showBack={false}
      backFallbackHref={academicsPath("/academics/student")}
      subnavItems={studentAssessmentsSubnav()}
      subnavAriaLabel="Assessments"
    >
      <StudentAssessmentListView
        accessNotice={studentAccessNotice(access)}
        enrolment={access?.state === "READY" ? access.enrolment : null}
        {...data}
      />
    </AcademicsDeskPageChrome>
  );
}
