import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertCanEnterSelectionDecisions,
  assertCanGenerateSelectionCandidates,
  assertCanTransitionSelectionStage,
  assertSelectionStageDraftEditable,
  canEnterSelectionDecisions,
  canGenerateSelectionCandidates,
  canTransitionSelectionStage,
} from "@/lib/placement/selection-lifecycle";

describe("placement selection stage lifecycle", () => {
  it("allows DRAFT to OPEN and CANCELLED", () => {
    expect(canTransitionSelectionStage("DRAFT", "OPEN")).toBe(true);
    expect(canTransitionSelectionStage("DRAFT", "CANCELLED")).toBe(true);
    expect(() => assertCanTransitionSelectionStage("DRAFT", "OPEN")).not.toThrow();
  });

  it("rejects DRAFT to RESULTS_PUBLISHED", () => {
    expect(canTransitionSelectionStage("DRAFT", "RESULTS_PUBLISHED")).toBe(false);
    expect(() => assertCanTransitionSelectionStage("DRAFT", "RESULTS_PUBLISHED")).toThrow(AppError);
  });

  it("allows OPEN to RESULTS_DRAFT", () => {
    expect(canTransitionSelectionStage("OPEN", "RESULTS_DRAFT")).toBe(true);
  });

  it("allows RESULTS_DRAFT to RESULTS_PUBLISHED", () => {
    expect(canTransitionSelectionStage("RESULTS_DRAFT", "RESULTS_PUBLISHED")).toBe(true);
  });

  it("allows RESULTS_PUBLISHED to CLOSED", () => {
    expect(canTransitionSelectionStage("RESULTS_PUBLISHED", "CLOSED")).toBe(true);
  });

  it("treats CLOSED and CANCELLED as terminal", () => {
    expect(canTransitionSelectionStage("CLOSED", "OPEN")).toBe(false);
    expect(canTransitionSelectionStage("CANCELLED", "DRAFT")).toBe(false);
  });

  it("only allows draft edits on DRAFT", () => {
    expect(() => assertSelectionStageDraftEditable("DRAFT")).not.toThrow();
    expect(() => assertSelectionStageDraftEditable("OPEN")).toThrow(AppError);
  });

  it("limits decision entry to OPEN and RESULTS_DRAFT", () => {
    expect(canEnterSelectionDecisions("OPEN")).toBe(true);
    expect(canEnterSelectionDecisions("RESULTS_DRAFT")).toBe(true);
    expect(canEnterSelectionDecisions("DRAFT")).toBe(false);
    expect(() => assertCanEnterSelectionDecisions("RESULTS_PUBLISHED")).toThrow(AppError);
  });

  it("limits candidate generation to OPEN and RESULTS_DRAFT", () => {
    expect(canGenerateSelectionCandidates("OPEN")).toBe(true);
    expect(canGenerateSelectionCandidates("RESULTS_DRAFT")).toBe(true);
    expect(canGenerateSelectionCandidates("DRAFT")).toBe(false);
    expect(() => assertCanGenerateSelectionCandidates("CLOSED")).toThrow(AppError);
  });
});
