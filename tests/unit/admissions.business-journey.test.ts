import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  ADMISSION_BUSINESS_ROUNDS,
  businessRoundPresentation,
  deriveBusinessJourney,
  type BusinessJourneySnapshot,
} from "@/lib/admissions/business-journey";

function baseSnapshot(
  overrides: Partial<BusinessJourneySnapshot> = {},
): BusinessJourneySnapshot {
  return {
    applicationStatus: "SUBMITTED",
    documentsState: "COMPLETE",
    documentsSummary: "2 / 2 required verified",
    eligibilityStatus: "ELIGIBLE",
    assessmentState: "completed",
    interviewState: "completed",
    counsellorDiscussionStatus: null,
    selectionDecision: null,
    feeDiscussionStatus: null,
    offerStatus: null,
    confirmationStatus: null,
    handoverStatus: null,
    ...overrides,
  };
}

describe("business journey projection", () => {
  it("exposes the college-facing round order", () => {
    expect(ADMISSION_BUSINESS_ROUNDS).toEqual([
      "APPLICATION",
      "PRE_SCREENING",
      "ROUND_1_MET",
      "ROUND_2_INTERVIEW",
      "ROUND_3_COUNSELLING",
      "ROUND_4_FEES",
      "ROUND_5_CONFIRMATION",
      "CONFIRMED",
      "HANDOVER",
    ]);
  });

  it("maps draft applications to Application", () => {
    const journey = deriveBusinessJourney(
      baseSnapshot({
        applicationStatus: "DRAFT",
        documentsState: null,
        eligibilityStatus: null,
        assessmentState: "pending",
        interviewState: "pending",
      }),
    );
    expect(journey.currentRound?.id).toBe("APPLICATION");
    expect(journey.nextAction.tabId).toBe("overview");
  });

  it("folds documents + eligibility into Pre-Screening", () => {
    const journey = deriveBusinessJourney(
      baseSnapshot({
        documentsState: "INCOMPLETE",
        eligibilityStatus: null,
        assessmentState: "pending",
        interviewState: "pending",
      }),
    );
    expect(journey.currentRound?.id).toBe("PRE_SCREENING");
    expect(journey.nextAction.tabId).toBe("documents");
  });

  it("requires completed counsellor discussion for R3", () => {
    const pending = deriveBusinessJourney(baseSnapshot());
    expect(pending.currentRound?.id).toBe("ROUND_3_COUNSELLING");

    const done = deriveBusinessJourney(
      baseSnapshot({ counsellorDiscussionStatus: "COMPLETED" }),
    );
    expect(done.internalGates.counsellingCompleted).toBe(true);
    expect(done.nextAction.tabId).toBe("selection");
    expect(done.nextAction.label).toMatch(/selection/i);
  });

  it("gates R4 fees on SELECTED and does not treat selection as counselling", () => {
    const waitlisted = deriveBusinessJourney(
      baseSnapshot({
        counsellorDiscussionStatus: "COMPLETED",
        selectionDecision: "WAITLISTED",
      }),
    );
    expect(waitlisted.nextAction.tabId).toBe("selection");
    expect(waitlisted.rounds.find((r) => r.id === "ROUND_4_FEES")?.detail).toMatch(/SELECTED/i);

    const selected = deriveBusinessJourney(
      baseSnapshot({
        counsellorDiscussionStatus: "COMPLETED",
        selectionDecision: "SELECTED",
      }),
    );
    expect(selected.currentRound?.id).toBe("ROUND_4_FEES");
    expect(selected.nextAction.tabId).toBe("fees");
  });

  it("gates confirmation on accepted offer after fee discussion", () => {
    const afterFees = deriveBusinessJourney(
      baseSnapshot({
        counsellorDiscussionStatus: "COMPLETED",
        selectionDecision: "SELECTED",
        feeDiscussionStatus: "COMPLETED",
        offerStatus: "ISSUED",
      }),
    );
    expect(afterFees.nextAction.tabId).toBe("offer");

    const accepted = deriveBusinessJourney(
      baseSnapshot({
        counsellorDiscussionStatus: "COMPLETED",
        selectionDecision: "SELECTED",
        feeDiscussionStatus: "COMPLETED",
        offerStatus: "ACCEPTED",
      }),
    );
    expect(accepted.currentRound?.id).toBe("ROUND_5_CONFIRMATION");
  });

  it("surfaces Confirmed and Handover terminals", () => {
    const confirmed = businessRoundPresentation(
      baseSnapshot({
        counsellorDiscussionStatus: "COMPLETED",
        selectionDecision: "SELECTED",
        feeDiscussionStatus: "COMPLETED",
        offerStatus: "ACCEPTED",
        confirmationStatus: "CONFIRMED",
      }),
    );
    expect(confirmed.currentStage).toMatch(/Handover|Confirmed/i);

    const handed = businessRoundPresentation(
      baseSnapshot({
        counsellorDiscussionStatus: "COMPLETED",
        selectionDecision: "SELECTED",
        feeDiscussionStatus: "COMPLETED",
        offerStatus: "ACCEPTED",
        confirmationStatus: "CONFIRMED",
        handoverStatus: "COMPLETED",
      }),
    );
    expect(handed.roundId).toBe("HANDOVER");
  });
});

describe("counsellor / fee discussion migration", () => {
  it("adds a unique migration for counsellor and fee discussion tables", () => {
    const dir = path.resolve(process.cwd(), "supabase/migrations");
    const files = readdirSync(dir).filter((n) => /^\d{14}_.+\.sql$/.test(n));
    const versions = files.map((n) => n.slice(0, 14));
    expect(new Set(versions).size).toBe(versions.length);
    expect(files).toContain("20261005130000_admissions_counsellor_fee_discussions.sql");

    const sql = readFileSync(
      path.join(dir, "20261005130000_admissions_counsellor_fee_discussions.sql"),
      "utf8",
    );
    expect(sql).toContain("create table public.admission_counsellor_discussions");
    expect(sql).toContain("create table public.admission_fee_discussions");
    expect(sql).toContain("enable row level security");
    expect(sql).toContain("force row level security");
    expect(sql).toContain("is_admissions_discussion_manager");
    expect(sql).not.toMatch(/alter table public\.admission_applications/i);
    expect(sql).not.toMatch(/alter table public\.admission_selection_decisions/i);
    expect(sql).not.toMatch(/alter table public\.admission_offers/i);
  });
});
