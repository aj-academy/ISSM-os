import { redirect } from "next/navigation";
import { PLACEMENTS_DASHBOARD } from "@/lib/placement/paths";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

/** Compatibility route: Placement Head home consolidates on the module dashboard. */
export default async function PlacementsAdminPage() {
  await guardModuleRoleRoute("PLACEMENTS", [
    "MODULE_ADMIN",
    "SUPER_ADMIN",
    "GLOBAL_SUPER_ADMIN",
  ]);
  redirect(PLACEMENTS_DASHBOARD);
}
