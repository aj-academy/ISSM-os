import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  isDraftClearedRosterRow,
  rosterFinalResultLabel,
  rosterRowCategory,
  type PlacementDriveOutcomeRosterRow,
} from "@/types/placement";
import { summarizeDriveOutcomeRoster } from "@/lib/placement/drive-outcome-display";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

function row(
  overrides: Partial<PlacementDriveOutcomeRosterRow> = {},
): PlacementDriveOutcomeRosterRow {
  return {
    registration_id: "r1",
    student_id: "i1",
    drive_id: "d1",
    company_id: "c1",
    company_name: "aj academy",
    drive_title: "BA",
    hiring_role: "BA",
    full_name: "Aarav Krishnan",
    register_number: "—",
    department: "Finance",
    campus: "ALU",
    specialization: "Finance",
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

describe("Offers & Joining student identity mapping contracts", () => {
  it("1-3. composed roster maps name/register/department via journey identity + qualification", () => {
    const roster = read("src/server/services/placement/offers-joining-roster.ts");
    const journey = read("src/server/services/placement/journey-student-display.ts");
    expect(roster).toContain("loadPlacementJourneyStudentDisplays");
    expect(roster).toContain('from("placement_student_qualifications")');
    expect(roster).toContain(".in(\"placement_identity_id\", studentIds)");
    expect(roster).toContain("displayOrDash(display?.name)");
    expect(roster).toContain("displayOrDash(display?.registerNumber)");
    expect(journey).toContain("placement_student_identities");
    expect(journey).toContain("placement_identity_id");
    expect(journey).toContain("profile?.full_name ?? qual?.full_name");
  });

  it("4. keeps one row per registration (no student duplication join)", () => {
    const roster = read("src/server/services/placement/offers-joining-roster.ts");
    expect(roster).toContain("return registrations.map((reg) => {");
    expect(roster).not.toContain("flatMap");
    const sql = read(
      "supabase/migrations/20261010130000_placement_offers_letter_and_drive_roster.sql",
    );
    expect(sql).toContain("left join lateral");
    expect(sql).toContain("limit 1");
  });

  it("5-8. published / draft / not cleared / pending labels", () => {
    expect(
      rosterFinalResultLabel(
        row({
          final_result_status: "SELECTED",
          final_selection_header_status: "PUBLISHED",
          is_actionable: true,
        }),
      ),
    ).toBe("Cleared");
    expect(
      rosterFinalResultLabel(
        row({
          final_result_status: "SELECTED",
          final_selection_header_status: "DRAFT",
          is_actionable: false,
        }),
      ),
    ).toBe("Draft Cleared");
    expect(rosterRowCategory(row({ final_result_status: "NOT_SELECTED" }))).toBe(
      "Not Cleared",
    );
    expect(rosterFinalResultLabel(row())).toBe("Pending");
    expect(
      isDraftClearedRosterRow(
        row({
          final_result_status: "SELECTED",
          final_selection_header_status: "RESULTS_DRAFT",
        }),
      ),
    ).toBe(true);
  });

  it("9. drive-scoped roster filters by selected drive registrations only", () => {
    const roster = read("src/server/services/placement/offers-joining-roster.ts");
    expect(roster).toContain('.eq("drive_id", driveId)');
    expect(roster).toContain('.eq("status", "REGISTERED")');
  });

  it("10. institution isolation on composed and RPC paths", () => {
    const roster = read("src/server/services/placement/offers-joining-roster.ts");
    const sql = read(
      "supabase/migrations/20261010130000_placement_offers_letter_and_drive_roster.sql",
    );
    expect(roster).toContain("institution_id");
    expect(roster).toContain("requirePlacementOperator");
    expect(sql).toContain("placement_offer_require_operator");
    expect(sql).toContain("d.institution_id = v_inst");
    expect(sql).toContain("i.institution_id = v_inst");
  });

  it("11. missing optional student fields stay dash / null without inventing identities", () => {
    const roster = read("src/server/services/placement/offers-joining-roster.ts");
    expect(roster).toContain("displayOrDash");
    expect(roster).not.toContain("Placeholder Student");
    expect(roster).not.toContain("Aarav Krishnan");
  });

  it("12. multiple students in one drive keep distinct registration keys", () => {
    const summary = summarizeDriveOutcomeRoster([
      row({
        registration_id: "r-a",
        student_id: "8491ca92-4a32-4a7a-8bea-c29e9c0e6316",
        full_name: "Aarav Krishnan",
        department: "Finance",
        final_result_status: "SELECTED",
        final_selection_header_status: "DRAFT",
      }),
      row({
        registration_id: "r-b",
        student_id: "320d24e8-20f3-4c2e-ad45-8e21456001f0",
        full_name: "Aishwarya R",
        department: "Marketing",
      }),
    ]);
    expect(summary.totalRegistered).toBe(2);
    expect(summary.cleared).toBe(0);
    expect(summary.draftCleared).toBe(1);
    expect(summary.pending).toBe(2);
  });

  it("13-14. offer-letter authz and existing offers preserved in migration", () => {
    const letters = read("src/server/services/placement/offer-letters.ts");
    const sql = read(
      "supabase/migrations/20261010130000_placement_offers_letter_and_drive_roster.sql",
    );
    expect(letters).toContain("assertCanManagePlacementOffer");
    expect(letters).toContain("requirePlacementOperator");
    expect(sql).toContain("add column if not exists");
    expect(sql).toContain("create table if not exists public.placement_offer_letter_documents");
    expect(sql).not.toContain("drop table");
    expect(sql).not.toContain("truncate");
  });
});
