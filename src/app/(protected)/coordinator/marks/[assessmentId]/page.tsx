import { MarksWorkspaceView } from "@/components/academic-marks/marks-workspace-view";
import { AcademicsDeskPageChrome } from "@/components/academics/desk/academics-desk-page-chrome";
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
        <p role="alert" className="text-[13px] text-destructive">
          {data.loadError ?? "Assessment not found."}
        </p>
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
