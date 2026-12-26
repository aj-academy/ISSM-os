import { DriveWorkspaceChrome } from "@/components/placement/drive-workspace-chrome";
import { FinalSelectionWorkspace } from "@/components/placement/final-selection-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import {
  canCorrectPlacementFinalSelection,
  canPublishPlacementFinalSelection,
} from "@/server/authz/placement";
import { getPlacementDrive } from "@/server/services/placement/drives";
import {
  createOrGetPlacementFinalSelection,
  getPlacementFinalSelectionForDrive,
  listPlacementFinalSelectionPool,
  listPlacementFinalSelectionResults,
} from "@/server/services/placement/final-selection";
import { listPlacementOffersForDrive } from "@/server/services/placement/offers";
import { listPlacementSelectionStagesForDrive } from "@/server/services/placement/selection-stages";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import type {
  PlacementFinalSelection,
  PlacementFinalSelectionPoolItem,
  PlacementFinalSelectionResult,
  PlacementOfferStatus,
  PlacementSelectionStageListItem,
  PlacementSelectionStageStatus,
} from "@/types/placement";

export const dynamic = "force-dynamic";

function resolveTerminalStage(stages: PlacementSelectionStageListItem[]) {
  const active = stages.filter((row) => row.status !== "CANCELLED");
  if (active.length === 0) return null;
  return active.reduce((best, row) =>
    row.sequence_no > best.sequence_no ? row : best,
  );
}

export default async function PlacementsFinalSelectionPage({
  params,
}: {
  params: Promise<{ driveId: string }>;
}) {
  const session = await guardModuleRoleRoute("PLACEMENTS", [
    "SUPER_ADMIN",
    "MODULE_ADMIN",
    "GLOBAL_SUPER_ADMIN",
    "PLACEMENT_COORDINATOR",
  ]);
  const { driveId } = await params;

  const configured = isPublicSupabaseConfigured();
  let drive: Record<string, unknown> | null = null;
  let header: PlacementFinalSelection | null = null;
  let pool: PlacementFinalSelectionPoolItem[] = [];
  let results: PlacementFinalSelectionResult[] = [];
  let stages: PlacementSelectionStageListItem[] = [];
  let timeZone: string | null = null;
  let loadError: string | undefined;
  let offerStatusByResultId: Record<string, PlacementOfferStatus> = {};

  if (configured) {
    try {
      const [driveRow, stageRows, headerRow, tz, offerRows] = await Promise.all([
        getPlacementDrive(driveId),
        listPlacementSelectionStagesForDrive(driveId),
        getPlacementFinalSelectionForDrive(driveId),
        getInstitutionTimezone(session.user.institution_id),
        listPlacementOffersForDrive(driveId).catch(() => []),
      ]);
      drive = driveRow as unknown as Record<string, unknown>;
      stages = stageRows;
      header = headerRow ?? (await createOrGetPlacementFinalSelection(driveId));
      timeZone = tz;
      offerStatusByResultId = Object.fromEntries(
        offerRows.map((row) => [row.final_selection_result_id, row.status]),
      );

      if (header) {
        const [poolRows, resultRows] = await Promise.all([
          listPlacementFinalSelectionPool(header.id),
          listPlacementFinalSelectionResults(header.id),
        ]);
        pool = poolRows;
        results = resultRows;
      }
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Final Selection workspace could not be loaded.";
    }
  }

  const terminalStage = resolveTerminalStage(stages);
  const canPublish = canPublishPlacementFinalSelection(session.roles, session.moduleRoles);
  const canCorrect = canCorrectPlacementFinalSelection(session.roles, session.moduleRoles);

  return (
    <>
      {drive ? (
        <DriveWorkspaceChrome
          drive={drive}
          driveId={driveId}
          activeTab="final-selection"
          timeZone={timeZone}
          basePath={PLACEMENTS_DRIVES}
        >
          <FinalSelectionWorkspace
            drive={drive}
            driveId={driveId}
            header={header}
            pool={pool}
            results={results}
            terminalStageStatus={(terminalStage?.status ?? null) as PlacementSelectionStageStatus | null}
            terminalStageName={terminalStage?.display_name ?? null}
            canPublish={canPublish}
            canCorrect={canCorrect}
            configured={configured}
            loadError={loadError}
            offerStatusByResultId={offerStatusByResultId}
          />
        </DriveWorkspaceChrome>
      ) : (
        <p className="text-sm text-[var(--issm-muted)]">
          {loadError ?? (configured ? "Drive was not found." : "This page cannot be loaded right now. Try again later or contact your administrator.")}
        </p>
      )}
    
    </>
  );
}
