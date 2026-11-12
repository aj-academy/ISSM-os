import { isoWeekdayFromCivilDate } from "@/lib/timetable/day-of-week";
import { civilDatesOverlap, timesOverlap } from "@/lib/timetable/times";
import type { IsoWeekday } from "@/types/timetable";

export const WEEKLY_DRAFT_CHANGE_CAP = 40;

export type WeeklyDraftChange = {
  clientKey: string;
  facultyAssignmentId: string;
  dayOfWeek: IsoWeekday;
  effectiveFrom: string;
  startTime: string;
  endTime: string;
};

export type WeeklyDraftAssignment = {
  id: string;
  sectionId: string;
  facultyProfileId: string;
  subjectId: string | null;
  status: "ACTIVE" | "ENDED";
};

export type WeeklyDraftExisting = {
  id: string;
  facultyAssignmentId: string;
  facultyProfileId: string;
  sectionId: string;
  scheduleType: "WEEKLY" | "ONE_OFF";
  dayOfWeek: number | null;
  specificDate: string | null;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  startTime: string;
  endTime: string;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
};

export type WeeklyDraftIssueCode =
  | "PERMISSION"
  | "ASSIGNMENT"
  | "DUPLICATE"
  | "SECTION"
  | "FACULTY"
  | "PUBLISHED";

export type WeeklyDraftIssue = {
  clientKey: string;
  code: WeeklyDraftIssueCode;
  message: string;
};

function sameClock(left: WeeklyDraftChange, right: WeeklyDraftChange) {
  return (
    left.dayOfWeek === right.dayOfWeek &&
    timesOverlap(left.startTime, left.endTime, right.startTime, right.endTime) &&
    civilDatesOverlap(left.effectiveFrom, null, right.effectiveFrom, null)
  );
}

function existingOverlaps(change: WeeklyDraftChange, existing: WeeklyDraftExisting) {
  if (existing.status === "ARCHIVED") return false;
  if (!timesOverlap(change.startTime, change.endTime, existing.startTime, existing.endTime)) return false;
  if (existing.scheduleType === "WEEKLY") {
    if (existing.dayOfWeek !== change.dayOfWeek || !existing.effectiveFrom) return false;
    return civilDatesOverlap(change.effectiveFrom, null, existing.effectiveFrom, existing.effectiveTo);
  }
  if (!existing.specificDate) return false;
  if (isoWeekdayFromCivilDate(existing.specificDate) !== change.dayOfWeek) return false;
  return existing.specificDate >= change.effectiveFrom;
}

export function validateWeeklyDraftBatch(input: {
  canManage: boolean;
  sectionId: string;
  changes: WeeklyDraftChange[];
  assignments: WeeklyDraftAssignment[];
  existing: WeeklyDraftExisting[];
}): WeeklyDraftIssue[] {
  if (!input.canManage) {
    return [
      {
        clientKey: input.changes[0]?.clientKey ?? "batch",
        code: "PERMISSION",
        message: "You cannot change the timetable.",
      },
    ];
  }
  if (input.changes.length > WEEKLY_DRAFT_CHANGE_CAP) {
    return [
      {
        clientKey: "batch",
        code: "ASSIGNMENT",
        message: `Save at most ${WEEKLY_DRAFT_CHANGE_CAP} periods at a time.`,
      },
    ];
  }

  const assignments = new Map(input.assignments.map((row) => [row.id, row]));
  const issues: WeeklyDraftIssue[] = [];

  for (const change of input.changes) {
    const assignment = assignments.get(change.facultyAssignmentId);
    if (
      !assignment ||
      assignment.status !== "ACTIVE" ||
      assignment.sectionId !== input.sectionId ||
      !assignment.subjectId
    ) {
      issues.push({
        clientKey: change.clientKey,
        code: "ASSIGNMENT",
        message: "Choose an active subject faculty assignment for this section.",
      });
      continue;
    }

    const duplicate = input.changes.find(
      (other) => other.clientKey !== change.clientKey && sameClock(change, other),
    );
    if (duplicate) {
      issues.push({
        clientKey: change.clientKey,
        code: "DUPLICATE",
        message: "This section already has another unsaved period at this time.",
      });
    }

    const duplicateFaculty = input.changes.find((other) => {
      if (other.clientKey === change.clientKey || !sameClock(change, other)) return false;
      const otherAssignment = assignments.get(other.facultyAssignmentId);
      return otherAssignment?.facultyProfileId === assignment.facultyProfileId;
    });
    if (duplicateFaculty) {
      issues.push({
        clientKey: change.clientKey,
        code: "FACULTY",
        message: "This faculty member is already placed in another unsaved period at this time.",
      });
    }

    for (const existing of input.existing) {
      if (!existingOverlaps(change, existing)) continue;
      const sameSection = existing.sectionId === input.sectionId;
      const sameFaculty = existing.facultyProfileId === assignment.facultyProfileId;
      if (!sameSection && !sameFaculty) continue;
      if (existing.status === "PUBLISHED") {
        issues.push({
          clientKey: change.clientKey,
          code: "PUBLISHED",
          message: sameFaculty
            ? "This faculty member already has a published class at this time."
            : "This section already has a published class at this time. It was not replaced.",
        });
        break;
      }
      issues.push({
        clientKey: change.clientKey,
        code: sameFaculty && !sameSection ? "FACULTY" : "SECTION",
        message: sameFaculty
          ? "This faculty member already has a draft class at this time."
          : "This section already has a saved period at this time.",
      });
      break;
    }
  }

  return issues;
}
