import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildStudentJourneyRows,
  finalSelectedStudentsByDrive,
  type PlacementReportFacts,
} from "@/lib/placement/reports-aggregate";
import {
  finalResultAllowsOffer,
  finalResultSyncForStageDecision,
  staffFinalResult,
} from "@/lib/placement/hiring-flow";
import { parsePlacementReportQuery } from "@/lib/placement/reports-query";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const DRIVE = "drive-1";
const STUDENT = "student-aarav";
const FS_DRAFT = "fs-draft";
const STAGE_APTITUDE = "stage-aptitude";

function facts(overrides: Partial<PlacementReportFacts> = {}): PlacementReportFacts {
  return {
    companies: [
      {
        id: "co-1",
        company_name: "Acme",
        status: "ACTIVE",
        institution_id: "inst-1",
      },
    ],
    drives: [
      {
        id: DRIVE,
        institution_id: "inst-1",
        company_id: "co-1",
        drive_code: "D1",
        title: "Drive",
        job_role: "Analyst",
        job_location: "Chennai",
        status: "IN_PROGRESS",
        drive_start_at: "2026-03-01T00:00:00Z",
        created_at: "2026-03-01T00:00:00Z",
        updated_at: "2026-03-01T00:00:00Z",
      },
    ],
    eligibilityGenerations: [{ drive_id: DRIVE, rule_version: 1 }],
    eligibilitySnapshots: [
      { drive_id: DRIVE, student_id: STUDENT, rule_version: 1, eligible: true },
    ],
    registrations: [{ drive_id: DRIVE, student_id: STUDENT, status: "REGISTERED" }],
    attendance: [{ drive_id: DRIVE, student_id: STUDENT, status: "PRESENT" }],
    finalSelectionHeaders: [{ id: FS_DRAFT, drive_id: DRIVE, status: "DRAFT" }],
    finalSelectionResults: [
      {
        final_selection_id: FS_DRAFT,
        drive_id: DRIVE,
        student_id: STUDENT,
        status: "SELECTED",
      },
    ],
    offers: [],
    joinings: [],
    students: [
      {
        id: STUDENT,
        institution_id: "inst-1",
        full_name: "Aarav Krishnan",
        register_number: "ALU-1",
      },
    ],
    assessmentResults: [],
    selectionDecisions: [
      {
        drive_id: DRIVE,
        student_id: STUDENT,
        stage_sequence: 1,
        stage_status: "OPEN",
        decision: "PROGRESSED",
      },
    ],
    ...overrides,
  };
}

