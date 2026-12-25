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
