import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DRIVE_WORKSPACE_TABS,
  driveWorkspaceHref,
} from "@/lib/placement/drive-workspace-nav";
import { placementDriveChildPaths } from "@/lib/placement/paths";
import {
  canCorrectPlacementJoining,
  canFinalizePlacementJoining,
  canManagePlacementJoining,
} from "@/server/authz/placement";
import {
  PLACEMENT_JOINING_STATUSES,
  PLACEMENT_NOT_JOINED_REASONS,
} from "@/types/placement";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const pagePath = "src/app/(protected)/placements/drives/[driveId]/joining/page.tsx";
const workspacePath = "src/components/placement/joinings-workspace.tsx";
const nav = read("src/lib/placement/drive-workspace-nav.ts");
const actions = read("src/server/actions/placement.ts");
const badge = read("src/components/placement/placement-status-badge.tsx");
const migration = read("supabase/migrations/20260926140000_placement_joinings.sql");
const offersPage = read("src/app/(protected)/placements/drives/[driveId]/offers/page.tsx");
const offersWorkspace = read("src/components/placement/offers-workspace.tsx");
const myOffers = read("src/components/placement/student-my-offers-workspace.tsx");

describe("placement joinings staff workspace UI (Phase 11 Step 3)", () => {
  it("adds Joining tab after Offers inside Drive Workspace and staff route", () => {
    const keys = DRIVE_WORKSPACE_TABS.map((tab) => tab.key);
    expect(keys.indexOf("joining")).toBeGreaterThan(keys.indexOf("offers"));
    expect(keys.indexOf("offers")).toBeGreaterThan(keys.indexOf("final-selection"));
    expect(nav).toContain('key: "joining"');
    expect(nav).toContain('segment: "joining"');
    expect(nav).toContain('label: "Joining"');
    expect(driveWorkspaceHref("drive-1", "joining")).toBe("/placements/drives/drive-1/joining");
    expect(placementDriveChildPaths("drive-1", "joining")).toEqual([
      "/academics/admin/placement/drives/drive-1/joining",
      "/placements/drives/drive-1/joining",
    ]);
    expect(existsSync(path.resolve(process.cwd(), pagePath))).toBe(true);
    expect(existsSync(path.resolve(process.cwd(), workspacePath))).toBe(true);
  });

  it("keeps Joining inside staff Offers & Joining and off the student sidebar", () => {
    const moduleLinks = read("src/lib/navigation/module-links.ts");
    const adminBlock = moduleLinks.slice(
      moduleLinks.indexOf("placementsAdminNavLinks"),
      moduleLinks.indexOf("placementsCoordinatorNavLinks"),
    );
    const coordinatorBlock = moduleLinks.slice(
      moduleLinks.indexOf("placementsCoordinatorNavLinks"),
      moduleLinks.indexOf("placementsStudentNavLinks"),
    );
    const studentBlock = moduleLinks.slice(moduleLinks.indexOf("placementsStudentNavLinks"));
    expect(adminBlock).toContain("Offers & Joining");
    expect(coordinatorBlock).toContain("Offers & Joining");
    expect(adminBlock).not.toMatch(/key: "joining"|My joining/i);
    expect(studentBlock).not.toMatch(/my-joining|My joining/i);
    expect(actions).toContain('placementDriveChildPaths(driveId, "joining")');
  });

  it("protects route for Head/Coordinator; students denied by guard", () => {
    const page = read(pagePath);
    expect(page).toContain('guardModuleRoleRoute("PLACEMENTS"');
    expect(page).toContain("PLACEMENT_COORDINATOR");
    expect(page).toContain("MODULE_ADMIN");
    expect(page).toContain("GLOBAL_SUPER_ADMIN");
    expect(page).not.toContain('"STUDENT"');
    expect(page).toContain('activeTab="joining"');
    expect(page).toContain("JoiningsWorkspace");
    expect(page).toContain("canFinalizePlacementJoining");
    expect(page).toContain("canCorrectPlacementJoining");
    expect(canManagePlacementJoining(["MODULE_ADMIN"])).toBe(true);
    expect(canManagePlacementJoining(["PLACEMENT_COORDINATOR"])).toBe(true);
    expect(canManagePlacementJoining(["STUDENT"])).toBe(false);
  });

  it("composes eligible ACCEPTED offers only; no arbitrary student selection", () => {
    const page = read(pagePath);
    const workspace = read(workspacePath);
    expect(page).toContain('offer.status === "ACCEPTED"');
    expect(page).toContain("joinedOfferIds");
    expect(page).toContain("eligibleOffers");
    expect(workspace).toContain('name="offerId"');
    expect(workspace).toContain("Eligible ACCEPTED offer");
    expect(workspace).not.toContain('name="studentId"');
    expect(workspace).not.toContain('name="student_id"');
    expect(workspace).not.toContain('name="institution_id"');
    expect(workspace).not.toContain('name="institutionId"');
    expect(workspace).not.toMatch(/arbitrary student/i);
  });

  it("create does not expose status selection; starts awaiting via backend", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("Add Joining Record");
    expect(workspace).toContain("Add joining record");
    expect(workspace).toContain("createPlacementJoiningAction");
    expect(workspace).toContain("Awaiting Joining");
    const createBlock = workspace.slice(
      workspace.indexOf('modal?.kind === "create"'),
      workspace.indexOf('modal?.kind === "edit"'),
    );
    expect(createBlock).not.toContain('name="status"');
    expect(createBlock).not.toContain("PLACEMENT_JOINING_STATUSES");
  });

  it("renders compact table, filters, and Academics-aligned primitives", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("IssmDataTable");
    expect(workspace).toContain("issm-placements-directory");
    expect(workspace).toContain("academic-filter-row");
    expect(workspace).toContain("PlacementModal");
    expect(workspace).toContain("PlacementJoiningStatusBadge");
    expect(workspace).toContain("Expected joining");
    expect(workspace).toContain("Actual joining");
    expect(workspace).toContain('size="compact"');
    expect(workspace).toContain("Register number, student, or employee ID");
    expect(workspace).toContain("All statuses");
  });

  it("supports joining statuses and not-joined reasons exactly", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("PLACEMENT_JOINING_STATUSES");
    expect(workspace).toContain("PLACEMENT_JOINING_STATUS_LABELS");
    expect(workspace).toContain("PLACEMENT_NOT_JOINED_REASONS");
    expect(workspace).toContain("PLACEMENT_NOT_JOINED_REASON_LABELS");
    expect(workspace).toContain("PLACEMENT_NOT_JOINED_REASONS.map");
    for (const status of PLACEMENT_JOINING_STATUSES) {
      expect(badge).toContain(`case "${status}":`);
    }
    expect(badge).toContain("PlacementJoiningStatusBadge");
    expect(PLACEMENT_NOT_JOINED_REASONS).toEqual([
      "STUDENT_WITHDREW",
      "COMPANY_WITHDREW",
      "DID_NOT_REPORT",
      "JOINING_DATE_LAPSED",
      "HIGHER_STUDIES",
      "ACCEPTED_ANOTHER_OPPORTUNITY",
      "PERSONAL_REASON",
      "OTHER",
    ]);
    expect(PLACEMENT_JOINING_STATUSES).toEqual([
      "AWAITING_JOINING",
      "JOINED",
      "NOT_JOINED",
    ]);
  });

  it("Coordinator can create/edit awaiting; finalize and correct gated to Head", () => {
    const workspace = read(workspacePath);
    const page = read(pagePath);
    expect(workspace).toContain("Edit Details");
    expect(workspace).toContain("updatePlacementJoiningAwaitingAction");
    expect(workspace).toContain("{canFinalize ? (");
    expect(workspace).toContain("Mark Joined");
    expect(workspace).toContain("Mark Not Joined");
    expect(workspace).toContain("canCorrect ? (");
    expect(workspace).toContain("Correct");
    expect(page).toContain("canFinalizePlacementJoining");
    expect(page).toContain("canCorrectPlacementJoining");
    expect(canFinalizePlacementJoining(["PLACEMENT_COORDINATOR"])).toBe(false);
    expect(canCorrectPlacementJoining(["PLACEMENT_COORDINATOR"])).toBe(false);
    expect(canFinalizePlacementJoining(["MODULE_ADMIN"])).toBe(true);
    expect(canCorrectPlacementJoining(["MODULE_ADMIN"])).toBe(true);
  });

  it("Mark Joined requires actual date; Mark Not Joined reasons and OTHER explanation", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("finalizePlacementJoiningJoinedAction");
    expect(workspace).toContain('name="actualJoiningDate"');
    expect(workspace).toContain("finalizePlacementJoiningNotJoinedAction");
    expect(workspace).toContain('name="notJoinedReason"');
    expect(workspace).toContain('notJoinedReason === "OTHER"');
    expect(workspace).toContain('name="notJoinedReasonText"');
    const notJoinedBlock = workspace.slice(
      workspace.indexOf('modal?.kind === "markNotJoined"'),
      workspace.indexOf('modal?.kind === "correct"'),
    );
    expect(notJoinedBlock).not.toContain('name="actualJoiningDate"');
  });

  it("Head correction supports both directions with correction reason", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("Correct joining outcome");
    expect(workspace).toContain("Correction reason");
    expect(workspace).toContain("correctPlacementJoiningAction");
    expect(workspace).toContain('name="reason"');
    expect(workspace).toContain('name="status"');
    expect(workspace).toContain('value="JOINED"');
    expect(workspace).toContain('value="NOT_JOINED"');
    expect(workspace).toContain('correctStatus === "JOINED"');
    expect(workspace).toContain("setCorrectStatus");
    expect(workspace).toContain("<option value=\"JOINED\">Joined</option>");
    expect(workspace).toContain('<option value="NOT_JOINED">Not Joined</option>');
  });

  it("keeps expected vs actual dates distinct and avoids internal field leak", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("expected_joining_date");
    expect(workspace).toContain("actual_joining_date");
    expect(workspace).toContain("Expected joining");
    expect(workspace).toContain("Actual joining");
    expect(workspace).not.toContain("finalized_by");
    expect(workspace).not.toContain("corrected_by");
    expect(workspace).not.toContain("created_by");
    expect(workspace).not.toContain("updated_by");
    expect(workspace).not.toContain("audit_logs");
  });

  it("provides loading/empty/error states", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("Database is not configured");
    expect(workspace).toContain("Could not load joining records");
    expect(workspace).toContain("No joining records yet");
    expect(workspace).toContain("No joining records match");
    expect(workspace).toContain("No eligible ACCEPTED offers remain");
    expect(workspace).toContain("PlacementEmptyState");
  });

  it("does not modify Offers, student My Offers, or applied P11 migration; no Phase 12", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("createPlacementJoiningAction");
    expect(workspace).toContain("finalizePlacementJoiningJoinedAction");
    expect(workspace).toContain("correctPlacementJoiningAction");
    expect(actions).toContain("createPlacementJoiningAction");
    expect(migration).toContain("create table public.placement_joinings");
    expect(offersPage).toContain("OffersWorkspace");
    expect(offersWorkspace).toContain("Create Offer");
    expect(myOffers).not.toContain("createPlacementJoining");
    expect(myOffers).not.toContain("createPlacementJoiningAction");
    expect(myOffers).not.toContain("Mark Joined");
    expect(myOffers).not.toContain("finalizePlacementJoiningJoinedAction");
    expect(workspace).not.toContain("listStudentOwnPlacementJoinings");
    expect(workspace).not.toContain("Phase 12");
    expect(existsSync(path.resolve(process.cwd(), "src/app/(protected)/placements/my-joinings"))).toBe(
      false,
    );
  });
});
