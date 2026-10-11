import { z } from "zod";

/** Existing operational queue size. University scope is applied before this cap. */
export const OPERATIONAL_QUEUE_LIMIT = 200;
export const OPERATIONAL_QUEUE_UNIVERSITY_UNSET = "NONE";

/** Blank or malformed values mean All Universities. Unknown UUIDs are kept for an empty match. */
export function normalizeOperationalQueueUniversityId(value: unknown): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return "";
  if (raw === OPERATIONAL_QUEUE_UNIVERSITY_UNSET) return OPERATIONAL_QUEUE_UNIVERSITY_UNSET;
  return z.string().uuid().safeParse(raw).success ? raw : "";
}

export function applicationMatchesOperationalQueueUniversity(
  awardingUniversityId: string | null | undefined,
  filter: string,
): boolean {
  if (!filter) return true;
  if (filter === OPERATIONAL_QUEUE_UNIVERSITY_UNSET) return awardingUniversityId == null;
  return awardingUniversityId === filter;
}

export type NeedsSchedulingCandidate = {
  applicationId: string;
  offeringId: string;
  updatedAt: string;
};

/**
 * Candidates must already be university-scoped. A qualifying attempt key is
 * `${applicationId}:${programAssessmentId}` for SCHEDULED or COMPLETED attempts.
 */
export function classifyNeedsSchedulingQueue<T extends NeedsSchedulingCandidate>(input: {
  candidates: readonly T[];
  requiredMappingIdsByOffering: ReadonlyMap<string, readonly string[]>;
  coveredAttemptKeys: ReadonlySet<string>;
  limit?: number;
}): Array<T & { missingCount: number }> {
  const limit = input.limit ?? OPERATIONAL_QUEUE_LIMIT;
  const seen = new Set<string>();
  const rows: Array<T & { missingCount: number }> = [];
  for (const candidate of input.candidates) {
    if (!candidate.applicationId || seen.has(candidate.applicationId)) continue;
    seen.add(candidate.applicationId);
    const required = input.requiredMappingIdsByOffering.get(candidate.offeringId) ?? [];
    if (required.length === 0) continue;
    const missingCount = required.filter(
      (mappingId) => !input.coveredAttemptKeys.has(`${candidate.applicationId}:${mappingId}`),
    ).length;
    if (missingCount === 0) continue;
    rows.push({ ...candidate, missingCount });
    if (rows.length >= limit) break;
  }
  return rows;
}

export type MissingRequiredCandidate = {
  applicationId: string;
  offeringId: string;
  updatedAt: string;
};

/**
 * Classifies missing required documents from a complete current-document set.
 * Candidates must already be university-scoped and ordered before the queue cap.
 */
export function classifyMissingRequiredQueue<T extends MissingRequiredCandidate>(input: {
  candidates: readonly T[];
  requiredTypeIdsByOffering: ReadonlyMap<string, readonly string[]>;
  currentTypeIdsByApplication: ReadonlyMap<string, ReadonlySet<string>>;
  limit?: number;
}): Array<T & { missingCount: number }> {
  const limit = input.limit ?? OPERATIONAL_QUEUE_LIMIT;
  const seen = new Set<string>();
  const rows: Array<T & { missingCount: number }> = [];
  for (const candidate of input.candidates) {
    if (!candidate.applicationId || seen.has(candidate.applicationId)) continue;
    seen.add(candidate.applicationId);
    const required = input.requiredTypeIdsByOffering.get(candidate.offeringId) ?? [];
    if (required.length === 0) continue;
    const present =
      input.currentTypeIdsByApplication.get(candidate.applicationId) ?? new Set<string>();
    const missingCount = required.filter((typeId) => !present.has(typeId)).length;
    if (missingCount === 0) continue;
    rows.push({ ...candidate, missingCount });
    if (rows.length >= limit) break;
  }
  return rows;
}
