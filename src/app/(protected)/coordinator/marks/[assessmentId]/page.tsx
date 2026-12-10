import { MarksWorkspaceView } from "@/components/academic-marks/marks-workspace-view";
import { AcademicBackLink } from "@/components/academic/academic-back-link";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
import { COORDINATOR_MARKS_PATH } from "@/lib/academic/marks-ui";
import { coordinatorMarksSubnav } from "@/lib/academics/role-desk-nav";
import { academicsPath } from "@/lib/modules/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";
import { loadMarksDetailPage } from "@/server/services/academic-marks/workspace";

export const dynamic = "force-dynamic";

export default async function CoordinatorMarksDetailPage({
  params,
}: {
  params: Promise<{ assessmentId: string }>;
}) {
  const session = await guardRoleRoute(["FACULTY_COORDINATOR"]);
  const { assessmentId } = await params;
  const data = await loadMarksDetailPage(session, "FACULTY_COORDINATOR", assessmentId);

  return (
    <AcademicsDeskPageChrome
      title="Marks"
      backFallbackHref={academicsPath("/academics/coordinator")}
      subnavItems={coordinatorMarksSubnav()}
      subnavAriaLabel="Marks"
    >
      {data.loadError || !data.assessment ? (
        <div className="space-y-3">
          <AcademicBackLink href={COORDINATOR_MARKS_PATH} label="Back to Marks" />
          <p role="alert" className="text-[13px] text-destructive">
            {data.loadError ?? "Assessment not found."}
          </p>
        </div>
      ) : (
        <MarksWorkspaceView
          role={data.role}
          assessment={data.assessment}
          roster={data.roster}
          materialized={data.materialized}
          corrections={data.corrections}
        />
      )}
    </AcademicsDeskPageChrome>
  );
}
