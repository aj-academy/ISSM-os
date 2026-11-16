/**
 * Pure Email Center classification helpers (no I/O).
 * Counts SMTP job acceptance (SENT), not inbox delivery, unless delivered_at is set.
 */

export const EMAIL_CENTER_TYPE_KEYS = [
  "ENQUIRY_ACKNOWLEDGEMENT",
  "COUNSELLOR_ASSIGNMENT",
  "STUDENT_ONBOARDING",
  "MANUAL",
  "DIAGNOSTIC",
  "OTHER",
] as const;

export type EmailCenterTypeKey = (typeof EMAIL_CENTER_TYPE_KEYS)[number];

export const EMAIL_CENTER_TYPE_LABELS: Record<EmailCenterTypeKey, string> = {
  ENQUIRY_ACKNOWLEDGEMENT: "Enquiry acknowledgement",
  COUNSELLOR_ASSIGNMENT: "Counsellor assignment",
  STUDENT_ONBOARDING: "Student onboarding",
  MANUAL: "Manual email",
  DIAGNOSTIC: "SMTP diagnostics",
  OTHER: "Other email templates",
};

export type EmailCenterJobLike = {
  trigger_source?: string | null;
  recipient_type?: string | null;
  custom_subject?: string | null;
  variable_overrides?: Record<string, string> | null;
  template_code?: string | null;
  template_subject?: string | null;
  template_name?: string | null;
};

export function classifyEmailCenterType(job: EmailCenterJobLike): EmailCenterTypeKey {
  const trigger = (job.trigger_source ?? "").toUpperCase();
  const code = (job.template_code ?? "").trim().toUpperCase();

  if (trigger === "DIAGNOSTIC" || code === "SMTP_LIVE_QA") return "DIAGNOSTIC";
  if (trigger === "MANUAL" || code === "MANUAL_CUSTOM_EMAIL") return "MANUAL";
  if (code === "ENQUIRY_ACKNOWLEDGEMENT") return "ENQUIRY_ACKNOWLEDGEMENT";
  if (code === "LEAD_ASSIGNED_COUNSELLOR" || job.recipient_type === "ASSIGNED_COUNSELLOR") {
    return "COUNSELLOR_ASSIGNMENT";
  }
  if (code === "STUDENT_ONBOARDING") return "STUDENT_ONBOARDING";
  return "OTHER";
}

/** Resolve display subject without inventing content. */
export function resolveEmailCenterSubject(job: EmailCenterJobLike): string {
  const custom = (job.custom_subject ?? "").trim();
  if (custom) return custom;
  const override = String(job.variable_overrides?.staff_subject ?? "").trim();
  if (override) return override;
  const templateSubject = (job.template_subject ?? "").trim();
  if (templateSubject) return templateSubject;
  const templateName = (job.template_name ?? "").trim();
  if (templateName) return templateName;
  return "Subject not stored";
}

export function resolveEmailCenterRecipient(job: {
  recipient_address_redacted?: string | null;
  recipient_key?: string | null;
  recipient_type?: string | null;
}): string {
  const redacted = (job.recipient_address_redacted ?? "").trim();
  if (redacted) return redacted;
  const key = (job.recipient_key ?? "").trim();
  if (key.includes("@")) return key;
  if (job.recipient_type) return `${job.recipient_type} (address not stored)`;
  return "Recipient not stored";
}

export function formatEmailCenterDateTime(
  value: string | null | undefined,
  timeZone = "Asia/Kolkata",
): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

export function civilDateInTimeZone(iso: string, timeZone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const y = parts.find((p) => p.type === "year")?.value;
  const m = parts.find((p) => p.type === "month")?.value;
  const d = parts.find((p) => p.type === "day")?.value;
  if (!y || !m || !d) return "";
  return `${y}-${m}-${d}`;
}

/** SMTP provider acceptance vs confirmed inbox delivery. */
export function emailCenterDeliveryNote(job: {
  status: string;
  provider_message_id?: string | null;
  delivered_at?: string | null;
}): string {
  if (job.delivered_at) return "Inbox delivery recorded";
  if (job.status === "SENT" || job.status === "DELIVERED" || job.status === "READ") {
    return job.provider_message_id?.trim()
      ? "SMTP accepted (inbox delivery not independently confirmed)"
      : "Marked sent without provider message id";
  }
  return "Not sent";
}
