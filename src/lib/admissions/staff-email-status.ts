import type { AdmissionCommunicationJob } from "@/types/admissions";

/** Staff-facing delivery label. Sent requires a recorded provider acceptance. */
export type StaffEmailDeliveryLabel =
  | "Queued"
  | "Processing"
  | "Sent"
  | "Failed"
  | "Cancelled"
  | "Skipped";

export function staffEmailDeliveryLabel(input: {
  status: string;
  providerMessageId?: string | null;
}): StaffEmailDeliveryLabel {
  const accepted = Boolean(input.providerMessageId?.trim());
  switch (input.status) {
    case "PENDING":
      return "Queued";
    case "PROCESSING":
      return "Processing";
    case "FAILED":
      return "Failed";
    case "CANCELLED":
      return "Cancelled";
    case "SKIPPED":
      return "Skipped";
    case "DELIVERED":
    case "READ":
      return "Sent";
    case "SENT":
      return accepted ? "Sent" : "Processing";
    default:
      return "Queued";
  }
}

export function assessmentNoticeKind(job: Pick<AdmissionCommunicationJob, "channel" | "idempotency_key" | "variable_overrides">) {
  if (job.channel !== "EMAIL") return null;
  if (job.idempotency_key.startsWith("assessment-submitted:")) return "Submission acknowledgment" as const;
  if (job.variable_overrides?.assessment_url) return "Assignment invitation" as const;
  return null;
}
