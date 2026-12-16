import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  deriveBusinessJourney,
  resolveBatchAssessmentState,
} from "@/lib/admissions/business-journey";
import {
  R1_MET_NOT_ATTEMPTED_DETAIL,
  R1_NOT_REQUIRED_DETAIL,
  resolveR1AssessmentState,
} from "@/lib/admissions/r1-progression";
import { buildAssessmentResultsSummary } from "@/lib/admissions/assessment-results-summary";
import { canManageAdmissionStages, canWaiveAdmissionR1 } from "@/lib/admissions/access";

function read(file: string) {
  return readFileSync(path.resolve(process.cwd(), file), "utf8");
}

describe("Canonical MET stage progression (no silent bypass)", () => {
  it("keeps ROUND_1_MET as current stage when published Online MET tests exist and no attempt is recorded", () => {
    const r1 = resolveBatchAssessmentState({
      requiredAssessmentIds: [],
      hasPublishedMetTests: true,
      attempts: [],
      metAttempts: [],
      r1Decision: null,
    });
    expect(r1).toEqual({ state: "pending", detail: R1_MET_NOT_ATTEMPTED_DETAIL });

    const journey = deriveBusinessJourney({
      applicationStatus: "SUBMITTED",
      documentsState: "COMPLETE",
      eligibilityStatus: "ELIGIBLE",
      assessmentState: r1.state,
      assessmentDetail: r1.detail,
      interviewState: "not_required",
      counsellorDiscussionStatus: null,
      selectionDecision: null,
      feeDiscussionStatus: null,
      offerStatus: null,
      confirmationStatus: null,
      handoverStatus: null,
    });

    expect(journey.currentRound?.id).toBe("ROUND_1_MET");
    expect(journey.nextAction.label).toBe("Complete MET / assessment");
    expect(journey.nextAction.tabId).toBe("assessment");
  });

  it("marks MET as not required and advances to next configured stage when neither published MET nor required mapping exists", () => {
    const r1 = resolveBatchAssessmentState({
      requiredAssessmentIds: [],
      hasPublishedMetTests: false,
      attempts: [],
      metAttempts: [],
      r1Decision: null,
    });
    expect(r1).toEqual({ state: "not_required", detail: R1_NOT_REQUIRED_DETAIL });

    const journey = deriveBusinessJourney({
      applicationStatus: "SUBMITTED",
      documentsState: "COMPLETE",
      eligibilityStatus: "ELIGIBLE",
      assessmentState: r1.state,
      assessmentDetail: r1.detail,
      interviewState: "pending",
      counsellorDiscussionStatus: null,
      selectionDecision: null,
      feeDiscussionStatus: null,
      offerStatus: null,
      confirmationStatus: null,
      handoverStatus: null,
    });

    expect(journey.rounds.find((r) => r.id === "ROUND_1_MET")?.detail).toBe("MET not required");
    expect(journey.currentRound?.id).toBe("ROUND_2_INTERVIEW");
    expect(journey.nextAction.label).toBe("Complete personal interview");
  });

  it("displays Skipped with reason when an authorized admin waives R1 MET", () => {
    const r1 = resolveR1AssessmentState({
      hasRequiredMapping: false,
      hasPublishedMetTests: true,
      attempts: [],
      metAttempts: [],
      r1Decision: "NOT_REQUIRED",
      r1WaiverReason: "CAT 95 percentile exemption approved by Admissions Head",
    });
    expect(r1.state).toBe("not_required");
    expect(r1.detail).toContain("Skipped with reason:");
    expect(r1.detail).toContain("CAT 95 percentile");
  });

  it("aligns assessment results summary with MET requirement and waiver state", () => {
    const requiredSummary = buildAssessmentResultsSummary({
      canView: true,
      metAttempts: [],
      mappings: [],
      programmeAttempts: [],
      r1Decision: null,
      metRequired: true,
    });
    expect(requiredSummary.met?.outcome).toBe("NOT_ATTEMPTED");

    const notRequiredSummary = buildAssessmentResultsSummary({
      canView: true,
      metAttempts: [],
      mappings: [],
      programmeAttempts: [],
      r1Decision: null,
      metRequired: false,
    });
    expect(notRequiredSummary.met?.outcome).toBe("NOT_REQUIRED");

    const waivedSummary = buildAssessmentResultsSummary({
      canView: true,
      metAttempts: [],
      mappings: [],
      programmeAttempts: [],
      r1Decision: "NOT_REQUIRED",
      r1WaiverReason: "Approved exemption",
      metRequired: true,
    });
    expect(waivedSummary.met?.outcome).toBe("NOT_ATTEMPTED");
    expect(waivedSummary.r1Waiver).toEqual({ reason: "Approved exemption" });
  });
});

describe("Application Complete Modal & Detail UX", () => {
  const detail = read("src/components/admissions/application-detail.tsx");
  const modal = read("src/components/admissions/application-complete-modal.tsx");
  const moreMenu = read("src/components/admissions/application-detail-more-menu.tsx");

  it("opens ApplicationCompleteModal on Complete application and removes bottom Application actions panel", () => {
    expect(detail).toContain("ApplicationCompleteModal");
    expect(detail).toContain('openCompleteModal("complete")');
    expect(detail).not.toContain('title="Application actions"');
    expect(detail).toContain("deferTabPanels && shellJourney");
  });

  it("includes wizard steps, missing fields validation, Save draft, confirmation summary, and duplicate-submit guard", () => {
    expect(modal).toContain('data-application-complete-modal="true"');
    expect(modal).toContain('data-missing-fields="true"');
    expect(modal).toContain('data-submit-confirmation-summary="true"');
    expect(modal).toContain("busyRef");
    expect(modal).toContain("Save draft");
    expect(modal).toContain("Submit application");
    expect(modal).toContain("Cancel application");
    expect(modal).not.toMatch(/booking_payment|bookingPayment/i);
  });

  it("exposes compact draft, university, and cancel actions inside More menu", () => {
    expect(moreMenu).toContain("canCompleteDraft");
    expect(moreMenu).toContain("canChangeUniversity");
    expect(moreMenu).toContain("canCancelApplication");
  });
});

describe("Stage requirement configuration permissions", () => {
  it("allows Global Super Admin, Module Admin, and Admissions Admin to waive/manage stages", () => {
    expect(canWaiveAdmissionR1({ canManageTeam: true, admissionsRole: "GLOBAL_SUPER_ADMIN" })).toBe(true);
    expect(canWaiveAdmissionR1({ canManageTeam: true, admissionsRole: "MODULE_ADMIN" })).toBe(true);
    expect(canWaiveAdmissionR1({ canManageTeam: false, admissionsRole: "ADMISSIONS_ADMIN" })).toBe(true);
    expect(canManageAdmissionStages({ canManageTeam: true, admissionsRole: "GLOBAL_SUPER_ADMIN" })).toBe(true);
    expect(canManageAdmissionStages({ canManageTeam: false, admissionsRole: "ADMISSIONS_ADMIN" })).toBe(true);
  });

  it("blocks Admissions Manager and Counsellor from modifying stage requirements", () => {
    expect(canWaiveAdmissionR1({ canManageTeam: false, admissionsRole: "ADMISSIONS_MANAGER" })).toBe(false);
    expect(canWaiveAdmissionR1({ canManageTeam: false, admissionsRole: "COUNSELLOR" })).toBe(false);
    expect(canManageAdmissionStages({ canManageTeam: false, admissionsRole: "ADMISSIONS_MANAGER" })).toBe(false);
    expect(canManageAdmissionStages({ canManageTeam: false, admissionsRole: "COUNSELLOR" })).toBe(false);
  });
});
