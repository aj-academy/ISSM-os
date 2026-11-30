import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ADMISSION_DATE_RANGE_PRESETS,
  resolveDateRangePreset,
} from "@/lib/admissions/date-range-presets";
import {
  parseReportingFilters,
  reportingFiltersToParams,
  resolveReportingDateRange,
} from "@/lib/admissions/reporting-filters";

const ROOT = path.resolve(__dirname, "../..");

function read(rel: string) {
  return readFileSync(path.join(ROOT, rel), "utf8");
}

describe("admissions premium filter system — components", () => {
  it("exports the reusable filter ecosystem from admissions/ui", () => {
    const index = read("src/components/admissions/ui/index.ts");
    for (const name of [
      "AdmissionsFilterPanel",
      "AdmissionsFilterTrigger",
      "AdmissionsFilterSection",
      "AdmissionsFilterSelect",
      "AdmissionsFilterSearchableSelect",
      "AdmissionsFilterMultiSelect",
      "AdmissionsFilterDateRange",
      "AdmissionsFilterChips",
      "AdmissionsFilterSearch",
      "useFilterDraft",
    ]) {
      expect(index).toContain(name);
    }
  });

  it("ships filter primitives under ui/filters", () => {
    for (const file of [
      "filter-trigger.tsx",
      "filter-section.tsx",
      "filter-select.tsx",
      "filter-searchable-select.tsx",
      "filter-multi-select.tsx",
      "filter-date-range.tsx",
      "filter-chips.tsx",
      "filter-search.tsx",
      "use-filter-draft.ts",
    ]) {
      expect(read(`src/components/admissions/ui/filters/${file}`).length).toBeGreaterThan(40);
    }
  });

  it("FilterPanel supports draft cancel, apply, reset and drawer variant", () => {
    const panel = read("src/components/admissions/ui/filter-panel.tsx");
    expect(panel).toContain("desktopVariant");
    expect(panel).toContain("onCancel");
    expect(panel).toContain('role="dialog"');
    expect(panel).toContain("Escape");
    expect(panel).toContain("safe-area-inset-bottom");
  });
});

describe("admissions premium filter system — live modules", () => {
  it("Lead Desk uses Queue/date bar with Filters trigger + panel", () => {
    const leads = read("src/components/admissions/leads-workspace.tsx");
    expect(leads).toContain("AdmissionsLeadsFilterPanel");
    expect(leads).toContain("AdmissionsFilterTrigger");
    expect(leads).toContain("filtersOpen");
    expect(leads).toContain("LeadDeskDateRangeBar");
    expect(leads).toContain("LeadDeskDataTable");
    expect(leads).not.toContain("DataTable search and page size are in the table toolbar below");
    expect(leads).not.toContain('name="createdPreset"');
    expect(leads).toContain("assignedToUserId");
    expect(leads).toContain("createdPreset");
  });

  it("Lead Desk filter panel preserves authorized field set without date ranges", () => {
    const panel = read("src/components/admissions/leads-filter-panel.tsx");
    for (const field of [
      "status",
      "source",
      "closingSource",
      "journey",
      "followUpDue",
      "assignedToUserId",
      "programmeId",
      "campaign",
    ]) {
      expect(panel).toContain(field);
    }
    expect(panel).not.toContain("AdmissionsFilterDateRange");
    expect(panel).not.toContain("Created date");
    expect(panel).not.toContain("Import date");
    expect(panel).not.toContain("Last activity date");
    expect(panel).not.toContain("Next follow-up date");
    expect(panel).toContain("useFilterDraft");
    expect(panel).toContain('desktopVariant="drawer"');
  });

  it("Reports uses filter panel, chips, employee selector and export scope", () => {
    const reports = read("src/components/admissions/reports-workspace.tsx");
    expect(reports).toContain("AdmissionsReportsFilterPanel");
    expect(reports).toContain("AdmissionsFilterTrigger");
    expect(reports).toContain("AdmissionsFilterChips");
    expect(reports).toContain("exportHref");
    expect(reports).toContain("canViewTeamReports");
    expect(reports).not.toContain('name="datePreset"');
  });

  it("Reports filter panel keeps counsellor scope gated", () => {
    const panel = read("src/components/admissions/reports-filter-panel.tsx");
    expect(panel).toContain("canViewTeamReports");
    expect(panel).toContain("counsellorUserIds");
    expect(panel).toContain("AdmissionsFilterMultiSelect");
    expect(panel).toContain("AdmissionsFilterDateRange");
    expect(panel).toContain("AdmissionsFilterSearchableSelect");
  });

  it("Offers validates third-module reuse of shared filters", () => {
    const offers = read("src/components/admissions/offers-workspace.tsx");
    expect(offers).toContain("AdmissionsFilterPanel");
    expect(offers).toContain("AdmissionsFilterSearch");
    expect(offers).toContain("AdmissionsFilterChips");
    expect(offers).toContain("useFilterDraft");
    expect(offers).toContain("expiringSoon");
  });
});

describe("admissions premium filter system — date semantics", () => {
  const NOW = new Date("2026-06-15T12:00:00.000Z");

  it("preserves Lead Desk date presets including CUSTOM", () => {
    expect(ADMISSION_DATE_RANGE_PRESETS).toContain("TODAY");
    expect(ADMISSION_DATE_RANGE_PRESETS).toContain("CUSTOM");
    expect(ADMISSION_DATE_RANGE_PRESETS).toContain("LAST_2_MONTHS");
    expect(ADMISSION_DATE_RANGE_PRESETS).toContain("LAST_3_MONTHS");
    const custom = resolveDateRangePreset("CUSTOM", "2026-01-01", "2026-01-05", NOW, "UTC");
    expect(custom.from).toBe("2026-01-01T00:00:00.000Z");
    expect(custom.to).toBe("2026-01-05T23:59:59.999Z");
    const twoMonths = resolveDateRangePreset("LAST_2_MONTHS", null, null, NOW, "UTC");
    expect(twoMonths.from).toBe("2026-05-01T00:00:00.000Z");
    const threeMonths = resolveDateRangePreset("LAST_3_MONTHS", null, null, NOW, "UTC");
    expect(threeMonths.from).toBe("2026-04-01T00:00:00.000Z");
  });

  it("preserves Reports date preset URL round-trip", () => {
    const counsellorUserId = "11111111-1111-4111-8111-111111111111";
    const parsed = parseReportingFilters({
      datePreset: "CUSTOM",
      from: "2026-02-01",
      to: "2026-02-10",
      counsellorUserId,
    });
    expect(parsed.datePreset).toBe("CUSTOM");
    expect(parsed.counsellorUserId).toBe(counsellorUserId);
    const params = reportingFiltersToParams(parsed);
    expect(params.datePreset).toBe("CUSTOM");
    expect(params.from).toBe("2026-02-01");
    expect(params.counsellorUserId).toBe(counsellorUserId);
  });

  it("Reports Asia/Kolkata day bounds stay institution-local", () => {
    const range = resolveReportingDateRange(
      { datePreset: "TODAY", from: null, to: null },
      NOW,
      "Asia/Kolkata",
    );
    expect(range.fromIso).toBeTruthy();
    expect(range.toIso).toBeTruthy();
    expect(range.fromIso! < range.toIso!).toBe(true);
  });
});
