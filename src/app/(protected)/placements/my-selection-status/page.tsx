import { DashboardShell } from "@/components/layout/dashboard-shell";
import { StudentMySelectionStatusWorkspace } from "@/components/placement/student-my-selection-status-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import { listStudentOwnPlacementFinalSelection } from "@/server/services/placement/final-selection";
import { listStudentOwnPlacementInterviewSchedule } from "@/server/services/placement/interviews";
import { listOwnPlacementDriveCards } from "@/server/services/placement/registrations";
import { listStudentOwnPlacementSelectionStatus } from "@/server/services/placement/selection-stages";
import type {
  PlacementStudentFinalSelectionItem,
  PlacementStudentInterviewScheduleItem,
  PlacementStudentSelectionItem,
} from "@/types/placement";

export const dynamic = "force-dynamic";

export default async function PlacementsMySelectionStatusPage() {
  const session = await guardModuleRoleRoute("PLACEMENTS", ["STUDENT"]);
  const configured = isPublicSupabaseConfigured();
  let rows: PlacementStudentSelectionItem[] = [];
  let interviews: PlacementStudentInterviewScheduleItem[] = [];
  let finalSelections: PlacementStudentFinalSelectionItem[] = [];
  let history: Awaited<ReturnType<typeof listOwnPlacementDriveCards>> = [];
  let loadError: string | undefined;
  let interviewLoadError: string | undefined;
  let finalSelectionLoadError: string | undefined;

  if (configured) {
    try {
      history = await listOwnPlacementDriveCards();
    } catch {
      history = [];
    }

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

    try {
      finalSelections = await listStudentOwnPlacementFinalSelection();
    } catch (error) {
      finalSelectionLoadError = isAppError(error)
        ? error.safeMessage
        : "Final selection could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="My Placement Journey"
      roleLabel="Student"
      userName={session.user.full_name}
      sidebarCurrent="my-selection-status"
      module="PLACEMENTS"
    >
      <StudentMySelectionStatusWorkspace
        history={history}
        rows={rows}
        interviews={interviews}
        finalSelections={finalSelections}
        configured={configured}
        loadError={loadError}
        interviewLoadError={interviewLoadError}
        finalSelectionLoadError={finalSelectionLoadError}
      />
    </DashboardShell>
  );
}
