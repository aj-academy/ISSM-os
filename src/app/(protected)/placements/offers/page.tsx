import { OffersJoiningWorkspace } from "@/components/placement/offers-joining-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { isPlacementUuid } from "@/lib/placement/operational-nav";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import {
  canFinalizePlacementJoining,
  canPublishPlacementOffer,
  canRecordPlacementOfferDecision,
} from "@/server/authz/placement";
import { summarizeOffersJoiningBoard } from "@/lib/placement/offers-joining-display";
import { listPlacementOffersJoiningBoard } from "@/server/services/placement/offers";
import type { PlacementOffersJoiningBoardRow } from "@/types/placement";

export const dynamic = "force-dynamic";

export default async function PlacementsOffersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardModuleRoleRoute("PLACEMENTS", [
    "SUPER_ADMIN",
    "MODULE_ADMIN",
    "GLOBAL_SUPER_ADMIN",
    "PLACEMENT_COORDINATOR",
  ]);
  const params = await searchParams;
  const rawResultId = Array.isArray(params.resultId) ? params.resultId[0] : params.resultId;
  const initialResultId = isPlacementUuid(rawResultId) ? rawResultId : undefined;

  const configured = isPublicSupabaseConfigured();
  let rows: PlacementOffersJoiningBoardRow[] = [];
  let loadError: string | undefined;

  if (configured) {
    try {
      rows = await listPlacementOffersJoiningBoard(true);
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Unable to load Offers & Joining board.";
    }
  }

  const summary = summarizeOffersJoiningBoard(rows);

  return (
    <OffersJoiningWorkspace
      rows={rows}
      summary={summary}
      canRecordDecision={canRecordPlacementOfferDecision(session.roles, session.moduleRoles)}
      canPublish={canPublishPlacementOffer(session.roles, session.moduleRoles)}
      canFinalizeJoining={canFinalizePlacementJoining(session.roles, session.moduleRoles)}
      configured={configured}
      loadError={loadError}
      initialResultId={initialResultId}
    />
  );
}
