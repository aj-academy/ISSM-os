/**
 * placement.offers-joining.simplified-ui.test.ts
 * Source-contract tests for the Offers & Joining simplified UX:
 * - PlacementDriveOutcomeRosterRow type helpers
 * - listPlacementOffersJoiningAggregateRoster + per-drive roster service contracts
 * - offers-joining-simplified-workspace UI selectors
 * - Migration content for new letter + roster migration
 * - offersBoardHref backward-compat
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  isDraftClearedRosterRow,
  rosterAcceptanceLabel,
  rosterFinalResultLabel,
  rosterJoiningLabel,
  rosterOfferLetterLabel,
  rosterRowCategory,
  type PlacementDriveOutcomeRosterRow,
} from "@/types/placement";
import { summarizeDriveOutcomeRoster } from "@/lib/placement/drive-outcome-display";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

const newMigrationPath =
  "supabase/migrations/20261010130000_placement_offers_letter_and_drive_roster.sql";
const simplifiedWorkspacePath =
  "src/components/placement/offers-joining-simplified-workspace.tsx";
const rosterServicePath =
  "src/server/services/placement/offers-joining-roster.ts";
const offerLetterLibPath = "src/lib/placement/offer-letter.ts";
const offerLetterServicePath = "src/server/services/placement/offer-letters.ts";
const pagePath = "src/app/(protected)/placements/offers/page.tsx";

// ---------------------------------------------------------------------------
// Test factory
// ---------------------------------------------------------------------------

function rosterRow(
  overrides: Partial<PlacementDriveOutcomeRosterRow> = {},
): PlacementDriveOutcomeRosterRow {
  return {
    registration_id: "r1111111-1111-4111-8111-111111111111",
    student_id: "s2222222-2222-4222-8222-222222222222",
    drive_id: "d3333333-3333-4333-8333-333333333333",
    company_id: "c4444444-4444-4444-8444-444444444444",
    company_name: "Infosys",
    drive_title: "SWE 2026",
    hiring_role: "Software Engineer",
    full_name: "Aanya Singh",
    register_number: "22CS001",
    department: "Computer Science",
    campus: "Main",
    specialization: "Computer Science",
    final_selection_result_id: null,
    final_result_status: null,
    final_selection_header_status: null,
    is_actionable: false,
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
    offer_letter_received_at: null,
    offer_letter_received_by: null,
    offer_letter_storage_path: null,
    offer_letter_storage_bucket: null,
    offer_letter_file_name: null,
    offer_letter_mime_type: null,
    offer_letter_size_bytes: null,
    offer_letter_uploaded_at: null,
    offer_letter_uploaded_by: null,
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

// ---------------------------------------------------------------------------
// 1. rosterRowCategory
// ---------------------------------------------------------------------------

describe("rosterRowCategory", () => {
  it("Pending when no final result", () => {
    expect(rosterRowCategory(rosterRow())).toBe("Pending");
  });

  it("Pending when SELECTED but header is DRAFT", () => {
    expect(
      rosterRowCategory(
        rosterRow({
          final_result_status: "SELECTED",
          final_selection_header_status: "DRAFT",
        }),
      ),
    ).toBe("Pending");
  });

  it("Cleared when SELECTED (any actionable header)", () => {
    expect(
      rosterRowCategory(
        rosterRow({
          final_result_status: "SELECTED",
          final_selection_header_status: "PUBLISHED",
          is_actionable: true,
        }),
      ),
    ).toBe("Cleared");
  });

  it("Cleared when SELECTED even with CLOSED header", () => {
    expect(
      rosterRowCategory(
        rosterRow({
          final_result_status: "SELECTED",
          final_selection_header_status: "CLOSED",
          is_actionable: true,
        }),
      ),
    ).toBe("Cleared");
  });

  it("Not Cleared for NOT_SELECTED", () => {
    expect(
      rosterRowCategory(rosterRow({ final_result_status: "NOT_SELECTED" })),
    ).toBe("Not Cleared");
  });

  it("Not Cleared for WAITLISTED", () => {
    expect(
      rosterRowCategory(rosterRow({ final_result_status: "WAITLISTED" })),
    ).toBe("Not Cleared");
  });

  it("Not Cleared for WITHDRAWN", () => {
    expect(
      rosterRowCategory(rosterRow({ final_result_status: "WITHDRAWN" })),
    ).toBe("Not Cleared");
  });
});

describe("rosterFinalResultLabel", () => {
  it("Published Cleared when SELECTED + PUBLISHED", () => {
    expect(
      rosterFinalResultLabel(
        rosterRow({
          final_result_status: "SELECTED",
          final_selection_header_status: "PUBLISHED",
          is_actionable: true,
        }),
      ),
    ).toBe("Cleared");
  });

  it("Draft Cleared when SELECTED + DRAFT (still Pending tab)", () => {
    const row = rosterRow({
      final_result_status: "SELECTED",
      final_selection_header_status: "DRAFT",
      is_actionable: false,
    });
    expect(rosterRowCategory(row)).toBe("Pending");
    expect(isDraftClearedRosterRow(row)).toBe(true);
    expect(rosterFinalResultLabel(row)).toBe("Draft Cleared");
  });

  it("Pending when no final result", () => {
    expect(rosterFinalResultLabel(rosterRow())).toBe("Pending");
  });

  it("Not Cleared for NOT_SELECTED", () => {
    expect(
      rosterFinalResultLabel(rosterRow({ final_result_status: "NOT_SELECTED" })),
    ).toBe("Not Cleared");
  });
});

// ---------------------------------------------------------------------------
// 2. rosterOfferLetterLabel
// ---------------------------------------------------------------------------

describe("rosterOfferLetterLabel", () => {
  it("dash when not cleared", () => {
    expect(rosterOfferLetterLabel(rosterRow({ final_result_status: "NOT_SELECTED" }))).toBe("—");
  });

  it("dash when SELECTED but not actionable (draft header)", () => {
    expect(
      rosterOfferLetterLabel(
        rosterRow({
          final_result_status: "SELECTED",
          is_actionable: false,
        }),
      ),
    ).toBe("—");
  });

  it("Awaiting by default when actionable with offer but no receipt", () => {
    expect(
      rosterOfferLetterLabel(
        rosterRow({
          final_result_status: "SELECTED",
          is_actionable: true,
          offer_id: "o1111111-1111-4111-8111-111111111111",
          offer_letter_reference: "REF-2026-001", // reference alone is NOT sufficient
        }),
      ),
    ).toBe("Awaiting");
  });

  it("Received when offer_letter_received_at is set", () => {
    expect(
      rosterOfferLetterLabel(
        rosterRow({
          final_result_status: "SELECTED",
          is_actionable: true,
          offer_letter_received_at: "2026-10-10T10:00:00Z",
        }),
      ),
    ).toBe("Received");
  });

  it("Received when offer_letter_storage_path is set (file uploaded)", () => {
    expect(
      rosterOfferLetterLabel(
        rosterRow({
          final_result_status: "SELECTED",
          is_actionable: true,
          offer_letter_storage_path:
            "inst-id/offers/offer-id/letters/offer-letter.pdf",
        }),
      ),
    ).toBe("Received");
  });
});

// ---------------------------------------------------------------------------
// 3. rosterAcceptanceLabel
// ---------------------------------------------------------------------------

describe("rosterAcceptanceLabel", () => {
  it("dash when no offer", () => {
    expect(rosterAcceptanceLabel(rosterRow())).toBe("—");
  });

  it("Awaiting when PUBLISHED", () => {
    expect(
      rosterAcceptanceLabel(
        rosterRow({ offer_status: "PUBLISHED", is_actionable: true }),
      ),
    ).toBe("Awaiting");
  });

  it("Accepted when ACCEPTED", () => {
    expect(
      rosterAcceptanceLabel(
        rosterRow({ offer_status: "ACCEPTED", is_actionable: true }),
      ),
    ).toBe("Accepted");
  });

  it("Declined when DECLINED", () => {
    expect(
      rosterAcceptanceLabel(
        rosterRow({ offer_status: "DECLINED", is_actionable: true }),
      ),
    ).toBe("Declined");
  });
});

// ---------------------------------------------------------------------------
// 4. rosterJoiningLabel
// ---------------------------------------------------------------------------

describe("rosterJoiningLabel", () => {
  it("dash when no joining and offer not accepted", () => {
    expect(rosterJoiningLabel(rosterRow())).toBe("—");
  });

  it("Awaiting when AWAITING_JOINING", () => {
    expect(
      rosterJoiningLabel(rosterRow({ joining_status: "AWAITING_JOINING" })),
    ).toBe("Awaiting");
  });

  it("Joined when JOINED", () => {
    expect(rosterJoiningLabel(rosterRow({ joining_status: "JOINED" }))).toBe("Joined");
  });

  it("Not Joined when NOT_JOINED", () => {
    expect(
      rosterJoiningLabel(rosterRow({ joining_status: "NOT_JOINED" })),
    ).toBe("Not Joined");
  });
});

// ---------------------------------------------------------------------------
// 5. summarizeDriveOutcomeRoster
// ---------------------------------------------------------------------------

describe("summarizeDriveOutcomeRoster", () => {
  it("counts across all categories", () => {
    const rows = [
      // Pending — no result
      rosterRow({ registration_id: "r1" }),
      // Cleared + actionable, with offer and joining
      rosterRow({
        registration_id: "r2",
        final_result_status: "SELECTED",
        final_selection_header_status: "PUBLISHED",
        is_actionable: true,
        offer_id: "o1",
        offer_status: "ACCEPTED",
        joining_status: "JOINED",
        offer_letter_received_at: "2026-10-10T10:00:00Z",
      }),
      // Cleared + actionable, awaiting offer
      rosterRow({
        registration_id: "r3",
        final_result_status: "SELECTED",
        final_selection_header_status: "PUBLISHED",
        is_actionable: true,
      }),
      // Not Cleared
      rosterRow({ registration_id: "r4", final_result_status: "NOT_SELECTED" }),
      // Cleared but draft (not actionable) → pending bucket
      rosterRow({
        registration_id: "r5",
        final_result_status: "SELECTED",
        final_selection_header_status: "DRAFT",
        is_actionable: false,
      }),
    ];
    const summary = summarizeDriveOutcomeRoster(rows);
    expect(summary.totalRegistered).toBe(5);
    // cleared = actionable SELECTED only (PUBLISHED/CLOSED header) → r2, r3
    expect(summary.cleared).toBe(2);
    expect(summary.actionableCleared).toBe(2); // same as cleared
    expect(summary.notCleared).toBe(1); // r4
    // r1 (no result) + r5 (SELECTED+DRAFT) = pending 2
    expect(summary.pending).toBe(2);
    expect(summary.draftCleared).toBe(1); // r5
    expect(summary.withOffers).toBe(1); // r2
    expect(summary.accepted).toBe(1); // r2
    expect(summary.joined).toBe(1); // r2
    expect(summary.letterReceived).toBe(1); // r2
  });

  it("empty roster returns all zeros", () => {
    const s = summarizeDriveOutcomeRoster([]);
    expect(s.totalRegistered).toBe(0);
    expect(s.cleared).toBe(0);
    expect(s.joined).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// 6. File existence and source contracts
// ---------------------------------------------------------------------------

describe("source file contracts", () => {
  it("simplified workspace file exists", () => {
    expect(existsSync(path.resolve(process.cwd(), simplifiedWorkspacePath))).toBe(true);
  });

  it("roster service file exists", () => {
    expect(existsSync(path.resolve(process.cwd(), rosterServicePath))).toBe(true);
  });

  it("offer-letter lib exists", () => {
    expect(existsSync(path.resolve(process.cwd(), offerLetterLibPath))).toBe(true);
  });

  it("offer-letters service exists", () => {
    expect(existsSync(path.resolve(process.cwd(), offerLetterServicePath))).toBe(true);
  });

  it("page uses simplified workspace and aggregate roster service", () => {
    const page = read(pagePath);
    expect(page).toContain("OffersJoiningSimplifiedWorkspace");
    expect(page).toContain("listPlacementOffersJoiningAggregateRoster");
    expect(page).not.toContain("listPlacementDriveOutcomeRoster");
    expect(page).toContain("summarizeDriveOutcomeRoster");
    expect(page).toContain("selectedCompanyId");
    expect(page).toContain("selectedDriveId");
    expect(page).not.toContain("loadPlacementDriveOptions");
    expect(page).not.toContain("Select Company");
  });

  it("simplified workspace uses task-oriented Offers & Joining command center", () => {
    const src = read(simplifiedWorkspacePath);
    expect(src).toContain("All Offers");
    expect(src).toContain("Awaiting Response");
    expect(src).toContain("Joining Pending");
    expect(src).toContain("Joined");
    expect(src).toContain("Not Joined");
    expect(src).toContain('label: "Student"');
    expect(src).toContain("Company / Drive");
    expect(src).toContain("Next step");
    expect(src).toContain('label: "Offer"');
    expect(src).toContain('label: "Joining"');
    expect(src).toContain("Actions");
    expect(src).toContain("summarizeOffersJoiningCommandCenter");
    expect(src).toContain("resolveOffersJoiningDisplayState");
    expect(src).toContain("displayOfferStatus");
    expect(src).toContain("PlacementStaffSurface");
    expect(src).toContain("PlacementToolbar");
    expect(src).toContain("PlacementPageHeader");
    expect(src).toContain("All companies");
    expect(src).toContain("All drives");
    expect(src).toContain("scopedRows");
    expect(src).not.toContain("Choose a company and drive to begin");
    expect(src).not.toContain("Select Company");
    expect(src).not.toContain("Select Company first");
    expect(src).toContain("Offers Issued");
    expect(src).not.toContain("All Students");
  });

  it("simplified workspace has manage/view modal sections A-D", () => {
    const src = read(simplifiedWorkspacePath);
    expect(src).toContain("Offer Details");
    expect(src).toContain("Offer Letter");
    expect(src).toContain("Student Decision");
    expect(src).toContain("Joining");
    expect(src).toContain("Placement progress");
    expect(src).toContain("Save Draft");
    expect(src).toContain("Mark ready");
    expect(src).toContain("attachPlacementOfferLetterAction");
    expect(src).toContain("getPlacementOfferLetterSignedUrlAction");
    expect(src).toContain("Upload Offer Letter");
    expect(src).toContain('openOfferLetter("view")');
    expect(src).toContain('openOfferLetter("download")');
    expect(src).toContain("Replace Letter");
    expect(src).toContain("Replace Offer Letter");
    expect(src).toContain("Manage");
    expect(src).toContain("View");
    expect(src).toContain('size="workspace"');
    expect(src).toContain("md:flex-row");
    expect(src).toContain("Upload Offer Letter");
  });

  it("simplified workspace dispatches correct action for Manage (actionable) vs View", () => {
    const src = read(simplifiedWorkspacePath);
    // Manage button only shown when is_actionable + Cleared
    expect(src).toContain("isManageable");
    expect(src).toContain('title={isManageable ? "Manage offer and joining" : "View record"}');
  });

  it("roster service tries RPC and falls back on PGRST202", () => {
    const src = read(rosterServicePath);
    expect(src).toContain("list_placement_drive_outcome_roster");
    expect(src).toContain("PGRST202");
    expect(src).toContain("listRosterComposed");
    expect(src).toContain("REGISTERED");
  });

  it("aggregate roster uses joining board RPC once and preserves offer/drive identity", () => {
    const src = read(rosterServicePath);
    expect(src).toContain("listPlacementOffersJoiningAggregateRoster");
    expect(src).toContain("listPlacementOffersJoiningBoard");
    expect(src).toContain("boardRowToRosterRow");
    expect(src).toContain("final_selection_result_id");
    expect(src).toContain("drive_id");
    expect(src).toContain("company_id");
    expect(src).toContain("offer_id");
    expect(src).toContain("chunkSize");
    expect(src).not.toMatch(/for\s*\(.*drives.*\)\s*\{[\s\S]*listPlacementDriveOutcomeRoster/);
  });

  it("simplified workspace empty states cover no data, filter miss, and unauthorized-empty messaging", () => {
    const src = read(simplifiedWorkspacePath);
    expect(src).toContain("No authorized offers yet");
    expect(src).toContain("No offers match the selected company or drive");
    expect(src).toContain("No students match these filters");
    expect(src).toContain("emptyMessage");
  });

  it("composed roster resolves journey identity display and qualification department", () => {
    const src = read(rosterServicePath);
    expect(src).toContain("loadPlacementJourneyStudentDisplays");
    expect(src).toContain("placement_identity_id");
    expect(src).toContain("preferFinalSelectionHeader");
    expect(src).not.toMatch(/from\("student_profiles"\)[\s\S]*\.in\("id", studentIds\)/);
  });

  it("simplified workspace shows Draft Cleared distinctly and keeps Manage only for published Cleared", () => {
    const src = read(simplifiedWorkspacePath);
    expect(src).toContain("rosterFinalResultLabel");
    expect(src).toContain("isDraftClearedRosterRow");
    expect(src).toContain("Draft Cleared");
    expect(src).toContain('title={isManageable ? "Manage offer and joining" : "View record"}');
  });

  it("offer-letter lib has path builder and validator", () => {
    const src = read(offerLetterLibPath);
    expect(src).toContain("buildPlacementOfferLetterStoragePath");
    expect(src).toContain("validatePlacementOfferLetterUpload");
    expect(src).toContain("10 * 1024 * 1024");
    expect(src).toContain("application/pdf");
    expect(src).toContain("Upload a PDF file only.");
    expect(src).not.toContain("image/jpeg");
    expect(src).not.toContain("image/png");
  });

  it("offer letter upload control accepts PDF only", () => {
    const src = read(simplifiedWorkspacePath);
    expect(src).toContain('accept=".pdf,application/pdf"');
    expect(src).toContain("validatePlacementOfferLetterUpload");
    expect(src).toContain("PDF only · Max 10 MB");
    expect(src).not.toContain("image/jpeg");
    expect(src).not.toContain("PDF, JPG");
  });

  it("offer-letters service has attach, mark received, signed URL functions", () => {
    const src = read(offerLetterServicePath);
    expect(src).toContain("attachPlacementOfferLetter");
    expect(src).toContain("normalizePlacementOfferLetterMime");
    expect(src).toContain("markPlacementOfferLetterReceived");
    expect(src).toContain("getPlacementOfferLetterSignedUrl");
    expect(src).toContain("listPlacementOfferLetterDocuments");
  });
});

// ---------------------------------------------------------------------------
// 7. New migration content
// ---------------------------------------------------------------------------

describe("migration 20261010 — offer letter and drive roster", () => {
  it("migration file exists", () => {
    expect(existsSync(path.resolve(process.cwd(), newMigrationPath))).toBe(true);
  });

  it("adds offer letter receipt columns to placement_offers", () => {
    const sql = read(newMigrationPath);
    expect(sql).toContain("offer_letter_received_at");
    expect(sql).toContain("offer_letter_received_by");
    expect(sql).toContain("offer_letter_storage_path");
    expect(sql).toContain("offer_letter_file_name");
    expect(sql).toContain("offer_letter_mime_type");
    expect(sql).toContain("offer_letter_size_bytes");
    expect(sql).toContain("offer_letter_uploaded_at");
    expect(sql).toContain("offer_letter_uploaded_by");
  });

  it("creates placement_offer_letter_documents table", () => {
    const sql = read(newMigrationPath);
    expect(sql).toContain("placement_offer_letter_documents");
    expect(sql).toContain("is_current");
    expect(sql).toContain("replaced_at");
    expect(sql).toContain("enable row level security");
  });

  it("creates storage path helper and extends can_manage", () => {
    const sql = read(newMigrationPath);
    expect(sql).toContain("placement_documents_storage_path_is_offer_letter");
    expect(sql).toContain("placement_documents_storage_can_manage");
    expect(sql).toContain("offers/{offer_id}/letters/");
    expect(sql).not.toContain("public.app_users");
    expect(sql).toContain("current_app_user_institution_id()");
    // Preserve one-arg storage.objects policy contract; do not add unused two-arg overload.
    expect(sql).toMatch(
      /create or replace function public\.placement_documents_storage_can_manage\(\s*object_name text\s*\)/,
    );
    expect(sql).not.toMatch(
      /placement_documents_storage_can_manage\(\s*p_bucket text\s*,\s*p_path\s+text\s*\)/,
    );
    expect(sql).toContain("placement_documents_storage_path_is_jd(object_name)");
    expect(sql).toContain("placement_documents_storage_path_is_offer_letter(object_name)");
  });

  it("creates drive roster RPC", () => {
    const sql = read(newMigrationPath);
    expect(sql).toContain("list_placement_drive_outcome_roster");
    expect(sql).toContain("REGISTERED");
    expect(sql).toContain("placement_offer_require_operator");
    expect(sql).toContain("PLACEMENT_ROSTER_DRIVE_NOT_FOUND");
  });

  it("roster RPC joins journey identity → profile/qualification (no INNER drop on profiles)", () => {
    const sql = read(newMigrationPath);
    expect(sql).toContain("placement_student_identities");
    expect(sql).toContain("qq.placement_identity_id = reg.student_id");
    expect(sql).toContain("sp.id = i.student_profile_id");
    expect(sql).toContain("left join public.student_profiles sp");
    expect(sql).not.toMatch(/join public\.student_profiles sp\s+on sp\.id = reg\.student_id/);
    expect(sql).not.toMatch(/q\.student_id = reg\.student_id/);
  });

  it("creates mark_placement_offer_letter_received RPC admin-only", () => {
    const sql = read(newMigrationPath);
    expect(sql).toContain("mark_placement_offer_letter_received");
    expect(sql).toContain("is_placements_admin");
    expect(sql).toContain("PLACEMENT_OFFER_FORBIDDEN_RECEIPT");
  });

  it("grants execute to authenticated; revokes public and anon", () => {
    const sql = read(newMigrationPath);
    expect(sql).toContain("grant execute on function public.list_placement_drive_outcome_roster");
    expect(sql).toContain("to authenticated");
    expect(sql).toContain("revoke all on function public.list_placement_drive_outcome_roster");
    expect(sql).toContain("from public, anon");
    expect(sql).not.toContain("supabase db push");
  });
});
