import type { LifecycleStage } from "@/components/admissions/ui/lifecycle-stepper";
import type { AdmissionApplicationStatus } from "@/types/admissions";

/**
 * Frontend-only next-action presentation for Admissions applications.
 * Does NOT mutate state or duplicate the backend workflow engine.
 */

export type ApplicationNextAction = {
  label: string;
  /** Stage id matching AdmissionsTabs / lifecycle stage ids */
  tabId: string;
  tone: "neutral" | "info" | "warning" | "danger" | "success";
};

const STAGE_TAB: Record<string, string> = {
  application: "overview",
  documents: "documents",
  eligibility: "eligibility",
  assessment: "assessment",
  interview: "interview",
  selection: "selection",
  offer: "offer",
  confirmation: "confirmation",
  handover: "handover",
  APPLICATION: "overview",
  PRE_SCREENING: "documents",
  ROUND_1_MET: "assessment",
  ROUND_2_INTERVIEW: "interview",
  ROUND_3_COUNSELLING: "counselling",
  ROUND_4_FEES: "fees",
  ROUND_5_CONFIRMATION: "confirmation",
  CONFIRMED: "confirmation",
  HANDOVER: "handover",
};

const NEXT_LABEL_BY_STAGE: Record<string, string> = {
  application: "Complete application",
  documents: "Complete documents",
  eligibility: "Complete eligibility review",
  assessment: "Complete assessment",
  interview: "Complete interviews",
  selection: "Record selection decision",
  offer: "Progress offer",
  confirmation: "Confirm admission",
  handover: "Complete Academics handover",
  APPLICATION: "Complete application",
  PRE_SCREENING: "Complete documents & eligibility",
  ROUND_1_MET: "Complete MET / assessment",
  ROUND_2_INTERVIEW: "Complete personal interview",
  ROUND_3_COUNSELLING: "Complete counsellor discussion",
  ROUND_4_FEES: "Complete fee discussion",
  ROUND_5_CONFIRMATION: "Confirm admission",
  CONFIRMED: "Admission confirmed",
  HANDOVER: "Complete Academics handover",
};

/**
 * Derive operator-facing next action from lifecycle stages (presentation only).
 * Skips NOT REQUIRED stages. Prefers BLOCKED then CURRENT then first PENDING.
 */
export function nextActionFromStages(stages: LifecycleStage[]): ApplicationNextAction {
  if (stages.length === 0) {
    return { label: "Open application", tabId: "overview", tone: "neutral" };
  }

  const blocked = stages.find((s) => s.state === "blocked");
  if (blocked) {
    return {
      label: blocked.detail
        ? `Resolve: ${blocked.label} — ${blocked.detail}`
        : `Resolve blocked stage: ${blocked.label}`,
      tabId: STAGE_TAB[blocked.id] ?? "overview",
      tone: "danger",
    };
  }

  const current = stages.find((s) => s.state === "current");
  if (current) {
    return {
      label: NEXT_LABEL_BY_STAGE[current.id] ?? `Continue: ${current.label}`,
      tabId: STAGE_TAB[current.id] ?? "overview",
      tone: "info",
    };
  }

  const pending = stages.find((s) => s.state === "pending");
  if (pending) {
    return {
      label: NEXT_LABEL_BY_STAGE[pending.id] ?? `Continue: ${pending.label}`,
      tabId: STAGE_TAB[pending.id] ?? "overview",
      tone: "warning",
    };
  }

  const allDone = stages.every(
    (s) => s.state === "completed" || s.state === "not_required",
  );
  if (allDone) {
    return { label: "Completed", tabId: "history", tone: "success" };
  }

  return { label: "Review application", tabId: "overview", tone: "neutral" };
}

export function blockersFromStages(stages: LifecycleStage[]): string[] {
  return stages
    .filter((s) => s.state === "blocked")
    .map((s) => (s.detail ? `${s.label}: ${s.detail}` : s.label));
}

export function currentStageFromStages(stages: LifecycleStage[]): LifecycleStage | null {
  return (
    stages.find((s) => s.state === "current") ??
    stages.find((s) => s.state === "blocked") ??
    stages.find((s) => s.state === "pending") ??
    // When the journey is fully complete there is no "current" stage —
    // surface the last completed stage for workspace clarity.
    [...stages].reverse().find((s) => s.state === "completed") ??
    null
  );
}

/**
 * List-row presentation when full lifecycle panels are not loaded.
 * Uses application status only — no invented document/eligibility state.
 */
export function listStagePresentation(status: AdmissionApplicationStatus): {
  currentStage: string;
  nextAction: string;
} {
  switch (status) {
    case "DRAFT":
      return { currentStage: "Application", nextAction: "Complete application" };
    case "SUBMITTED":
      return { currentStage: "In process", nextAction: "Open application journey" };
    case "CANCELLED":
      return { currentStage: "Cancelled", nextAction: "—" };
    default:
      return { currentStage: status, nextAction: "Open application" };
  }
}
