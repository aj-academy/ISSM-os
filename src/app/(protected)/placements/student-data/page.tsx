import { PlacementStudentDataWorkspace } from "@/components/placement/placement-student-data-workspace";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";

export const dynamic = "force-dynamic";

export default async function PlacementsStudentDataPage() {
  await guardModuleRoleRoute("PLACEMENTS", [
    "SUPER_ADMIN",
    "MODULE_ADMIN",
    "GLOBAL_SUPER_ADMIN",
    "PLACEMENT_COORDINATOR",
  ]);

  return <PlacementStudentDataWorkspace />;
}
