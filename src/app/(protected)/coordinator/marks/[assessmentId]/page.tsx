import { MarksWorkspaceView } from "@/components/academic-marks/marks-workspace-view";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { AcademicBackLink } from "@/components/academic/academic-back-link";
import { COORDINATOR_MARKS_PATH } from "@/lib/academic/marks-ui";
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
    <DashboardShell
      title="Marks entry"
      roleLabel="Coordinator"
      userName={session.user.full_name}
      sidebarCurrent="marks"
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
    </DashboardShell>
  );
}
