import type { LifecycleStage } from "@/components/admissions/ui/lifecycle-stepper";
import type {
  AdmissionApplicationAssessmentPanel,
  AdmissionApplicationConfirmationPanel,
  AdmissionApplicationDetail,
  AdmissionApplicationHandoverPanel,
  AdmissionApplicationInterviewPanel,
  AdmissionApplicationOfferPanel,
  AdmissionApplicationSelectionPanel,
  AdmissionDocumentCompleteness,
  AdmissionEligibilityReviewDetail,
} from "@/types/admissions";

function markCurrent(stages: LifecycleStage[]): LifecycleStage[] {
  const firstOpen = stages.findIndex(
    (s) => s.state === "pending" || s.state === "current" || s.state === "blocked",
  );
  return stages.map((stage, index) => {
    if (stage.state === "completed" || stage.state === "not_required" || stage.state === "blocked") {
      return stage;
    }
    if (firstOpen === -1) return stage;
    if (index === firstOpen) return { ...stage, state: "current" };
    return { ...stage, state: "pending" };
  });
}

export function deriveApplicationLifecycleStages(input: {
  application: AdmissionApplicationDetail;
  documentCompleteness: AdmissionDocumentCompleteness;
  eligibilityDetail: AdmissionEligibilityReviewDetail;
  assessmentPanel: AdmissionApplicationAssessmentPanel;
  interviewPanel: AdmissionApplicationInterviewPanel;
  selectionPanel: AdmissionApplicationSelectionPanel;
  offerPanel: AdmissionApplicationOfferPanel;
  confirmationPanel: AdmissionApplicationConfirmationPanel;
  handoverPanel: AdmissionApplicationHandoverPanel;
}): LifecycleStage[] {
  const {
    application,
    documentCompleteness,
    eligibilityDetail,
    assessmentPanel,
    interviewPanel,
    selectionPanel,
    offerPanel,
    confirmationPanel,
    handoverPanel,
  } = input;

  const cancelled = application.status === "CANCELLED";

  const applicationStage: LifecycleStage = cancelled
    ? { id: "application", label: "Application", state: "blocked", detail: "Cancelled" }
    : application.status === "DRAFT"
      ? { id: "application", label: "Application", state: "current", detail: "Draft" }
      : {
          id: "application",
          label: "Application",
          state: "completed",
          detail: application.status,
        };

  let documents: LifecycleStage;
  if (cancelled) {
    documents = { id: "documents", label: "Documents", state: "pending" };
  } else if (documentCompleteness.state === "COMPLETE") {
    documents = {
      id: "documents",
      label: "Documents",
      state: "completed",
      detail: documentCompleteness.summary,
    };
  } else if (documentCompleteness.state === "ACTION_REQUIRED") {
    documents = {
      id: "documents",
      label: "Documents",
      state: "blocked",
      detail: documentCompleteness.summary,
    };
  } else {
    documents = {
      id: "documents",
      label: "Documents",
      state: "pending",
      detail: documentCompleteness.summary,
    };
  }

  const eligibilityStatus = eligibilityDetail.review?.status ?? null;
  let eligibility: LifecycleStage;
  if (
    eligibilityStatus === "ELIGIBLE" ||
    eligibilityStatus === "CONDITIONALLY_ELIGIBLE"
  ) {
    eligibility = {
      id: "eligibility",
      label: "Eligibility",
      state: "completed",
      detail: eligibilityStatus,
    };
  } else if (eligibilityStatus === "NOT_ELIGIBLE") {
    eligibility = {
      id: "eligibility",
      label: "Eligibility",
      state: "blocked",
      detail: eligibilityStatus,
    };
  } else if (eligibilityStatus) {
    eligibility = {
      id: "eligibility",
      label: "Eligibility",
      state: "pending",
      detail: eligibilityStatus,
    };
  } else {
    eligibility = { id: "eligibility", label: "Eligibility", state: "pending" };
  }

  const requiredAssessments = assessmentPanel.mappings.filter(
    (m) => m.requirement_level === "REQUIRED" && m.status === "ACTIVE",
  );
  const assessmentLabel =
    requiredAssessments
      .map((m) => m.assessment_name)
      .filter(Boolean)
      .slice(0, 2)
      .join(" · ") || "Assessment";
  const attempts = assessmentPanel.attempts;
  let assessment: LifecycleStage;
  if (requiredAssessments.length === 0 && attempts.length === 0) {
    assessment = {
      id: "assessment",
      label: assessmentLabel === "Assessment" ? "Assessment" : assessmentLabel,
      state: "not_required",
      detail: "Not required",
    };
  } else {
    const passedRequired = requiredAssessments.every((mapping) =>
      attempts.some(
        (attempt) =>
          attempt.program_assessment_id === mapping.id && attempt.result === "PASS",
      ),
    );
    const anyFail = attempts.some((attempt) => attempt.result === "FAIL");
    if (passedRequired && requiredAssessments.length > 0) {
      assessment = { id: "assessment", label: assessmentLabel, state: "completed" };
    } else if (anyFail) {
      assessment = {
        id: "assessment",
        label: assessmentLabel,
        state: "blocked",
        detail: "Failed attempt",
      };
    } else if (attempts.length > 0) {
      assessment = {
        id: "assessment",
        label: assessmentLabel,
        state: "pending",
        detail: "In progress",
      };
    } else {
      assessment = { id: "assessment", label: assessmentLabel, state: "pending" };
    }
  }

  const requiredRounds = interviewPanel.rounds.filter((r) => r.is_required && r.status === "ACTIVE");
  const interviewLabel =
    requiredRounds
      .map((r) => r.name)
      .filter(Boolean)
      .slice(0, 3)
      .join(" → ") || "Interview";
  let interview: LifecycleStage;
  if (requiredRounds.length === 0 && interviewPanel.interviews.length === 0) {
    interview = {
      id: "interview",
      label: interviewLabel === "Interview" ? "Interview" : interviewLabel,
      state: "not_required",
      detail: "Not required",
    };
  } else {
    const completedRequired = requiredRounds.every((round) =>
      interviewPanel.interviews.some(
        (item) => item.interview_round_id === round.id && item.status === "COMPLETED",
      ),
    );
    if (completedRequired && requiredRounds.length > 0) {
      interview = { id: "interview", label: interviewLabel, state: "completed" };
    } else if (
      interviewPanel.interviews.some((i) => i.status === "IN_PROGRESS" || i.status === "SCHEDULED")
    ) {
      interview = {
        id: "interview",
        label: interviewLabel,
        state: "pending",
        detail: "Scheduled",
      };
    } else {
      interview = { id: "interview", label: interviewLabel, state: "pending" };
    }
  }

  const decision = selectionPanel.decision?.decision ?? null;
  let selection: LifecycleStage;
  if (decision === "SELECTED") {
    selection = { id: "selection", label: "Selection", state: "completed", detail: "SELECTED" };
  } else if (decision === "REJECTED") {
    selection = { id: "selection", label: "Selection", state: "blocked", detail: "REJECTED" };
  } else if (decision === "WAITLISTED" || decision === "HOLD" || decision === "PENDING") {
    selection = { id: "selection", label: "Selection", state: "pending", detail: decision };
  } else {
    selection = { id: "selection", label: "Selection", state: "pending" };
  }

  const offers = offerPanel.offers;
  const accepted = offers.find((o) => o.status === "ACCEPTED");
  const issued = offers.find((o) => o.status === "ISSUED");
  let offer: LifecycleStage;
  if (accepted) {
    offer = { id: "offer", label: "Offer", state: "completed", detail: accepted.offer_number };
  } else if (issued) {
    offer = { id: "offer", label: "Offer", state: "pending", detail: "Issued" };
  } else if (offers.some((o) => o.status === "DECLINED" || o.status === "WITHDRAWN" || o.status === "EXPIRED")) {
    offer = {
      id: "offer",
      label: "Offer",
      state: "blocked",
      detail: offers[0]?.status,
    };
  } else if (offers.length > 0) {
    offer = { id: "offer", label: "Offer", state: "pending", detail: offers[0]?.status };
  } else {
    offer = { id: "offer", label: "Offer", state: "pending" };
  }

  const confirmation = confirmationPanel.confirmation;
  let confirmationStage: LifecycleStage;
  if (confirmation?.status === "CONFIRMED") {
    confirmationStage = {
      id: "confirmation",
      label: "Confirmation",
      state: "completed",
      detail: confirmation.admission_number,
    };
  } else if (confirmation?.status === "CANCELLED") {
    confirmationStage = {
      id: "confirmation",
      label: "Confirmation",
      state: "blocked",
      detail: "Cancelled",
    };
  } else {
    confirmationStage = { id: "confirmation", label: "Confirmation", state: "pending" };
  }

  const handover = handoverPanel.handover;
  let handoverStage: LifecycleStage;
  if (handover?.status === "COMPLETED") {
    handoverStage = {
      id: "handover",
      label: "Student Handover",
      state: "completed",
    };
  } else if (
    handover?.status === "FAILED" ||
    handover?.status === "NEEDS_RETRY" ||
    handover?.status === "NEEDS_REVIEW"
  ) {
    handoverStage = {
      id: "handover",
      label: "Student Handover",
      state: "blocked",
      detail: handover.status,
    };
  } else if (handover) {
    handoverStage = {
      id: "handover",
      label: "Student Handover",
      state: "pending",
      detail: handover.status,
    };
  } else {
    handoverStage = { id: "handover", label: "Student Handover", state: "pending" };
  }

  const stages = [
    applicationStage,
    documents,
    eligibility,
    assessment,
    interview,
    selection,
    offer,
    confirmationStage,
    handoverStage,
  ];

  if (cancelled) {
    return stages.map((stage, index) =>
      index === 0 ? stage : stage.state === "completed" ? stage : { ...stage, state: "pending" as const },
    );
  }

  if (application.status === "DRAFT") {
    return stages.map((stage, index) =>
      index === 0 ? stage : { ...stage, state: "pending" as const },
    );
  }

  return markCurrent(stages);
}
