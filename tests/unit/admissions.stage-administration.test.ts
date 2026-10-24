import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { canManageAdmissionStages } from "@/lib/admissions/access";
import {
  businessRoundPresentation,
  deriveBusinessJourney,
  type BusinessJourneySnapshot,
} from "@/lib/admissions/business-journey";
import {
  activeStageWaivers,
  planStageException,
  stageExceptionOptions,
  stageExceptionReasonError,
  type StageExceptionEvidence,
} from "@/lib/admissions/stage-administration";

function evidence(overrides: Partial<StageExceptionEvidence> = {}): StageExceptionEvidence {
  return {
    applicationStatus: "SUBMITTED",
    r1Decided: true,
    interviewRequired: true,
    interviewCount: 0,
    interviewFullyComplete: false,
    interviewHasCompleted: false,
    interviewOpenAttempt: false,
    interviewBlocked: false,
    counsellingStatus: null,
    selectionDecision: null,
    feeStatus: null,
    offerStatus: null,
    confirmationStatus: null,
    handoverStatus: null,
    activeWaivers: [],
    ...overrides,
  };
}

function journey(overrides: Partial<BusinessJourneySnapshot> = {}): BusinessJourneySnapshot {
  return {
    applicationStatus: "SUBMITTED",
    documentsState: "COMPLETE",
    eligibilityStatus: "ELIGIBLE",
    assessmentState: "completed",
    assessmentDetail: "R1 completed",
    interviewState: "pending",
    counsellorDiscussionStatus: null,
    selectionDecision: null,
    feeDiscussionStatus: null,
    offerStatus: null,
    confirmationStatus: null,
    handoverStatus: null,
    ...overrides,
  };
}

describe("admission stage administration permissions", () => {
  it("allows an admissions head, admissions admin, and super admin", () => {
    expect(canManageAdmissionStages({ canManageTeam: true, admissionsRole: "MODULE_ADMIN" })).toBe(true);
    expect(canManageAdmissionStages({ canManageTeam: true, admissionsRole: "GLOBAL_SUPER_ADMIN" })).toBe(true);
    expect(canManageAdmissionStages({ canManageTeam: false, admissionsRole: "ADMISSIONS_ADMIN" })).toBe(true);
  });

  it("denies managers, counsellors, and reviewers", () => {
    for (const role of ["ADMISSIONS_MANAGER", "COUNSELLOR", "APPLICATION_REVIEWER", "PANEL_MEMBER"]) {
      expect(canManageAdmissionStages({ canManageTeam: false, admissionsRole: role })).toBe(false);
    }
  });
});

describe("admission stage exception policy", () => {
  it("waives only the current open process stage", () => {
    const plan = planStageException(evidence(), "ROUND_2_INTERVIEW", "WAIVE");
    expect(plan.allowed).toBe(true);
    expect(plan.consequence).toMatch(/no interview evaluation/i);
    expect(stageExceptionOptions(evidence()).map((option) => option.stageId)).toEqual(["ROUND_2_INTERVIEW"]);
  });

  it("refuses to skip ahead or waive evidence-locked stages", () => {
    expect(planStageException(evidence(), "ROUND_4_FEES", "WAIVE").allowed).toBe(false);
    expect(planStageException(evidence({ r1Decided: false }), "ROUND_2_INTERVIEW", "WAIVE").message).toMatch(
      /R1 MET/,
    );
    expect(
      planStageException(
        evidence({
          interviewRequired: true,
          interviewCount: 2,
          interviewHasCompleted: true,
          interviewFullyComplete: false,
        }),
        "ROUND_2_INTERVIEW",
        "WAIVE",
      ).message,
    ).toMatch(/completed interview/i);
    expect(
      planStageException(
        evidence({ interviewHasCompleted: true, interviewFullyComplete: true }),
        "ROUND_2_INTERVIEW",
        "WAIVE",
      ).allowed,
    ).toBe(false);
    expect(planStageException(evidence({ interviewOpenAttempt: true }), "ROUND_2_INTERVIEW", "WAIVE").message).toMatch(
      /Cancel the scheduled/,
    );
    expect(
      planStageException(
        evidence({
          interviewFullyComplete: true,
          counsellingStatus: "COMPLETED",
          selectionDecision: "SELECTED",
          offerStatus: "ISSUED",
        }),
        "ROUND_4_FEES",
        "WAIVE",
      ).message,
    ).toMatch(/offer/i);
  });

  it("allows a fee-discussion waiver only after selection and before any offer", () => {
    const ready = evidence({
      interviewFullyComplete: true,
      counsellingStatus: "COMPLETED",
      selectionDecision: "SELECTED",
    });
    expect(planStageException(ready, "ROUND_4_FEES", "WAIVE").allowed).toBe(true);
    expect(planStageException(ready, "ROUND_4_FEES", "WAIVE").consequence).toMatch(/no payment/i);
    expect(
      planStageException({ ...ready, selectionDecision: "WAITLISTED" }, "ROUND_4_FEES", "WAIVE").allowed,
    ).toBe(false);
  });

  it("reopens an active waiver and rejects a duplicate or a closed admission", () => {
    const waived = evidence({ activeWaivers: ["ROUND_3_COUNSELLING"], interviewFullyComplete: true });
    expect(planStageException(waived, "ROUND_3_COUNSELLING", "REOPEN").allowed).toBe(true);
    expect(planStageException(waived, "ROUND_3_COUNSELLING", "WAIVE").allowed).toBe(false);
    expect(planStageException(evidence(), "ROUND_2_INTERVIEW", "REOPEN").allowed).toBe(false);
    expect(
      planStageException(
        evidence({ confirmationStatus: "CONFIRMED", activeWaivers: ["ROUND_2_INTERVIEW"] }),
        "ROUND_2_INTERVIEW",
        "REOPEN",
      ).message,
    ).toMatch(/closed/i);
    expect(
      planStageException(evidence({ handoverStatus: "COMPLETED" }), "ROUND_2_INTERVIEW", "WAIVE").allowed,
    ).toBe(false);
  });

  it("requires a reason and keeps the latest waiver", () => {
    expect(stageExceptionReasonError("too short")).toMatch(/at least 10/);
    expect(stageExceptionReasonError("A sufficient institutional reason.")).toBeNull();
    expect(
      activeStageWaivers([
        { stageId: "ROUND_2_INTERVIEW", action: "WAIVE", performedAt: "2026-10-01T00:00:00.000Z" },
        { stageId: "ROUND_2_INTERVIEW", action: "REOPEN", performedAt: "2026-10-02T00:00:00.000Z" },
        { stageId: "ROUND_4_FEES", action: "WAIVE", performedAt: "2026-10-03T00:00:00.000Z" },
      ]),
    ).toEqual(["ROUND_4_FEES"]);
  });
});

