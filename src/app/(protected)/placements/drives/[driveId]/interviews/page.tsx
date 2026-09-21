import { DashboardShell } from "@/components/layout/dashboard-shell";
import { DriveWorkspaceChrome } from "@/components/placement/drive-workspace-chrome";
import { InterviewWorkspace } from "@/components/placement/interview-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import { placementStaffRoleLabel } from "@/lib/placement/staff-role-label";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import { getPlacementDrive } from "@/server/services/placement/drives";
import {
  listPlacementInterviewAppointments,
  listPlacementInterviewPanelists,
  listPlacementInterviewSessions,
} from "@/server/services/placement/interviews";
import {
  listPlacementSelectionCandidates,
  listPlacementSelectionDecisions,
  listPlacementSelectionStagesForDrive,
} from "@/server/services/placement/selection-stages";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import type {
  PlacementInterviewAppointment,
  PlacementInterviewPanelist,
  PlacementInterviewSession,
  PlacementSelectionCandidate,
  PlacementSelectionDecision,
  PlacementSelectionStageListItem,
} from "@/types/placement";

export const dynamic = "force-dynamic";

export default async function PlacementsInterviewsPage({
  params,
  searchParams,
}: {
  params: Promise<{ driveId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await guardModuleRoleRoute("PLACEMENTS", [
    "SUPER_ADMIN",
    "MODULE_ADMIN",
    "GLOBAL_SUPER_ADMIN",
    "PLACEMENT_COORDINATOR",
  ]);
  const { driveId } = await params;
  const queryParams = await searchParams;
  const stageIdParam = queryParams.stageId;
  const sessionIdParam = queryParams.sessionId;
  const selectedStageId =
    typeof stageIdParam === "string" && stageIdParam.length > 0 ? stageIdParam : null;
  const selectedSessionId =
    typeof sessionIdParam === "string" && sessionIdParam.length > 0 ? sessionIdParam : null;

  const configured = isPublicSupabaseConfigured();
  let drive: Record<string, unknown> | null = null;
  let stages: PlacementSelectionStageListItem[] = [];
  let interviewSessions: PlacementInterviewSession[] = [];
  let panelists: PlacementInterviewPanelist[] = [];
  let appointments: PlacementInterviewAppointment[] = [];
  let candidates: PlacementSelectionCandidate[] = [];
  let decisions: PlacementSelectionDecision[] = [];
  let timeZone: string | null = null;
  let loadError: string | undefined;

  if (configured) {
    try {
      const [driveRow, stageRows, tz] = await Promise.all([
        getPlacementDrive(driveId),
        listPlacementSelectionStagesForDrive(driveId),
        getInstitutionTimezone(session.user.institution_id),
      ]);
      drive = driveRow as unknown as Record<string, unknown>;
      stages = stageRows;
      timeZone = tz;

      const activeStageId =
        selectedStageId && stages.some((row) => row.id === selectedStageId)
          ? selectedStageId
          : (stages[0]?.id ?? null);

      if (activeStageId) {
        const [sessionRows, candidateRows, decisionRows] = await Promise.all([
          listPlacementInterviewSessions(activeStageId),
          listPlacementSelectionCandidates(activeStageId),
          listPlacementSelectionDecisions(activeStageId),
        ]);
        interviewSessions = sessionRows;
        candidates = candidateRows;
        decisions = decisionRows;

        const activeSessionId =
          selectedSessionId && interviewSessions.some((row) => row.id === selectedSessionId)
            ? selectedSessionId
            : (interviewSessions.find((row) => row.status !== "CANCELLED")?.id ??
              interviewSessions[0]?.id ??
              null);

        if (activeSessionId) {
          const [panelRows, appointmentRows] = await Promise.all([
            listPlacementInterviewPanelists(activeSessionId),
            listPlacementInterviewAppointments(activeSessionId),
          ]);
          panelists = panelRows;
          appointments = appointmentRows;
        }
      }
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Interview workspace could not be loaded.";
    }
  }

  const activeSelectedStageId =
    selectedStageId && stages.some((row) => row.id === selectedStageId)
      ? selectedStageId
      : (stages[0]?.id ?? null);

  const activeSelectedSessionId =
    selectedSessionId && interviewSessions.some((row) => row.id === selectedSessionId)
      ? selectedSessionId
      : (interviewSessions.find((row) => row.status !== "CANCELLED")?.id ??
        interviewSessions[0]?.id ??
        null);

  return (
    <DashboardShell
      title="Interviews"
      roleLabel={placementStaffRoleLabel(session)}
      userName={session.user.full_name}
      sidebarCurrent="placement-drives"
      module="PLACEMENTS"
    >
      {drive ? (
        <DriveWorkspaceChrome
          drive={drive}
          driveId={driveId}
          activeTab="interviews"
          timeZone={timeZone}
          basePath={PLACEMENTS_DRIVES}
        >
          <InterviewWorkspace
            drive={drive}
            stages={stages}
            selectedStageId={activeSelectedStageId}
            sessions={interviewSessions}
            selectedSessionId={activeSelectedSessionId}
            panelists={panelists}
            appointments={appointments}
            candidates={candidates}
            decisions={decisions}
            configured={configured}
            loadError={loadError}
            timeZone={timeZone}
            basePath={PLACEMENTS_DRIVES}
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
