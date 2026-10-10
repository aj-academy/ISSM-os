import { OffersJoiningSimplifiedWorkspace } from "@/components/placement/offers-joining-simplified-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { isPlacementUuid } from "@/lib/placement/operational-nav";
import { loadPlacementDriveOptions } from "@/components/placement/load-placement-drive-options";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import {
  canFinalizePlacementJoining,
  canPublishPlacementOffer,
  canRecordPlacementOfferDecision,
} from "@/server/authz/placement";
import { getPlacementDrive } from "@/server/services/placement/drives";
import { listPlacementDriveOutcomeRoster } from "@/server/services/placement/offers-joining-roster";
import { summarizeDriveOutcomeRoster } from "@/lib/placement/drive-outcome-display";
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

  let selectedCompanyId = isPlacementUuid(rawCompanyId) ? rawCompanyId : undefined;
  const selectedDriveId = isPlacementUuid(rawDriveId) ? rawDriveId : undefined;

  const configured = isPublicSupabaseConfigured();

  // Deep link with driveId only: resolve company so Drive dropdown can populate.
  if (configured && selectedDriveId && !selectedCompanyId) {
    try {
      const drive = await getPlacementDrive(selectedDriveId);
      if (drive?.company_id && isPlacementUuid(String(drive.company_id))) {
        selectedCompanyId = String(drive.company_id);
      }
    } catch {
      // Non-fatal — selectors stay empty until company chosen
    }
  }

  // Load company and drive options
  let companies: { id: string; label: string }[] = [];
  let drives: { id: string; label: string }[] = [];
  if (configured) {
    try {
      const options = await loadPlacementDriveOptions(selectedCompanyId ?? null);
      companies = options.companies;
      drives = options.drives;
    } catch {
      // Non-fatal — UI shows empty selectors
    }
  }

  // Load roster for selected drive
  let rows: PlacementDriveOutcomeRosterRow[] = [];
  let loadError: string | undefined;

  if (configured && selectedDriveId) {
    try {
      rows = await listPlacementDriveOutcomeRoster(selectedDriveId);
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Unable to load drive roster.";
    }
  }

  const summary = selectedDriveId ? summarizeDriveOutcomeRoster(rows) : null;

  return (
    <OffersJoiningSimplifiedWorkspace
      companies={companies}
      drives={drives}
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
