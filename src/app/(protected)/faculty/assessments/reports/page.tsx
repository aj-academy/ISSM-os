import { AssessmentReportsWorkspace } from "@/components/academic-assessments/assessment-reports-workspace";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { facultyAssessmentsSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { resolveSoftDeskAuthStamp } from "@/server/academics/soft-desk-auth-stamp";
import { loadFacultyAssessmentReportsPage } from "@/server/services/academic-assessments/reports-workspace";

export const dynamic = "force-dynamic";

export default async function FacultyAssessmentReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["FACULTY"]);
  const [{ access: _access, ...data }, deskAuth] = await Promise.all([
    loadFacultyAssessmentReportsPage(session, await searchParams),
    resolveSoftDeskAuthStamp(session, { role: "FACULTY" }),
  ]);

  return (
    <AcademicsDeskPageChrome
      showBack={false}
      title="Assessment Reports"
      backFallbackHref={academicsPath("/academics/faculty")}
      subnavItems={facultyAssessmentsSubnav()}
      subnavAriaLabel="Assessments"
    >
      <AssessmentReportsWorkspace role="FACULTY" deskAuthKey={deskAuth.authKey} {...data} />
    </AcademicsDeskPageChrome>
  );
}
