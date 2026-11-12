import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  displayAcceptanceStatus,
  displayJoiningStatus,
  displayOfferStatus,
  offersBoardHref,
  summarizeOffersJoiningBoard,
} from "@/lib/placement/offers-joining-display";
import {
  canDecideOwnPlacementOffer,
  canRecordPlacementOfferDecision,
} from "@/server/authz/placement";
import type { PlacementOffersJoiningBoardRow } from "@/types/placement";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const migrationPath =
  "supabase/migrations/20261009180000_placement_offers_staff_decision.sql";
const pagePath = "src/app/(protected)/placements/offers/page.tsx";
const workspacePath = "src/components/placement/offers-joining-workspace.tsx";
const studentWorkspace = "src/components/placement/student-my-offers-workspace.tsx";

function boardRow(
  overrides: Partial<PlacementOffersJoiningBoardRow> = {},
): PlacementOffersJoiningBoardRow {
  return {
    final_selection_result_id: "11111111-1111-4111-8111-111111111111",
    student_id: "22222222-2222-4222-8222-222222222222",
    drive_id: "33333333-3333-4333-8333-333333333333",
    company_id: "44444444-4444-4444-8444-444444444444",
    final_result_status: "SELECTED",
    final_selection_header_status: "PUBLISHED",
    is_actionable: true,
    company_name: "Deloitte",
    drive_title: "Analyst 2026",
    hiring_role: "Analyst",
    register_number: "REG001",
    full_name: "Aarav",
    campus: "ALU",
    specialization: "Finance",
    offer_id: null,
    offer_status: null,
    offered_role: null,
    offered_location: null,
    employment_type: null,
    annual_ctc: null,
    fixed_compensation: null,
    variable_compensation: null,
    stipend: null,
    offer_date: null,
    acceptance_deadline: null,
    expected_joining_date: null,
    offer_letter_reference: null,
    staff_remarks: null,
    student_decision_at: null,
    decline_reason_code: null,
    decline_reason_text: null,
    decision_confirmation_source: null,
    decision_confirmation_reference: null,
    decision_notes: null,
    published_at: null,
    joining_id: null,
    joining_status: null,
    actual_joining_date: null,
    joining_reference: null,
    joining_remarks: null,
    not_joined_reason: null,
    not_joined_reason_text: null,
    finalized_at: null,
    ...overrides,
  };
}

