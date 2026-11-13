import { applicationMatchesOperationalQueueUniversity } from "@/lib/admissions/operational-queue";

export const INTERVIEW_LIST_BATCH_SIZE = 500;
/** Default page size for Interviews listing (database-backed pagination). */
export const INTERVIEW_LIST_PAGE_SIZE = 50;

export type InterviewListRow = {
  id: string;
  institutionId: string;
  awardingUniversityId: string | null;
  status: string;
  scheduledAt: string;
  panelUserIds?: readonly string[];
};

export function interviewMatchesUniversity(
  awardingUniversityId: string | null | undefined,
  filter: string,
): boolean {
  return applicationMatchesOperationalQueueUniversity(awardingUniversityId, filter);
}

export function interviewIsUpcoming(status: string): boolean {
  return status === "SCHEDULED" || status === "IN_PROGRESS";
}

export function mergeInterviewsBySchedule<T extends { id: string; scheduled_at: string }>(
  rows: readonly T[],
): T[] {
  const seen = new Set<string>();
  const unique: T[] = [];
  for (const row of rows) {
    if (!row?.id || seen.has(row.id)) continue;
    seen.add(row.id);
    unique.push(row);
  }
  unique.sort((left, right) => {
    if (left.scheduled_at !== right.scheduled_at) {
      return left.scheduled_at < right.scheduled_at ? 1 : -1;
    }
    if (left.id === right.id) return 0;
    return left.id < right.id ? 1 : -1;
  });
  return unique;
}

/** Current application university. Interviews do not store a university snapshot. */
export function filterInterviewRows<T extends InterviewListRow>(
  rows: readonly T[],
  input: {
    institutionId: string;
    awardingUniversityId?: string;
    mineUserId?: string;
    upcomingOnly?: boolean;
  },
): T[] {
  return rows.filter((row) => {
    if (row.institutionId !== input.institutionId) return false;
    if (!interviewMatchesUniversity(row.awardingUniversityId, input.awardingUniversityId ?? "")) {
      return false;
    }
    if (input.mineUserId && !(row.panelUserIds ?? []).includes(input.mineUserId)) return false;
    if (input.upcomingOnly && !interviewIsUpcoming(row.status)) return false;
    return true;
  });
}
