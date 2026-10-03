import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  canViewOwnPlacementFinalSelection,
  canManagePlacementFinalSelection,
  canPublishPlacementFinalSelection,
} from "@/server/authz/placement";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const pagePath = "src/app/(protected)/placements/my-selection-status/page.tsx";
const workspacePath = "src/components/placement/student-my-selection-status-workspace.tsx";
const navPath = "src/lib/navigation/module-links.ts";
const journeyPath = "src/components/placement/student-journey.tsx";
const servicePath = "src/server/services/placement/final-selection.ts";
const migrationPath = "supabase/migrations/20260922120000_placement_final_selection.sql";
const staffWorkspacePath = "src/components/placement/final-selection-workspace.tsx";
const staffPagePath =
  "src/app/(protected)/placements/drives/[driveId]/final-selection/page.tsx";

const page = read(pagePath);
const workspace = read(workspacePath);
const nav = read(navPath);
const journey = read(journeyPath);
const service = read(servicePath);
const migration = read(migrationPath);

describe("placement student final selection experience (Phase 9 Step 3)", () => {
  it("1-2. keeps My Selection Status route and does not add a student sidebar item", () => {
    expect(pagePath).toContain("my-selection-status");
    expect(page).toContain("listStudentOwnPlacementFinalSelection");
    expect(page).toContain("listStudentOwnPlacementSelectionStatus");
    expect(page).toContain("listStudentOwnPlacementInterviewSchedule");
    expect(page).toContain('guardModuleRoleRoute("PLACEMENTS", ["STUDENT"]');
    expect(page).not.toContain("DashboardShell");
    expect(page).not.toContain('sidebarCurrent="my-selection-status"');
    expect(nav).toContain('key: "my-selection-status"');
    expect(nav).not.toMatch(/My Final Selection|Final Result/i);
    expect(journey).toContain("My Placement Journey");
    expect(journey).not.toMatch(/My Final Selection/i);
    expect(canViewOwnPlacementFinalSelection(["STUDENT"])).toBe(true);
    expect(canViewOwnPlacementFinalSelection(["PLACEMENT_COORDINATOR"])).toBe(false);
    expect(canManagePlacementFinalSelection(["STUDENT"])).toBe(false);
    expect(canPublishPlacementFinalSelection(["STUDENT"])).toBe(false);
  });

  it("3-6. renders published SELECTED / WAITLISTED / NOT_SELECTED / WITHDRAWN via result badge", () => {
    expect(workspace).toContain("PlacementFinalSelectionResultBadge");
    expect(workspace).toContain("StudentFinalSelectionDetails");
    expect(workspace).toContain("DriveFinalSelectionSection");
    expect(workspace).toContain("item.status");
    expect(workspace).toContain('item.status === "WAITLISTED"');
    expect(workspace).toContain("company&apos;s final waitlist");
    expect(workspace).not.toMatch(/\bRejected\b/);
    expect(workspace).not.toMatch(/Offer received|Placed\b/i);
  });

  it("7-10. DRAFT and RESULTS_DRAFT stay invisible; PUBLISHED and CLOSED remain student-visible", () => {
    const start = migration.indexOf(
      "create or replace function public.list_own_placement_final_selection",
    );
    const own = migration.slice(start, start + 2500);
    expect(own).toContain("fs.status in ('PUBLISHED', 'CLOSED')");
    expect(own).not.toMatch(/fs\.status in \('DRAFT'/);
    expect(own).not.toContain("RESULTS_DRAFT");
    expect(workspace).not.toContain('"DRAFT"');
    expect(workspace).not.toContain("RESULTS_DRAFT");
    expect(page).toContain("listStudentOwnPlacementFinalSelection");
    expect(service).toContain("list_own_placement_final_selection");
  });

  it("11-15. shows company, effective role/location, and selection date when present", () => {
    expect(workspace).toContain('label: "Company"');
    expect(workspace).toContain("item.company_name");
    expect(workspace).toContain('label: "Role"');
    expect(workspace).toContain("item.role");
    expect(workspace).toContain('label: "Location"');
    expect(workspace).toContain("item.location");
    expect(workspace).toContain('label: "Selection date"');
    expect(workspace).toContain("formatStudentDate");
    expect(workspace).toContain("item.selection_date");
    expect(workspace).toContain("if (selectionDate)");
    expect(service).toContain("role: String(row.role)");
    expect(service).toContain("location: String(row.location)");
    expect(service).toContain("selection_date: row.selection_date");
  });

  it("16-17. no published P9 result does not infer Not Selected or Rejected", () => {
    expect(workspace).toContain("if (items.length === 0) return null");
    expect(workspace).toContain("DriveFinalSelectionSection");
    expect(workspace).not.toContain("Final outcome not published");
    expect(workspace).not.toMatch(/infer.*Not Selected|default.*NOT_SELECTED/i);
    expect(workspace).not.toMatch(/\bRejected\b/);
  });

  it("18-19. supports multiple drives and multiple SELECTED company outcomes", () => {
    expect(workspace).toContain("mergeFinalSelectionDrives");
    expect(workspace).toContain("groupFinalSelectionsByDrive");
    expect(workspace).toContain("finalsByDrive.get(group.driveId)");
    expect(workspace).toContain("groups.map((group)");
    expect(migration).toContain(
      "on public.placement_final_selection_results (drive_id, student_id)",
    );
  });

  it("20-21. P7 PROGRESSED and P8 RECOMMEND_PROGRESS are not rendered as P9 Selected", () => {
    expect(workspace).toContain("selectionDecisionLabelForStage");
    expect(workspace).toContain("PlacementFinalSelectionResultBadge");
    expect(workspace).toContain("StageInterviewSection");
    expect(workspace).not.toContain("RECOMMEND_PROGRESS");
    expect(workspace).not.toContain("recommendation");
    expect(workspace).toContain(
      'row.status === "RESULTS_PUBLISHED" || row.status === "CLOSED"',
    );
  });

  it("22-26. no Offer UI; student Final Selection experience is read-only", () => {
    expect(workspace).not.toMatch(
      /Offer Received|View Offer|Download Offer|Accept Offer|Decline Offer|Offered CTC|\bOffer Letter\b/i,
    );
    expect(page).not.toMatch(/Accept Offer|Decline Offer|Offered CTC/i);
    expect(workspace).not.toContain("useActionState");
    expect(workspace).not.toContain("formAction");
    expect(workspace).not.toContain("upsertPlacementFinalSelectionResultAction");
    expect(workspace).not.toContain("correctPlacementFinalSelectionResultAction");
    expect(workspace).not.toContain("transitionPlacementFinalSelectionAction");
    expect(page).not.toContain("upsertPlacementFinalSelectionResultAction");
  });

  it("27-31. student payload and UI omit staff remarks, correction, audit, and source IDs", () => {
    expect(workspace).not.toContain("remarks");
    expect(workspace).not.toContain("correction_reason");
    expect(workspace).not.toContain("corrected_by");
    expect(workspace).not.toContain("corrected_at");
    expect(workspace).not.toContain("created_by");
    expect(workspace).not.toContain("updated_by");
    expect(workspace).not.toContain("source_candidate_id");
    expect(workspace).not.toContain("source_stage_id");
    expect(workspace).not.toContain("register_number");
    expect(page).not.toContain("listPlacementFinalSelectionResults");
    expect(page).not.toContain("listPlacementFinalSelectionPool");
    const mapStudent = service.slice(
      service.indexOf("listStudentOwnPlacementFinalSelection"),
      service.indexOf("listStudentOwnPlacementFinalSelection") + 900,
    );
    expect(mapStudent).not.toContain("remarks");
    expect(mapStudent).not.toContain("correction_reason");
    expect(mapStudent).not.toContain("corrected_by");
    expect(mapStudent).not.toContain("source_candidate");
    expect(mapStudent).not.toContain("created_by");
  });

  it("32-35. auth-derived identity; no arbitrary student_id; student-safe RPC only", () => {
    expect(page).not.toContain("searchParams");
    expect(page).not.toContain("studentId");
    expect(page).not.toContain("student_id");
    expect(workspace).not.toContain("student_id");
    expect(service).toContain('requireRole(["STUDENT"])');
    expect(service).toContain("assertCanViewOwnPlacementFinalSelection");
    expect(service).toContain("list_own_placement_final_selection");
    expect(service).not.toMatch(
      /listStudentOwnPlacementFinalSelection[\s\S]{0,800}p_student_id/,
    );
    expect(migration).toContain("sp.user_id = auth.uid()");
  });

  it("36-37. responsive student layout and intact P7/P8 timeline", () => {
    expect(workspace).toContain("StudentMetaList");
    expect(workspace).toContain("min-w-0");
    expect(workspace).toContain("flex-wrap");
    expect(journey).toContain("grid-cols-1");
    expect(journey).toContain("sm:grid-cols-2");
    expect(workspace).toContain("groupByDrive");
    expect(workspace).toContain("groupInterviewsByStage");
    expect(workspace).toContain("StageInterviewSection");
    expect(workspace).toContain("selectionDecisionLabelForStage");
    expect(workspace).toContain("Unable to load final selection");
    expect(workspace).toContain("Unable to load selection status");
    expect(workspace).toContain("Unable to load interview schedule");
    expect(workspace).not.toContain("createAcademicYear");
    expect(workspace).not.toContain("AcademicWorkspace");
  });

  it("does not redesign staff Final Selection workspace for Step 3", () => {
    const staffWorkspace = read(staffWorkspacePath);
    const staffPage = read(staffPagePath);
    expect(staffPage).toContain("listPlacementFinalSelectionResults");
    expect(staffWorkspace).toContain("Publish Final Selection");
    expect(staffWorkspace).toContain("upsertPlacementFinalSelectionResultAction");
  });
});
