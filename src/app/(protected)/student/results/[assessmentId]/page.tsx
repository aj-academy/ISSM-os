import { StudentResultDetailView } from "@/components/academic-marks/student-results-views";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { studentResultsSubnav } from "@/lib/academics/role-desk-nav";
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
      showBack={false}
      backFallbackHref={academicsPath("/academics/student")}
      subnavItems={studentResultsSubnav()}
      subnavAriaLabel="Results"
    >
      <div className="space-y-3">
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
