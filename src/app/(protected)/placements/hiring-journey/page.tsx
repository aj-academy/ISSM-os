import { PlacementOperationsLanding } from "@/components/placement/placement-operations-landing";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function PlacementsHiringJourneyPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await guardModuleRoleRoute("PLACEMENTS", [
    "SUPER_ADMIN",
    "MODULE_ADMIN",
    "GLOBAL_SUPER_ADMIN",
    "PLACEMENT_COORDINATOR",
  ]);
  const params = await searchParams;
  const companyId = Array.isArray(params.companyId) ? params.companyId[0] : params.companyId;

  return <PlacementOperationsLanding section="hiring" companyId={companyId ?? ""} />;
}
