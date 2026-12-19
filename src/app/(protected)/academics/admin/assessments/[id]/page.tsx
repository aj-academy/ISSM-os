import { AssessmentDetailView } from "@/components/academic-assessments/assessment-views";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { ADMIN_ASSESSMENTS_PATH, parseAssessmentDialogAction } from "@/lib/academic/assessment-ui";
import { adminAssessmentsSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import {
  academicAssessmentActionHandlers,
} from "@/server/actions/academic-assessment-handlers";
import { submitAcademicAssessmentFormAction } from "@/server/actions/academic-assessments";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadAssessmentDetailPage } from "@/server/services/academic-assessments/workspace";

export const dynamic = "force-dynamic";

export default async function AdminAssessmentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardRoleRoute(["MODULE_ADMIN", "SUPER_ADMIN", "GLOBAL_SUPER_ADMIN"]);
  const { id } = await params;
  const query = await searchParams;
  const data = await loadAssessmentDetailPage(session, id);

  return (
    <AcademicsDeskPageChrome
      title="Assessment"
      backFallbackHref={academicsPath("/academics/admin")}
      subnavItems={adminAssessmentsSubnav()}
      subnavAriaLabel="Assessments"
    >
      <AssessmentDetailView
        role="ACADEMIC_ADMIN"
        basePath={ADMIN_ASSESSMENTS_PATH}
        id={id}
        editRequested={query.mode === "edit"}
        buildStep={query.step === "build"}
        initialDialog={parseAssessmentDialogAction(query.action)}
        onSubmit={submitAcademicAssessmentFormAction}
        handlers={academicAssessmentActionHandlers}
        {...data}
      />
    </AcademicsDeskPageChrome>
  );
}
