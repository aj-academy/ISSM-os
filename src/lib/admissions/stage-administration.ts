/**
 * Administrative stage exceptions for the admissions journey.
 *
 * Normal progression still comes only from recorded activities: documents,
 * eligibility, the R1 decision, interviews, counselling, selection, fee
 * discussion, offer, confirmation, and handover.
 *
 * An exception may waive or reopen a process stage. It never writes an
 * assessment score, interview evaluation, payment, offer acceptance,
 * confirmation, or enrolment record.
 */

import { z } from "zod";
import type { AdmissionBusinessRoundId } from "@/lib/admissions/business-journey";
import { ADMISSION_BUSINESS_ROUND_LABELS } from "@/lib/admissions/business-journey";

export const ADMISSION_STAGE_EXCEPTION_STAGES = [
  "ROUND_2_INTERVIEW",
  "ROUND_3_COUNSELLING",
  "ROUND_4_FEES",
] as const;

export type AdmissionStageExceptionStage = (typeof ADMISSION_STAGE_EXCEPTION_STAGES)[number];

export const ADMISSION_STAGE_EXCEPTION_ACTIONS = ["WAIVE", "REOPEN"] as const;
export type AdmissionStageExceptionAction = (typeof ADMISSION_STAGE_EXCEPTION_ACTIONS)[number];

export const STAGE_EXCEPTION_REASON_MIN = 10;
export const STAGE_EXCEPTION_REASON_MAX = 1000;

export const STAGE_EXCEPTION_APPROVAL =
  "Admissions Head, Admissions Admin, or Super Admin";

export type StageExceptionEvent = {
  id: string;
  stageId: AdmissionStageExceptionStage;
  action: AdmissionStageExceptionAction;
  reason: string;
  actorRole: string;
  performedAt: string;
};

export type StageExceptionEvidence = {
  applicationStatus: string;
  r1Decided: boolean;
  interviewRequired: boolean;
  interviewCount: number;
  /** Every required round has a completed interview. */
  interviewFullyComplete: boolean;
  /** At least one completed interview exists and must be preserved. */
  interviewHasCompleted: boolean;
  interviewOpenAttempt: boolean;
  interviewBlocked: boolean;
  counsellingStatus: string | null;
  selectionDecision: string | null;
  feeStatus: string | null;
  offerStatus: string | null;
  confirmationStatus: string | null;
  handoverStatus: string | null;
  activeWaivers: readonly AdmissionStageExceptionStage[];
};

export type StageExceptionPlan = {
  stageId: AdmissionStageExceptionStage;
  action: AdmissionStageExceptionAction;
  allowed: boolean;
  message: string;
  consequence: string;
  outstanding: string[];
};

const STAGE_SET = new Set<string>(ADMISSION_STAGE_EXCEPTION_STAGES);

export function isStageExceptionStage(value: string): value is AdmissionStageExceptionStage {
  return STAGE_SET.has(value);
}

export function stageEvidenceFromPanels(input: {
  applicationStatus: string;
  r1Decided: boolean;
  rounds: ReadonlyArray<{ id: string; is_required: boolean; status: string }>;
  interviews: ReadonlyArray<{ interview_round_id: string; status: string }>;
  counsellingStatus: string | null;
  selectionDecision: string | null;
  feeStatus: string | null;
  offerStatus: string | null;
  confirmationStatus: string | null;
  handoverStatus: string | null;
  events: ReadonlyArray<Pick<StageExceptionEvent, "stageId" | "action" | "performedAt">>;
}): StageExceptionEvidence {
  const required = input.rounds.filter((round) => round.is_required && round.status === "ACTIVE");
  return {
    applicationStatus: input.applicationStatus,
    r1Decided: input.r1Decided,
    interviewRequired: required.length > 0,
    interviewCount: input.interviews.length,
    interviewFullyComplete:
      required.length > 0 &&
      required.every((round) =>
        input.interviews.some(
          (interview) =>
            interview.interview_round_id === round.id && interview.status === "COMPLETED",
        ),
      ),
    interviewHasCompleted: input.interviews.some((interview) => interview.status === "COMPLETED"),
    interviewOpenAttempt: input.interviews.some(
      (interview) => interview.status === "SCHEDULED" || interview.status === "IN_PROGRESS",
    ),
    interviewBlocked: input.interviews.some(
      (interview) => interview.status === "NO_SHOW" || interview.status === "CANCELLED",
    ),
    counsellingStatus: input.counsellingStatus,
    selectionDecision: input.selectionDecision,
    feeStatus: input.feeStatus,
    offerStatus: input.offerStatus,
    confirmationStatus: input.confirmationStatus,
    handoverStatus: input.handoverStatus,
    activeWaivers: activeStageWaivers(input.events),
  };
}

