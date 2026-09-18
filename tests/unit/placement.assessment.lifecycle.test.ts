import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertAssessmentDraftEditable,
  assertCanEnterAssessmentResults,
  assertCanGenerateAssessmentParticipants,
  assertCanTransitionAssessment,
  canEnterAssessmentResults,
  canGenerateAssessmentParticipants,
  canTransitionAssessment,
} from "@/lib/placement/assessment-lifecycle";

describe("placement assessment lifecycle", () => {
  it("allows DRAFT to SCHEDULED and CANCELLED", () => {
    expect(canTransitionAssessment("DRAFT", "SCHEDULED")).toBe(true);
    expect(canTransitionAssessment("DRAFT", "CANCELLED")).toBe(true);
    expect(() => assertCanTransitionAssessment("DRAFT", "SCHEDULED")).not.toThrow();
  });

  it("rejects DRAFT to RESULTS_PUBLISHED", () => {
    expect(canTransitionAssessment("DRAFT", "RESULTS_PUBLISHED")).toBe(false);
    expect(() => assertCanTransitionAssessment("DRAFT", "RESULTS_PUBLISHED")).toThrow(AppError);
  });

  it("allows SCHEDULED to COMPLETED", () => {
    expect(canTransitionAssessment("SCHEDULED", "COMPLETED")).toBe(true);
  });

  it("allows COMPLETED to RESULTS_DRAFT", () => {
    expect(canTransitionAssessment("COMPLETED", "RESULTS_DRAFT")).toBe(true);
  });

  it("allows RESULTS_DRAFT to RESULTS_PUBLISHED", () => {
    expect(canTransitionAssessment("RESULTS_DRAFT", "RESULTS_PUBLISHED")).toBe(true);
  });

  it("treats RESULTS_PUBLISHED and CANCELLED as terminal", () => {
    expect(canTransitionAssessment("RESULTS_PUBLISHED", "RESULTS_DRAFT")).toBe(false);
    expect(canTransitionAssessment("CANCELLED", "DRAFT")).toBe(false);
    expect(() => assertCanTransitionAssessment("RESULTS_PUBLISHED", "CANCELLED")).toThrow(AppError);
  });

  it("only allows draft edits on DRAFT", () => {
    expect(() => assertAssessmentDraftEditable("DRAFT")).not.toThrow();
    expect(() => assertAssessmentDraftEditable("SCHEDULED")).toThrow(AppError);
  });

  it("limits result entry to COMPLETED and RESULTS_DRAFT", () => {
    expect(canEnterAssessmentResults("COMPLETED")).toBe(true);
    expect(canEnterAssessmentResults("RESULTS_DRAFT")).toBe(true);
    expect(canEnterAssessmentResults("SCHEDULED")).toBe(false);
    expect(() => assertCanEnterAssessmentResults("RESULTS_PUBLISHED")).toThrow(AppError);
  });

  it("limits participant generation to scheduled and result-entry states", () => {
    expect(canGenerateAssessmentParticipants("SCHEDULED")).toBe(true);
    expect(canGenerateAssessmentParticipants("COMPLETED")).toBe(true);
    expect(canGenerateAssessmentParticipants("RESULTS_DRAFT")).toBe(true);
    expect(canGenerateAssessmentParticipants("DRAFT")).toBe(false);
    expect(() => assertCanGenerateAssessmentParticipants("CANCELLED")).toThrow(AppError);
  });
});
