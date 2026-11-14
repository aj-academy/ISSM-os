import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  DRIVE_WORKSPACE_TABS,
  driveWorkspaceHref,
} from "@/lib/placement/drive-workspace-nav";
import { placementDriveChildPaths } from "@/lib/placement/paths";
import {
  canCorrectPlacementOffer,
  canManagePlacementOffer,
  canPublishPlacementOffer,
  canWithdrawPlacementOffer,
} from "@/server/authz/placement";
import {
  PLACEMENT_OFFER_EMPLOYMENT_TYPES,
  PLACEMENT_OFFER_STATUSES,
} from "@/types/placement";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const pagePath = "src/app/(protected)/placements/drives/[driveId]/offers/page.tsx";
const workspacePath = "src/components/placement/offers-workspace.tsx";
const nav = read("src/lib/placement/drive-workspace-nav.ts");
const actions = read("src/server/actions/placement.ts");
const badge = read("src/components/placement/placement-status-badge.tsx");
const migration = read("supabase/migrations/20260922140000_placement_offers.sql");
const expiryMigration = read(
  "supabase/migrations/20260926120000_placement_offers_lazy_expiry.sql",
);

describe("placement offers staff workspace UI (Phase 10 Step 2)", () => {
  it("adds Offers tab inside Drive Workspace and staff route", () => {
    expect(DRIVE_WORKSPACE_TABS.some((tab) => tab.key === "offers")).toBe(true);
    expect(nav).toContain('key: "offers"');
    expect(nav).toContain('segment: "offers"');
    expect(driveWorkspaceHref("drive-1", "offers")).toBe("/placements/drives/drive-1/offers");
    expect(placementDriveChildPaths("drive-1", "offers")).toEqual([
      "/academics/admin/placement/drives/drive-1/offers",
      "/placements/drives/drive-1/offers",
    ]);
    expect(existsSync(path.resolve(process.cwd(), pagePath))).toBe(true);
    expect(existsSync(path.resolve(process.cwd(), workspacePath))).toBe(true);
  });

  it("adds Offers & Joining to the staff sidebar and keeps the drive route", () => {
    const moduleLinks = read("src/lib/navigation/module-links.ts");
    const adminBlock = moduleLinks.slice(
      moduleLinks.indexOf("placementsAdminNavLinks"),
      moduleLinks.indexOf("placementsCoordinatorNavLinks"),
    );
    const coordinatorBlock = moduleLinks.slice(
      moduleLinks.indexOf("placementsCoordinatorNavLinks"),
      moduleLinks.indexOf("placementsStudentNavLinks"),
    );
    expect(adminBlock).toContain("Offers & Joining");
    expect(coordinatorBlock).toContain("Offers & Joining");
    expect(adminBlock).toContain('href: PLACEMENTS_OFFERS');
    expect(moduleLinks).not.toMatch(/Offer Letter/i);
    expect(actions).toContain('placementDriveChildPaths(driveId, "offers")');
  });

  it("protects route for Head/Coordinator; students denied by guard", () => {
    const page = read(pagePath);
    expect(page).toContain('guardModuleRoleRoute("PLACEMENTS"');
    expect(page).toContain("PLACEMENT_COORDINATOR");
    expect(page).toContain("MODULE_ADMIN");
    expect(page).toContain("GLOBAL_SUPER_ADMIN");
    expect(page).not.toContain('"STUDENT"');
    expect(page).toContain('activeTab="offers"');
    expect(page).toContain("OffersWorkspace");
    expect(page).toContain("canPublishPlacementOffer");
    expect(page).toContain("canCorrectPlacementOffer");
    expect(page).toContain("canWithdrawPlacementOffer");
    expect(canManagePlacementOffer(["MODULE_ADMIN"])).toBe(true);
    expect(canManagePlacementOffer(["PLACEMENT_COORDINATOR"])).toBe(true);
    expect(canManagePlacementOffer(["STUDENT"])).toBe(false);
  });

  it("composes eligible P9 SELECTED sources only; no arbitrary student selection", () => {
    const page = read(pagePath);
    const workspace = read(workspacePath);
    expect(page).toContain('row.status === "SELECTED"');
    expect(page).toContain('header.status === "PUBLISHED" || header.status === "CLOSED"');
    expect(page).toContain("final_selection_result_id");
    expect(page).toContain("eligibleSources");
    expect(workspace).toContain('name="finalSelectionResultId"');
    expect(workspace).toContain("Eligible SELECTED student");
    expect(workspace).not.toContain('name="studentId"');
    expect(workspace).not.toContain('name="student_id"');
    expect(workspace).not.toMatch(/arbitrary student/i);
  });

  it("renders compact table, filters, and Academics-aligned primitives", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("IssmDataTable");
    expect(workspace).toContain('mode="server"');
    expect(workspace).toContain("issm-placements-directory");
    expect(workspace).toContain("TableHeaderFilter");
    expect(workspace).not.toContain("<PlacementTable");
    expect(workspace).not.toContain("DataTablePagination");
    expect(workspace).toContain("PlacementModal");
    expect(workspace).toContain("Joining");
    expect(workspace).toContain("Create Offer");
    expect(workspace).toContain("Offered role");
    expect(workspace).toContain("size=\"compact\"");
    expect(workspace).toContain("Register number, student, or role");
    expect(workspace).toContain("All statuses");
    expect(workspace).toContain("All employment types");
  });

  it("supports employment types and offer statuses exactly", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("PLACEMENT_OFFER_EMPLOYMENT_TYPES");
    expect(workspace).toContain("PLACEMENT_OFFER_EMPLOYMENT_TYPE_LABELS");
    expect(workspace).toContain("PLACEMENT_OFFER_STATUSES");
    expect(workspace).toContain("PLACEMENT_OFFER_STATUS_LABELS");
    expect(workspace).toContain('defaultValue={offer?.employment_type ?? "FULL_TIME"}');
    for (const status of PLACEMENT_OFFER_STATUSES) {
      expect(badge).toContain(`case "${status}":`);
    }
    expect(badge).toContain("PlacementOfferStatusBadge");
    expect(PLACEMENT_OFFER_EMPLOYMENT_TYPES).toEqual([
      "FULL_TIME",
      "INTERNSHIP",
      "INTERNSHIP_WITH_PPO",
      "APPRENTICESHIP",
      "CONTRACT",
      "OTHER",
    ]);
  });

  it("presents compensation without inventing ₹0 for nulls", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("formatMoney");
    expect(workspace).toContain("if (value == null || !Number.isFinite(value)) return null");
    expect(workspace).toContain("compensationSummary");
    expect(workspace).not.toContain("₹0");
    expect(workspace).toContain('name="annualCtc"');
    expect(workspace).toContain('name="fixedCompensation"');
    expect(workspace).toContain('name="variableCompensation"');
    expect(workspace).toContain('name="stipend"');
    expect(workspace).toContain("Optional for internships");
  });

  it("supports create/edit draft fields including dates and letter reference", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("Create offer");
    expect(workspace).toContain("Edit draft offer");
    expect(workspace).toContain('name="offerDate"');
    expect(workspace).toContain('name="acceptanceDeadline"');
    expect(workspace).toContain('name="expectedJoiningDate"');
    expect(workspace).toContain('name="offerLetterReference"');
    expect(workspace).toContain("createPlacementOfferAction");
    expect(workspace).toContain("updatePlacementOfferDraftAction");
    expect(workspace).toContain('nextStatus: "READY_TO_PUBLISH"');
  });

  it("Coordinator prep actions available; publish gated to Head", () => {
    const workspace = read(workspacePath);
    const page = read(pagePath);
    expect(workspace).toContain("Mark ready");
    expect(workspace).toContain("Return to draft");
    expect(workspace).toContain("Edit");
    expect(workspace).toContain("{canPublish ? (");
    expect(workspace).toContain('kind: "publish"');
    expect(workspace).toContain("Publish offer?");
    expect(workspace).toContain("visible and actionable to the student");
    expect(page).toContain("canPublishPlacementOffer");
    expect(canPublishPlacementOffer(["PLACEMENT_COORDINATOR"])).toBe(false);
    expect(canPublishPlacementOffer(["MODULE_ADMIN"])).toBe(true);
  });

  it("Head correction and withdrawal require reasons", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("Correct published offer");
    expect(workspace).toContain("Correction reason");
    expect(workspace).toContain("correctPlacementOfferAction");
    expect(workspace).toContain("Withdraw offer?");
    expect(workspace).toContain("Withdrawal reason");
    expect(workspace).toContain('nextStatus" value="WITHDRAWN"');
    expect(workspace).toContain("{canCorrect ? (");
    expect(workspace).toContain("{canWithdraw ? (");
    expect(canCorrectPlacementOffer(["PLACEMENT_COORDINATOR"])).toBe(false);
    expect(canWithdrawPlacementOffer(["PLACEMENT_COORDINATOR"])).toBe(false);
    expect(canCorrectPlacementOffer(["MODULE_ADMIN"])).toBe(true);
    expect(canWithdrawPlacementOffer(["MODULE_ADMIN"])).toBe(true);
  });

  it("shows student decision info, deadline, and EXPIRED from backend status", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("student_decision_at");
    expect(workspace).toContain("decline_reason_code");
    expect(workspace).toContain("acceptance_deadline");
    expect(workspace).toContain('offer.status === "EXPIRED"');
    expect(workspace).not.toContain("new Date().getTime()");
    expect(workspace).not.toMatch(/client.?only.?expir/i);
  });

  it("provides loading/empty/error states", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("Database is not configured");
    expect(workspace).toContain("Could not load offers");
    expect(workspace).toContain("No offers yet");
    expect(workspace).toContain("No offers match");
    expect(workspace).toContain("PlacementEmptyState");
  });

  it("uses real server actions and does not modify applied migrations or start Phase 11", () => {
    const workspace = read(workspacePath);
    expect(workspace).toContain("createPlacementOfferAction");
    expect(workspace).toContain("transitionPlacementOfferAction");
    expect(workspace).toContain("correctPlacementOfferAction");
    expect(actions).toContain("createPlacementOfferAction");
    expect(actions).toContain('placementDriveChildPaths(driveId, "offers")');
    expect(migration).toContain("create table public.placement_offers");
    expect(expiryMigration).toContain("expire_placement_offer_if_due");
    expect(workspace).not.toContain("createAcademicYear");
    expect(workspace).not.toContain("listStudentOwnPlacementOffers");
    expect(workspace).not.toContain("acceptOwnPlacementOffer");
    expect(workspace).not.toContain("Phase 11");
  });
});
