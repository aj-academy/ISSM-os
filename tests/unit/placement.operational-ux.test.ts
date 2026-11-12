import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("placement UI-2 operational workflow UX contracts", () => {
  it("eligibility presents rules, snapshot, and results sections with counts", () => {
    const workspace = read("src/components/placement/eligibility-workspace.tsx");
    const form = read("src/components/placement/eligibility-form.tsx");
    const page = read("src/app/(protected)/placements/drives/[driveId]/eligibility/page.tsx");
    const driveNav = read("src/lib/placement/drive-workspace-nav.ts");
    expect(page).not.toContain('title="Candidate Pool"');
    expect(page).toContain("DriveWorkspaceChrome");
    expect(page).toContain("EligibilityWorkspace");
    expect(driveNav).toContain("Candidate Pool");
    expect(workspace).toMatch(/Snapshot/i);
    expect(workspace).toContain("eligible_count");
    expect(workspace).toContain("not_eligible_count");
    expect(workspace).toContain("PlacementEmptyState");
    expect(workspace).toContain("router.replace");
    expect(workspace).not.toContain("window.location");
    expect(form).toContain("programmeIds");
    expect(form).not.toContain("CGPA and backlogs are not available here.");
  });

  it("registration shows monitoring summary and status badges without Super Admin copy", () => {
    const workspace = read("src/components/placement/registration-workspace.tsx");
    expect(workspace).toContain("PlacementRegistrationStatusBadge");
    expect(workspace).toContain("PlacementSummaryStats");
    expect(workspace).toContain("PlacementEmptyState");
    expect(workspace).not.toContain("Super Admin");
    expect(workspace).toContain("Participating");
  });

  it("attendance explains lifecycle gating and correction reason requirement", () => {
    const workspace = read("src/components/placement/attendance-workspace.tsx");
    expect(workspace).toContain("IN_PROGRESS");
    expect(workspace).toMatch(/In progress|not available|unavailable/i);
    expect(workspace).toContain("PlacementAttendanceStatusBadge");
    expect(workspace).toMatch(/Mark Present|Present/);
    expect(workspace).toMatch(/Mark Absent|Absent/);
    expect(workspace).toMatch(/Correct/);
    expect(workspace).toMatch(/reason/i);
    expect(workspace).toContain("PlacementEmptyState");
  });

  it("assessment uses progressive create, Head publish, and Coordinator explanation", () => {
    const workspace = read("src/components/placement/assessment-workspace.tsx");
    expect(workspace).toMatch(/showCreate|Create assessment/i);
    expect(workspace).toContain("canPublish");
    expect(workspace).toContain("Final publication to students requires Placement Head.");
    expect(workspace).toContain("PlacementAssessmentStatusBadge");
    expect(workspace).toContain("PlacementAssessmentOutcomeBadge");
    expect(workspace).toContain("PlacementEmptyState");
    expect(workspace).not.toMatch(/score\s*===\s*0[\s\S]{0,80}absent/i);
    expect(workspace).not.toContain("Interview");
  });

  it("selection renders dynamic pipeline, GD, sources, decisions, and publish messaging", () => {
    const workspace = read("src/components/placement/selection-stage-workspace.tsx");
    expect(workspace).toContain("sequence_no");
    expect(workspace).toContain("Record Results");
    expect(workspace).toContain("Add Stage");
    expect(workspace).toContain("GROUP_DISCUSSION");
    expect(workspace).toContain("gd_group_code");
    expect(workspace).toContain("PLACEMENT_SELECTION_CANDIDATE_SOURCE_LABELS");
    expect(workspace).toContain("selectionDecisionLabelForStage");
    expect(workspace).toContain("PREVIOUS_STAGE");
    expect(workspace).toContain("canPublish");
    expect(workspace).toContain("Final publication to students requires Placement Head.");
    expect(workspace).toContain("PlacementEmptyState");
    expect(workspace).not.toMatch(/interview scheduling|meeting link|reschedul/i);
    expect(workspace).not.toContain("Interview tab");
  });

  it("shared Placement UI helpers remain Placement-owned", () => {
    const ui = read("src/components/placement/placement-ui.tsx");
    const badge = read("src/components/placement/placement-status-badge.tsx");
    expect(ui).toContain("PlacementEmptyState");
    expect(ui).toContain("PlacementSummaryStats");
    expect(badge).toContain("PlacementRegistrationStatusBadge");
    expect(badge).toContain("PlacementAttendanceStatusBadge");
    expect(badge).toContain("PlacementAssessmentOutcomeBadge");
  });
});