describe("placement Offers & Joining unified board", () => {
  it("1. wires centralized /placements/offers page to roster service (simplified UX)", () => {
    expect(existsSync(path.resolve(process.cwd(), pagePath))).toBe(true);
    const page = read(pagePath);
    // Simplified UX: company+drive selectors, roster service, simplified workspace
    expect(page).toContain("OffersJoiningSimplifiedWorkspace");
    expect(page).toContain("listPlacementDriveOutcomeRoster");
    expect(page).toContain("summarizeDriveOutcomeRoster");
    expect(page).toContain("canRecordPlacementOfferDecision");
    expect(page).not.toContain("PlacementOperationsLanding");
    // companyId + driveId as primary selectors; resultId may still appear via offersBoardHref
    expect(page).toContain("companyId");
    expect(page).toContain("driveId");
  });

  it("2-4. awaiting offer / draft / issued display helpers", () => {
    const awaiting = boardRow();
    expect(displayOfferStatus(awaiting)).toBe("Awaiting Offer");
    expect(displayAcceptanceStatus(awaiting)).toBe("—");
    expect(displayJoiningStatus(awaiting)).toBe("—");

    const draft = boardRow({
      offer_id: "55555555-5555-4555-8555-555555555555",
      offer_status: "DRAFT",
    });
    expect(displayOfferStatus(draft)).toBe("Draft");

    const issued = boardRow({
      offer_id: "55555555-5555-4555-8555-555555555555",
      offer_status: "PUBLISHED",
      published_at: "2026-10-01T00:00:00Z",
    });
    expect(displayOfferStatus(issued)).toBe("Issued");
    expect(displayAcceptanceStatus(issued)).toBe("Awaiting decision");
  });

  it("5-6. summary metrics distinguish stages and unique students", () => {
    const studentA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const studentB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const rows = [
      boardRow({ student_id: studentA }),
      boardRow({
        final_selection_result_id: "11111111-1111-4111-8111-111111111112",
        student_id: studentA,
        company_name: "TCS",
        offer_id: "55555555-5555-4555-8555-555555555551",
        offer_status: "PUBLISHED",
        published_at: "2026-10-01T00:00:00Z",
      }),
      boardRow({
        final_selection_result_id: "11111111-1111-4111-8111-111111111113",
        student_id: studentB,
        company_name: "HDFC",
        offer_id: "55555555-5555-4555-8555-555555555552",
        offer_status: "ACCEPTED",
        published_at: "2026-10-01T00:00:00Z",
        joining_id: "66666666-6666-4666-8666-666666666666",
        joining_status: "AWAITING_JOINING",
      }),
      boardRow({
        final_selection_result_id: "11111111-1111-4111-8111-111111111114",
        student_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        is_actionable: false,
        final_selection_header_status: "RESULTS_DRAFT",
      }),
    ];
    const summary = summarizeOffersJoiningBoard(rows);
    expect(summary.finalCleared).toBe(3);
    expect(summary.awaitingOffer).toBe(1);
    expect(summary.offersIssued).toBe(2);
    expect(summary.offersAccepted).toBe(1);
    expect(summary.awaitingJoining).toBe(1);
    expect(summary.uniqueStudentsCleared).toBe(2);
    expect(summary.uniqueStudentsWithOffers).toBe(2);
    expect(summary.draftClearedPrep).toBe(1);
  });

  it("7-11. Placement Admin can record decisions; student/coordinator cannot", () => {
    expect(canRecordPlacementOfferDecision(["MODULE_ADMIN"])).toBe(true);
    expect(canRecordPlacementOfferDecision(["GLOBAL_SUPER_ADMIN"])).toBe(true);
    expect(canRecordPlacementOfferDecision(["PLACEMENT_COORDINATOR"])).toBe(false);
    expect(canRecordPlacementOfferDecision(["STUDENT"])).toBe(false);
    expect(canDecideOwnPlacementOffer(["STUDENT"])).toBe(false);
    expect(canDecideOwnPlacementOffer(["MODULE_ADMIN"])).toBe(false);
  });

  it("12. migration retires student RPCs and adds staff decision + board list", () => {
    expect(existsSync(path.resolve(process.cwd(), migrationPath))).toBe(true);
    const migration = read(migrationPath);
    expect(migration).toContain("PLACEMENT_OFFER_STUDENT_DECISION_DISABLED");
    expect(migration).toContain("record_placement_offer_decision");
    expect(migration).toContain("is_placements_admin()");
    expect(migration).toContain("PLACEMENT_OFFER_FORBIDDEN_DECISION");
    expect(migration).toContain("list_placement_offers_joining_board");
    expect(migration).toContain("decision_confirmation_source");
    expect(migration).toContain("h.status in ('PUBLISHED','CLOSED')");
    expect(migration).toContain("r.status = 'SELECTED'");
    expect(migration).toContain("grant execute on function public.record_placement_offer_decision");
    expect(migration).not.toContain("supabase db push");
  });

  it("13-16. service uses staff decision RPC; student paths forbidden without actor injection", () => {
    const service = read("src/server/services/placement/offers.ts");
    const actions = read("src/server/actions/placement.ts");
    expect(service).toContain('rpc("record_placement_offer_decision"');
    expect(service).toContain('rpc("list_placement_offers_joining_board"');
    expect(service).toContain("assertCanRecordPlacementOfferDecision");
    expect(service).toContain("Students cannot accept or decline");
    expect(service).not.toContain("p_actor_user_id:");
    expect(service).not.toContain("p_institution_id:");
    expect(actions).toContain("recordPlacementOfferDecisionAction");
    expect(actions).toContain("acceptOwnPlacementOfferAction");
    expect(actions).toContain("declineOwnPlacementOfferAction");
    expect(service).toContain("PLACEMENT_OFFER_STUDENT_DECISION_DISABLED");
    const acceptIdx = service.indexOf("export async function acceptOwnPlacementOffer");
    const acceptBlock = service.slice(acceptIdx, acceptIdx + 400);
    expect(acceptBlock).toContain("FORBIDDEN");
    expect(acceptBlock).toContain("Students cannot accept or decline");
    expect(acceptBlock).not.toContain('rpc("accept_own_placement_offer"');
  });

  it("17-20. Manage panel covers offer, decision, joining; workspace has filters", () => {
    // Legacy workspace (kept intact for backward compat and deep-link entry points)
    const workspace = read(workspacePath);
    expect(workspace).toContain("A. Offer details");
    expect(workspace).toContain("B. Student decision");
    expect(workspace).toContain("C. Joining details");
    expect(workspace).toContain("Record decision");
    expect(workspace).toContain("Create joining");
    expect(workspace).toContain("Confirm Joined");
    expect(workspace).toContain("Confirm Not Joined");
    expect(workspace).toContain("company letter file was verified");
    expect(workspace).not.toContain("Offer Letter Verified");
    expect(workspace).toContain("Show draft Cleared");
    expect(workspace).toContain("companyFilter");
    expect(workspace).toContain("Final Cleared");
    expect(workspace).toContain("Awaiting Offer");

    // Simplified workspace: new sections A-D, tabs, drive-scoped roster
    const simplifiedWorkspace = read("src/components/placement/offers-joining-simplified-workspace.tsx");
    expect(simplifiedWorkspace).toContain("Offer Details");
    expect(simplifiedWorkspace).toContain("Student Decision");
    expect(simplifiedWorkspace).toContain("Joining");
    expect(simplifiedWorkspace).toContain("Offer Letter");
    expect(simplifiedWorkspace).toContain("Placement progress");
    expect(simplifiedWorkspace).toContain("Record Decision");
    expect(simplifiedWorkspace).toContain("Create joining");
    expect(simplifiedWorkspace).toContain("Confirm Joining");
    expect(simplifiedWorkspace).toContain("Confirm Not Joined");
    expect(simplifiedWorkspace).toContain("All Offers");
    expect(simplifiedWorkspace).toContain("Awaiting Response");
    expect(simplifiedWorkspace).toContain("Joining Pending");
    expect(simplifiedWorkspace).toContain("Joined");
    expect(simplifiedWorkspace).toContain("Not Joined");
    expect(simplifiedWorkspace).toContain('label: "Student"');
    expect(simplifiedWorkspace).toContain("Company / Drive");
    expect(simplifiedWorkspace).toContain("Next step");
    expect(simplifiedWorkspace).toContain('label: "Offer"');
    expect(simplifiedWorkspace).toContain('label: "Joining"');
    expect(simplifiedWorkspace).toContain("summarizeOffersJoiningCommandCenter");
    expect(simplifiedWorkspace).toContain("displayOfferStatus");
  });

  it("21. student My Offers has no Accept/Decline controls", () => {
    const workspace = read(studentWorkspace);
    expect(workspace).not.toContain("Accept Offer");
    expect(workspace).not.toContain("Decline Offer");
    expect(workspace).not.toContain("acceptOwnPlacementOfferAction");
    expect(workspace).not.toContain("declineOwnPlacementOfferAction");
    expect(workspace).not.toContain("StudentConfirmDialog");
    expect(workspace).toContain("Placement Office records accept or decline");
  });

  it("22. Final Result Manage Offer shortcut deep-links to board", () => {
    expect(offersBoardHref("11111111-1111-4111-8111-111111111111")).toBe(
      "/placements/offers?resultId=11111111-1111-4111-8111-111111111111",
    );
    const fr = read("src/components/placement/final-selection-workspace.tsx");
    expect(fr).toContain("Manage Offer");
    expect(fr).toContain("offersBoardHref");
    expect(fr).toContain("Offer Status");
    const frPage = read(
      "src/app/(protected)/placements/drives/[driveId]/final-selection/page.tsx",
    );
    expect(frPage).toContain("listPlacementOffersForDrive");
    expect(frPage).toContain("offerStatusByResultId");
  });
});
