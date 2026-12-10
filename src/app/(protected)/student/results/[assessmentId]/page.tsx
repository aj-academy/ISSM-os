import { AcademicBackLink } from "@/components/academic/academic-back-link";
import { StudentResultDetailView } from "@/components/academic-marks/student-results-views";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { STUDENT_RESULTS_PATH } from "@/lib/academic/marks-reports";
import { studentAssessmentsSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadStudentResultDetailPage } from "@/server/services/academic-marks/workspace";

export const dynamic = "force-dynamic";

export default async function StudentResultDetailPage({
  params,
}: {
  params: Promise<{ assessmentId: string }>;
}) {
  const session = await guardRoleRoute(["STUDENT"]);
  const { assessmentId } = await params;
  const data = await loadStudentResultDetailPage(session, assessmentId);

  return (
    <AcademicsDeskPageChrome
      title="Result"
      backFallbackHref={academicsPath("/academics/student")}
      subnavItems={studentAssessmentsSubnav()}
      subnavAriaLabel="Assessments"
    >
      <div className="space-y-3">
        <AcademicBackLink href={STUDENT_RESULTS_PATH} label="Back to Results" />
        {data.loadError || !data.item ? (
          <p role="alert" className="text-[13px] text-destructive">
            {data.loadError ?? "This published result is not available."}
          </p>
        ) : (
          <StudentResultDetailView item={data.item} />
        )}
      </div>
    </AcademicsDeskPageChrome>
  );
}
