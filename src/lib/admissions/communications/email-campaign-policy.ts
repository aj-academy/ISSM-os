/**
 * Email campaign status and idempotency helpers.
 * Pure — no I/O.
 */

export const EMAIL_CAMPAIGN_STATUSES = [
  "DRAFT",
  "QUEUING",
  "SCHEDULED",
  "SENDING",
  "PAUSED",
  "CANCELLED",
  "COMPLETED",
] as const;
export type EmailCampaignStatus = (typeof EMAIL_CAMPAIGN_STATUSES)[number];

export const EMAIL_CAMPAIGN_ENQUEUE_BATCH = 50;
export const EMAIL_CAMPAIGN_PAUSE_SENTINEL = "9999-12-31T00:00:00.000Z";

export function emailCampaignJobIdempotencyKey(campaignId: string, leadId: string): string {
  return `email-campaign:${campaignId}:${leadId}`;
}

export function canPauseEmailCampaign(status: string): boolean {
  return status === "QUEUING" || status === "SCHEDULED" || status === "SENDING";
}

export function canResumeEmailCampaign(status: string): boolean {
  return status === "PAUSED";
}

export function canCancelEmailCampaign(status: string): boolean {
  return status === "DRAFT" || status === "QUEUING" || status === "SCHEDULED" || status === "SENDING" || status === "PAUSED";
}

export function nextEmailCampaignStatusAfterEnqueue(input: {
  remaining: number;
  scheduledFor: string | null;
  nowIso?: string;
}): EmailCampaignStatus {
  if (input.remaining > 0) return "QUEUING";
  const scheduled = input.scheduledFor ? Date.parse(input.scheduledFor) : NaN;
  const now = Date.parse(input.nowIso ?? new Date().toISOString());
  if (Number.isFinite(scheduled) && scheduled > now) return "SCHEDULED";
  return "SENDING";
}

const EMAIL_CAMPAIGN_OPEN_JOB_STATUSES = new Set(["PENDING", "PROCESSING"]);
const EMAIL_CAMPAIGN_SUCCESS_JOB_STATUSES = new Set(["SENT", "DELIVERED", "READ"]);
const EMAIL_CAMPAIGN_TERMINAL_JOB_STATUSES = new Set([
  "SENT",
  "DELIVERED",
  "READ",
  "FAILED",
  "CANCELLED",
  "SKIPPED",
]);

export function emailCampaignIdFromJobKey(idempotencyKey: string | null | undefined): string | null {
  const key = String(idempotencyKey ?? "");
  if (!key.startsWith("email-campaign:") || key.startsWith("email-campaign-test:")) return null;
  const campaignId = key.slice("email-campaign:".length).split(":")[0] ?? "";
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(campaignId)
    ? campaignId
    : null;
}

export function isEmailCampaignJobOpen(input: {
  status: string;
  nextAttemptAt?: string | null;
}): boolean {
  const status = String(input.status ?? "").toUpperCase();
  if (EMAIL_CAMPAIGN_OPEN_JOB_STATUSES.has(status)) return true;
  if (status === "FAILED" && input.nextAttemptAt) {
    const retryAt = Date.parse(String(input.nextAttemptAt));
    return Number.isFinite(retryAt);
  }
  return !EMAIL_CAMPAIGN_TERMINAL_JOB_STATUSES.has(status);
}

export function summarizeEmailCampaignJobs(
  jobs: Array<{ status: string; nextAttemptAt?: string | null }>,
): {
  queued: number;
  open: number;
  sent: number;
  failed: number;
  cancelled: number;
  skipped: number;
} {
  const summary = { queued: jobs.length, open: 0, sent: 0, failed: 0, cancelled: 0, skipped: 0 };
  for (const job of jobs) {
    const status = String(job.status ?? "").toUpperCase();
    if (isEmailCampaignJobOpen(job)) summary.open += 1;
    if (EMAIL_CAMPAIGN_SUCCESS_JOB_STATUSES.has(status)) summary.sent += 1;
    if (status === "FAILED" && !isEmailCampaignJobOpen(job)) summary.failed += 1;
    if (status === "CANCELLED") summary.cancelled += 1;
    if (status === "SKIPPED") summary.skipped += 1;
  }
  return summary;
}

export function nextEmailCampaignStatusAfterJobs(input: {
  currentStatus: string;
  remainingToEnqueue: number;
  openJobCount: number;
  scheduledFor: string | null;
  nowIso?: string;
}): EmailCampaignStatus | null {
  const current = String(input.currentStatus ?? "").toUpperCase();
  if (!["QUEUING", "SENDING", "SCHEDULED"].includes(current)) return null;
  if (input.remainingToEnqueue > 0) return "QUEUING";
  if (input.openJobCount > 0) {
    const scheduled = input.scheduledFor ? Date.parse(input.scheduledFor) : NaN;
    const now = Date.parse(input.nowIso ?? new Date().toISOString());
    if (Number.isFinite(scheduled) && scheduled > now) return "SCHEDULED";
    return "SENDING";
  }
  return "COMPLETED";
}
