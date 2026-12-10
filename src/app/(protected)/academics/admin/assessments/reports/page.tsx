import { AssessmentReportsWorkspace } from "@/components/academic-assessments/assessment-reports-workspace";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { adminAssessmentsSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { resolveSoftDeskAuthStamp } from "@/server/academics/soft-desk-auth-stamp";
import { loadAssessmentReportsPage } from "@/server/services/academic-assessments/reports-workspace";

export const dynamic = "force-dynamic";

export default async function AdminAssessmentReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
  const [data, deskAuth] = await Promise.all([
    loadAssessmentReportsPage(session, "ACADEMIC_ADMIN", await searchParams),
    resolveSoftDeskAuthStamp(session, { role: "MODULE_ADMIN" }),
  ]);

  return (
    <AcademicsDeskPageChrome
      title="Assessment Reports"
      backFallbackHref={academicsPath("/academics/admin")}
      subnavItems={adminAssessmentsSubnav()}
      subnavAriaLabel="Assessments"
    >
      <AssessmentReportsWorkspace role="ACADEMIC_ADMIN" deskAuthKey={deskAuth.authKey} {...data} />
    </AcademicsDeskPageChrome>
  );
}
