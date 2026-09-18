import { describe, expect, it } from "vitest";
import {
  assessmentGenerateParticipantsSchema,
  assessmentInputSchema,
  assessmentResultImportRowSchema,
  assessmentResultUpsertSchema,
  assessmentTransitionSchema,
} from "@/lib/validation/placement";

describe("placement assessment validation", () => {
  it("accepts a numeric assessment create payload", () => {
    const parsed = assessmentInputSchema.safeParse({
      driveId: "11111111-1111-4111-8111-111111111111",
      name: "Aptitude Round 1",
      assessmentType: "APTITUDE",
      assessmentMode: "OFFLINE",
      scoringMode: "NUMERIC",
      scheduledAt: "2099-12-01T10:00",
      maxMarks: 100,
      qualifyingMarks: 60,
      instructions: "Bring ID card",
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects qualifying marks above max and marks on outcome-only scoring", () => {
    const over = assessmentInputSchema.safeParse({
      driveId: "11111111-1111-4111-8111-111111111111",
      name: "Aptitude Round 1",
      assessmentType: "APTITUDE",
      assessmentMode: "ONLINE",
      scoringMode: "NUMERIC",
      maxMarks: 50,
      qualifyingMarks: 80,
    });
    const outcomeOnly = assessmentInputSchema.safeParse({
      driveId: "11111111-1111-4111-8111-111111111111",
      name: "GD Round",
      assessmentType: "GROUP_DISCUSSION",
      assessmentMode: "OFFLINE",
      scoringMode: "OUTCOME_ONLY",
      maxMarks: 10,
    });
    expect(over.success).toBe(false);
    expect(outcomeOnly.success).toBe(false);
  });

  it("accepts transitions and participant generation sources", () => {
    const transition = assessmentTransitionSchema.safeParse({
      id: "11111111-1111-4111-8111-111111111111",
      expectedStatus: "RESULTS_DRAFT",
      nextStatus: "RESULTS_PUBLISHED",
    });
    const generate = assessmentGenerateParticipantsSchema.safeParse({
      assessmentId: "11111111-1111-4111-8111-111111111111",
      source: "PRESENT",
    });
    expect(transition.success).toBe(true);
    expect(generate.success).toBe(true);
  });

  it("accepts result upsert and strips browser identity fields", () => {
    const parsed = assessmentResultUpsertSchema.safeParse({
      assessmentId: "11111111-1111-4111-8111-111111111111",
      studentId: "22222222-2222-4222-8222-222222222222",
      score: 72,
      outcome: "QUALIFIED",
      reason: null,
      institutionId: "33333333-3333-4333-8333-333333333333",
      actorUserId: "44444444-4444-4444-8444-444444444444",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).not.toHaveProperty("institutionId");
      expect(parsed.data).not.toHaveProperty("actorUserId");
      expect(parsed.data.outcome).toBe("QUALIFIED");
    }
  });

  it("requires register_number or student_id on import rows", () => {
    const missing = assessmentResultImportRowSchema.safeParse({
      score: 50,
      outcome: "NOT_QUALIFIED",
    });
    const byRegister = assessmentResultImportRowSchema.safeParse({
      registerNumber: "21CS001",
      score: 50,
      outcome: "QUALIFIED",
    });
    expect(missing.success).toBe(false);
    expect(byRegister.success).toBe(true);
  });
});
