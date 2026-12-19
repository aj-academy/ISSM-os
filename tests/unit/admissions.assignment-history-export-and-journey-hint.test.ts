import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  ASSIGNMENT_HISTORY_CSV_HEADERS,
  assignmentHistoryExportFilename,
  buildAssignmentHistoryCsv,
  safeAssignmentHistoryCsvCell,
} from "@/lib/admissions/assignment-history-export";
import { extractLatestReassignmentHint } from "@/lib/admissions/lead-journey-hint";
import type { AdmissionLeadAssignmentEvent } from "@/types/admissions";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function makeEvent(overrides: Partial<AdmissionLeadAssignmentEvent> = {}): AdmissionLeadAssignmentEvent {
  return {
    id: "evt-1",
    institution_id: "inst-1",
    lead_id: "lead-1",
    event_type: "LEAD_ASSIGNED",
    previous_owner_user_id: null,
    new_owner_user_id: "user-a",
    assignment_mode: "MANUAL",
    reason: "Initial assignment",
    import_batch_id: null,
    operation_batch_id: "batch-1234",
    admin_remarks: null,
    expected_previous_owner_user_id: null,
    performed_by: "admin-1",
    performed_at: "2026-11-18T05:00:00.000Z",
    performed_by_name: "QA Admissions Admin PR342",
    previous_owner_name: null,
    new_owner_name: "QA Counsellor A PR342",
    lead_number: "ISSM-LEAD-2026-000007",
    lead_name: "QA Test",
    ...overrides,
  };
}

