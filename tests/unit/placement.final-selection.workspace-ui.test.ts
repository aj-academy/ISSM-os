import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DRIVE_WORKSPACE_TABS,
  driveWorkspaceHref,
} from "@/lib/placement/drive-workspace-nav";
import { placementDriveChildPaths } from "@/lib/placement/paths";
import {
  canManagePlacementFinalSelection,
  canPublishPlacementFinalSelection,
  canCorrectPlacementFinalSelection,
} from "@/server/authz/placement";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const pagePath = "src/app/(protected)/placements/drives/[driveId]/final-selection/page.tsx";
const workspacePath = "src/components/placement/final-selection-workspace.tsx";
const studentSelectionPath =
  "src/components/placement/student-my-selection-status-workspace.tsx";
const actions = read("src/server/actions/placement.ts");
const migration = read("supabase/migrations/20260922120000_placement_final_selection.sql");

describe("placement final selection staff workspace UI (Phase 9 Step 2)", () => {
  it("1-2. adds Final Selection tab and staff route", () => {
    expect(DRIVE_WORKSPACE_TABS.some((tab) => tab.key === "final-selection")).toBe(true);
    expect(driveWorkspaceHref("drive-1", "final-selection")).toBe(
      "/placements/drives/drive-1/final-selection",
    );
    expect(placementDriveChildPaths("drive-1", "final-selection")).toEqual([
      "/academics/admin/placement/drives/drive-1/final-selection",
      "/placements/drives/drive-1/final-selection",
    ]);
    expect(existsSync(path.resolve(process.cwd(), pagePath))).toBe(true);
  });

  it("3-6. protects route for Head/Coordinator; student and no-placement denied by guard", () => {
    const page = read(pagePath);
    expect(page).toContain('guardModuleRoleRoute("PLACEMENTS"');
    expect(page).toContain("PLACEMENT_COORDINATOR");
    expect(page).toContain("MODULE_ADMIN");
    expect(page).toContain("GLOBAL_SUPER_ADMIN");
    expect(page).not.toContain('"STUDENT"');
    expect(page).toContain('activeTab="final-selection"');
    expect(page).toContain("FinalSelectionWorkspace");
    expect(canManagePlacementFinalSelection(["MODULE_ADMIN"])).toBe(true);
    expect(canManagePlacementFinalSelection(["PLACEMENT_COORDINATOR"])).toBe(true);
    expect(canManagePlacementFinalSelection(["STUDENT"])).toBe(false);
    expect(canManagePlacementFinalSelection(["FACULTY"])).toBe(false);
  });

  it("7-8. loads human identifiers via pool RPC and avoids raw UUID primary UX", () => {
    const page = read(pagePath);
    const workspace = read(workspacePath);
    expect(page).toContain("listPlacementFinalSelectionPool");
    expect(page).toContain("listPlacementFinalSelectionResults");
    expect(workspace).toContain("register_number");
    expect(workspace).toContain("full_name");
    expect(workspace).toContain("Register No.");
    expect(workspace).toContain("Student Name");
    expect(workspace).not.toContain("student UUID");
    expect(workspace).not.toMatch(/>\s*\{row\.student_id\}\s*</);
  });

  it("9-16. summary, disposition, search, filter, Not Decided, set/edit modals", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("Final pool");
    expect(workspace).toContain("Selected");
    expect(workspace).toContain("Waitlisted");
    expect(workspace).toContain("Unresolved");
    expect(workspace).toContain("Dispositioned");
    expect(workspace).toContain("Not Decided");
    expect(workspace).toContain('value: "NOT_DECIDED"');
    expect(workspace).toContain("Register number or student name");
    expect(workspace).toContain("Set Result");
    expect(workspace).toContain("Edit Result");
    expect(workspace).toContain("PlacementModal");
    expect(workspace).not.toContain("'PENDING'");
  });

  it("17-22. role/location fallback and unpublished delete confirmation", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("selected_role");
    expect(workspace).toContain("job_role");
    expect(workspace).toContain("selected_location");
    expect(workspace).toContain("job_location");
    expect(workspace).toContain("leave blank to use drive role");
    expect(workspace).toContain("leave blank to use drive location");
    expect(workspace).toContain("Remove Result?");
    expect(workspace).toContain('to "Not Decided"');
  });

  it("23-30. waitlist, publication readiness, P7 gate, Head publish, Coordinator blocked", () => {
    const workspace = read(workspacePath);
    const page = read(pagePath);
    expect(workspace).toContain("WAITLISTED");
    expect(workspace).toContain("Publication readiness");
    expect(workspace).toContain("Complete all candidate outcomes before publishing");
    expect(workspace).toContain("cannot be published until the terminal Selection Stage");
    expect(workspace).toContain("Publish Final Selection");
    expect(workspace).toContain("Publishing makes these final outcomes visible to students");
    expect(workspace).toContain(
      "Final publication must be completed by the",
    );
    expect(workspace).toContain("Placement Head");
    expect(page).toContain("canPublishPlacementFinalSelection");
    expect(canPublishPlacementFinalSelection(["PLACEMENT_COORDINATOR"])).toBe(false);
    expect(canPublishPlacementFinalSelection(["MODULE_ADMIN"])).toBe(true);
    expect(workspace).toContain("readyToPublish && canPublish");
  });

  it("31-36. published locks normal edit/delete; Head correction; Coordinator cannot correct", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("Correct Result");
    expect(workspace).toContain("Correction Reason");
    expect(workspace).toContain("waitlist conversion");
    expect(workspace).toContain("published && canCorrect");
    expect(workspace).toContain("unpublished && uiStatus");
    expect(canCorrectPlacementFinalSelection(["PLACEMENT_COORDINATOR"])).toBe(false);
    expect(canCorrectPlacementFinalSelection(["MODULE_ADMIN"])).toBe(true);
    expect(workspace).toContain("correctPlacementFinalSelectionResultAction");
  });

  it("37-38. close action does not imply drive completed", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("Close Final Selection");
    expect(workspace).toContain("does not complete the Placement drive");
    expect(workspace).not.toContain("completePlacementDrive");
  });

  it("39-41. empty states, Academics visual primitives, no Phase 10 / no student P9 UI", () => {
    const workspace = read(workspacePath);
    const page = read(pagePath);
    expect(workspace).toContain("Final Selection is not initialized");
    expect(workspace).toContain("No legitimate final-selection pool");
    expect(workspace).toContain("No candidates match");
    expect(workspace).toContain("PlacementTable");
    expect(workspace).toContain("academic-filter-row");
    expect(workspace).toContain('size="compact"');
    expect(workspace).not.toContain("createAcademicYear");
    expect(workspace).not.toContain("AcademicWorkspace");
    expect(workspace).not.toContain("offer");
    expect(workspace).not.toContain("Offer");
    expect(page).not.toContain("listStudentOwnPlacementFinalSelection");
    if (existsSync(path.resolve(process.cwd(), studentSelectionPath))) {
      const studentUi = read(studentSelectionPath);
      expect(studentUi).not.toContain("listStudentOwnPlacementFinalSelection");
      expect(studentUi).not.toContain("Final Selection");
    }
  });

  it("42. uses real server actions and does not modify applied migration", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("createOrGetPlacementFinalSelectionAction");
    expect(workspace).toContain("upsertPlacementFinalSelectionResultAction");
    expect(workspace).toContain("deletePlacementFinalSelectionResultAction");
    expect(workspace).toContain("transitionPlacementFinalSelectionAction");
    expect(actions).toContain("createOrGetPlacementFinalSelectionAction");
    expect(migration).toContain("create table public.placement_final_selections");
  });
});