describe("stage waivers in the canonical journey", () => {
  it("moves current past a waived R2 without inventing an interview result", () => {
    const before = deriveBusinessJourney(journey());
    expect(before.currentRound?.id).toBe("ROUND_2_INTERVIEW");
    const after = deriveBusinessJourney(journey({ stageWaivers: ["ROUND_2_INTERVIEW"] }));
    expect(after.rounds.find((round) => round.id === "ROUND_2_INTERVIEW")).toMatchObject({
      state: "not_required",
      detail: "Waived by admissions administration",
    });
    expect(after.currentRound?.id).toBe("ROUND_3_COUNSELLING");
  });

  it("preserves a completed interview and keeps list, detail, and command center on the same stage", () => {
    const snapshot = journey({
      interviewState: "completed",
      stageWaivers: ["ROUND_2_INTERVIEW"],
      counsellorDiscussionStatus: "COMPLETED",
      selectionDecision: "SELECTED",
      feeDiscussionStatus: "COMPLETED",
      offerStatus: "ACCEPTED",
      confirmationStatus: "CONFIRMED",
      handoverStatus: "COMPLETED",
    });
    const detail = deriveBusinessJourney(snapshot);
    const list = businessRoundPresentation(snapshot);
    expect(detail.rounds.find((round) => round.id === "ROUND_2_INTERVIEW")?.state).toBe("completed");
    expect(detail.currentRound?.id).toBe("HANDOVER");
    expect(list.roundId).toBe(detail.currentRound?.id);
    expect(list.currentStage).toBe("Handover");
  });
});

describe("stage administration database contract", () => {
  const sql = readFileSync(
    path.join(process.cwd(), "supabase/migrations/20261026140000_admissions_stage_administration.sql"),
    "utf8",
  );

  it("locks the application, stays append-only, and names the same stages", () => {
    expect(sql).toContain("for update");
    expect(sql).not.toMatch(/grant update/i);
    expect(sql).not.toMatch(/grant delete/i);
    expect(sql).toContain("'ROUND_2_INTERVIEW', 'ROUND_3_COUNSELLING', 'ROUND_4_FEES'");
    expect(sql).toContain("ADMISSIONS_CONFLICT: this stage is already waived");
    expect(sql).toContain("a completed interview cannot be replaced");
    expect(sql).toContain("an offer cannot be skipped or accepted here");
    expect(sql).toContain("confirmation and handover are closed");
  });
});

describe("stage administration screen", () => {
  const panel = readFileSync(
    path.join(process.cwd(), "src/components/admissions/application-stage-administration-panel.tsx"),
    "utf8",
  );

  it("stacks on a phone and shows the required confirmation, reason, and history", () => {
    expect(panel).toContain("Manage Admission Stage");
    expect(panel).toContain("grid-cols-1 gap-4 sm:grid-cols-2");
    expect(panel).toContain("Confirm stage exception");
    expect(panel).toContain("Stage history");
    expect(panel).toContain("Select a permitted stage");
    expect(panel).not.toContain("fabricat");
  });
});
