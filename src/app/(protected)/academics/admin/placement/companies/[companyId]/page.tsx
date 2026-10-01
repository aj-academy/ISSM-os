import { DashboardShell } from "@/components/layout/dashboard-shell";
import { CompanyProfileView } from "@/components/placement/company-profile-data";
import { ACADEMICS_PLACEMENT_DRIVES } from "@/lib/placement/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function AcademicsPlacementCompanyProfilePage({
  params,
}: {
  params: Promise<{ companyId: string }>;
}) {
  const session = await guardRoleRoute(["SUPER_ADMIN"]);
  const { companyId } = await params;

  return (
    <DashboardShell
      title="Company"
      roleLabel="Admin"
      userName={session.user.full_name}
      sidebarCurrent="placement-companies"
    >
      <CompanyProfileView companyId={companyId} drivesBasePath={ACADEMICS_PLACEMENT_DRIVES} />
    </DashboardShell>
  );
}
