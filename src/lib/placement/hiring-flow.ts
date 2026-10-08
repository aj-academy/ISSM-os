export type PlacementAttendanceBulkTarget = {
  studentId: string;
  needsReason: boolean;
};

export type PlacementAttendanceSummary = {
  participating: number;
  present: number;
  absent: number;
  unmarked: number;
  markPresent: PlacementAttendanceBulkTarget[];
};

export type BulkSaveTally = {
  processed: number;
  saved: number;
  failed: number;
};

export function emptyBulkSave(): BulkSaveTally {
  return { processed: 0, saved: 0, failed: 0 };
}

export function recordBulkSave(tally: BulkSaveTally, ok: boolean): BulkSaveTally {
  return {
    processed: tally.processed + 1,
    saved: tally.saved + (ok ? 1 : 0),
    failed: tally.failed + (ok ? 0 : 1),
  };
}

export function formatBulkSave(tally: BulkSaveTally) {
  return `${tally.processed} students processed, ${tally.saved} saved, ${tally.failed} failed`;
}

export function participatingAttendanceRows<T extends { registration: string }>(rows: T[]) {
  return rows.filter((row) => row.registration === "REGISTERED");
}

export function attendanceTargetsForMarkAllPresent<
  T extends { registration: string; attendance: string; student_id: string },
>(rows: T[]) {
  return participatingAttendanceRows(rows).filter((row) => row.attendance !== "PRESENT");
}

export function defaultRoundCandidateSource(roundIndex: number) {
  return roundIndex <= 0 ? ("PRESENT" as const) : ("PREVIOUS_STAGE" as const);
}

export function roundClearsToNext(decision: string | null | undefined) {
  return decision === "PROGRESSED";
}

export type RoundAvailabilityInput = {
  id: string;
  sequence: number;
  status: string;
  entered: number;
  cleared: number;
};

export function roundAvailability(input: {
  stages: RoundAvailabilityInput[];
  presentCount: number;
}) {
  const active = input.stages
    .filter((stage) => stage.status !== "CANCELLED")
    .sort((a, b) => a.sequence - b.sequence);
  const availability: Record<string, { available: number; entered: number }> = {};
  active.forEach((stage, index) => {
    const available = index === 0 ? input.presentCount : (active[index - 1]?.cleared ?? 0);
    availability[stage.id] = { available, entered: stage.entered };
  });
  return availability;
}

export type HiringPresentStudent = {
  studentId: string;
  name: string;
  registerNumber: string;
  campus: string | null;
  specialization: string | null;
  finalSelection: string;
};

export function presentHiringStudents<T extends { attendance: string }>(rows: T[]) {
  return rows.filter((row) => row.attendance === "PRESENT");
}

export function eligibleHiringStudentIds(input: {
  stageIndex: number;
  presentStudentIds: readonly string[];
  previousDecisions: ReadonlyArray<{ studentId: string; decision: string }>;
}) {
  if (input.stageIndex <= 0) return [...input.presentStudentIds];
  const cleared = new Set(
    input.previousDecisions
      .filter((row) => row.decision === "PROGRESSED")
      .map((row) => row.studentId),
  );
  return input.presentStudentIds.filter((id) => cleared.has(id));
}

export function explicitFinalStudentIds(selectedIds: readonly string[], rosterIds: readonly string[]) {
  const allowed = new Set(rosterIds);
  const seen = new Set<string>();
  const targets: string[] = [];
  for (const id of selectedIds) {
    if (!allowed.has(id) || seen.has(id)) continue;
    seen.add(id);
    targets.push(id);
  }
  return targets;
}

export function previousRoundForStudents(input: {
  stages: Array<{
    id: string;
    name: string;
    sequence: number;
    status: string;
    decisions: Array<{ studentId: string; decision: string }>;
  }>;
  stageId: string;
  studentIds: readonly string[];
}) {
  const active = input.stages
    .filter((stage) => stage.status !== "CANCELLED")
    .sort((a, b) => a.sequence - b.sequence);
  const index = active.findIndex((stage) => stage.id === input.stageId);
  const previous = index > 0 ? active[index - 1] : null;
  const decisions = new Map(
    (previous?.decisions ?? []).map((row) => [row.studentId, row.decision]),
  );
  const result: Record<string, { name: string; decision: string | null }> = {};
  for (const studentId of input.studentIds) {
    result[studentId] = {
      name: previous?.name ?? "Attendance",
      decision: previous ? (decisions.get(studentId) ?? null) : "PRESENT",
    };
  }
  return result;
}

export function staffRoundResult(decision: string | null | undefined) {
  if (decision === "PROGRESSED") return "Cleared";
  if (decision === "NOT_PROGRESSED") return "Not Cleared";
  if (decision == null || decision === "" || decision === "PENDING") return "Pending";
  return null;
}

export const AUTO_FINAL_CLEAR_REMARK =
  "Cleared automatically after the final hiring stage.";

export function staffFinalResult(status: string | null | undefined) {
  if (status === "SELECTED") return "Cleared";
  if (status === "NOT_SELECTED") return "Not Cleared";
  if (status === "WAITLISTED") return "Waitlisted";
  if (status === "WITHDRAWN") return "Withdrawn";
  return "Pending";
}

export function finalResultAllowsOffer(status: string | null | undefined) {
  return status === "SELECTED";
}

export type FinalResultSyncAction = "set-cleared" | "revert-auto-cleared" | "none";

export function finalResultSyncForStageDecision(input: {
  stageId: string;
  nextDecision: string;
  stages: Array<{ id: string; sequenceNo: number; status: string }>;
}): FinalResultSyncAction {
  const active = input.stages.filter((stage) => stage.status !== "CANCELLED");
  if (active.length === 0) return "none";
  const last = active.reduce((best, stage) =>
    stage.sequenceNo > best.sequenceNo ? stage : best,
  );
  if (last.id !== input.stageId) return "none";
  if (input.nextDecision === "PROGRESSED") return "set-cleared";
  return "revert-auto-cleared";
}

export type RecruitmentFunnelRow = {
  registration: string;
  attendance: string;
  final_selection: string;
  offers: Array<{
    status: string;
    published_at: string | null;
    joining: { status: string } | null;
  }>;
};

export function recruitmentFunnelCounts(input: {
  rows: RecruitmentFunnelRow[];
  enteredStudentIds: readonly string[];
}) {
  return {
    candidates: input.rows.length,
    participating: input.rows.filter((row) => row.registration === "REGISTERED").length,
    present: input.rows.filter((row) => row.attendance === "PRESENT").length,
    hiringJourney: new Set(input.enteredStudentIds).size,
    finalSelected: input.rows.filter((row) => row.final_selection === "SELECTED").length,
    offers: input.rows.filter((row) => row.offers.some((offer) => offer.published_at != null)).length,
    accepted: input.rows.filter((row) => row.offers.some((offer) => offer.status === "ACCEPTED")).length,
    joined: input.rows.filter((row) => row.offers.some((offer) => offer.joining?.status === "JOINED")).length,
  };
}
