import { timesOverlap } from "@/lib/timetable/times";

/**
 * Pure warning contract for optional Timetable overlap checks.
 * WARNING ONLY — never a hard block. Requires in-memory timetable slots;
 * do not call from UI until Assessment + Timetable reads are available.
 */
export type AssessmentTimetableSlot = {
  sectionId: string;
  civilDate: string;
  startTime: string;
  endTime: string;
  subjectLabel?: string;
};

export type AssessmentScheduleWindow = {
  sectionId: string;
  civilDate: string;
  startTime: string;
  endTime: string | null;
};

export type AssessmentTimetableOverlapWarning = {
  severity: "WARNING";
  message: string;
  conflictingSubjectLabel: string | null;
};

/** Returns soft warnings when the Assessment window overlaps a same-section class slot. */
export function warnAssessmentTimetableOverlap(
  assessment: AssessmentScheduleWindow,
  slots: readonly AssessmentTimetableSlot[],
): AssessmentTimetableOverlapWarning[] {
  if (!assessment.endTime) return [];
  const warnings: AssessmentTimetableOverlapWarning[] = [];
  for (const slot of slots) {
    if (slot.sectionId !== assessment.sectionId) continue;
    if (slot.civilDate !== assessment.civilDate) continue;
    if (!timesOverlap(assessment.startTime, assessment.endTime, slot.startTime, slot.endTime)) {
      continue;
    }
    warnings.push({
      severity: "WARNING",
      message: "This assessment overlaps a published class in the same section. You can still save.",
      conflictingSubjectLabel: slot.subjectLabel ?? null,
    });
  }
  return warnings;
}
