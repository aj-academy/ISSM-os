import { isoWeekdayFromCivilDate } from "@/lib/timetable/day-of-week";
import { civilDatesOverlap, timesOverlap } from "@/lib/timetable/times";
import type { IsoWeekday, TimetableConflict, TimetableExceptionType } from "@/types/timetable";

export type ConflictEntry = {
  id: string;
  facultyAssignmentId: string;
  facultyProfileId: string;
  sectionId: string;
  scheduleType: "WEEKLY" | "ONE_OFF";
  dayOfWeek: IsoWeekday | null;
  specificDate: string | null;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  startTime: string;
  endTime: string;
  room: string | null;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
};

export type ConflictException = {
  entryId: string;
  date: string;
  type: TimetableExceptionType;
  startTime: string | null;
  endTime: string | null;
  room: string | null;
};

export function weeklyAppliesOnDate(entry: ConflictEntry, date: string) {
  if (entry.scheduleType !== "WEEKLY" || entry.dayOfWeek == null || !entry.effectiveFrom) {
    return false;
  }
  if (isoWeekdayFromCivilDate(date) !== entry.dayOfWeek) {
    return false;
  }
  if (date < entry.effectiveFrom) {
    return false;
  }
  if (entry.effectiveTo && date > entry.effectiveTo) {
    return false;
  }
  return true;
}

export function oneOffAppliesOnDate(entry: ConflictEntry, date: string) {
  return entry.scheduleType === "ONE_OFF" && entry.specificDate === date;
}

export function entryAppliesOnDate(entry: ConflictEntry, date: string) {
  return weeklyAppliesOnDate(entry, date) || oneOffAppliesOnDate(entry, date);
}

export function scheduleWithinAssignmentPeriod(
  schedule: {
    scheduleType: "WEEKLY" | "ONE_OFF";
    specificDate?: string | null;
    effectiveFrom?: string | null;
    effectiveTo?: string | null;
  },
  assignment: { effectiveFrom: string; effectiveTo: string | null },
) {
  if (schedule.scheduleType === "ONE_OFF") {
    const date = schedule.specificDate;
    if (!date) return false;
    if (date < assignment.effectiveFrom) return false;
    if (assignment.effectiveTo && date > assignment.effectiveTo) return false;
    return true;
  }
  if (!schedule.effectiveFrom) return false;
  if (schedule.effectiveFrom < assignment.effectiveFrom) return false;
  if (assignment.effectiveTo) {
    if (!schedule.effectiveTo || schedule.effectiveTo > assignment.effectiveTo) return false;
  }
  return true;
}

export function hasFuturePublishedTimetable(
  entries: ConflictEntry[],
  assignmentEndDate: string,
) {
  return entries.some((entry) => {
    if (entry.status !== "PUBLISHED") return false;
    if (entry.scheduleType === "ONE_OFF") {
      return Boolean(entry.specificDate && entry.specificDate > assignmentEndDate);
    }
    if (!entry.effectiveFrom) return false;
    if (entry.effectiveFrom > assignmentEndDate) return true;
    return !entry.effectiveTo || entry.effectiveTo > assignmentEndDate;
  });
}

function sharesConflictDimension(candidate: ConflictEntry, existing: ConflictEntry) {
  if (candidate.sectionId === existing.sectionId) return "SECTION" as const;
  if (candidate.facultyProfileId === existing.facultyProfileId) return "FACULTY" as const;
  const roomA = candidate.room?.trim();
  const roomB = existing.room?.trim();
  if (roomA && roomB && roomA === roomB) return "ROOM" as const;
  return null;
}

function occurrenceOnDate(
  entry: ConflictEntry,
  date: string,
  exceptions: ConflictException[],
): { startTime: string; endTime: string; room: string | null; cancelled: boolean } | null {
  if (!entryAppliesOnDate(entry, date)) {
    return null;
  }
  const exception = exceptions.find((row) => row.entryId === entry.id && row.date === date);
  if (exception?.type === "CANCELLED") {
    return { startTime: entry.startTime, endTime: entry.endTime, room: entry.room, cancelled: true };
  }
  if (exception?.type === "RESCHEDULED" && exception.startTime && exception.endTime) {
    return {
      startTime: exception.startTime,
      endTime: exception.endTime,
      room: exception.room ?? entry.room,
      cancelled: false,
    };
  }
  return { startTime: entry.startTime, endTime: entry.endTime, room: entry.room, cancelled: false };
}

