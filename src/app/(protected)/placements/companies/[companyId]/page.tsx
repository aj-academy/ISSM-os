import { CompanyProfileView } from "@/components/placement/company-profile-data";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function PlacementCompanyProfilePage({
  params,
}: {
  params: Promise<{ companyId: string }>;
}) {
  await guardModuleRoleRoute("PLACEMENTS", [
    "SUPER_ADMIN",
    "MODULE_ADMIN",
    "GLOBAL_SUPER_ADMIN",
    "PLACEMENT_COORDINATOR",
  ]);
  const { companyId } = await params;

  return (
    <>

      <CompanyProfileView companyId={companyId} drivesBasePath={PLACEMENTS_DRIVES} />
    
    </>
  );
}
