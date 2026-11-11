import type { EmailDeliveryStatus } from "@/types/notifications";

/**
 * Terminal email_deliveries rows that need operator visibility (soft DLQ).
 * SMTP never advances past PROVIDER_ACCEPTED via webhook — that is not a DLQ state.
 */
export function isEmailDeliveryDeadLetter(input: {
  status: EmailDeliveryStatus | string;
  nextAttemptAt?: string | null;
  attemptCount?: number;
  maxAttempts?: number;
}): boolean {
  if (input.status === "BOUNCED") return true;
  if (input.status === "FAILED") {
    if (input.nextAttemptAt == null || input.nextAttemptAt === "") return true;
    if (
      typeof input.attemptCount === "number" &&
      typeof input.maxAttempts === "number" &&
      input.attemptCount >= input.maxAttempts
    ) {
      return true;
    }
  }
  return false;
}

export function deadLetterOperatorHint(status: EmailDeliveryStatus | string): string {
  if (status === "BOUNCED") {
    return "Hard bounce — do not auto-retry; verify recipient mailbox.";
  }
  if (status === "FAILED") {
    return "Terminal failure — inspect last_error_code; manual retry only if transient.";
  }
  return "Not a dead-letter state.";
}
