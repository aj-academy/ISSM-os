import type { AcademicsHandoverWorkspaceStatus } from "@/types/academics-admission-handover";

const HANDOVER_STATUS_LABELS: Record<string, string> = {
  PENDING: "Pending",
  COMPLETED: "Completed",
  NEEDS_REVIEW: "Needs review",
  FAILED: "Failed",
  NEEDS_RETRY: "Needs retry",
};

export function admissionHandoverPhaseLabel(
  status: string | null | undefined,
  actionRequired = false,
): string {
  if (status === "COMPLETED" && !actionRequired) return "Handover Completed";
  if (
    actionRequired ||
    status === "FAILED" ||
    status === "NEEDS_REVIEW"
  ) {
    return "Action Required";
  }
  if (status === "PENDING" || status === "NEEDS_RETRY") return "Enrolment In Progress";
  return "Awaiting Academic Enrolment";
}

export function academicsHandoverStatusLabel(status: string | null | undefined): string {
  if (!status) return admissionHandoverPhaseLabel(status);
  return HANDOVER_STATUS_LABELS[status] ?? admissionHandoverPhaseLabel(status);
}

export function academicsSetupStatusLabel(status: AcademicsHandoverWorkspaceStatus): string {
  switch (status) {
    case "AWAITING_SETUP":
      return "Awaiting Setup";
    case "READY":
      return "Ready";
    case "ACTIVATED":
      return "Activated";
    case "EXCEPTIONS":
      return "Exception";
  }
}

/** Mirrors SQL academics_admission_handover_workspace_status for unit tests / UI helpers. */
export function deriveAcademicsHandoverWorkspaceStatus(input: {
  confirmationStatus: string | null | undefined;
  mappingPresent: boolean;
  handoverStatus: string | null | undefined;
  failureCode?: string | null;
  /** Retained for callers. A missing linked user stays Ready; identity conflicts do not. */
  trustedIdentityPresent?: boolean;
}): AcademicsHandoverWorkspaceStatus {
  if (input.confirmationStatus !== "CONFIRMED") return "EXCEPTIONS";
  if (input.handoverStatus === "COMPLETED") return "ACTIVATED";
  if (
    input.handoverStatus === "NEEDS_REVIEW" ||
    input.handoverStatus === "FAILED" ||
    (input.failureCode ?? "").startsWith("IDENTITY_")
  ) {
    return "EXCEPTIONS";
  }
  void input.mappingPresent;
  void input.trustedIdentityPresent;
  if (
    input.handoverStatus == null ||
    input.handoverStatus === "PENDING" ||
    input.handoverStatus === "NEEDS_RETRY"
  ) {
    return "READY";
  }
  return "EXCEPTIONS";
}

/** Mirrors academics_confirmed_intake_workspace_status. A missing user is not an input. */
export function deriveConfirmedIntakeWorkspaceStatus(input: {
  confirmationStatus: string | null | undefined;
  mappingPresent: boolean;
  handoverStatus: string | null | undefined;
  failureCode?: string | null;
  email?: string | null;
  identityConflict?: boolean;
}): AcademicsHandoverWorkspaceStatus {
  if (input.identityConflict && input.handoverStatus !== "COMPLETED") return "EXCEPTIONS";
  if (
    input.confirmationStatus === "CONFIRMED" &&
    input.handoverStatus !== "COMPLETED" &&
    (input.email ?? "").trim().length === 0
  ) {
    return "EXCEPTIONS";
  }
  return deriveAcademicsHandoverWorkspaceStatus({
    confirmationStatus: input.confirmationStatus,
    mappingPresent: input.mappingPresent,
    handoverStatus: input.handoverStatus,
    failureCode: input.failureCode,
  });
}
