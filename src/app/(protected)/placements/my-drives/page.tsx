import { DashboardShell } from "@/components/layout/dashboard-shell";
import { StudentMyDrivesWorkspace } from "@/components/placement/student-my-drives-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import { listStudentEligibleOpenDrives } from "@/server/services/placement/registrations";

export const dynamic = "force-dynamic";

export default async function PlacementsMyDrivesPage() {
  const session = await guardModuleRoleRoute("PLACEMENTS", ["STUDENT"]);
  const configured = isPublicSupabaseConfigured();
  let rows: Awaited<ReturnType<typeof listStudentEligibleOpenDrives>> = [];
  let loadError: string | undefined;

  if (configured) {
    try {
      rows = await listStudentEligibleOpenDrives();
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Open drives could not be loaded.";
    }
  }

  return (
    <DashboardShell
      title="My drives"
      roleLabel="Student"
      userName={session.user.full_name}
      sidebarCurrent="my-drives"
      module="PLACEMENTS"
      pageSubtitle="Open eligible drives"
    >
      <div className="space-y-2">
        <p className="text-sm text-[var(--issm-muted)]">
          Register or mark not interested for open drives you are eligible for. You can respond once
          per drive.
        </p>
        <StudentMyDrivesWorkspace rows={rows} configured={configured} loadError={loadError} />
      </div>
    </DashboardShell>
  );
}
