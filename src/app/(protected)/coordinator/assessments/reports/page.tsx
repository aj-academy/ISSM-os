import { AssessmentReportsWorkspace } from "@/components/academic-assessments/assessment-reports-workspace";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { coordinatorAssessmentsSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { resolveSoftDeskAuthStamp } from "@/server/academics/soft-desk-auth-stamp";
import { loadAssessmentReportsPage } from "@/server/services/academic-assessments/reports-workspace";

export const dynamic = "force-dynamic";

export default async function CoordinatorAssessmentReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const [data, deskAuth] = await Promise.all([
    loadAssessmentReportsPage(session, "FACULTY_COORDINATOR", await searchParams),
    resolveSoftDeskAuthStamp(session, { role: "FACULTY_COORDINATOR" }),
  ]);

  return (
    <AcademicsDeskPageChrome
      title="Assessment Reports"
      backFallbackHref={academicsPath("/academics/coordinator")}
      subnavItems={coordinatorAssessmentsSubnav()}
      subnavAriaLabel="Assessments"
    >
      <AssessmentReportsWorkspace role="FACULTY_COORDINATOR" deskAuthKey={deskAuth.authKey} {...data} />
    </AcademicsDeskPageChrome>
  );
}
