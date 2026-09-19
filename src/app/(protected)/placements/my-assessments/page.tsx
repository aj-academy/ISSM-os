import { DashboardShell } from "@/components/layout/dashboard-shell";
import { StudentMyAssessmentsWorkspace } from "@/components/placement/student-my-assessments-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import { listStudentOwnPlacementAssessments } from "@/server/services/placement/assessments";

export const dynamic = "force-dynamic";

export default async function PlacementsMyAssessmentsPage() {
  const session = await guardModuleRoleRoute("PLACEMENTS", ["STUDENT"]);
  const configured = isPublicSupabaseConfigured();
  let rows: Awaited<ReturnType<typeof listStudentOwnPlacementAssessments>> = [];
  let loadError: string | undefined;

  if (configured) {
    try {
      rows = await listStudentOwnPlacementAssessments();
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Assessments could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="My assessments"
      roleLabel="Student"
      userName={session.user.full_name}
      sidebarCurrent="my-assessments"
      module="PLACEMENTS"
      pageSubtitle="Your assessments and published results"
    >
      <StudentMyAssessmentsWorkspace rows={rows} configured={configured} loadError={loadError} />
    </DashboardShell>
  );
}
