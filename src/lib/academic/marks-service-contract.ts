import type {
  AcademicAssessmentMark,
  AcademicAssessmentMarkCorrectionRequest,
  AcademicAssessmentMarkDraftEntry,
  AcademicAssessmentMarksPublicationState,
  AcademicAssessmentMarksSubmissionState,
  AcademicAssessmentMarksWorkflow,
  AcademicMarkEntryStatus,
  AcademicMarksCorrectionDecision,
  AcademicMarksWorkflowStatusOrNone,
} from "@/types/academic-marks";
import { ACADEMIC_MARK_SUBMITTED_ENTRY_STATUSES } from "@/types/academic-marks";

export type MarksMutationErrorCode =
  | "MARKS_FORBIDDEN"
  | "MARKS_ASSESSMENT_NOT_FOUND"
  | "MARKS_ASSESSMENT_NOT_COMPLETED"
  | "MARKS_INVALID_TRANSITION"
  | "MARKS_EMPTY_ROSTER"
  | "MARKS_STUDENT_NOT_IN_ROSTER"
  | "MARKS_NOT_FULLY_EVALUATED"
  | "MARKS_VALIDATION"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "VALIDATION_ERROR";

export type MarksMutationResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: MarksMutationErrorCode; message: string };

export type MarksWorkflowSnapshot = AcademicAssessmentMarksWorkflow & {
  maximum_marks: number;
  assessment_status: string;
};

export type AcademicMarksService = {
  listMarksForAssessment(assessmentId: string): Promise<AcademicAssessmentMark[]>;
  getWorkflow(assessmentId: string): Promise<MarksWorkflowSnapshot | null>;
  saveDraft(
    assessmentId: string,
    entries: AcademicAssessmentMarkDraftEntry[],
  ): Promise<MarksMutationResult<MarksWorkflowSnapshot>>;
  submit(assessmentId: string): Promise<MarksMutationResult<MarksWorkflowSnapshot>>;
  lock(assessmentId: string): Promise<MarksMutationResult<MarksWorkflowSnapshot>>;
  publish(assessmentId: string): Promise<MarksMutationResult<AcademicAssessmentMarksPublicationState>>;
  requestCorrection(
    assessmentId: string,
    reason: string,
  ): Promise<MarksMutationResult<AcademicAssessmentMarkCorrectionRequest>>;
  reviewCorrection(
    requestId: string,
    decision: AcademicMarksCorrectionDecision,
    reviewNote?: string | null,
  ): Promise<MarksMutationResult<AcademicAssessmentMarkCorrectionRequest>>;
};

export function isMarksWorkflowEditable(status: AcademicMarksWorkflowStatusOrNone) {
  return status === null || status === "DRAFT";
}

export function canSubmitMarksWorkflow(
  status: AcademicMarksWorkflowStatusOrNone,
  rows: ReadonlyArray<{ entry_status: AcademicMarkEntryStatus }>,
) {
  if (status !== "DRAFT") return false;
  if (rows.length === 0) return false;
  return rows.every((row) =>
    (ACADEMIC_MARK_SUBMITTED_ENTRY_STATUSES as readonly string[]).includes(row.entry_status),
  );
}

export function buildMarksSubmissionState(
  assessmentId: string,
  status: AcademicMarksWorkflowStatusOrNone,
  rows: ReadonlyArray<{ entry_status: AcademicMarkEntryStatus }>,
): AcademicAssessmentMarksSubmissionState {
  const notEvaluated = rows.filter((row) => row.entry_status === "NOT_EVALUATED").length;
  return {
    assessment_id: assessmentId,
    marks_status: status,
    total_rows: rows.length,
    not_evaluated_count: notEvaluated,
    can_submit: canSubmitMarksWorkflow(status, rows),
  };
}

export function buildMarksPublicationState(
  assessmentId: string,
  resultsPublishedAt: string | null,
  resultsPublishedBy: string | null,
): AcademicAssessmentMarksPublicationState {
  return {
    assessment_id: assessmentId,
    results_published_at: resultsPublishedAt,
    results_published_by: resultsPublishedBy,
    is_published: resultsPublishedAt != null,
  };
}

/** Phase 1 contract only — wired service lands in Phase 2. */
export const ACADEMIC_MARKS_RPC = {
  saveDraft: "save_academic_assessment_marks_draft",
  submit: "submit_academic_assessment_marks",
  lock: "lock_academic_assessment_marks",
  publish: "publish_academic_assessment_results",
  requestCorrection: "request_academic_assessment_marks_correction",
  reviewCorrection: "review_academic_assessment_marks_correction",
} as const;
