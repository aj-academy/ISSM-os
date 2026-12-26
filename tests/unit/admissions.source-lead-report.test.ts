import { describe, expect, it } from "vitest";
import {
  SOURCE_LEAD_SUMMARY_COLUMNS,
  aggregateCallsByLead,
  formatCompleteCallHistory,
  formatLeadFeedback,
  summarizeSourceLeads,
} from "@/lib/admissions/source-lead-report";
import {
  sanitizeSpreadsheetText,
  spreadsheetMobileText,
} from "@/lib/admissions/spreadsheet-safe";
import {
  parseReportingFilters,
  reportingFiltersToParams,
  resolveCallActivityDateRange,
  resolveSourceFilterCodes,
} from "@/lib/admissions/reporting-filters";
import { readFileSync } from "node:fs";
import path from "node:path";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("source-wise lead report helpers", () => {
  it("selects the latest recorded call and counts every attempt", () => {
    const aggregates = aggregateCallsByLead([
      {
        id: "a",
        leadId: "lead-1",
        outcome: "NO_ANSWER",
        remarks: "First attempt",
        calledAt: "2026-12-01T10:00:00.000Z",
        staffUserId: "u1",
      },
      {
        id: "b",
        leadId: "lead-1",
        outcome: "INTERESTED",
        remarks: "Wants brochure",
        calledAt: "2026-12-02T10:00:00.000Z",
        staffUserId: "u2",
      },
    ]);
    const lead = aggregates.get("lead-1");
    expect(lead?.attemptCount).toBe(2);
    expect(lead?.latest?.outcome).toBe("INTERESTED");
    expect(formatLeadFeedback(lead?.latest ?? null)).toBe("Interested · Wants brochure");
    expect(formatLeadFeedback(null)).toBe("Not Contacted");

    const history = formatCompleteCallHistory(
      [
        {
          id: "a",
          leadId: "lead-1",
          outcome: "NO_ANSWER",
          remarks: "First attempt",
          calledAt: "2026-12-01T10:00:00.000Z",
          staffUserId: "u1",
        },
        {
          id: "b",
          leadId: "lead-1",
          outcome: "INTERESTED",
          remarks: "Wants brochure",
          calledAt: "2026-12-02T10:00:00.000Z",
          staffUserId: "u2",
        },
      ],
      (iso) => iso.slice(0, 10),
      new Map([
        ["u1", "Asha"],
        ["u2", "Vikram"],
      ]),
    );
    expect(history).toBe(
      "2026-12-02 · Interested (Vikram): Wants brochure | 2026-12-01 · No Answer (Asha): First attempt",
    );
    expect(formatCompleteCallHistory([], (iso) => iso)).toBe("Not Contacted");
    expect(SOURCE_LEAD_SUMMARY_COLUMNS.map((c) => c.key)).toContain("completeCallHistory");
  });

  it("computes summary counts from recorded statuses rather than placeholders", () => {
    const counts = summarizeSourceLeads([
      {
        leadStatus: "NEW",
        nextFollowUpAt: null,
        applicationStatus: null,
        attemptCount: 0,
        latestOutcome: null,
      },
      {
        leadStatus: "FOLLOW_UP",
        nextFollowUpAt: "2026-12-20T10:00:00.000Z",
        applicationStatus: "SUBMITTED",
        attemptCount: 3,
        latestOutcome: "INTERESTED",
      },
      {
        leadStatus: "NOT_INTERESTED",
        nextFollowUpAt: null,
        applicationStatus: null,
        attemptCount: 1,
        latestOutcome: "NOT_INTERESTED",
      },
    ]);
    expect(counts).toEqual({
      totalLeads: 3,
      contactedLeads: 2,
      notContactedLeads: 1,
      interestedLeads: 1,
      notInterestedLeads: 1,
      followUpPending: 1,
      applicationsSubmitted: 1,
      totalCallAttempts: 4,
    });
  });
});

describe("spreadsheet export safety", () => {
  it("neutralizes formula prefixes and keeps mobile numbers as text", () => {
    expect(sanitizeSpreadsheetText("=CMD()")).toBe("'=CMD()");
    expect(sanitizeSpreadsheetText("+919876543210")).toBe("'+919876543210");
    expect(spreadsheetMobileText("09876543210")).toBe("09876543210");
  });
});

describe("source-wise lead filters", () => {
  it("parses multi-source, call status, contacted state and distinct date windows", () => {
    const filters = parseReportingFilters({
      sources: "WEBSITE,SHIKSHA",
      callStatus: "interested",
      contactedState: "CONTACTED",
      callDatePreset: "LAST_7_DAYS",
      page: "2",
      pageSize: "25",
    });
    expect(resolveSourceFilterCodes(filters)).toEqual(["WEBSITE", "SHIKSHA"]);
    expect(filters.callStatus).toBe("INTERESTED");
    expect(filters.contactedState).toBe("CONTACTED");
    expect(filters.callDatePreset).toBe("LAST_7_DAYS");
    expect(filters.page).toBe(2);
    expect(filters.pageSize).toBe(25);
    expect(resolveCallActivityDateRange(filters, new Date("2026-12-19T00:00:00.000Z"))).not.toBeNull();
    const params = reportingFiltersToParams(filters);
    expect(params.sources).toBe("WEBSITE,SHIKSHA");
    expect(params.callDatePreset).toBe("LAST_7_DAYS");
    expect(params.page).toBe("2");
  });
});

describe("source-wise lead report wiring", () => {
  it("registers SOURCE_LEAD on the existing reports page and export route", () => {
    const reporting = read("src/server/services/admissions/reporting/index.ts");
    const sourceLead = read("src/server/services/admissions/reporting/source-lead.ts");
    const exportRoute = read("src/app/(protected)/admissions/reports/export/route.ts");
    const workspace = read("src/components/admissions/reports-workspace.tsx");
    expect(reporting).toContain('"SOURCE_LEAD"');
    expect(reporting).toContain("Source-wise Lead Report");
    expect(sourceLead).toContain("requireAdmissionsReportsViewer");
    expect(sourceLead).toContain("loadServiceLeadReadAccess");
    expect(sourceLead).toContain("You can only view your own report.");
    expect(sourceLead).toContain("resolveCounsellorScope");
    expect(sourceLead).toContain("applyScopeFilter");
    expect(sourceLead).toContain("canUseFastPaginatedPath");
    expect(sourceLead).toContain("CALL_RANGE_SCAN_THRESHOLD");
    expect(sourceLead).toContain("invalidateSourceLeadReportCache");
    expect(sourceLead).toContain("admission_lead_calls");
    expect(exportRoute).toContain("exportSourceLeadWorkbook");
    expect(exportRoute).toContain("exportSourceLeadCsv");
    expect(exportRoute).toContain("guardAdmissionsReportsRoute");
    expect(workspace).toContain("SOURCE_LEAD");
    expect(workspace).toContain("Lead Summary CSV");
    expect(workspace).toContain("Detailed Call History CSV");
    expect(workspace).toContain("View history (");
    expect(workspace).toContain("Rows per page");
    expect(workspace).toContain("matching leads");
  });
});
