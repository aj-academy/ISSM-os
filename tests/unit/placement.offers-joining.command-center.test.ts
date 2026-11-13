import { describe, expect, it } from "vitest";
import {
  OFFERS_JOINING_TASK_VIEW_LABELS,
  offersJoiningTaskViewMatches,
  resolveOffersJoiningDisplayState,
  summarizeOffersJoiningCommandCenter,
} from "@/lib/placement/offers-joining-display";
import type { PlacementDriveOutcomeRosterRow } from "@/types/placement";

function row(
  overrides: Partial<PlacementDriveOutcomeRosterRow> = {},
): PlacementDriveOutcomeRosterRow {
  return {
    registration_id: "r1",
    student_id: "s1",
    drive_id: "d1",
    company_id: "c1",
    company_name: "Acme",
    drive_title: "Campus Drive",
    hiring_role: "Analyst",
    full_name: "Sample Student",
    register_number: "R001",
    department: "Finance",
    campus: "ALU",
    specialization: "Finance",
    final_selection_result_id: "fs1",
    final_result_status: "SELECTED",
    final_selection_header_status: "PUBLISHED",
    is_actionable: true,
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

describe("offers & joining command-center mapping", () => {
  it("does not treat PUBLISHED as accepted", () => {
    const published = row({
      offer_id: "o1",
      offer_status: "PUBLISHED",
    });
    expect(resolveOffersJoiningDisplayState(published)).toBe("awaiting_response");
    expect(offersJoiningTaskViewMatches(published, "AWAITING_RESPONSE")).toBe(true);
    expect(offersJoiningTaskViewMatches(published, "JOINING_PENDING")).toBe(false);
  });

  it("keeps joining pending only after acceptance", () => {
    const accepted = row({
      offer_id: "o1",
      offer_status: "ACCEPTED",
      joining_status: "AWAITING_JOINING",
    });
    expect(resolveOffersJoiningDisplayState(accepted)).toBe("joining_pending");
    expect(offersJoiningTaskViewMatches(accepted, "JOINING_PENDING")).toBe(true);
  });

  it("summarizes issued vs awaiting response vs joined without inventing counts", () => {
    const rows = [
      row({ student_id: "a", offer_id: "o1", offer_status: "PUBLISHED" }),
      row({
        student_id: "b",
        offer_id: "o2",
        offer_status: "ACCEPTED",
        joining_status: "AWAITING_JOINING",
      }),
      row({
        student_id: "c",
        offer_id: "o3",
        offer_status: "ACCEPTED",
        joining_status: "JOINED",
      }),
      row({ student_id: "d", is_actionable: false, final_result_status: "NOT_SELECTED" }),
      row({ student_id: "e", offer_id: null, offer_status: null }),
    ];
    const summary = summarizeOffersJoiningCommandCenter(rows);
    expect(summary.offersIssued).toBe(3);
    expect(summary.awaitingResponse).toBe(1);
    expect(summary.awaitingJoining).toBe(1);
    expect(summary.joined).toBe(1);
    expect(summary.needsOfferAction).toBe(1);
    expect(summary.uniqueStudentsJoined).toBe(1);
    expect(OFFERS_JOINING_TASK_VIEW_LABELS.ALL_OFFERS).toBe("All Offers");
  });

  it("preserves multiple offers as separate actionable rows", () => {
    const rows = [
      row({
        student_id: "same",
        registration_id: "r1",
        final_selection_result_id: "fs1",
        offer_id: "o1",
        offer_status: "PUBLISHED",
      }),
      row({
        student_id: "same",
        registration_id: "r2",
        final_selection_result_id: "fs2",
        offer_id: "o2",
        offer_status: "ACCEPTED",
        joining_status: "JOINED",
      }),
    ];
    expect(rows.filter((item) => offersJoiningTaskViewMatches(item, "ALL_OFFERS"))).toHaveLength(2);
    expect(summarizeOffersJoiningCommandCenter(rows).uniqueStudentsIssued).toBe(1);
  });
});
