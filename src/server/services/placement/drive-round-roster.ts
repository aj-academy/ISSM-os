import { countDriveRound, latestStudentRounds } from "@/lib/placement/drive-student-journey";
import {
  listPlacementSelectionCandidates,
  listPlacementSelectionDecisions,
  listPlacementSelectionStagesForDrive,
} from "@/server/services/placement/selection-stages";
import type { PlacementSelectionStageListItem } from "@/types/placement";

export type DriveRoundRosterEntry = {
  stage: PlacementSelectionStageListItem;
  counts: ReturnType<typeof countDriveRound>;
  candidates: Awaited<ReturnType<typeof listPlacementSelectionCandidates>>;
  decisions: Awaited<ReturnType<typeof listPlacementSelectionDecisions>>;
};

/** Compose existing stage, candidate, and decision reads. No new query shape. */
export async function loadDriveRoundRoster(driveId: string): Promise<DriveRoundRosterEntry[]> {
  const stages = await listPlacementSelectionStagesForDrive(driveId);
  return Promise.all(
    stages.map(async (stage) => {
      const [candidates, decisions] = await Promise.all([
        listPlacementSelectionCandidates(stage.id),
        listPlacementSelectionDecisions(stage.id),
      ]);
      return {
        stage,
        candidates,
        decisions,
        counts: countDriveRound({
          candidateStudentIds: candidates.map((row) => row.student_id),
          decisions: decisions.map((row) => ({
            studentId: row.student_id,
            decision: row.decision,
          })),
        }),
      };
    }),
  );
}

export function studentRoundsFromRoster(roster: DriveRoundRosterEntry[]) {
  return latestStudentRounds(
    roster.map((entry) => ({
      id: entry.stage.id,
      displayName: entry.stage.display_name,
      stageType: entry.stage.stage_type,
      sequence: entry.stage.sequence_no,
      status: entry.stage.status,
      candidates: entry.candidates.map((row) => ({ studentId: row.student_id })),
      decisions: entry.decisions.map((row) => ({
        studentId: row.student_id,
        decision: row.decision,
      })),
    })),
  );
}
