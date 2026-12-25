/**
 * Campaign report buckets. Delivery and read counts come only from stored job fields.
 * Pure — no I/O.
 */

export const CAMPAIGN_REPORT_PAGE_SIZE = 50;

export const CAMPAIGN_REPORT_JOB_STATUSES = [
  "PENDING",
  "PROCESSING",
  "SENT",
  "DELIVERED",
  "READ",
  "FAILED",
  "CANCELLED",
  "SKIPPED",
] as const;

export type CampaignReportChannel = "EMAIL" | "WHATSAPP";

export type CampaignReportJobCounts = {
  pending: number;
  processing: number;
  sent: number;
  delivered: number;
  read: number;
  failed: number;
  cancelled: number;
  skipped: number;
  bounced: number | null;
  replied: number | null;
};

export function campaignJobIdempotencyPrefix(
  channel: CampaignReportChannel,
  campaignId: string,
): string {
  return channel === "EMAIL" ? `email-campaign:${campaignId}:` : `whatsapp-campaign:${campaignId}:`;
}

export function emptyCampaignReportJobCounts(
  channel: CampaignReportChannel,
): CampaignReportJobCounts {
  return {
    pending: 0,
    processing: 0,
    sent: 0,
    delivered: 0,
    read: 0,
    failed: 0,
    cancelled: 0,
    skipped: 0,
    bounced: channel === "EMAIL" ? 0 : null,
    replied: null,
  };
}

export function isRecordedEmailBounce(input: {
  status: string;
  lastErrorMessage: string | null | undefined;
}): boolean {
  return (
    input.status === "FAILED" &&
    String(input.lastErrorMessage ?? "").includes("Provider reported a hard bounce.")
  );
}

const SUCCESSFUL_JOB_STATUSES = new Set(["SENT", "DELIVERED", "READ"]);

export function campaignOutcomeCounts(
  jobs: Array<{ status: string }>,
): { successful: number; failed: number } {
  let successful = 0;
  let failed = 0;
  for (const job of jobs) {
    const status = String(job.status ?? "").toUpperCase();
    if (SUCCESSFUL_JOB_STATUSES.has(status)) successful += 1;
    if (status === "FAILED") failed += 1;
  }
  return { successful, failed };
}
