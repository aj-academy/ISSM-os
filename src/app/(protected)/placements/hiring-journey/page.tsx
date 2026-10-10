import { redirect } from "next/navigation";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import { isPlacementUuid } from "@/lib/placement/operational-nav";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";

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
  const driveId = Array.isArray(params.driveId) ? params.driveId[0] : params.driveId;
  const companyId = Array.isArray(params.companyId) ? params.companyId[0] : params.companyId;

  if (isPlacementUuid(driveId)) {
    redirect(`${PLACEMENTS_DRIVES}/${driveId}/final-selection`);
  }
  if (isPlacementUuid(companyId)) {
    redirect(`${PLACEMENTS_DRIVES}?companyId=${encodeURIComponent(companyId)}`);
  }
  redirect(PLACEMENTS_DRIVES);
}
