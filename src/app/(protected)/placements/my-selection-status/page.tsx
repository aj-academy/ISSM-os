import { DashboardShell } from "@/components/layout/dashboard-shell";
import { StudentMySelectionStatusWorkspace } from "@/components/placement/student-my-selection-status-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import { listStudentOwnPlacementInterviewSchedule } from "@/server/services/placement/interviews";
import { listStudentOwnPlacementSelectionStatus } from "@/server/services/placement/selection-stages";
import type {
  PlacementStudentInterviewScheduleItem,
  PlacementStudentSelectionItem,
} from "@/types/placement";

export const dynamic = "force-dynamic";

export default async function PlacementsMySelectionStatusPage() {
  const session = await guardModuleRoleRoute("PLACEMENTS", ["STUDENT"]);
  const configured = isPublicSupabaseConfigured();
  let rows: PlacementStudentSelectionItem[] = [];
  let interviews: PlacementStudentInterviewScheduleItem[] = [];
  let loadError: string | undefined;
  let interviewLoadError: string | undefined;

  if (configured) {
    try {
      rows = await listStudentOwnPlacementSelectionStatus();
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Selection status could not be loaded.";
    }

    try {
      interviews = await listStudentOwnPlacementInterviewSchedule();
    } catch (error) {
      interviewLoadError = isAppError(error)
        ? error.safeMessage
        : "Interview schedule could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="My selection status"
      roleLabel="Student"
      userName={session.user.full_name}
      sidebarCurrent="my-selection-status"
      module="PLACEMENTS"
      pageSubtitle="Your selection-stage progress"
    >
      <StudentMySelectionStatusWorkspace
        rows={rows}
        interviews={interviews}
        configured={configured}
        loadError={loadError}
        interviewLoadError={interviewLoadError}
      />
    </DashboardShell>
  );
}
