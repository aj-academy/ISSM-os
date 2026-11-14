import { OffersJoiningSimplifiedWorkspace } from "@/components/placement/offers-joining-simplified-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { isPlacementUuid } from "@/lib/placement/operational-nav";
import { summarizeDriveOutcomeRoster } from "@/lib/placement/drive-outcome-display";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import {
  canFinalizePlacementJoining,
  canPublishPlacementOffer,
  canRecordPlacementOfferDecision,
} from "@/server/authz/placement";
import { listPlacementOffersJoiningAggregateRoster } from "@/server/services/placement/offers-joining-roster";
import type { PlacementDriveOutcomeRosterRow } from "@/types/placement";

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

  const rawCompanyId = Array.isArray(params.companyId) ? params.companyId[0] : params.companyId;
  const rawDriveId = Array.isArray(params.driveId) ? params.driveId[0] : params.driveId;
  const selectedCompanyId = isPlacementUuid(rawCompanyId) ? rawCompanyId : undefined;
  const selectedDriveId = isPlacementUuid(rawDriveId) ? rawDriveId : undefined;

  const configured = isPublicSupabaseConfigured();

  let rows: PlacementDriveOutcomeRosterRow[] = [];
  let loadError: string | undefined;

  if (configured) {
    try {
      rows = await listPlacementOffersJoiningAggregateRoster(true);
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Unable to load Offers & Joining.";
    }
  }

  const summary = summarizeDriveOutcomeRoster(rows);

  return (
    <OffersJoiningSimplifiedWorkspace
      rows={rows}
      summary={summary}
      canRecordDecision={canRecordPlacementOfferDecision(session.roles, session.moduleRoles)}
      canPublish={canPublishPlacementOffer(session.roles, session.moduleRoles)}
      canFinalizeJoining={canFinalizePlacementJoining(session.roles, session.moduleRoles)}
      configured={configured}
      loadError={loadError}
      selectedCompanyId={selectedCompanyId}
      selectedDriveId={selectedDriveId}
    />
  );
}