export function activeStageWaivers(
  events: ReadonlyArray<Pick<StageExceptionEvent, "stageId" | "action" | "performedAt">>,
): AdmissionStageExceptionStage[] {
  const ordered = [...events].sort((left, right) => left.performedAt.localeCompare(right.performedAt));
  const latest = new Map<AdmissionStageExceptionStage, AdmissionStageExceptionAction>();
  for (const event of ordered) {
    if (!isStageExceptionStage(event.stageId)) continue;
    latest.set(event.stageId, event.action);
  }
  return [...latest.entries()]
    .filter((entry) => entry[1] === "WAIVE")
    .map((entry) => entry[0]);
}

export function stageExceptionReasonError(reason: string) {
  const trimmed = reason.trim();
  if (trimmed.length < STAGE_EXCEPTION_REASON_MIN) {
    return `Enter a reason of at least ${STAGE_EXCEPTION_REASON_MIN} characters.`;
  }
  if (trimmed.length > STAGE_EXCEPTION_REASON_MAX) {
    return `Keep the reason to ${STAGE_EXCEPTION_REASON_MAX} characters.`;
  }
  return null;
}

function closedReason(evidence: StageExceptionEvidence) {
  if (evidence.applicationStatus === "DRAFT") return "Submit the application before managing stages.";
  if (evidence.applicationStatus === "CANCELLED") return "A cancelled application cannot change stage.";
  if (evidence.confirmationStatus === "CONFIRMED" || evidence.handoverStatus === "COMPLETED") {
    return "This admission is closed. Confirmation and handover records stay as they were.";
  }
  return null;
}

function r2Settled(evidence: StageExceptionEvidence) {
  return (
    evidence.activeWaivers.includes("ROUND_2_INTERVIEW") ||
    evidence.interviewFullyComplete ||
    (!evidence.interviewRequired && evidence.interviewCount === 0)
  );
}

function r3Settled(evidence: StageExceptionEvidence) {
  if (evidence.activeWaivers.includes("ROUND_3_COUNSELLING")) return true;
  if (evidence.counsellingStatus !== "COMPLETED") return false;
  return evidence.selectionDecision === "SELECTED";
}

function r4Settled(evidence: StageExceptionEvidence) {
  return evidence.activeWaivers.includes("ROUND_4_FEES") || evidence.feeStatus === "COMPLETED";
}

/** Earliest open stage. Evidence-locked stages are never returned as exception targets. */
export function currentExceptionFrontier(
  evidence: StageExceptionEvidence,
): AdmissionBusinessRoundId | "CLOSED" {
  if (closedReason(evidence)) return "CLOSED";
  if (!evidence.r1Decided) return "ROUND_1_MET";
  if (!r2Settled(evidence)) return "ROUND_2_INTERVIEW";
  if (!r3Settled(evidence)) return "ROUND_3_COUNSELLING";
  if (!r4Settled(evidence)) return "ROUND_4_FEES";
  if (evidence.confirmationStatus !== "CONFIRMED") return "ROUND_5_CONFIRMATION";
  return "HANDOVER";
}

function consequence(stageId: AdmissionStageExceptionStage, action: AdmissionStageExceptionAction) {
  const label = ADMISSION_BUSINESS_ROUND_LABELS[stageId];
  if (action === "REOPEN") {
    return `${label} returns to its recorded evidence. No score, payment, offer, confirmation, or enrolment is changed.`;
  }
  if (stageId === "ROUND_2_INTERVIEW") {
    return "R2 Personal Interview will show as not required. No interview evaluation is created. The next open stage becomes current.";
  }
  if (stageId === "ROUND_3_COUNSELLING") {
    return "R3 Counsellor Discussion will show as not required. No counselling note is created. Selection and every later record stay unchanged.";
  }
  return "R4 Fee Discussion will show as not required. No payment, offer acceptance, confirmation, or enrolment is created.";
}

