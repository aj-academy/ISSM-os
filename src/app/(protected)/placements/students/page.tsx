import { DashboardShell } from "@/components/layout/dashboard-shell";
import { PlacementOperationsLanding } from "@/components/placement/placement-operations-landing";
import { placementStaffRoleLabel } from "@/lib/placement/staff-role-label";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function PlacementsStudentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardModuleRoleRoute("PLACEMENTS", [
    "SUPER_ADMIN",
    "MODULE_ADMIN",
    "GLOBAL_SUPER_ADMIN",
    "PLACEMENT_COORDINATOR",
  ]);
  const params = await searchParams;
  const companyId = Array.isArray(params.companyId) ? params.companyId[0] : params.companyId;

  return (
    <DashboardShell
      title="Students"
      roleLabel={placementStaffRoleLabel(session)}
      userName={session.user.full_name}
      sidebarCurrent="placement-students"
      module="PLACEMENTS"
    >
      <PlacementOperationsLanding section="students" companyId={companyId ?? ""} />
    </DashboardShell>
  );
}
