/**
 * Domain lifecycle rules for Academics Marks (Phase 1).
 * Pass/fail, weightage, GPA/CGPA intentionally absent.
 */
import type {
  AcademicMarksWorkflowStatus,
  AcademicMarksWorkflowStatusOrNone,
} from "@/types/academic-marks";
import { ACADEMIC_MARKS_AUDIT_ACTIONS } from "@/types/academic-marks";

export const ACADEMIC_MARKS_AUDIT_ACTION = Object.fromEntries(
  ACADEMIC_MARKS_AUDIT_ACTIONS.map((action) => [action, action]),
) as Record<(typeof ACADEMIC_MARKS_AUDIT_ACTIONS)[number], string>;

/** Assessment.status must be COMPLETED before any Marks mutation. */
export const MARKS_REQUIRED_ASSESSMENT_STATUS = "COMPLETED" as const;

export type MarksWorkflowTransition =
  | { from: null; to: "DRAFT"; via: "SAVE_DRAFT" }
  | { from: "DRAFT"; to: "DRAFT"; via: "SAVE_DRAFT" }
  | { from: "DRAFT"; to: "SUBMITTED"; via: "SUBMIT" }
  | { from: "SUBMITTED"; to: "LOCKED"; via: "LOCK" }
  | { from: "LOCKED"; to: "DRAFT"; via: "CORRECTION_APPROVE" };

export const ALLOWED_MARKS_WORKFLOW_TRANSITIONS: readonly MarksWorkflowTransition[] = [
  { from: null, to: "DRAFT", via: "SAVE_DRAFT" },
  { from: "DRAFT", to: "DRAFT", via: "SAVE_DRAFT" },
  { from: "DRAFT", to: "SUBMITTED", via: "SUBMIT" },
  { from: "SUBMITTED", to: "LOCKED", via: "LOCK" },
  { from: "LOCKED", to: "DRAFT", via: "CORRECTION_APPROVE" },
] as const;

export function canTransitionMarksWorkflow(
  from: AcademicMarksWorkflowStatusOrNone,
  to: AcademicMarksWorkflowStatus,
  via: MarksWorkflowTransition["via"],
) {
  return ALLOWED_MARKS_WORKFLOW_TRANSITIONS.some(
    (rule) => rule.from === from && rule.to === to && rule.via === via,
  );
}

export function marksPublishAllowed(status: AcademicMarksWorkflowStatusOrNone) {
  return status === "LOCKED";
}

export function marksCorrectionRequestAllowed(status: AcademicMarksWorkflowStatusOrNone) {
  return status === "LOCKED";
}
