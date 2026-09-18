import { DashboardShell } from "@/components/layout/dashboard-shell";
import { StudentMySelectionStatusWorkspace } from "@/components/placement/student-my-selection-status-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import { listStudentOwnPlacementSelectionStatus } from "@/server/services/placement/selection-stages";
import type { PlacementStudentSelectionItem } from "@/types/placement";

export const dynamic = "force-dynamic";

export default async function PlacementsMySelectionStatusPage() {
  const session = await guardModuleRoleRoute("PLACEMENTS", ["STUDENT"]);
  const configured = isPublicSupabaseConfigured();
  let rows: PlacementStudentSelectionItem[] = [];
  let loadError: string | undefined;

  if (configured) {
    try {
      rows = await listStudentOwnPlacementSelectionStatus();
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Selection status could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="My selection status"
      roleLabel="Student"
      userName={session.user.full_name}
      sidebarCurrent="my-selection-status"
      module="PLACEMENTS"
      pageSubtitle="Published shortlist and stage outcomes"
    >
      <StudentMySelectionStatusWorkspace
        rows={rows}
        configured={configured}
        loadError={loadError}
      />
    </DashboardShell>
  );
}
