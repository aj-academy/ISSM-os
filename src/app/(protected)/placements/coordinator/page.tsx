import { redirect } from "next/navigation";
import { PLACEMENTS_DASHBOARD } from "@/lib/placement/paths";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

/** Compatibility route: Coordinator home consolidates on the module dashboard. */
export default async function PlacementsCoordinatorPage() {
  await guardModuleRoleRoute("PLACEMENTS", ["PLACEMENT_COORDINATOR"]);
  redirect(PLACEMENTS_DASHBOARD);
}
