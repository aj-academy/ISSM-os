import { describe, expect, it } from "vitest";
import {
  LEAD_SOURCE_UNASSIGNED_FILTER,
  parseLeadSourceFilter,
} from "@/lib/admissions/lead-filter-multi";
import {
  buildLeadSourceOrFilter,
  partitionLeadSourceFilterValues,
} from "@/lib/admissions/lead-source-list-filter";

describe("Lead Desk source filter", () => {
  it("keeps catalogue codes when mixed with legacy enum codes", () => {
    const parsed = parseLeadSourceFilter("WEBSITE,COLLEGEDUNIA");
    expect(parsed.sourceValues).toEqual(["WEBSITE", "COLLEGEDUNIA"]);
  });

  it("supports unassigned primary source", () => {
    const parsed = parseLeadSourceFilter(LEAD_SOURCE_UNASSIGNED_FILTER);
    expect(parsed.sourceValues).toEqual(["NONE"]);
    expect(partitionLeadSourceFilterValues(parsed.sourceValues)).toEqual({
      codes: [],
      includeUnassigned: true,
    });
  });

  it("builds primary-source OR filter", () => {
    const orFilter = buildLeadSourceOrFilter({
      codes: ["WEBSITE"],
      sourceIds: ["11111111-1111-4111-8111-111111111111"],
      includeUnassigned: false,
    });
    expect(orFilter).toContain("primary_source_id.in.");
    expect(orFilter).toContain("primary_source_id.is.null");
    expect(orFilter).toContain("source.in.(WEBSITE)");
  });
});
