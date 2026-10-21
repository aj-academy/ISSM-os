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

  // Transport / platform failures — still fail closed (never silent createUser).
  if (
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    /timeout|timed out|econnreset|econnrefused|fetch failed|network|socket/i.test(message)
  ) {
    return "delivery_blocked";
  }

  return "other";
}

/**
 * Operator guidance when Auth may have created an identity but invite email failed.
 * Never auto-deletes Auth users from application code.
 */
export const AUTH_INVITE_ORPHAN_RECOVERY = [
  "Do not assign Admissions/platform membership until invite email delivery succeeds.",
  "Verify Supabase Auth SMTP (not application EMAIL_PROVIDER), Site URL, and redirect allowlist.",
  "Retry the invite after Auth SMTP is healthy — never-activated Auth users get a resend attempt.",
  "If an Auth orphan remains and must be removed, use the Supabase Auth admin console deliberately; the app will not delete production Auth users automatically.",
  "After mailbox proof, prefer password-reset from Team Access only for users who already have authorized membership.",
].join(" ");
