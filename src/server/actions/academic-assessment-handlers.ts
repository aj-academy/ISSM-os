import type {
  AssessmentActionHandlers,
  FacultyAssessmentActionHandlers,
} from "@/lib/academic/assessment-service-contract";
import {
  cancelAcademicAssessmentAction,
  completeAcademicAssessmentAction,
  completeFacultyAssessmentAction,
  rescheduleAcademicAssessmentAction,
  rescheduleFacultyAssessmentAction,
  scheduleAcademicAssessmentAction,
  scheduleFacultyAssessmentAction,
} from "@/server/actions/academic-assessments";

/** Composed server-action handlers for Admin / Coordinator Assessment detail. */
export const academicAssessmentActionHandlers: AssessmentActionHandlers = {
  schedule: scheduleAcademicAssessmentAction,
  reschedule: rescheduleAcademicAssessmentAction,
  complete: completeAcademicAssessmentAction,
  cancel: cancelAcademicAssessmentAction,
};

/** Composed server-action handlers for Faculty Assessment detail (no cancel). */
export const facultyAssessmentActionHandlers: FacultyAssessmentActionHandlers = {
  schedule: scheduleFacultyAssessmentAction,
  reschedule: rescheduleFacultyAssessmentAction,
  complete: completeFacultyAssessmentAction,
};
