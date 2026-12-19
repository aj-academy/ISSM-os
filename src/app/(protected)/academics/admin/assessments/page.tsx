import { AssessmentListView } from "@/components/academic-assessments/assessment-views";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { ADMIN_ASSESSMENTS_PATH } from "@/lib/academic/assessment-ui";
import { adminAssessmentsSubnav } from "@/lib/academics/role-desk-nav";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { resolveSoftDeskAuthStamp } from "@/server/academics/soft-desk-auth-stamp";
import { loadAssessmentListPage } from "@/server/services/academic-assessments/workspace";

export const dynamic = "force-dynamic";

export default async function AdminAssessmentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
  const [data, deskAuth] = await Promise.all([
    loadAssessmentListPage(session, "ACADEMIC_ADMIN", await searchParams),
    resolveSoftDeskAuthStamp(session, { role: "MODULE_ADMIN" }),
  ]);

  return (
    <AcademicsDeskPageChrome
      title="Assessments"
      backFallbackHref="/academics/admin"
      subnavItems={adminAssessmentsSubnav()}
      subnavAriaLabel="Assessments"
    >
      <AssessmentListView
        role="ACADEMIC_ADMIN"
        basePath={ADMIN_ASSESSMENTS_PATH}
        deskAuthKey={deskAuth.authKey}
        {...data}
      />
    </AcademicsDeskPageChrome>
  );
}
