import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DRIVE_WORKSPACE_TABS,
  driveWorkspaceHref,
} from "@/lib/placement/drive-workspace-nav";
import { placementDriveChildPaths } from "@/lib/placement/paths";
import {
  canManagePlacementInterviews,
  canPublishPlacementSelectionResults,
} from "@/server/authz/placement";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const pagePath = "src/app/(protected)/placements/drives/[driveId]/interviews/page.tsx";
const workspacePath = "src/components/placement/interview-workspace.tsx";
const actions = read("src/server/actions/placement.ts");

describe("placement interview staff workspace UI (Phase 8 Step 2)", () => {
  it("adds Interviews to drive workspace nav and path helpers", () => {
    expect(DRIVE_WORKSPACE_TABS.some((tab) => tab.key === "interviews")).toBe(true);
    expect(driveWorkspaceHref("drive-1", "interviews")).toBe(
      "/placements/drives/drive-1/interviews",
    );
    expect(placementDriveChildPaths("drive-1", "interviews")).toEqual([
      "/academics/admin/placement/drives/drive-1/interviews",
      "/placements/drives/drive-1/interviews",
    ]);
  });

  it("protects the interviews route for Placement Head and Coordinator only", () => {
    expect(existsSync(path.resolve(process.cwd(), pagePath))).toBe(true);
    const page = read(pagePath);
    expect(page).toContain('guardModuleRoleRoute("PLACEMENTS"');
    expect(page).toContain("PLACEMENT_COORDINATOR");
    expect(page).toContain("MODULE_ADMIN");
    expect(page).toContain("GLOBAL_SUPER_ADMIN");
    expect(page).not.toContain('"STUDENT"');
    expect(page).toContain('activeTab="interviews"');
    expect(page).toContain("InterviewWorkspace");
    expect(canManagePlacementInterviews(["MODULE_ADMIN"])).toBe(true);
    expect(canManagePlacementInterviews(["PLACEMENT_COORDINATOR"])).toBe(true);
    expect(canManagePlacementInterviews(["STUDENT"])).toBe(false);
  });

  it("loads real P7 stages and P8 session/appointment services", () => {
    const page = read(pagePath);
    expect(page).toContain("listPlacementSelectionStagesForDrive");
    expect(page).toContain("listPlacementSelectionCandidates");
    expect(page).toContain("listPlacementSelectionDecisions");
    expect(page).toContain("listPlacementInterviewSessions");
    expect(page).toContain("listPlacementInterviewPanelists");
    expect(page).toContain("listPlacementInterviewAppointments");
    expect(page).not.toContain("fake");
    expect(page).not.toContain("mockCandidates");
  });

  it("uses Academics-aligned Placement workspace primitives without copying Academics logic", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("IssmDataTable");
    expect(workspace).toContain("issm-placements-directory");
    expect(workspace).not.toContain("<PlacementTable");
    expect(workspace).toContain("PlacementModal");
    expect(workspace).toContain("PlacementEmptyState");
    expect(workspace).toContain("PlacementFeedback");
    expect(workspace).toContain("academic-filter-row");
    expect(workspace).toContain("size=\"compact\"");
    expect(workspace).not.toContain("createAcademicYear");
    expect(workspace).not.toContain("AcademicWorkspace");
    expect(workspace).not.toContain("faculty_assignments");
  });

  it("keeps session, panel, scheduling, attendance, and feedback on real backend actions", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("createPlacementInterviewSessionAction");
    expect(workspace).toContain("transitionPlacementInterviewSessionAction");
    expect(workspace).toContain("upsertPlacementInterviewPanelistAction");
    expect(workspace).toContain("schedulePlacementInterviewAppointmentAction");
    expect(workspace).toContain("bulkSchedulePlacementInterviewAppointmentsAction");
    expect(workspace).toContain("reschedulePlacementInterviewAppointmentAction");
    expect(workspace).toContain("markPlacementInterviewAttendanceAction");
    expect(workspace).toContain("correctPlacementInterviewAttendanceAction");
    expect(workspace).toContain("upsertPlacementInterviewFeedbackAction");
    expect(actions).toContain("createPlacementInterviewSession");
    expect(actions).toContain("reschedulePlacementInterviewAppointment");
    expect(workspace).not.toContain("markPlacementDriveAttendance");
    expect(workspace).not.toContain("markPlacementDriveAttendanceAction");
  });

  it("schedules only from P7 candidate pool and separates recommendation from P7 decision", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("isInterviewCandidateSchedulable");
    expect(workspace).toContain("schedulableCandidates");
    expect(workspace).toContain("hiring round");
    expect(workspace).toContain("Open selection decisions");
    expect(workspace).toContain("Interview recommendation ≠ selection decision");
    expect(workspace).toContain("PLACEMENT_INTERVIEW_RECOMMENDATIONS");
    expect(workspace).not.toContain("upsertPlacementSelectionDecisionAction");
    expect(workspace).not.toContain("transitionPlacementSelectionStageAction");
    expect(canPublishPlacementSelectionResults(["PLACEMENT_COORDINATOR"])).toBe(false);
  });

  it("uses interview attendance wording and atomic reschedule UX", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("Interview attendance");
    expect(workspace).toContain("Correct interview attendance");
    expect(workspace).toContain("Drive attendance is not changed");
    expect(workspace).toContain("reschedulePlacementInterviewAppointmentAction");
    expect(workspace).toContain("SUPERSEDED");
    expect(workspace).toContain("No show");
    expect(workspace).toContain("Completed");
  });

  it("provides loading, empty, and error states", () => {
    const workspace = read(workspacePath);
    const page = read(pagePath);
    expect(workspace).toContain("Unable to load interviews");
    expect(workspace).toContain("This page is unavailable");
    expect(workspace).toContain("No interview sessions");
    expect(workspace).toContain("No appointments");
    expect(workspace).toContain("No panelists");
    expect(workspace).toContain("No candidates available");
    expect(page).toContain("loadError");
  });

  it("does not introduce student Phase 8 UI or Phase 9 surfaces", () => {
    const workspace = read(workspacePath);
    expect(workspace).not.toContain("My Interviews");
    expect(workspace).not.toContain("FINAL_SELECTED");
    expect(workspace).not.toContain("offer");
    expect(existsSync(path.resolve(process.cwd(), "src/app/(protected)/placements/my-interviews"))).toBe(
      false,
    );
  });
});
