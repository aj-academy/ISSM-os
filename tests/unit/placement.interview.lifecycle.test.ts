import { describe, expect, it } from "vitest";
import { AppError } from "@/lib/errors/app-error";
import {
  assertCanOperatePlacementInterviews,
  assertCanTransitionInterviewSession,
  assertInterviewCandidateSchedulable,
  assertInterviewModeReady,
  assertInterviewSessionDraftEditable,
  assertRecommendationAllowed,
  canCorrectInterviewAttendance,
  canMarkInterviewAttendance,
  canOperatePlacementInterviews,
  canTransitionInterviewSession,
  isInterviewCandidateSchedulable,
} from "@/lib/placement/interview-lifecycle";

describe("placement interview lifecycle", () => {
  it("allows DRAFT to SCHEDULED and CANCELLED", () => {
    expect(canTransitionInterviewSession("DRAFT", "SCHEDULED")).toBe(true);
    expect(canTransitionInterviewSession("DRAFT", "CANCELLED")).toBe(true);
    expect(() => assertCanTransitionInterviewSession("DRAFT", "SCHEDULED")).not.toThrow();
  });

  it("rejects a COMPLETED session status", () => {
    expect(canTransitionInterviewSession("SCHEDULED", "CANCELLED")).toBe(true);
    expect(canTransitionInterviewSession("CANCELLED", "SCHEDULED")).toBe(false);
    expect(() => assertCanTransitionInterviewSession("SCHEDULED", "DRAFT")).toThrow(AppError);
  });

  it("only allows draft edits on DRAFT", () => {
    expect(() => assertInterviewSessionDraftEditable("DRAFT")).not.toThrow();
    expect(() => assertInterviewSessionDraftEditable("SCHEDULED")).toThrow(AppError);
  });

  it("blocks cancelled, closed, and published stages plus frozen drives", () => {
    expect(canOperatePlacementInterviews("OPEN", "IN_PROGRESS")).toBe(true);
    expect(canOperatePlacementInterviews("RESULTS_DRAFT", "OPEN")).toBe(true);
    expect(canOperatePlacementInterviews("DRAFT", "OPEN")).toBe(false);
    expect(canOperatePlacementInterviews("CANCELLED", "OPEN")).toBe(false);
    expect(canOperatePlacementInterviews("CLOSED", "OPEN")).toBe(false);
    expect(canOperatePlacementInterviews("RESULTS_PUBLISHED", "OPEN")).toBe(false);
    expect(canOperatePlacementInterviews("OPEN", "CANCELLED")).toBe(false);
    expect(canOperatePlacementInterviews("OPEN", "COMPLETED")).toBe(false);
    expect(() => assertCanOperatePlacementInterviews("RESULTS_PUBLISHED", "OPEN")).toThrow(AppError);
  });

  it("permits PENDING, ON_HOLD, or no decision and blocks terminal P7 decisions", () => {
    expect(isInterviewCandidateSchedulable(null)).toBe(true);
    expect(isInterviewCandidateSchedulable("PENDING")).toBe(true);
    expect(isInterviewCandidateSchedulable("ON_HOLD")).toBe(true);
    expect(isInterviewCandidateSchedulable("NOT_PROGRESSED")).toBe(false);
    expect(isInterviewCandidateSchedulable("WITHDRAWN")).toBe(false);
    expect(isInterviewCandidateSchedulable("PROGRESSED")).toBe(false);
    expect(isInterviewCandidateSchedulable("ABSENT")).toBe(false);
    expect(() => assertInterviewCandidateSchedulable("PROGRESSED")).toThrow(AppError);
    expect(() => assertInterviewCandidateSchedulable("ON_HOLD")).not.toThrow();
  });

  it("requires mode-specific details before scheduling", () => {
    expect(() => assertInterviewModeReady("IN_PERSON", "Hall A", null, null)).not.toThrow();
    expect(() => assertInterviewModeReady("IN_PERSON", null, null, null)).toThrow(AppError);
    expect(() => assertInterviewModeReady("ONLINE", null, "https://meet.example", null)).not.toThrow();
    expect(() => assertInterviewModeReady("ONLINE", "Hall A", null, null)).toThrow(AppError);
    expect(() => assertInterviewModeReady("PHONE", null, null, "Call 10am")).not.toThrow();
    expect(() => assertInterviewModeReady("PHONE", "Hall A", null, null)).toThrow(AppError);
  });

  it("limits attendance mark and correction by appointment status", () => {
    expect(canMarkInterviewAttendance("SCHEDULED")).toBe(true);
    expect(canMarkInterviewAttendance("COMPLETED")).toBe(false);
    expect(canCorrectInterviewAttendance("COMPLETED")).toBe(true);
    expect(canCorrectInterviewAttendance("NO_SHOW")).toBe(true);
    expect(canCorrectInterviewAttendance("SCHEDULED")).toBe(false);
  });

  it("keeps progress recommendations off NO_SHOW appointments", () => {
    expect(() => assertRecommendationAllowed("NONE", "NO_SHOW")).not.toThrow();
    expect(() => assertRecommendationAllowed("HOLD", "COMPLETED")).not.toThrow();
    expect(() => assertRecommendationAllowed("RECOMMEND_PROGRESS", "COMPLETED")).not.toThrow();
    expect(() => assertRecommendationAllowed("RECOMMEND_PROGRESS", "NO_SHOW")).toThrow(AppError);
    expect(() => assertRecommendationAllowed("RECOMMEND_NOT_PROGRESS", "SCHEDULED")).toThrow(
      AppError,
    );
  });
});
