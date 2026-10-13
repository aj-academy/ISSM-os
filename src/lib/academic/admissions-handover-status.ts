import type { AcademicsHandoverWorkspaceStatus } from "@/types/academics-admission-handover";

const HANDOVER_STATUS_LABELS: Record<string, string> = {
  PENDING: "Pending",
  COMPLETED: "Completed",
  NEEDS_REVIEW: "Needs review",
  FAILED: "Failed",
  NEEDS_RETRY: "Needs retry",
};

export function academicsHandoverStatusLabel(status: string | null | undefined): string {
  if (!status) return "Not started";
  return HANDOVER_STATUS_LABELS[status] ?? status;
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
  /** False when Admissions has not linked a user. Omitted keeps the mapping-only status. */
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
  if (!input.mappingPresent) return "AWAITING_SETUP";
  if (
    input.handoverStatus == null ||
    input.handoverStatus === "PENDING" ||
    input.handoverStatus === "NEEDS_RETRY"
  ) {
    if (input.trustedIdentityPresent === false) return "EXCEPTIONS";
    return "READY";
  }
  return "EXCEPTIONS";
}
