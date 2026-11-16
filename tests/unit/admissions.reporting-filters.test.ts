import { describe, expect, it } from "vitest";
import {
  DEFAULT_ADMISSIONS_REPORT_FILTERS,
  parseReportingFilters,
  reportingFiltersToParams,
  resolveReportingDateRange,
} from "@/lib/admissions/reporting-filters";

const NOW = new Date("2026-06-15T12:00:00.000Z");

describe("resolveReportingDateRange", () => {
  it("resolves TODAY to the full UTC day", () => {
    const range = resolveReportingDateRange({ datePreset: "TODAY", from: null, to: null }, NOW);
    expect(range.fromIso).toBe("2026-06-15T00:00:00.000Z");
    expect(range.toIso).toBe("2026-06-15T23:59:59.999Z");
  });

  it("resolves YESTERDAY to the prior full UTC day", () => {
    const range = resolveReportingDateRange({ datePreset: "YESTERDAY", from: null, to: null }, NOW);
    expect(range.fromIso).toBe("2026-06-14T00:00:00.000Z");
    expect(range.toIso).toBe("2026-06-14T23:59:59.999Z");
  });

  it("resolves LAST_7_DAYS as a 7-day inclusive window ending today", () => {
    const range = resolveReportingDateRange(
      { datePreset: "LAST_7_DAYS", from: null, to: null },
      NOW,
    );
    expect(range.fromIso).toBe("2026-06-09T00:00:00.000Z");
    expect(range.toIso).toBe("2026-06-15T23:59:59.999Z");
  });

  it("resolves LAST_30_DAYS as a 30-day inclusive window ending today", () => {
    const range = resolveReportingDateRange(
      { datePreset: "LAST_30_DAYS", from: null, to: null },
      NOW,
    );
    expect(range.fromIso).toBe("2026-05-17T00:00:00.000Z");
    expect(range.toIso).toBe("2026-06-15T23:59:59.999Z");
  });

  it("resolves THIS_MONTH from the 1st of the current month through today", () => {
    const range = resolveReportingDateRange(
      { datePreset: "THIS_MONTH", from: null, to: null },
      NOW,
    );
    expect(range.fromIso).toBe("2026-06-01T00:00:00.000Z");
    expect(range.toIso).toBe("2026-06-15T23:59:59.999Z");
  });

  it("resolves PREVIOUS_MONTH to the full prior calendar month", () => {
    const range = resolveReportingDateRange(
      { datePreset: "PREVIOUS_MONTH", from: null, to: null },
      NOW,
    );
    expect(range.fromIso).toBe("2026-05-01T00:00:00.000Z");
    expect(range.toIso).toBe("2026-05-31T23:59:59.999Z");
  });

  it("resolves CUSTOM using the provided from/to, inclusive of full days", () => {
    const range = resolveReportingDateRange(
      { datePreset: "CUSTOM", from: "2026-01-01", to: "2026-01-10" },
      NOW,
    );
    expect(range.fromIso).toBe("2026-01-01T00:00:00.000Z");
    expect(range.toIso).toBe("2026-01-10T23:59:59.999Z");
  });

  it("swaps a reversed CUSTOM from/to instead of returning an empty range", () => {
    const range = resolveReportingDateRange(
      { datePreset: "CUSTOM", from: "2026-01-10", to: "2026-01-01" },
      NOW,
    );
    expect(range.fromIso).toBe("2026-01-01T00:00:00.000Z");
    expect(range.toIso).toBe("2026-01-10T23:59:59.999Z");
  });

  it("falls back to LAST_30_DAYS when CUSTOM is missing from/to", () => {
    const custom = resolveReportingDateRange({ datePreset: "CUSTOM", from: null, to: null }, NOW);
    const fallback = resolveReportingDateRange(
      { datePreset: "LAST_30_DAYS", from: null, to: null },
      NOW,
    );
    expect(custom.fromIso).toBe(fallback.fromIso);
    expect(custom.toIso).toBe(fallback.toIso);
  });
});

describe("parseReportingFilters", () => {
  it("falls back to defaults for an empty/unknown input instead of throwing", () => {
    const filters = parseReportingFilters({});
    expect(filters.datePreset).toBe(DEFAULT_ADMISSIONS_REPORT_FILTERS.datePreset);
    expect(filters.programmeId).toBeNull();
    expect(filters.counsellorUserId).toBeNull();
  });

  it("rejects a non-UUID id filter rather than passing it through to a query", () => {
    const filters = parseReportingFilters({ programmeId: "not-a-uuid" });
    expect(filters.programmeId).toBeNull();
  });

  it("accepts a well-formed UUID id filter", () => {
    const uuid = "11111111-1111-4111-8111-111111111111";
    const filters = parseReportingFilters({ programmeId: uuid });
    expect(filters.programmeId).toBe(uuid);
    expect(filters.programmeIds).toEqual([uuid]);
  });

  it("parses multi-select programmeIds and counsellorUserIds from CSV params", () => {
    const a = "11111111-1111-4111-8111-111111111111";
    const b = "22222222-2222-4222-8222-222222222222";
    const filters = parseReportingFilters({
      programmeIds: `${a},${b}`,
      counsellorUserIds: `${a},${b}`,
    });
    expect(filters.programmeIds).toEqual([a, b]);
    expect(filters.counsellorUserIds).toEqual([a, b]);
    expect(filters.programmeId).toBe(a);
    expect(filters.counsellorUserId).toBe(a);
  });

  it("parses from URLSearchParams the same as a plain record", () => {
    const params = new URLSearchParams({ datePreset: "THIS_MONTH", source: "Website" });
    const filters = parseReportingFilters(params);
    expect(filters.datePreset).toBe("THIS_MONTH");
    expect(filters.source).toBe("Website");
  });

  it("rejects an invalid datePreset and falls back to the default", () => {
    const filters = parseReportingFilters({ datePreset: "NOT_A_PRESET" });
    expect(filters.datePreset).toBe(DEFAULT_ADMISSIONS_REPORT_FILTERS.datePreset);
  });

  it("parses assignedState ASSIGNED/UNASSIGNED and rejects other values", () => {
    expect(parseReportingFilters({ assignedState: "UNASSIGNED" }).assignedState).toBe("UNASSIGNED");
    expect(parseReportingFilters({ assignedState: "ASSIGNED" }).assignedState).toBe("ASSIGNED");
    expect(parseReportingFilters({ assignedState: "MAYBE" }).assignedState).toBeNull();
  });
});

describe("reportingFiltersToParams", () => {
  it("round-trips only the non-null filter values", () => {
    const params = reportingFiltersToParams({
      ...DEFAULT_ADMISSIONS_REPORT_FILTERS,
      datePreset: "CUSTOM",
      from: "2026-01-01",
      to: "2026-01-31",
      source: "Website",
    });
    expect(params).toEqual({
      datePreset: "CUSTOM",
      from: "2026-01-01",
      to: "2026-01-31",
      source: "Website",
    });
  });

  it("omits from/to when the preset is not CUSTOM", () => {
    const params = reportingFiltersToParams({
      ...DEFAULT_ADMISSIONS_REPORT_FILTERS,
      datePreset: "LAST_7_DAYS",
      from: "2026-01-01",
      to: "2026-01-31",
    });
    expect(params.from).toBeUndefined();
    expect(params.to).toBeUndefined();
  });
});
