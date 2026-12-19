import { AssessmentListView } from "@/components/academic-assessments/assessment-views";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { COORDINATOR_ASSESSMENTS_PATH } from "@/lib/academic/assessment-ui";
import { coordinatorAssessmentsSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { resolveSoftDeskAuthStamp } from "@/server/academics/soft-desk-auth-stamp";
import { loadAssessmentListPage } from "@/server/services/academic-assessments/workspace";

export const dynamic = "force-dynamic";

export default async function CoordinatorAssessmentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const [data, deskAuth] = await Promise.all([
    loadAssessmentListPage(session, "FACULTY_COORDINATOR", await searchParams),
    resolveSoftDeskAuthStamp(session, { role: "FACULTY_COORDINATOR" }),
  ]);

  return (
    <AcademicsDeskPageChrome
      title="Assessments"
      backFallbackHref={academicsPath("/academics/coordinator")}
      subnavItems={coordinatorAssessmentsSubnav()}
      subnavAriaLabel="Assessments"
    >
      <AssessmentListView
        role="FACULTY_COORDINATOR"
        basePath={COORDINATOR_ASSESSMENTS_PATH}
        deskAuthKey={deskAuth.authKey}
        {...data}
      />
    </AcademicsDeskPageChrome>
  );
}
