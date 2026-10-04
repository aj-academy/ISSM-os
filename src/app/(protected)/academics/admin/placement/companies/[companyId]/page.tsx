import { CompanyProfileView } from "@/components/placement/company-profile-data";
import { ACADEMICS_PLACEMENT_DRIVES } from "@/lib/placement/paths";
import { guardRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function AcademicsPlacementCompanyProfilePage({
  params,
}: {
  params: Promise<{ companyId: string }>;
}) {
  await guardRoleRoute(["SUPER_ADMIN"]);
  const { companyId } = await params;

  return (
      <CompanyProfileView companyId={companyId} drivesBasePath={ACADEMICS_PLACEMENT_DRIVES} />
  );
}
