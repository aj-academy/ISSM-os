import { DashboardShell } from "@/components/layout/dashboard-shell";
import { CompanyProfileView } from "@/components/placement/company-profile-data";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import { placementStaffRoleLabel } from "@/lib/placement/staff-role-label";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function PlacementCompanyProfilePage({
  params,
}: {
  params: Promise<{ companyId: string }>;
}) {
  const session = await guardModuleRoleRoute("PLACEMENTS", [
    "SUPER_ADMIN",
    "MODULE_ADMIN",
    "GLOBAL_SUPER_ADMIN",
    "PLACEMENT_COORDINATOR",
  ]);
  const { companyId } = await params;

  return (
    <DashboardShell
      title="Company"
      roleLabel={placementStaffRoleLabel(session)}
      userName={session.user.full_name}
      sidebarCurrent="placement-companies"
      module="PLACEMENTS"
    >
      <CompanyProfileView companyId={companyId} drivesBasePath={PLACEMENTS_DRIVES} />
    </DashboardShell>
  );
}
