import type { AcademicsHandoverWorkspaceStatus } from "@/types/academics-admission-handover";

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
