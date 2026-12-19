import { entryAppliesOnDate, type ConflictEntry, type ConflictException } from "@/lib/timetable/conflicts";
import type { EffectiveOccurrence, TimetableClassLabel } from "@/types/timetable";

export function resolveEffectiveOccurrences(input: {
  entries: ConflictEntry[];
  exceptions: ConflictException[];
  dates: string[];
  labels: Map<string, TimetableClassLabel>;
  includeStatuses?: Array<ConflictEntry["status"]>;
}): EffectiveOccurrence[] {
  const allowedStatuses = new Set(
    input.includeStatuses?.length ? input.includeStatuses : (["PUBLISHED"] as const),
  );
  const occurrences: EffectiveOccurrence[] = [];
  for (const entry of input.entries) {
    if (entry.status === "ARCHIVED" || !allowedStatuses.has(entry.status)) {
      continue;
    }
    const label = input.labels.get(entry.id);
    for (const date of input.dates) {
      if (!entryAppliesOnDate(entry, date)) {
        continue;
      }
      const exception = input.exceptions.find((row) => row.entryId === entry.id && row.date === date);
      const status = exception?.type === "CANCELLED"
        ? "CANCELLED"
        : exception?.type === "RESCHEDULED"
          ? "RESCHEDULED"
          : "SCHEDULED";
      occurrences.push({
        entryId: entry.id,
        assignmentId: entry.facultyAssignmentId,
        date,
        startTime: exception?.type === "RESCHEDULED" && exception.startTime ? exception.startTime : entry.startTime,
        endTime: exception?.type === "RESCHEDULED" && exception.endTime ? exception.endTime : entry.endTime,
        room: exception?.type === "RESCHEDULED" ? (exception.room ?? entry.room) : entry.room,
        status,
        publicationStatus: entry.status === "DRAFT" ? "DRAFT" : "PUBLISHED",
        subjectName: label?.subjectName ?? "Subject",
        facultyName: label?.facultyName ?? "Faculty",
        programmeName: label?.programmeName ?? "Programme",
        batchName: label?.batchName ?? "Batch",
        semesterName: label?.semesterName ?? "Semester",
        sectionName: label?.sectionName ?? "Section",
        campusName: label?.campusName ?? null,
      });
    }
  }
  return occurrences.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return a.startTime < b.startTime ? -1 : 1;
  });
}

export function uniqueUserIds(ids: Array<string | null | undefined>) {
  return [...new Set(ids.filter((id): id is string => Boolean(id)))];
}
