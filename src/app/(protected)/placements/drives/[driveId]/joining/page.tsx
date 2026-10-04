import { DashboardShell } from "@/components/layout/dashboard-shell";
import { DriveWorkspaceChrome } from "@/components/placement/drive-workspace-chrome";
import { JoiningsWorkspace } from "@/components/placement/joinings-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import { placementStaffRoleLabel } from "@/lib/placement/staff-role-label";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import {
  canCorrectPlacementJoining,
  canFinalizePlacementJoining,
} from "@/server/authz/placement";
import { getPlacementDrive } from "@/server/services/placement/drives";
import { listPlacementJoiningsForDrive } from "@/server/services/placement/joinings";
import { listPlacementOffersForDrive } from "@/server/services/placement/offers";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import type { PlacementJoining, PlacementOffer } from "@/types/placement";

export const dynamic = "force-dynamic";

export default async function PlacementsJoiningPage({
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
  let joinings: PlacementJoining[] = [];
  let offers: PlacementOffer[] = [];
  let timeZone: string | null = null;
  let loadError: string | undefined;

  if (configured) {
    try {
      const [driveRow, joiningRows, offerRows, tz] = await Promise.all([
        getPlacementDrive(driveId),
        listPlacementJoiningsForDrive(driveId),
        listPlacementOffersForDrive(driveId),
        getInstitutionTimezone(session.user.institution_id),
      ]);
      drive = driveRow as unknown as Record<string, unknown>;
      joinings = joiningRows;
      offers = offerRows;
      timeZone = tz;
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Joining workspace could not be loaded.";
    }
  }

  const joinedOfferIds = new Set(joinings.map((row) => row.offer_id));
  const offerById = new Map(offers.map((offer) => [offer.id, offer]));
  const joiningRows = joinings.map((row) => {
    const offer = offerById.get(row.offer_id);
    return {
      ...row,
      offered_role: offer?.offered_role,
      expected_joining_date: row.expected_joining_date ?? offer?.expected_joining_date ?? null,
    };
  });
  const eligibleOffers = offers
    .filter((offer) => offer.status === "ACCEPTED" && !joinedOfferIds.has(offer.id))
    .map((offer) => ({
      offerId: offer.id,
      studentId: offer.student_id,
      registerNumber: offer.register_number ?? "—",
      fullName: offer.full_name ?? "—",
      offeredRole: offer.offered_role,
      expectedJoiningDate: offer.expected_joining_date,
    }));

  const canFinalize = canFinalizePlacementJoining(session.roles, session.moduleRoles);
  const canCorrect = canCorrectPlacementJoining(session.roles, session.moduleRoles);

  return (
    <DashboardShell
      title="Joining"
      roleLabel={placementStaffRoleLabel(session)}
      userName={session.user.full_name}
      sidebarCurrent="placement-offers"
      module="PLACEMENTS"
    >
      {drive ? (
        <DriveWorkspaceChrome
          drive={drive}
          driveId={driveId}
          activeTab="joining"
          timeZone={timeZone}
          basePath={PLACEMENTS_DRIVES}
        >
          <JoiningsWorkspace
            drive={drive}
            driveId={driveId}
            joinings={joiningRows}
            eligibleOffers={eligibleOffers}
            canFinalize={canFinalize}
            canCorrect={canCorrect}
            configured={configured}
            loadError={loadError}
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