function conflictMessage(kind: "SECTION" | "FACULTY" | "ROOM", start: string, end: string) {
  if (kind === "FACULTY") {
    return `Faculty has another published class from ${start} to ${end}.`;
  }
  if (kind === "ROOM") {
    return `This room already has a published class from ${start} to ${end}.`;
  }
  return `This section already has a published class during this time.`;
}

function datesToCompare(candidate: ConflictEntry, existing: ConflictEntry): string[] {
  if (candidate.scheduleType === "ONE_OFF" && candidate.specificDate) {
    return [candidate.specificDate];
  }
  if (existing.scheduleType === "ONE_OFF" && existing.specificDate) {
    return [existing.specificDate];
  }
  if (
    candidate.scheduleType === "WEEKLY" &&
    existing.scheduleType === "WEEKLY" &&
    candidate.dayOfWeek != null &&
    candidate.dayOfWeek === existing.dayOfWeek &&
    candidate.effectiveFrom &&
    existing.effectiveFrom &&
    civilDatesOverlap(candidate.effectiveFrom, candidate.effectiveTo, existing.effectiveFrom, existing.effectiveTo)
  ) {
    return [candidate.effectiveFrom];
  }
  return [];
}

export function findPublishConflicts(
  candidate: ConflictEntry,
  published: ConflictEntry[],
  exceptions: ConflictException[],
): TimetableConflict[] {
  const conflicts: TimetableConflict[] = [];
  for (const existing of published) {
    if (existing.id === candidate.id || existing.status !== "PUBLISHED") {
      continue;
    }
    const kind = sharesConflictDimension(candidate, existing);
    if (!kind) {
      continue;
    }

    if (candidate.scheduleType === "WEEKLY" && existing.scheduleType === "WEEKLY") {
      if (candidate.dayOfWeek !== existing.dayOfWeek) continue;
      if (
        !candidate.effectiveFrom ||
        !existing.effectiveFrom ||
        !civilDatesOverlap(candidate.effectiveFrom, candidate.effectiveTo, existing.effectiveFrom, existing.effectiveTo)
      ) {
        continue;
      }
      if (!timesOverlap(candidate.startTime, candidate.endTime, existing.startTime, existing.endTime)) {
        continue;
      }
      conflicts.push({
        kind,
        message: conflictMessage(kind, existing.startTime, existing.endTime),
      });
      continue;
    }

    for (const date of datesToCompare(candidate, existing)) {
      const left = occurrenceOnDate(candidate, date, exceptions);
      const right = occurrenceOnDate(existing, date, exceptions);
      if (!left || !right || left.cancelled || right.cancelled) {
        continue;
      }
      const roomKind =
        kind === "ROOM" ||
        (left.room?.trim() && right.room?.trim() && left.room.trim() === right.room.trim())
          ? kind
          : sharesConflictDimension(
              { ...candidate, room: left.room },
              { ...existing, room: right.room },
            );
      if (!roomKind) continue;
      if (!timesOverlap(left.startTime, left.endTime, right.startTime, right.endTime)) {
        continue;
      }
      conflicts.push({
        kind: roomKind,
        message: conflictMessage(roomKind, right.startTime, right.endTime),
      });
    }
  }
  return conflicts;
}

export function findRescheduleConflicts(input: {
  parent: ConflictEntry;
  date: string;
  startTime: string;
  endTime: string;
  room: string | null;
  published: ConflictEntry[];
  exceptions: ConflictException[];
}): TimetableConflict[] {
  const candidate: ConflictEntry = {
    ...input.parent,
    id: `${input.parent.id}:reschedule`,
    scheduleType: "ONE_OFF",
    specificDate: input.date,
    dayOfWeek: null,
    startTime: input.startTime,
    endTime: input.endTime,
    room: input.room,
    status: "PUBLISHED",
  };
  const exceptions: ConflictException[] = [
    ...input.exceptions,
    { entryId: input.parent.id, date: input.date, type: "CANCELLED", startTime: null, endTime: null, room: null },
  ];
  return findPublishConflicts(candidate, input.published, exceptions);
}
