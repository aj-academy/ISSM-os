import { isLeadSourceUnassignedFilter } from "@/lib/admissions/lead-filter-multi";

export type LeadSourceListFilterPlan = {
  codes: string[];
  sourceIds: string[];
  includeUnassigned: boolean;
};

/**
 * Lead Desk Source filter semantics: primary acquisition source.
 * Match catalogue primary_source_id when available; fall back to legacy
 * admission_leads.source only when primary_source_id is null.
 */
export function partitionLeadSourceFilterValues(sourceValues: string[]): {
  codes: string[];
  includeUnassigned: boolean;
} {
  const includeUnassigned = sourceValues.some((value) => isLeadSourceUnassignedFilter(value));
  const codes = sourceValues.filter((value) => !isLeadSourceUnassignedFilter(value));
  return { codes, includeUnassigned };
}

export function buildLeadSourceOrFilter(plan: LeadSourceListFilterPlan): string | null {
  const parts: string[] = [];
  if (plan.sourceIds.length > 0) {
    parts.push(`primary_source_id.in.(${plan.sourceIds.join(",")})`);
  }
  if (plan.codes.length > 0) {
    // Legacy rows without a catalogue primary still filter on synced source code.
    parts.push(`and(primary_source_id.is.null,source.in.(${plan.codes.join(",")}))`);
  }
  if (plan.includeUnassigned) {
    parts.push("primary_source_id.is.null");
  }
  if (parts.length === 0) return null;
  return parts.join(",");
}