describe("placement final result persistence across Aptitude navigation", () => {
  it("keeps Final Cleared after Aptitude navigation in staff operational views", () => {
    const saved = facts();
    // Final Result tab style: raw SELECTED under DRAFT is Cleared.
    expect(staffFinalResult("SELECTED")).toBe("Cleared");

    // Bug path: published journey hid draft finals → Pending on Aptitude.
    const publishedView = buildStudentJourneyRows(saved, parsePlacementReportQuery({}));
    expect(publishedView[0]?.final_selection).toBe("NONE");
    expect(staffFinalResult(publishedView[0]?.final_selection)).toBe("Pending");

    // Fixed path: operational journey used by Levels/Stages keeps Cleared.
    const aptitudeView = buildStudentJourneyRows(saved, parsePlacementReportQuery({}), {
      finalSelectionVisibility: "operational",
    });
    expect(aptitudeView[0]?.final_selection).toBe("SELECTED");
    expect(staffFinalResult(aptitudeView[0]?.final_selection)).toBe("Cleared");

    // Return / refresh: same operational read still Cleared (no mutation required).
    const afterReturn = buildStudentJourneyRows(saved, parsePlacementReportQuery({}), {
      finalSelectionVisibility: "operational",
    });
    expect(afterReturn[0]?.final_selection).toBe("SELECTED");
  });

  it("does not let stage PROGRESSED alone invent Final Cleared in published KPIs", () => {
    const stageOnly = facts({ finalSelectionResults: [] });
    const operational = buildStudentJourneyRows(stageOnly, parsePlacementReportQuery({}), {
      finalSelectionVisibility: "operational",
    });
    expect(operational[0]?.selection_summary).toBe("PROGRESSED");
    expect(operational[0]?.final_selection).toBe("NONE");
    expect(staffFinalResult(operational[0]?.final_selection)).toBe("Pending");
    expect(finalSelectedStudentsByDrive(stageOnly).get(DRIVE)?.has(STUDENT)).toBeFalsy();
  });

  it("keeps Not Cleared persistent under operational visibility", () => {
    const notCleared = facts({
      finalSelectionResults: [
        {
          final_selection_id: FS_DRAFT,
          drive_id: DRIVE,
          student_id: STUDENT,
          status: "NOT_SELECTED",
        },
      ],
    });
    const view = buildStudentJourneyRows(notCleared, parsePlacementReportQuery({}), {
      finalSelectionVisibility: "operational",
    });
    expect(view[0]?.final_selection).toBe("NOT_SELECTED");
    expect(staffFinalResult(view[0]?.final_selection)).toBe("Not Cleared");
  });

  it("keeps Pending until a final decision exists", () => {
    const pending = facts({ finalSelectionResults: [] });
    const view = buildStudentJourneyRows(pending, parsePlacementReportQuery({}), {
      finalSelectionVisibility: "operational",
    });
    expect(view[0]?.final_selection).toBe("NONE");
    expect(staffFinalResult(view[0]?.final_selection)).toBe("Pending");
  });

  it("preserves offer eligibility rules for SELECTED only", () => {
    expect(finalResultAllowsOffer("SELECTED")).toBe(true);
    expect(finalResultAllowsOffer("NOT_SELECTED")).toBe(false);
    expect(finalResultAllowsOffer("NONE")).toBe(false);
    expect(finalResultAllowsOffer(null)).toBe(false);
  });

  it("does not treat mid-pipeline stage updates as final sync", () => {
    expect(
      finalResultSyncForStageDecision({
        stageId: "stage-1",
        nextDecision: "PROGRESSED",
        stages: [
          { id: "stage-1", sequenceNo: 1, status: "OPEN" },
          { id: "stage-2", sequenceNo: 2, status: "DRAFT" },
        ],
      }),
    ).toBe("none");
  });

  it("wires Aptitude / Registrations staff pages to operational final visibility", () => {
    const stages = read("src/app/(protected)/placements/drives/[driveId]/selection-stages/page.tsx");
    const registrations = read("src/app/(protected)/placements/drives/[driveId]/registrations/page.tsx");
    expect(stages).toContain('finalSelectionVisibility: "operational"');
    expect(registrations).toContain('finalSelectionVisibility: "operational"');
    expect(read("src/components/placement/selection-stage-workspace.tsx")).toContain("staffFinalResult");
  });

  it("keeps reports/export collection default publish-gated", () => {
    const reports = read("src/server/services/placement/reports.ts");
    expect(reports).toContain('options?.finalSelectionVisibility ?? "published"');
  });

  it("does not confuse zero-stage auto-clear rules with Aptitude navigation", () => {
    // Zero-stage / last-stage auto-clear remains last-stage-only.
    expect(
      finalResultSyncForStageDecision({
        stageId: STAGE_APTITUDE,
        nextDecision: "PROGRESSED",
        stages: [{ id: STAGE_APTITUDE, sequenceNo: 1, status: "OPEN" }],
      }),
    ).toBe("set-cleared");
    expect(
      finalResultSyncForStageDecision({
        stageId: STAGE_APTITUDE,
        nextDecision: "PENDING",
        stages: [{ id: STAGE_APTITUDE, sequenceNo: 1, status: "OPEN" }],
      }),
    ).toBe("revert-auto-cleared");
  });
});
