import { DriveWorkspaceChrome } from "@/components/placement/drive-workspace-chrome";
import { SelectionStageWorkspace } from "@/components/placement/selection-stage-workspace";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { isAppError } from "@/lib/errors/app-error";
import { PLACEMENTS_DRIVES } from "@/lib/placement/paths";
import { canPublishPlacementSelectionResults } from "@/server/authz/placement";
import { guardModuleRoleRoute } from "@/server/authz/guard-route";
import { getPlacementDrive } from "@/server/services/placement/drives";
import { listPlacementAssessmentsForDrive } from "@/server/services/placement/assessments";
import { collectPlacementStudentJourneyReportRows } from "@/server/services/placement/reports";
import {
  loadDriveRoundRoster,
  type DriveRoundRosterEntry,
} from "@/server/services/placement/drive-round-roster";
import type { DriveRoundCount } from "@/lib/placement/drive-student-journey";
import { previousRoundForStudents, type HiringPresentStudent } from "@/lib/placement/hiring-flow";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { loadPlacementJourneyStudentDisplays } from "@/server/services/placement/journey-student-display";
import type { PlacementStudentJourneyRow } from "@/lib/placement/reports-types";
import { getInstitutionTimezone } from "@/server/services/timetable/timezone";
import type {
  PlacementAssessmentListItem,
  PlacementSelectionCandidate,
  PlacementSelectionDecision,
  PlacementSelectionStageListItem,
} from "@/types/placement";

export const dynamic = "force-dynamic";

export default async function PlacementsSelectionStagesPage({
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
  const selectedStageId =
    typeof stageIdParam === "string" && stageIdParam.length > 0 ? stageIdParam : null;

  const configured = isPublicSupabaseConfigured();
  let drive: Record<string, unknown> | null = null;
  let stages: PlacementSelectionStageListItem[] = [];
  let candidates: PlacementSelectionCandidate[] = [];
  let decisions: PlacementSelectionDecision[] = [];
  let timeZone: string | null = null;
  let loadError: string | undefined;
  let roundCounts: Record<string, DriveRoundCount> = {};
  let assessments: PlacementAssessmentListItem[] = [];
  let publishedAssessments: { id: string; name: string }[] = [];
  let studentOptions: { id: string; name: string; registerNumber: string }[] = [];
  let journeyRows: PlacementStudentJourneyRow[] = [];
  let presentStudents: HiringPresentStudent[] = [];
  let roster: DriveRoundRosterEntry[] = [];

  const canPublish = canPublishPlacementSelectionResults(session.roles, session.moduleRoles);

  if (configured) {
    try {
      const [driveRow, rosterRows, tz] = await Promise.all([
        getPlacementDrive(driveId),
        loadDriveRoundRoster(driveId),
        getInstitutionTimezone(session.user.institution_id),
      ]);
      drive = driveRow as unknown as Record<string, unknown>;
      roster = rosterRows;
      stages = roster.map((entry) => entry.stage);
      roundCounts = Object.fromEntries(roster.map((entry) => [entry.stage.id, entry.counts]));
      timeZone = tz;

      const orderedStageIds = [...stages]
        .filter((row) => row.status !== "CANCELLED")
        .sort((a, b) => a.sequence_no - b.sequence_no);
      const activeId =
        selectedStageId && stages.some((row) => row.id === selectedStageId)
          ? selectedStageId
          : (orderedStageIds[0]?.id ?? null);
      const active = rosterRows.find((entry) => entry.stage.id === activeId);
      candidates = active?.candidates ?? [];
      decisions = active?.decisions ?? [];
    } catch (error) {
      loadError = isAppError(error)
        ? error.safeMessage
        : "Selection stages could not be loaded.";
    }

    if (drive) {
      try {
        const [assessmentRows, journey] = await Promise.all([
          listPlacementAssessmentsForDrive(driveId),
          collectPlacementStudentJourneyReportRows(
            { driveId },
            { finalSelectionVisibility: "operational" },
          ),
        ]);
        assessments = assessmentRows;
        journeyRows = journey;
        publishedAssessments = assessmentRows
          .filter((row) => row.status === "RESULTS_PUBLISHED")
          .map((row) => ({ id: row.id, name: row.name }));
        studentOptions = journey
          .filter((row) => row.full_name || row.register_number)
          .map((row) => ({
            id: row.student_id,
            name: row.full_name,
            registerNumber: row.register_number,
          }));
        const present = journey.filter((row) => row.attendance === "PRESENT");
        const supabase = await createAuthenticatedServerClient();
        const displays = await loadPlacementJourneyStudentDisplays(
          supabase,
          session.user.institution_id,
          present.map((row) => row.student_id),
        );
        presentStudents = present.map((row) => {
          const display = displays.get(row.student_id);
          return {
            studentId: row.student_id,
            name: display?.name || row.full_name,
            registerNumber: display?.registerNumber || row.register_number,
            campus: display?.campus ?? null,
            specialization: display?.specialization ?? null,
            finalSelection: row.final_selection,
          };
        });
      } catch {
        publishedAssessments = [];
        studentOptions = [];
      }
    }
  }

  const orderedStages = [...stages]
    .filter((row) => row.status !== "CANCELLED")
    .sort((a, b) => a.sequence_no - b.sequence_no);
  const activeSelectedId =
    selectedStageId && stages.some((row) => row.id === selectedStageId)
      ? selectedStageId
      : (orderedStages[0]?.id ?? null);

  return (
    <>
      {drive ? (
        <DriveWorkspaceChrome
          drive={drive}
          driveId={driveId}
          activeTab="selection-stages"
          timeZone={timeZone}
          basePath={PLACEMENTS_DRIVES}
        >
          <SelectionStageWorkspace
            drive={drive}
            stages={stages}
            selectedStageId={activeSelectedId}
            candidates={candidates}
            decisions={decisions}
            configured={configured}
            loadError={loadError}
            canPublish={canPublish}
            roundCounts={roundCounts}
            assessments={assessments}
            publishedAssessments={publishedAssessments}
            studentOptions={studentOptions}
            journeyRows={journeyRows}
            presentStudents={presentStudents}
            decisionsByStage={Object.fromEntries(
              roster.map((entry) => [
                entry.stage.id,
                entry.decisions.map((row) => ({
                  studentId: row.student_id,
                  decision: row.decision,
                })),
              ]),
            )}
            enteredStudentIds={[
              ...new Set(
                roster
                  .filter((entry) => entry.stage.status !== "CANCELLED")
                  .flatMap((entry) => entry.candidates.map((row) => row.student_id)),
              ),
            ]}
            previousByStudent={
              activeSelectedId
                ? previousRoundForStudents({
                    stageId: activeSelectedId,
                    studentIds: candidates.map((row) => row.student_id),
                    stages: roster.map((entry) => ({
                      id: entry.stage.id,
                      name: entry.stage.display_name,
                      sequence: entry.stage.sequence_no,
                      status: entry.stage.status,
                      decisions: entry.decisions.map((row) => ({
                        studentId: row.student_id,
                        decision: row.decision,
                      })),
                    })),
                  })
                : {}
            }
            timeZone={timeZone}
            basePath={PLACEMENTS_DRIVES}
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
