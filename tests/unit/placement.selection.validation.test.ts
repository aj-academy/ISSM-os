import { describe, expect, it } from "vitest";
import {
  selectionDecisionImportRowSchema,
  selectionDecisionUpsertSchema,
  selectionGenerateCandidatesSchema,
  selectionStageInputSchema,
  selectionStageTransitionSchema,
} from "@/lib/validation/placement";

describe("placement selection validation", () => {
  it("accepts a valid stage create payload", () => {
    const parsed = selectionStageInputSchema.safeParse({
      driveId: "11111111-1111-4111-8111-111111111111",
      stageType: "SHORTLIST",
      displayName: "Company shortlist",
      sequenceNo: 1,
      scheduledAt: null,
      stageMode: "OFFLINE",
      venue: "Hall A",
      instructions: "Bring ID",
    });
    expect(parsed.success).toBe(true);
  });

  it("accepts GROUP_DISCUSSION as a first-class stage type", () => {
    const parsed = selectionStageInputSchema.safeParse({
      driveId: "11111111-1111-4111-8111-111111111111",
      stageType: "GROUP_DISCUSSION",
      displayName: "GD Batch morning",
      sequenceNo: 2,
    });
    expect(parsed.success).toBe(true);
  });

  it("requires assessment source ref for ASSESSMENT_QUALIFIED", () => {
    const missing = selectionGenerateCandidatesSchema.safeParse({
      stageId: "11111111-1111-4111-8111-111111111111",
      source: "ASSESSMENT_QUALIFIED",
    });
    expect(missing.success).toBe(false);

    const ok = selectionGenerateCandidatesSchema.safeParse({
      stageId: "11111111-1111-4111-8111-111111111111",
      source: "ASSESSMENT_QUALIFIED",
      sourceRefId: "22222222-2222-4222-8222-222222222222",
    });
    expect(ok.success).toBe(true);
  });

  it("accepts shared decision values", () => {
    for (const decision of [
      "PENDING",
      "PROGRESSED",
      "NOT_PROGRESSED",
      "ON_HOLD",
      "ABSENT",
      "WITHDRAWN",
    ]) {
      const parsed = selectionDecisionUpsertSchema.safeParse({
        stageId: "11111111-1111-4111-8111-111111111111",
        studentId: "22222222-2222-4222-8222-222222222222",
        decision,
      });
      expect(parsed.success).toBe(true);
    }
  });

  it("validates import rows for identity and decision", () => {
    expect(
      selectionDecisionImportRowSchema.safeParse({
        registerNumber: "21CS001",
        decision: "PROGRESSED",
      }).success,
    ).toBe(true);
    expect(
      selectionDecisionImportRowSchema.safeParse({
        registerNumber: "21CS001",
        decision: "HIRED",
      }).success,
    ).toBe(false);
    expect(
      selectionDecisionImportRowSchema.safeParse({
        decision: "PROGRESSED",
      }).success,
    ).toBe(false);
  });

  it("accepts lifecycle transition payloads", () => {
    const parsed = selectionStageTransitionSchema.safeParse({
      id: "11111111-1111-4111-8111-111111111111",
      expectedStatus: "RESULTS_DRAFT",
      nextStatus: "RESULTS_PUBLISHED",
      reason: null,
    });
    expect(parsed.success).toBe(true);
  });
});
