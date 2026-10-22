import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  ADMISSION_BUSINESS_ROUNDS,
  buildBusinessFunnelStages,
  businessRoundPresentation,
  computeSeatCapacityHealth,
  countBusinessFunnelFromSnapshots,
  countBusinessOverviewFromSnapshots,
  countBusinessQueueFromSnapshots,
  deriveBusinessJourney,
  documentCompletenessWithoutUploads,
  getCurrentBusinessRound,
  hasReachedBusinessRound,
  isActiveInJourney,
  isBusinessQueuePending,
  resolveBatchAssessmentState,
  resolveBatchInterviewState,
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

  it("points a document-complete pre-screen at eligibility", () => {
    const journey = deriveBusinessJourney(
      baseSnapshot({
        documentsState: "COMPLETE",
        documentsSummary: "No documents required",
        eligibilityStatus: null,
        assessmentState: "not_required",
        interviewState: "not_required",
      }),
    );
    expect(journey.currentRound?.id).toBe("PRE_SCREENING");
    expect(journey.nextAction.label).toBe("Complete eligibility review");
    expect(journey.nextAction.tabId).toBe("eligibility");
  });

  it("skips not-required MET and interview after pre-screening", () => {
    const journey = deriveBusinessJourney(
      baseSnapshot({
        documentsState: "COMPLETE",
        documentsSummary: "No documents required",
        eligibilityStatus: "ELIGIBLE",
        assessmentState: "not_required",
        interviewState: "not_required",
      }),
    );
    expect(journey.rounds.find((round) => round.id === "PRE_SCREENING")?.state).toBe("completed");
    expect(journey.rounds.find((round) => round.id === "ROUND_1_MET")?.state).toBe("not_required");
    expect(journey.rounds.find((round) => round.id === "ROUND_2_INTERVIEW")?.state).toBe(
      "not_required",
    );
    expect(journey.currentRound?.id).toBe("ROUND_3_COUNSELLING");
    expect(journey.nextAction.tabId).toBe("counselling");
  });

  it("treats zero required documents with no uploads as complete", () => {
    expect(documentCompletenessWithoutUploads(0)).toEqual({
      state: "COMPLETE",
      summary: "No documents required",
    });
    expect(documentCompletenessWithoutUploads(3)).toEqual({
      state: "INCOMPLETE",
      summary: "0 / 3 required verified",
    });
  });

  it("wires the applications queue to the zero-upload document helper", () => {
    const source = readFileSync(
      path.join(
        process.cwd(),
        "src/server/services/admissions/business-journey-snapshots.ts",
      ),
      "utf8",
    );
    expect(source).toContain("documentCompletenessWithoutUploads");
    expect(source).toContain("admission_document_requirements");
    expect(source).toContain("requirement_level");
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

describe("reached-stage + current-round helpers", () => {
  it("hasReachedBusinessRound counts current and later progression", () => {
    const atR3 = baseSnapshot();
    expect(hasReachedBusinessRound(atR3, "ROUND_1_MET")).toBe(true);
    expect(hasReachedBusinessRound(atR3, "ROUND_2_INTERVIEW")).toBe(true);
    expect(hasReachedBusinessRound(atR3, "ROUND_3_COUNSELLING")).toBe(true);
    expect(hasReachedBusinessRound(atR3, "ROUND_4_FEES")).toBe(false);
    expect(getCurrentBusinessRound(atR3)).toBe("ROUND_3_COUNSELLING");
  });

  it("does not count rejected-before rounds as reached", () => {
    const rejected = baseSnapshot({
      counsellorDiscussionStatus: "COMPLETED",
      selectionDecision: "REJECTED",
    });
    expect(getCurrentBusinessRound(rejected)).toBe("ROUND_3_COUNSELLING");
    expect(hasReachedBusinessRound(rejected, "ROUND_4_FEES")).toBe(false);
    expect(hasReachedBusinessRound(rejected, "ROUND_5_CONFIRMATION")).toBe(false);
  });

  it("A: Pre-Screen current + MET not_required does not count as R1 reached", () => {
    const snap = baseSnapshot({
      documentsState: "INCOMPLETE",
      eligibilityStatus: null,
      assessmentState: "not_required",
      interviewState: "pending",
    });
    expect(getCurrentBusinessRound(snap)).toBe("PRE_SCREENING");
    expect(hasReachedBusinessRound(snap, "ROUND_1_MET")).toBe(false);
    expect(isBusinessQueuePending(snap, "PRE_SCREENING")).toBe(true);
  });

  it("B: Pre-Screen completed + MET not_required + Interview current ⇒ R1 reached", () => {
    const snap = baseSnapshot({
      assessmentState: "not_required",
      interviewState: "pending",
    });
    expect(getCurrentBusinessRound(snap)).toBe("ROUND_2_INTERVIEW");
    expect(hasReachedBusinessRound(snap, "ROUND_1_MET")).toBe(true);
    expect(hasReachedBusinessRound(snap, "ROUND_2_INTERVIEW")).toBe(true);
  });

  it("C: Confirmed application is not in current Pre-Screen queue", () => {
    const snap = baseSnapshot({
      documentsState: "UNDER_REVIEW",
      eligibilityStatus: "ELIGIBLE",
      assessmentState: "not_required",
      interviewState: "pending",
      counsellorDiscussionStatus: "COMPLETED",
      selectionDecision: "SELECTED",
      feeDiscussionStatus: "COMPLETED",
      offerStatus: "ACCEPTED",
      confirmationStatus: "CONFIRMED",
      handoverStatus: "COMPLETED",
    });
    expect(isBusinessQueuePending(snap, "PRE_SCREENING")).toBe(false);
    expect(getCurrentBusinessRound(snap)).not.toBe("PRE_SCREENING");
    expect(isActiveInJourney(snap)).toBe(false);
  });

  it("D: Confirmed application reaches R1–R5 via progression/skips", () => {
    const snap = baseSnapshot({
      assessmentState: "not_required",
      interviewState: "not_required",
      counsellorDiscussionStatus: "COMPLETED",
      selectionDecision: "SELECTED",
      feeDiscussionStatus: "COMPLETED",
      offerStatus: "ACCEPTED",
      confirmationStatus: "CONFIRMED",
    });
    expect(hasReachedBusinessRound(snap, "ROUND_1_MET")).toBe(true);
    expect(hasReachedBusinessRound(snap, "ROUND_2_INTERVIEW")).toBe(true);
    expect(hasReachedBusinessRound(snap, "ROUND_3_COUNSELLING")).toBe(true);
    expect(hasReachedBusinessRound(snap, "ROUND_4_FEES")).toBe(true);
    expect(hasReachedBusinessRound(snap, "ROUND_5_CONFIRMATION")).toBe(true);
    expect(hasReachedBusinessRound(snap, "CONFIRMED")).toBe(true);
  });

  it("E: Cancelled in Pre-Screen does not reach R1", () => {
    const snap = baseSnapshot({
      applicationStatus: "CANCELLED",
      documentsState: "INCOMPLETE",
      eligibilityStatus: null,
      assessmentState: "not_required",
      interviewState: "pending",
    });
    expect(hasReachedBusinessRound(snap, "ROUND_1_MET")).toBe(false);
    expect(isBusinessQueuePending(snap, "PRE_SCREENING")).toBe(false);
  });

  it("not_required MET/Interview is reached only after progression past that point", () => {
    const stillPreScreen = baseSnapshot({
      documentsState: "UNDER_REVIEW",
      eligibilityStatus: null,
      assessmentState: "not_required",
      interviewState: "not_required",
    });
    expect(getCurrentBusinessRound(stillPreScreen)).toBe("PRE_SCREENING");
    expect(hasReachedBusinessRound(stillPreScreen, "ROUND_1_MET")).toBe(false);
    expect(hasReachedBusinessRound(stillPreScreen, "ROUND_2_INTERVIEW")).toBe(false);

    const atCounselling = baseSnapshot({
      assessmentState: "not_required",
      interviewState: "not_required",
    });
    expect(getCurrentBusinessRound(atCounselling)).toBe("ROUND_3_COUNSELLING");
    expect(hasReachedBusinessRound(atCounselling, "ROUND_1_MET")).toBe(true);
    expect(hasReachedBusinessRound(atCounselling, "ROUND_2_INTERVIEW")).toBe(true);
  });

  it("R3 pending / completed / selection gate cases", () => {
    const pending = baseSnapshot();
    expect(getCurrentBusinessRound(pending)).toBe("ROUND_3_COUNSELLING");
    expect(isBusinessQueuePending(pending, "ROUND_3_COUNSELLING")).toBe(true);

    const completed = baseSnapshot({ counsellorDiscussionStatus: "COMPLETED" });
    expect(completed.counsellorDiscussionStatus).toBe("COMPLETED");
    expect(getCurrentBusinessRound(completed)).toBe("ROUND_3_COUNSELLING");
    expect(isBusinessQueuePending(completed, "ROUND_3_COUNSELLING")).toBe(false);
    expect(hasReachedBusinessRound(completed, "ROUND_4_FEES")).toBe(false);

    const selected = baseSnapshot({
      counsellorDiscussionStatus: "COMPLETED",
      selectionDecision: "SELECTED",
    });
    expect(getCurrentBusinessRound(selected)).toBe("ROUND_4_FEES");

    const rejected = baseSnapshot({
      counsellorDiscussionStatus: "COMPLETED",
      selectionDecision: "REJECTED",
    });
    expect(hasReachedBusinessRound(rejected, "ROUND_4_FEES")).toBe(false);
  });

  it("R4 pending / agreed / offer gate cases", () => {
    const pending = baseSnapshot({
      counsellorDiscussionStatus: "COMPLETED",
      selectionDecision: "SELECTED",
    });
    expect(getCurrentBusinessRound(pending)).toBe("ROUND_4_FEES");
    expect(isBusinessQueuePending(pending, "ROUND_4_FEES")).toBe(true);

    const agreed = baseSnapshot({
      counsellorDiscussionStatus: "COMPLETED",
      selectionDecision: "SELECTED",
      feeDiscussionStatus: "COMPLETED",
    });
    expect(agreed.feeDiscussionStatus).toBe("COMPLETED");
    expect(getCurrentBusinessRound(agreed)).toBe("ROUND_4_FEES");
    expect(isBusinessQueuePending(agreed, "ROUND_4_FEES")).toBe(false);
    expect(hasReachedBusinessRound(agreed, "ROUND_5_CONFIRMATION")).toBe(false);

    const offerAccepted = baseSnapshot({
      counsellorDiscussionStatus: "COMPLETED",
      selectionDecision: "SELECTED",
      feeDiscussionStatus: "COMPLETED",
      offerStatus: "ACCEPTED",
    });
    expect(getCurrentBusinessRound(offerAccepted)).toBe("ROUND_5_CONFIRMATION");

    const offerDeclined = baseSnapshot({
      counsellorDiscussionStatus: "COMPLETED",
      selectionDecision: "SELECTED",
      feeDiscussionStatus: "COMPLETED",
      offerStatus: "DECLINED",
    });
    expect(hasReachedBusinessRound(offerDeclined, "ROUND_5_CONFIRMATION")).toBe(false);
  });

  it("R5 ready / confirmed and handover terminal", () => {
    const ready = baseSnapshot({
      counsellorDiscussionStatus: "COMPLETED",
      selectionDecision: "SELECTED",
      feeDiscussionStatus: "COMPLETED",
      offerStatus: "ACCEPTED",
    });
    expect(getCurrentBusinessRound(ready)).toBe("ROUND_5_CONFIRMATION");
    expect(isBusinessQueuePending(ready, "ROUND_5_CONFIRMATION")).toBe(true);

    const confirmed = baseSnapshot({
      counsellorDiscussionStatus: "COMPLETED",
      selectionDecision: "SELECTED",
      feeDiscussionStatus: "COMPLETED",
      offerStatus: "ACCEPTED",
      confirmationStatus: "CONFIRMED",
    });
    expect(getCurrentBusinessRound(confirmed)).not.toBe("ROUND_5_CONFIRMATION");

    const handover = baseSnapshot({
      counsellorDiscussionStatus: "COMPLETED",
      selectionDecision: "SELECTED",
      feeDiscussionStatus: "COMPLETED",
      offerStatus: "ACCEPTED",
      confirmationStatus: "CONFIRMED",
      handoverStatus: "COMPLETED",
    });
    expect(getCurrentBusinessRound(handover)).toBe("HANDOVER");
  });
});

describe("funnel reached-stage vs process queue current-stage", () => {
  it("counts funnel as reached-stage and queue as current workload", () => {
    const snapshots = [
      baseSnapshot({
        documentsState: "INCOMPLETE",
        eligibilityStatus: null,
        assessmentState: "pending",
        interviewState: "pending",
      }),
      baseSnapshot({
        assessmentState: "pending",
        interviewState: "pending",
      }),
      baseSnapshot(),
      baseSnapshot({
        counsellorDiscussionStatus: "COMPLETED",
        selectionDecision: "SELECTED",
      }),
      baseSnapshot({
        counsellorDiscussionStatus: "COMPLETED",
        selectionDecision: "SELECTED",
        feeDiscussionStatus: "COMPLETED",
        offerStatus: "ACCEPTED",
      }),
    ];

    const funnel = countBusinessFunnelFromSnapshots(snapshots);
    expect(funnel.applications).toBe(5);
    expect(funnel.ROUND_1_MET).toBe(4);
    expect(funnel.ROUND_2_INTERVIEW).toBe(3);
    expect(funnel.ROUND_3_COUNSELLING).toBe(3);
    expect(funnel.ROUND_4_FEES).toBe(2);
    expect(funnel.ROUND_5_CONFIRMATION).toBe(1);
    expect(funnel.CONFIRMED).toBe(0);

    const queue = countBusinessQueueFromSnapshots(snapshots);
    expect(queue.PRE_SCREENING).toBe(1);
    expect(queue.ROUND_1_MET).toBe(1);
    expect(queue.ROUND_3_COUNSELLING).toBe(1);
    expect(queue.ROUND_4_FEES).toBe(1);
    expect(queue.ROUND_5_CONFIRMATION).toBe(1);

    const stages = buildBusinessFunnelStages(funnel);
    expect(stages[0]!.conversionFromPrevious).toBeNull();
    expect(stages[0]!.dropOffFromPrevious).toBeNull();
    expect(stages[1]!.conversionFromFirst).toBe(80);
    expect(stages[1]!.href).toContain("reachedRound=ROUND_1_MET");
    expect(stages.find((s) => s.key === "ROUND_4_FEES")!.conversionFromPrevious).toBe(
      Math.round((2 / 3) * 1000) / 10,
    );
    expect(stages.find((s) => s.key === "ROUND_4_FEES")!.dropOffFromPrevious).toBe(1);

    const overview = countBusinessOverviewFromSnapshots(snapshots);
    expect(overview.applications).toBe(5);
    expect(overview.inAdmissionRounds).toBe(5);
    expect(overview.activeInJourney).toBe(5);
    expect(overview.readyToConfirm).toBe(1);
    expect(overview.conversionPercent).toBe(0);
  });

  it("resolves batch MET / Interview not_required from offering config", () => {
    expect(
      resolveBatchAssessmentState({ requiredAssessmentIds: [], attempts: [] }).state,
    ).toBe("not_required");
    expect(
      resolveBatchAssessmentState({ requiredAssessmentIds: ["map-1"], attempts: [] }).state,
    ).toBe("pending");
    expect(
      resolveBatchAssessmentState({
        requiredAssessmentIds: ["map-1", "map-2"],
        attempts: [
          {
            id: "attempt-1",
            programAssessmentId: "map-1",
            attemptNumber: 1,
            attemptStatus: "COMPLETED",
            result: "PASS",
            score: 80,
            evaluatedAt: "2026-10-21T08:00:00.000Z",
            passMarks: 40,
          },
        ],
      }).state,
    ).toBe("pending");
    expect(
      resolveBatchAssessmentState({
        requiredAssessmentIds: ["map-1"],
        attempts: [
          {
            id: "attempt-1",
            programAssessmentId: "map-1",
            attemptNumber: 1,
            attemptStatus: "COMPLETED",
            result: "PASS",
            score: 80,
            evaluatedAt: "2026-10-21T08:00:00.000Z",
            passMarks: 40,
          },
        ],
      }).state,
    ).toBe("completed");
    expect(
      resolveBatchAssessmentState({
        requiredAssessmentIds: ["map-1"],
        attempts: [
          {
            id: "attempt-1",
            programAssessmentId: "map-1",
            attemptNumber: 1,
            attemptStatus: "COMPLETED",
            result: "FAIL",
            score: 10,
            evaluatedAt: "2026-10-21T08:00:00.000Z",
            passMarks: 40,
          },
        ],
      }).state,
    ).toBe("blocked");

    expect(
      resolveBatchInterviewState({ hasRequiredRound: false, interviewStatuses: [] }).state,
    ).toBe("not_required");
    expect(
      resolveBatchInterviewState({ hasRequiredRound: true, interviewStatuses: [] }).state,
    ).toBe("pending");
    expect(
      resolveBatchInterviewState({
        hasRequiredRound: true,
        interviewStatuses: ["COMPLETED"],
      }).state,
    ).toBe("completed");
    expect(
      resolveBatchInterviewState({
        hasRequiredRound: true,
        interviewStatuses: ["NO_SHOW"],
      }).state,
    ).toBe("blocked");
  });

  it("computes seat capacity health without negative remaining", () => {
    const healthy = computeSeatCapacityHealth({ capacities: [120], confirmed: 83 });
    expect(healthy.seatCapacity).toBe(120);
    expect(healthy.remaining).toBe(37);
    expect(healthy.fillRatePercent).toBe(69.2);
    expect(healthy.overCapacity).toBe(false);

    const over = computeSeatCapacityHealth({ capacities: [10], confirmed: 12 });
    expect(over.remaining).toBe(0);
    expect(over.overCapacity).toBe(true);

    const multiMissing = computeSeatCapacityHealth({
      capacities: [120, null],
      confirmed: 10,
    });
    expect(multiMissing.mode).toBe("unavailable");
    expect(multiMissing.label).toBe("Multiple offerings");
  });

  it("treats confirmed applications as inactive in journey", () => {
    expect(isActiveInJourney(baseSnapshot())).toBe(true);
    expect(
      isActiveInJourney(
        baseSnapshot({
          counsellorDiscussionStatus: "COMPLETED",
          selectionDecision: "SELECTED",
          feeDiscussionStatus: "COMPLETED",
          offerStatus: "ACCEPTED",
          confirmationStatus: "CONFIRMED",
        }),
      ),
    ).toBe(false);
  });

  it("reconciles queue membership with getCurrentBusinessRound", () => {
    const snap = baseSnapshot();
    expect(getCurrentBusinessRound(snap)).toBe("ROUND_3_COUNSELLING");
    expect(isBusinessQueuePending(snap, "ROUND_3_COUNSELLING")).toBe(true);
    expect(isBusinessQueuePending(snap, "ROUND_2_INTERVIEW")).toBe(false);
    const queue = countBusinessQueueFromSnapshots([snap]);
    expect(queue.ROUND_3_COUNSELLING).toBe(1);
  });

  it("excludes cancelled / draft from funnel applications", () => {
    const funnel = countBusinessFunnelFromSnapshots([
      baseSnapshot({ applicationStatus: "CANCELLED" }),
      baseSnapshot({ applicationStatus: "DRAFT", documentsState: null }),
      baseSnapshot(),
    ]);
    expect(funnel.applications).toBe(1);
  });
});

describe("stopped states", () => {
  it("stops at eligibility / MET fail / fees decline / offer decline / cancelled", () => {
    const notEligible = baseSnapshot({
      documentsState: "COMPLETE",
      eligibilityStatus: "NOT_ELIGIBLE",
      assessmentState: "pending",
      interviewState: "pending",
    });
    expect(getCurrentBusinessRound(notEligible)).toBe("PRE_SCREENING");
    expect(hasReachedBusinessRound(notEligible, "ROUND_1_MET")).toBe(false);

    const metFail = baseSnapshot({
      assessmentState: "blocked",
      interviewState: "pending",
    });
    expect(getCurrentBusinessRound(metFail)).toBe("ROUND_1_MET");
    expect(hasReachedBusinessRound(metFail, "ROUND_2_INTERVIEW")).toBe(false);

    const offerDeclined = baseSnapshot({
      counsellorDiscussionStatus: "COMPLETED",
      selectionDecision: "SELECTED",
      feeDiscussionStatus: "COMPLETED",
      offerStatus: "DECLINED",
    });
    expect(hasReachedBusinessRound(offerDeclined, "ROUND_5_CONFIRMATION")).toBe(false);

    const cancelled = baseSnapshot({ applicationStatus: "CANCELLED" });
    expect(businessRoundPresentation(cancelled).roundStatus).toBe("Cancelled");
    expect(hasReachedBusinessRound(cancelled, "ROUND_1_MET")).toBe(false);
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
