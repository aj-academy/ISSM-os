import { DashboardShell } from "@/components/layout/dashboard-shell";
import { DriveOverview, type DriveOverviewCounts, type DriveOverviewRound } from "@/components/placement/drive-overview";
import {
  EMPTY_DRIVE_OVERVIEW_SIGNALS,
  type DriveOverviewSignals,
} from "@/lib/placement/drive-student-journey";
import { DriveWorkspaceChrome } from "@/components/placement/drive-workspace-chrome";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import { placementStaffRoleLabel } from "@/lib/placement/staff-role-label";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import { listPlacementAssessmentsForDrive } from "@/server/services/placement/assessments";
import { getPlacementDrive } from "@/server/services/placement/drives";
import { getPlacementFinalSelectionForDrive } from "@/server/services/placement/final-selection";
import { listPlacementOffersForDrive } from "@/server/services/placement/offers";
import { collectPlacementDriveReportRows } from "@/server/services/placement/reports";
import { listPlacementSelectionStagesForDrive } from "@/server/services/placement/selection-stages";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import { PLACEMENT_SELECTION_STAGE_STATUS_LABELS } from "@/types/placement";

export const dynamic = "force-dynamic";

export default async function PlacementsDriveOverviewPage({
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
  let timeZone: string | null = null;
  let loadError: string | undefined;
  let counts: DriveOverviewCounts | null = null;
  let companyName: string | null = null;
  let currentRound: DriveOverviewRound | null = null;
  let signals: DriveOverviewSignals = EMPTY_DRIVE_OVERVIEW_SIGNALS;

  if (configured) {
    try {
      const [driveRow, tz] = await Promise.all([
        getPlacementDrive(driveId),
        getInstitutionTimezone(session.user.institution_id),
      ]);
      drive = driveRow as unknown as Record<string, unknown>;
      timeZone = tz;
    } catch (error) {
      loadError = isAppError(error) ? error.safeMessage : "Drive could not be loaded.";
    }

    if (drive) {
      try {
        const [reportRows, stages, assessments, offers, finalSelection] = await Promise.all([
          collectPlacementDriveReportRows({ driveId }),
          listPlacementSelectionStagesForDrive(driveId),
          listPlacementAssessmentsForDrive(driveId).catch(() => []),
          listPlacementOffersForDrive(driveId).catch(() => []),
          getPlacementFinalSelectionForDrive(driveId).catch(() => null),
        ]);
        const report = reportRows[0];
        if (report) {
          counts = {
            eligible: report.eligible_students,
            registered: report.registered_students,
            present: report.present_students,
            finalSelected: report.final_selected_students,
            offersIssued: report.offers_issued,
            accepted: report.offers_accepted,
            joined: report.joined,
            awaitingJoining: report.awaiting_joining,
          };
          companyName = report.company_name || null;
        }
        signals = {
          rounds: stages
            .filter((stage) => stage.status !== "CANCELLED")
            .map((stage) => ({ name: stage.display_name, status: stage.status })),
          assessmentsReadyToPublish: assessments.filter((row) => row.status === "RESULTS_DRAFT")
            .length,
          offersReadyToPublish: offers.filter((row) => row.status === "READY_TO_PUBLISH").length,
          finalResultStatus: finalSelection?.status ?? null,
        };
        const round = [...stages]
          .filter((stage) => stage.status !== "CANCELLED")
          .sort((a, b) => b.sequence_no - a.sequence_no)[0];
        if (round) {
          currentRound = {
            name: round.display_name,
            status: PLACEMENT_SELECTION_STAGE_STATUS_LABELS[round.status] ?? round.status,
          };
        }
      } catch {
        counts = null;
        currentRound = null;
      }
    }
  }

  return (
    <DashboardShell
      title="Drive"
      roleLabel={placementStaffRoleLabel(session)}
      userName={session.user.full_name}
      sidebarCurrent="placement-drives"
      module="PLACEMENTS"
    >
      {!configured ? (
        <p className="text-sm text-[var(--issm-muted)]">Database is not configured.</p>
      ) : drive ? (
        <DriveWorkspaceChrome
          drive={drive}
          driveId={driveId}
          activeTab="overview"
          timeZone={timeZone}
          basePath={PLACEMENTS_DRIVES}
        >
          <DriveOverview
            drive={drive}
            driveId={driveId}
            timeZone={timeZone}
            basePath={PLACEMENTS_DRIVES}
            counts={counts}
            companyName={companyName}
            currentRound={currentRound}
            signals={signals}
          />
        </DriveWorkspaceChrome>
      ) : (
        <p className="text-sm text-[var(--issm-muted)]">
          {loadError ?? "Drive was not found."}
        </p>
      )}
    </DashboardShell>
  );
}
