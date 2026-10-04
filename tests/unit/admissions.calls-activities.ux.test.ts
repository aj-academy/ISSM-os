import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildCallsSummary } from "@/lib/admissions/calls-summary";
import { admissionCallsListQuerySchema } from "@/lib/validation/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const workspace = read("src/components/admissions/calls-workspace.tsx");
const multiSelect = read("src/components/admissions/calls-multi-select.tsx");
const page = read("src/app/(protected)/admissions/calls/page.tsx");
const service = read("src/server/services/admissions/lead-calls.ts");

describe("admissions calls activities UX", () => {
  it("parses multi counsellor/outcome, date preset, search and pagination", () => {
    const parsed = admissionCallsListQuerySchema.parse({
      scope: "TEAM",
      counsellorIds: "11111111-1111-4111-8111-111111111111,22222222-2222-4222-8222-222222222222",
      outcomes: "CONNECTED,CALLBACK_REQUESTED",
      datePreset: "LAST_7_DAYS",
      search: "Ravi",
      page: "2",
      pageSize: "50",
    });
    expect(parsed.scope).toBe("TEAM");
    expect(parsed.counsellorIds).toHaveLength(2);
    expect(parsed.outcomes).toEqual(["CONNECTED", "CALLBACK_REQUESTED"]);
    expect(parsed.datePreset).toBe("LAST_7_DAYS");
    expect(parsed.search).toBe("Ravi");
    expect(parsed.page).toBe(2);
    expect(parsed.pageSize).toBe(50);
  });

  it("keeps MY scope counsellor-agnostic in URL parsing defaults", () => {
    const parsed = admissionCallsListQuerySchema.parse({
      scope: "MY",
      counsellorIds: "11111111-1111-4111-8111-111111111111",
    });
    expect(parsed.scope).toBe("MY");
    // Service ignores counsellorIds for MY; schema still parses them.
    expect(parsed.counsellorIds).toHaveLength(1);
  });

  it("builds filter-consistent KPI summary from call rows", () => {
    const summary = buildCallsSummary([
      {
        outcome: "CONNECTED",
        duration_seconds: 120,
        lead_id: "l1",
        staff_user_id: "s1",
        staff_name: "Jai",
        called_at: "2026-10-01T10:00:00.000Z",
      },
      {
        outcome: "CALLBACK_REQUESTED",
        duration_seconds: null,
        lead_id: "l2",
        staff_user_id: "s1",
        staff_name: "Jai",
        called_at: "2026-10-01T11:00:00.000Z",
      },
      {
        outcome: "NO_ANSWER",
        duration_seconds: 30,
        lead_id: "l1",
        staff_user_id: "s2",
        staff_name: "Priya",
        called_at: "2026-10-02T09:00:00.000Z",
      },
    ]);
    expect(summary.totalCalls).toBe(3);
    expect(summary.connected).toBe(1);
    expect(summary.callbackRequired).toBe(1);
    expect(summary.uniqueLeads).toBe(2);
    expect(summary.averageDurationSeconds).toBe(75);
    expect(summary.counsellorStats).toHaveLength(2);
    expect(summary.dailyTrend).toHaveLength(2);
  });

  it("wires multi-select counsellor/outcome filters and premium surface", () => {
    expect(multiSelect).toContain("Select All");
    expect(multiSelect).toContain("Clear All");
    expect(multiSelect).toContain("aria-multiselectable");
    expect(workspace).toContain("CallsMultiSelect");
    expect(workspace).toContain("counsellorIds");
    expect(workspace).toContain("outcomes");
    expect(workspace).toContain("My Calls");
    expect(workspace).toContain("Team Calls");
    expect(workspace).toContain("Outcome Distribution");
    expect(workspace).toContain("Counsellor Activity");
    expect(workspace).toContain("Call Activity Trend");
    expect(workspace).toContain("Open Lead");
    expect(workspace).toContain("Log Again");
    expect(workspace).toContain("md:hidden");
    expect(workspace).toContain("Clear Filters");
    expect(workspace).toContain("Lead Command Desk");
  });

  it("keeps server-side TEAM authorization and MY counsellor lock", () => {
    expect(service).toContain('query.scope === "TEAM" && !ctx.canManageLeadOps');
    expect(service).toContain("counsellorIds: []");
    expect(service).toContain('.in("staff_user_id", query.counsellorIds)');
    expect(service).toContain('.in("outcome", query.outcomes)');
    expect(service).toContain("resolveDateRangePreset");
    expect(service).toContain(".range(from, to)");
    expect(page).toContain("admissionCallsListQuerySchema");
    expect(page).toContain("canManageLeadOps");
  });
});
