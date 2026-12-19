import { countDriveRound, latestStudentRounds } from "@/lib/placement/drive-student-journey";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import {
  driveStudentCampusKey,
  loadParticipationSnapshotCampus,
} from "@/server/services/placement/historical-campus-snapshots";
import {
  journeyProfileLabel,
  loadPlacementJourneyStudentDisplays,
} from "@/server/services/placement/journey-student-display";
import { requireAuthenticatedUser } from "@/server/authz/require-user";
import { listPlacementSelectionStagesForDrive } from "@/server/services/placement/selection-stages";
import { resolvePlacementSelectedCampusContext } from "@/server/services/placement/campus-scope";
import { canManagePlacementSelectionDecisions } from "@/server/authz/placement";
import type {
  PlacementSelectionCandidate,
  PlacementSelectionDecision,
  PlacementSelectionStageListItem,
} from "@/types/placement";

export type DriveRoundRosterEntry = {
  stage: PlacementSelectionStageListItem;
  counts: ReturnType<typeof countDriveRound>;
  candidates: PlacementSelectionCandidate[];
  decisions: PlacementSelectionDecision[];
};

function mapCandidate(row: Record<string, unknown>): PlacementSelectionCandidate {
  const nestedStudent = row.student_profiles as
    | { register_number?: string; full_name?: string }
    | { register_number?: string; full_name?: string }[]
    | null
    | undefined;
  const student = Array.isArray(nestedStudent) ? nestedStudent[0] : nestedStudent;
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    stage_id: String(row.stage_id),
    drive_id: String(row.drive_id),
    student_id: String(row.student_id),
    source: String(row.source) as PlacementSelectionCandidate["source"],
    source_ref_id: row.source_ref_id == null ? null : String(row.source_ref_id),
    gd_group_code: row.gd_group_code == null ? null : String(row.gd_group_code),
    created_at: String(row.created_at),
    created_by: row.created_by == null ? null : String(row.created_by),
    student_profiles: student
      ? {
          register_number: String(student.register_number ?? ""),
          full_name: String(student.full_name ?? ""),
        }
      : null,
  };
}

function mapDecision(row: Record<string, unknown>): PlacementSelectionDecision {
  const nestedStudent = row.student_profiles as
    | { register_number?: string; full_name?: string }
    | { register_number?: string; full_name?: string }[]
    | null
    | undefined;
  const student = Array.isArray(nestedStudent) ? nestedStudent[0] : nestedStudent;
  return {
    id: String(row.id),
    institution_id: String(row.institution_id),
    stage_id: String(row.stage_id),
    candidate_id: String(row.candidate_id),
    student_id: String(row.student_id),
    decision: String(row.decision) as PlacementSelectionDecision["decision"],
    remarks: row.remarks == null ? null : String(row.remarks),
    entered_by: row.entered_by == null ? null : String(row.entered_by),
    entered_at: String(row.entered_at),
    updated_by: row.updated_by == null ? null : String(row.updated_by),
    updated_at: String(row.updated_at),
    correction_reason: row.correction_reason == null ? null : String(row.correction_reason),
    student_profiles: student
      ? {
          register_number: String(student.register_number ?? ""),
          full_name: String(student.full_name ?? ""),
        }
      : null,
  };
}

/**
 * Load stages once, then batch candidates + decisions for the drive
 * (avoids 2N per-stage round trips). Authz matches prior per-stage helpers.
 */
export async function loadDriveRoundRoster(driveId: string): Promise<DriveRoundRosterEntry[]> {
  const stages = await listPlacementSelectionStagesForDrive(driveId);
  if (stages.length === 0) return [];

  const session = await requireAuthenticatedUser();
  const supabase = await createAuthenticatedServerClient();
  const stageIds = stages.map((stage) => stage.id);
  const institutionId = session.user.institution_id;
  const campusCode = canManagePlacementSelectionDecisions(session.roles)
    ? (await resolvePlacementSelectedCampusContext(session, { requireCode: true, supabase }))
        .campusCode
    : null;

  const [candidatesResult, decisionsResult] = await Promise.all([
    supabase
      .from("placement_selection_candidates")
      .select(
        "id, institution_id, stage_id, drive_id, student_id, source, source_ref_id, gd_group_code, created_at, created_by",
      )
      .eq("institution_id", institutionId)
      .eq("drive_id", driveId)
      .in("stage_id", stageIds)
      .order("created_at", { ascending: true }),
    supabase
      .from("placement_selection_decisions")
      .select(
        "id, institution_id, stage_id, candidate_id, student_id, decision, remarks, entered_by, entered_at, updated_by, updated_at, correction_reason",
      )
      .eq("institution_id", institutionId)
      .in("stage_id", stageIds)
      .order("updated_at", { ascending: false }),
  ]);

  if (candidatesResult.error) {
    logger.error("Placement drive roster candidates failed", {
      code: candidatesResult.error.code,
    });
    throw new AppError("INTERNAL_ERROR");
  }
  if (decisionsResult.error) {
    logger.error("Placement drive roster decisions failed", {
      code: decisionsResult.error.code,
    });
    throw new AppError("INTERNAL_ERROR");
  }

  const displays = await loadPlacementJourneyStudentDisplays(supabase, institutionId, [
    ...(candidatesResult.data ?? []).map((row) => String(row.student_id)),
    ...(decisionsResult.data ?? []).map((row) => String(row.student_id)),
  ]);
  const snapshots = await loadParticipationSnapshotCampus(
    supabase,
    institutionId,
    (candidatesResult.data ?? []).map((row) => ({
      driveId: String(row.drive_id),
      studentId: String(row.student_id),
    })),
  );

  const candidatesByStage = new Map<string, PlacementSelectionCandidate[]>();
  const allowedStudentIds = new Set<string>();
  for (const row of candidatesResult.data ?? []) {
    const resolvedCampus =
      snapshots.get(driveStudentCampusKey(String(row.drive_id), String(row.student_id))) ?? null;
    if (campusCode && resolvedCampus !== campusCode) {
      continue;
    }
    allowedStudentIds.add(String(row.student_id));
    const mapped = mapCandidate({
      ...(row as Record<string, unknown>),
      student_profiles: journeyProfileLabel(displays.get(String(row.student_id))),
    });
    if (mapped.student_profiles) {
      mapped.student_profiles = {
        ...mapped.student_profiles,
        campus: resolvedCampus,
      };
    }
    const list = candidatesByStage.get(mapped.stage_id) ?? [];
    list.push(mapped);
    candidatesByStage.set(mapped.stage_id, list);
  }

  const decisionsByStage = new Map<string, PlacementSelectionDecision[]>();
  for (const row of decisionsResult.data ?? []) {
    if (campusCode && !allowedStudentIds.has(String(row.student_id))) {
      continue;
    }
    const mapped = mapDecision({
      ...(row as Record<string, unknown>),
      student_profiles: journeyProfileLabel(displays.get(String(row.student_id))),
    });
    const list = decisionsByStage.get(mapped.stage_id) ?? [];
    list.push(mapped);
    decisionsByStage.set(mapped.stage_id, list);
  }

  return stages.map((stage) => {
    const candidates = candidatesByStage.get(stage.id) ?? [];
    const decisions = decisionsByStage.get(stage.id) ?? [];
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
  });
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
