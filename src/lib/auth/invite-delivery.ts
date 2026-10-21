/**
 * Pure Auth invite delivery classification — no secrets, no I/O.
 * Used by provisioning to fail closed when Supabase Auth cannot send mail.
 */

export type AuthInviteFailureClass = "already_exists" | "delivery_blocked" | "other";

/**
 * Classify Supabase Auth admin invite errors without revealing provider secrets.
 */
export function classifyAuthInviteFailure(error: {
  message?: string | null;
  code?: string | null;
  status?: number | null;
} | null | undefined): AuthInviteFailureClass {
  if (!error) return "other";
  const message = String(error.message ?? "").toLowerCase();
  const code = String(error.code ?? "");
  const status = error.status ?? null;

  if (message.includes("already") || code === "email_exists" || status === 422) {
    return "already_exists";
  }

  if (
    code === "over_email_send_rate_limit" ||
    code === "email_address_invalid" ||
    status === 429 ||
    /rate.?limit|smtp|email.*(not|un)\s*configured|error sending|unable to send|delivery/i.test(
      message,
    )
  ) {
    return "delivery_blocked";
  }

  return "other";
}
