import { PlacementTeamWorkspace } from "@/components/placement/placement-team-workspace";
import { isAppError } from "@/lib/errors/app-error";
import { guardModuleRoute } from "@/server/authz/guard-route";
import { requireModuleAdmin } from "@/server/authz/require-user";
import {
  listPlacementCoordinatorCandidates,
  listPlacementCoordinators,
} from "@/server/services/placement/team";

export const dynamic = "force-dynamic";

export default async function PlacementsTeamPage() {
  await guardModuleRoute("PLACEMENTS");
  await requireModuleAdmin("PLACEMENTS");

  let members: Awaited<ReturnType<typeof listPlacementCoordinators>> = [];
  let candidates: Awaited<ReturnType<typeof listPlacementCoordinatorCandidates>> = [];
  let loadError: string | undefined;
  try {
    [members, candidates] = await Promise.all([
      listPlacementCoordinators(),
      listPlacementCoordinatorCandidates(),
    ]);
  } catch (error) {
    loadError = isAppError(error)
      ? error.safeMessage
      : "Placement team could not be loaded. Please retry.";
    members = [];
    candidates = [];
  }

  return (
    <PlacementTeamWorkspace members={members} candidates={candidates} loadError={loadError} />
  );
}