describe("assignment history CSV export", () => {
  it("neutralizes spreadsheet formula prefixes", () => {
    expect(safeAssignmentHistoryCsvCell("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    expect(safeAssignmentHistoryCsvCell("+1+1")).toBe("'+1+1");
    expect(safeAssignmentHistoryCsvCell("-100")).toBe("'-100");
    expect(safeAssignmentHistoryCsvCell("@SUM(A1:A2)")).toBe("'@SUM(A1:A2)");
    expect(safeAssignmentHistoryCsvCell("Workload balancing")).toBe("Workload balancing");
    expect(safeAssignmentHistoryCsvCell(null)).toBe("");
  });

  it("serializes UTF-8 BOM CSV with headers, initial assignment, and reassignment rows", () => {
    const csv = buildAssignmentHistoryCsv(
      [
        makeEvent({
          id: "evt-2",
          event_type: "LEAD_REASSIGNED",
          previous_owner_user_id: "user-a",
          previous_owner_name: "QA Counsellor A PR342",
          new_owner_user_id: "user-b",
          new_owner_name: "QA Counsellor B PR342",
          reason: "=Formula reason",
          admin_remarks: "Handover completed",
          operation_batch_id: "batch-9999",
        }),
        makeEvent({ id: "evt-1" }),
      ],
      "Asia/Kolkata",
    );

    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.slice(1).trim().split(/\r?\n/);
    expect(lines[0]).toBe(ASSIGNMENT_HISTORY_CSV_HEADERS.join(","));
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain("ISSM-LEAD-2026-000007");
    expect(lines[1]).toContain("Reassignment");
    expect(lines[1]).toContain("QA Counsellor A PR342");
    expect(lines[1]).toContain("QA Counsellor B PR342");
    expect(lines[1]).toContain("'=Formula reason");
    expect(lines[1]).toContain("Handover completed");
    expect(lines[1]).toContain("batch-9999");
    expect(lines[2]).toContain("Initial Assignment");
    expect(assignmentHistoryExportFilename(new Date("2026-11-18T05:30:00.000Z"))).toMatch(
      /^lead-assignment-history-\d{8}-\d{4}\.csv$/,
    );
  });

  it("gates export route behind requireAdmissionsLeadOpsManager and wires button in Leads workspace", () => {
    const route = read("src/app/(protected)/admissions/leads/assignment-history/export/route.ts");
    const workspace = read("src/components/admissions/leads-workspace.tsx");
    const historyPanel = read("src/components/admissions/lead-reassignment-history-panel.tsx");

    expect(route).toContain("requireAdmissionsLeadOpsManager");
    expect(route).toContain("listRecentAssignmentHistory");
    expect(route).toContain("buildAssignmentHistoryCsv");
    expect(route).toContain("text/csv; charset=utf-8");
    expect(route).toContain("no-store");
    expect(workspace).toContain("LeadReassignmentHistoryPanel");
    expect(historyPanel).toContain("/admissions/leads/assignment-history/export");
    expect(historyPanel).toContain("Export CSV");
  });
});

describe("previous counsellor hint in Lead Journey", () => {
  it("returns null when a lead has no reassignment history", () => {
    expect(extractLatestReassignmentHint([])).toBeNull();
    expect(extractLatestReassignmentHint([makeEvent({ event_type: "LEAD_ASSIGNED" })])).toBeNull();
  });

  it("picks the latest reassignment and never leaks raw UUIDs when directory name is hidden by RLS", () => {
    const older = makeEvent({
      id: "evt-old",
      event_type: "LEAD_REASSIGNED",
      previous_owner_user_id: "user-x",
      previous_owner_name: "Older Counsellor",
      new_owner_user_id: "user-a",
      new_owner_name: "QA Counsellor A PR342",
      reason: "Earlier move",
      performed_at: "2026-11-17T05:00:00.000Z",
    });
    const newer = makeEvent({
      id: "evt-new",
      event_type: "LEAD_REASSIGNED",
      previous_owner_user_id: "user-a",
      previous_owner_name: "QA Counsellor A PR342",
      new_owner_user_id: "user-b",
      new_owner_name: "QA Counsellor B PR342",
      reason: "Portfolio rebalance",
      performed_at: "2026-11-18T05:00:00.000Z",
    });

    const namedHint = extractLatestReassignmentHint([older, newer]);
    expect(namedHint).toMatchObject({
      previousCounsellorName: "QA Counsellor A PR342",
      isNamed: true,
      reason: "Portfolio rebalance",
      performedAt: "2026-11-18T05:00:00.000Z",
    });

    const rlsHiddenHint = extractLatestReassignmentHint([
      makeEvent({
        id: "evt-rls",
        event_type: "LEAD_REASSIGNED",
        previous_owner_user_id: "df024234-4bb1-4791-b651-06e02b696a0c",
        previous_owner_name: null,
        new_owner_user_id: "ff02ba03-2ec2-4dd3-aa4f-6244bd8ae6b6",
        new_owner_name: "QA Counsellor B PR342",
        reason: "Transferred to B",
      }),
    ]);
    expect(rlsHiddenHint).toMatchObject({
      previousCounsellorName: "another counsellor",
      isNamed: false,
      reason: "Transferred to B",
    });
    expect(rlsHiddenHint?.previousCounsellorName).not.toContain("df024234");
  });

  it("renders the previous counsellor hint in both Lead Journey surfaces", () => {
    const preview = read("src/components/admissions/lead-admission-journey-preview.tsx");
    const crm = read("src/components/admissions/lead-crm-workspace.tsx");
    const drawer = read("src/components/admissions/lead-workspace-drawer.tsx");
    const leadsPage = read("src/app/(protected)/admissions/leads/page.tsx");

    expect(preview).toContain("Previously handled by");
    expect(preview).toContain("lead-journey-previous-counsellor-hint");
    expect(crm).toContain("extractLatestReassignmentHint(assignmentEvents)");
    expect(crm).toContain("previousCounsellorHint={previousCounsellorHint}");
    expect(drawer).toContain("extractLatestReassignmentHint(assignmentEvents)");
    expect(drawer).toContain("Previously handled by");
    expect(drawer).toContain("drawer-journey-previous-counsellor-hint");
    const desk = read("src/server/services/admissions/lead-workspace-desk.ts");
    expect(leadsPage).toContain("loadLeadWorkspaceDeskData(deskId");
    expect(leadsPage).toContain("listRecentAssignmentHistory");
    expect(desk).toContain("listAssignmentEvents(leadId)");
  });
});
