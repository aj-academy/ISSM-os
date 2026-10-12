import { describe, expect, it } from "vitest";
import { buildPlacementWorkflow } from "@/lib/placement/offers-joining-workflow";
import type { PlacementDriveOutcomeRosterRow } from "@/types/placement";

const admin = { canPublish: true, canRecordDecision: true, canFinalizeJoining: true };
const coordinator = { canPublish: false, canRecordDecision: false, canFinalizeJoining: false };

function row(overrides: Partial<PlacementDriveOutcomeRosterRow> = {}): PlacementDriveOutcomeRosterRow {
  return {
    registration_id: "r1",
    student_id: "s1",
    drive_id: "d1",
    company_id: "c1",
    company_name: "AJ Academy",
    drive_title: "BA",
    hiring_role: "Analyst",
    full_name: "Aarav Krishnan",
    register_number: "22BA001",
    department: "MBA",
    campus: "ALU",
    specialization: "Finance",
    final_selection_result_id: "f1",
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

function visual(result: ReturnType<typeof buildPlacementWorkflow>, id: string) {
  return result.steps.find((step) => step.id === id)?.visual;
}

describe("placement offers joining guided workflow", () => {
  it("asks for an employment offer when a cleared student has none", () => {
    const workflow = buildPlacementWorkflow(row(), admin);
    expect(workflow.nextAction).toBe("Create an employment offer.");
    expect(workflow.stage).toBe("Offer Details");
    expect(visual(workflow, "offer")).toBe("current");
    expect(visual(workflow, "letter")).toBe("blocked");
    expect(visual(workflow, "decision")).toBe("blocked");
    expect(visual(workflow, "joining")).toBe("blocked");
  });

  it("keeps a draft on offer details and leaves the letter available", () => {
    const workflow = buildPlacementWorkflow(row({ offer_id: "o1", offer_status: "DRAFT" }), admin);
    expect(workflow.nextAction).toBe("Complete the offer details.");
    expect(visual(workflow, "offer")).toBe("current");
    expect(visual(workflow, "letter")).toBe("upcoming");
    expect(workflow.steps.find((step) => step.id === "letter")?.blockedReason).toBeNull();
  });

  it("points a ready offer at the existing issuance action", () => {
    const workflow = buildPlacementWorkflow(
      row({ offer_id: "o1", offer_status: "READY_TO_PUBLISH" }),
      admin,
    );
    expect(workflow.nextAction).toBe("Complete the existing issuance action.");
    expect(visual(workflow, "offer")).toBe("current");
    expect(workflow.recommendedStep).toBe("offer");
  });

  it("asks for the student response after the offer is issued", () => {
    const workflow = buildPlacementWorkflow(row({ offer_id: "o1", offer_status: "PUBLISHED" }), admin);
    expect(workflow.nextAction).toBe("Record the student's response.");
    expect(workflow.stage).toBe("Student Decision");
    expect(visual(workflow, "offer")).toBe("completed");
    expect(visual(workflow, "decision")).toBe("current");
    expect(visual(workflow, "letter")).toBe("upcoming");
  });

  it("does not treat an uploaded file as a received letter", () => {
    const workflow = buildPlacementWorkflow(
      row({
        offer_id: "o1",
        offer_status: "PUBLISHED",
        offer_letter_storage_path: "offers/o1/letters/file.pdf",
        offer_letter_file_name: "file.pdf",
      }),
      admin,
    );
    expect(visual(workflow, "letter")).toBe("upcoming");
    const received = buildPlacementWorkflow(
      row({
        offer_id: "o1",
        offer_status: "PUBLISHED",
        offer_letter_received_at: "2026-10-01T00:00:00.000Z",
      }),
      admin,
    );
    expect(visual(received, "letter")).toBe("completed");
    expect(received.nextAction).toBe("Record the student's response.");
  });

  it("confirms joining only after acceptance and completes when joined", () => {
    const accepted = buildPlacementWorkflow(
      row({ offer_id: "o1", offer_status: "ACCEPTED", joining_id: "j1", joining_status: "AWAITING_JOINING" }),
      admin,
    );
    expect(accepted.nextAction).toBe("Confirm joining status.");
    expect(visual(accepted, "decision")).toBe("completed");
    expect(visual(accepted, "joining")).toBe("current");

    const declined = buildPlacementWorkflow(row({ offer_id: "o1", offer_status: "DECLINED" }), admin);
    expect(declined.nextAction).toBe("Student declined the offer.");
    expect(visual(declined, "joining")).toBe("blocked");

    const joined = buildPlacementWorkflow(
      row({ offer_id: "o1", offer_status: "ACCEPTED", joining_id: "j1", joining_status: "JOINED" }),
      admin,
    );
    expect(joined.nextAction).toBe("Placement completed.");
    expect(joined.stage).toBe("Joined");
    expect(visual(joined, "joining")).toBe("completed");
  });

  it("keeps Draft Cleared and pending students view-only", () => {
    const draft = buildPlacementWorkflow(
      row({
        final_selection_header_status: "DRAFT",
        is_actionable: false,
      }),
      admin,
    );
    expect(draft.stage).toBe("Draft Cleared");
    expect(draft.nextAction).toBe("View only until Final Selection is published.");
    expect(visual(draft, "offer")).toBe("blocked");

    const pending = buildPlacementWorkflow(
      row({ final_result_status: null, final_selection_header_status: null, is_actionable: false }),
      admin,
    );
    expect(pending.stage).toBe("Pending");
    expect(visual(pending, "offer")).toBe("blocked");
  });

  it("does not grant coordinator issuance or decision actions", () => {
    const ready = buildPlacementWorkflow(
      row({ offer_id: "o1", offer_status: "READY_TO_PUBLISH" }),
      coordinator,
    );
    expect(ready.nextAction).toContain("Placement Admin");
    const issued = buildPlacementWorkflow(row({ offer_id: "o1", offer_status: "PUBLISHED" }), coordinator);
    expect(issued.nextAction).toContain("Placement Admin");
    expect(visual(issued, "decision")).toBe("current");
  });
});