function planWaive(
  stageId: AdmissionStageExceptionStage,
  evidence: StageExceptionEvidence,
): StageExceptionPlan {
  const outstanding: string[] = [];
  const frontier = currentExceptionFrontier(evidence);
  if (frontier === "CLOSED") {
    outstanding.push(closedReason(evidence) ?? "This admission is closed.");
  } else if (frontier !== stageId) {
    outstanding.push(
      `Only the current stage can move forward. Current stage: ${ADMISSION_BUSINESS_ROUND_LABELS[frontier]}.`,
    );
  }
  if (evidence.activeWaivers.includes(stageId)) {
    outstanding.push(`${ADMISSION_BUSINESS_ROUND_LABELS[stageId]} is already waived.`);
  }
  if (stageId === "ROUND_2_INTERVIEW") {
    if (evidence.interviewHasCompleted) {
      outstanding.push("A completed interview stays on its evaluation. This action cannot replace it.");
    }
    if (evidence.interviewOpenAttempt) {
      outstanding.push("Cancel the scheduled or in-progress interview before waiving R2.");
    }
    if (evidence.interviewBlocked && !evidence.interviewHasCompleted) {
      outstanding.push("Resolve the interview outcome on the interview record. This action cannot change it.");
    }
  }
  if (stageId === "ROUND_3_COUNSELLING" && evidence.counsellingStatus) {
    outstanding.push(
      evidence.counsellingStatus === "COMPLETED"
        ? "Counselling is already recorded. This action cannot change it."
        : "Finish or clear the counsellor discussion on its own record before an exception.",
    );
  }
  if (stageId === "ROUND_4_FEES") {
    if (evidence.selectionDecision !== "SELECTED") {
      outstanding.push("Record selection as SELECTED before waiving the fee discussion.");
    }
    if (evidence.feeStatus) {
      outstanding.push("A fee discussion already exists. This action cannot record or erase a payment.");
    }
    if (evidence.offerStatus) {
      outstanding.push("An offer already exists. This action cannot accept, change, or skip it.");
    }
  }
  const unique = [...new Set(outstanding)];
  return {
    stageId,
    action: "WAIVE",
    allowed: unique.length === 0,
    message: unique[0] ?? `${ADMISSION_BUSINESS_ROUND_LABELS[stageId]} can be waived with a reason.`,
    consequence: consequence(stageId, "WAIVE"),
    outstanding: unique,
  };
}

function planReopen(
  stageId: AdmissionStageExceptionStage,
  evidence: StageExceptionEvidence,
): StageExceptionPlan {
  const outstanding: string[] = [];
  const closed = closedReason(evidence);
  if (closed) outstanding.push(closed);
  if (!evidence.activeWaivers.includes(stageId)) {
    outstanding.push(`${ADMISSION_BUSINESS_ROUND_LABELS[stageId]} has no active waiver to reopen.`);
  }
  const unique = [...new Set(outstanding)];
  return {
    stageId,
    action: "REOPEN",
    allowed: unique.length === 0,
    message: unique[0] ?? `${ADMISSION_BUSINESS_ROUND_LABELS[stageId]} can be reopened with a reason.`,
    consequence: consequence(stageId, "REOPEN"),
    outstanding: unique,
  };
}

export function planStageException(
  evidence: StageExceptionEvidence,
  stageId: AdmissionStageExceptionStage,
  action: AdmissionStageExceptionAction,
) {
  return action === "WAIVE" ? planWaive(stageId, evidence) : planReopen(stageId, evidence);
}

export function stageExceptionOptions(evidence: StageExceptionEvidence): StageExceptionPlan[] {
  const waive = ADMISSION_STAGE_EXCEPTION_STAGES.map((stageId) => planWaive(stageId, evidence)).filter(
    (plan) => plan.allowed,
  );
  const reopen = ADMISSION_STAGE_EXCEPTION_STAGES.map((stageId) => planReopen(stageId, evidence)).filter(
    (plan) => plan.allowed,
  );
  return [...waive, ...reopen];
}

export function stageExceptionSchema() {
  return z
    .object({
      applicationId: z.string().uuid("Select a valid application."),
      stageId: z.enum(ADMISSION_STAGE_EXCEPTION_STAGES),
      action: z.enum(ADMISSION_STAGE_EXCEPTION_ACTIONS),
      reason: z
        .string()
        .trim()
        .min(STAGE_EXCEPTION_REASON_MIN, `Enter a reason of at least ${STAGE_EXCEPTION_REASON_MIN} characters.`)
        .max(STAGE_EXCEPTION_REASON_MAX),
    })
    .strict();
}

export const stageExceptionInputSchema = stageExceptionSchema();
