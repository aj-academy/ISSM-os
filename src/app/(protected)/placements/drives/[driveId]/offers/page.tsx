import { DashboardShell } from "@/components/layout/dashboard-shell";
import { DriveWorkspaceChrome } from "@/components/placement/drive-workspace-chrome";
import { OffersWorkspace } from "@/components/placement/offers-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import { placementStaffRoleLabel } from "@/lib/placement/staff-role-label";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import {
  canCorrectPlacementOffer,
  canPublishPlacementOffer,
  canWithdrawPlacementOffer,
} from "@/server/authz/placement";
import { getPlacementDrive } from "@/server/services/placement/drives";
import {
  getPlacementFinalSelectionForDrive,
  listPlacementFinalSelectionPool,
  listPlacementFinalSelectionResults,
} from "@/server/services/placement/final-selection";
import { listPlacementJoiningsForDrive } from "@/server/services/placement/joinings";
import { listPlacementOffersForDrive } from "@/server/services/placement/offers";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import type {
  PlacementFinalSelection,
  PlacementFinalSelectionPoolItem,
  PlacementFinalSelectionResult,
  PlacementOffer,
} from "@/types/placement";

export const dynamic = "force-dynamic";

export default async function PlacementsOffersPage({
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
  let offers: PlacementOffer[] = [];
  let header: PlacementFinalSelection | null = null;
  let selectedResults: PlacementFinalSelectionResult[] = [];
  let pool: PlacementFinalSelectionPoolItem[] = [];
  let timeZone: string | null = null;
  let loadError: string | undefined;
  let joiningByOfferId: Record<string, string> = {};

  if (configured) {
    try {
      const [driveRow, offerRows, headerRow, tz] = await Promise.all([
        getPlacementDrive(driveId),
        listPlacementOffersForDrive(driveId),
        getPlacementFinalSelectionForDrive(driveId),
        getInstitutionTimezone(session.user.institution_id),
      ]);
      drive = driveRow as unknown as Record<string, unknown>;
      offers = offerRows;
      header = headerRow;
      timeZone = tz;
      try {
        const joiningRows = await listPlacementJoiningsForDrive(driveId);
        joiningByOfferId = Object.fromEntries(joiningRows.map((row) => [row.offer_id, row.status]));
      } catch {
        joiningByOfferId = {};
      }

      if (header && (header.status === "PUBLISHED" || header.status === "CLOSED")) {
        const [poolRows, resultRows] = await Promise.all([
          listPlacementFinalSelectionPool(header.id),
          listPlacementFinalSelectionResults(header.id),
        ]);
        pool = poolRows;
        selectedResults = resultRows.filter((row) => row.status === "SELECTED");
      }
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Offers workspace could not be loaded.";
    }
  }

  const offeredResultIds = new Set(offers.map((row) => row.final_selection_result_id));
  const eligibleSources = selectedResults
    .filter((row) => !offeredResultIds.has(row.id))
    .map((row) => {
      const identity = pool.find((item) => item.student_id === row.student_id);
      return {
        resultId: row.id,
        studentId: row.student_id,
        registerNumber: identity?.register_number ?? "—",
        fullName: identity?.full_name ?? "—",
        selectedRole: row.selected_role,
        selectedLocation: row.selected_location,
      };
    });

  const canPublish = canPublishPlacementOffer(session.roles, session.moduleRoles);
  const canCorrect = canCorrectPlacementOffer(session.roles, session.moduleRoles);
  const canWithdraw = canWithdrawPlacementOffer(session.roles, session.moduleRoles);

  return (
    <DashboardShell
      title="Offers"
      roleLabel={placementStaffRoleLabel(session)}
      userName={session.user.full_name}
      sidebarCurrent="placement-offers"
      module="PLACEMENTS"
    >
      {drive ? (
        <DriveWorkspaceChrome
          drive={drive}
          driveId={driveId}
          activeTab="offers"
          timeZone={timeZone}
          basePath={PLACEMENTS_DRIVES}
        >
          <OffersWorkspace
            drive={drive}
            driveId={driveId}
            offers={offers}
            eligibleSources={eligibleSources}
            finalSelectionStatus={header?.status ?? null}
            canPublish={canPublish}
            canCorrect={canCorrect}
            canWithdraw={canWithdraw}
            configured={configured}
            loadError={loadError}
            joiningByOfferId={joiningByOfferId}
          />
        </DriveWorkspaceChrome>
      ) : (
        <p className="text-sm text-[var(--issm-muted)]">
          {loadError ?? (configured ? "Drive was not found." : "Database is not configured.")}
        </p>
      )}
    </DashboardShell>
  );
}
