import { DashboardShell } from "@/components/layout/dashboard-shell";
import { PlacementStudentDataWorkspace } from "@/components/placement/placement-student-data-workspace";
import { placementStaffRoleLabel } from "@/lib/placement/staff-role-label";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function PlacementsStudentDataPage() {
  const session = await guardModuleRoleRoute("PLACEMENTS", [
    "SUPER_ADMIN",
    "MODULE_ADMIN",
    "GLOBAL_SUPER_ADMIN",
    "PLACEMENT_COORDINATOR",
  ]);

  return (
    <DashboardShell
      title="Student Data"
      roleLabel={placementStaffRoleLabel(session)}
      userName={session.user.full_name}
      sidebarCurrent="placement-student-data"
      module="PLACEMENTS"
    >
      <PlacementStudentDataWorkspace />
    </DashboardShell>
  );
}
