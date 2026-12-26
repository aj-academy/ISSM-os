import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { logger } from "@/lib/logger/logger";
import {
  CAMPAIGN_REPORT_JOB_STATUSES,
  CAMPAIGN_REPORT_PAGE_SIZE,
  campaignJobIdempotencyPrefix,
  campaignOutcomeCounts,
  emptyCampaignReportJobCounts,
  type CampaignReportChannel,
  type CampaignReportJobCounts,
} from "@/lib/admissions/communications/campaign-report-policy";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type CampaignReportRecipient = {
  jobId: string;
  leadId: string | null;
  address: string | null;
  status: string;
  sentAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  lastErrorMessage: string | null;
};

export type CampaignReport = {
  campaignId: string;
  name: string;
  status: string;
  selected: number;
  eligible: number;
  excluded: number;
  queued: number;
  jobs: CampaignReportJobCounts;
  recipients: CampaignReportRecipient[];
  page: number;
  pageSize: number;
  recipientTotal: number;
};

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function tablesMissing(error: { code?: string; message?: string } | null, table: string): boolean {
  if (!error) return false;
  return error.code === "PGRST205" || Boolean(error.message?.includes(table));
}

export async function getCampaignReport(input: {
  channel: CampaignReportChannel;
  campaignId: string;
  page?: number;
}): Promise<CampaignReport> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  if (!UUID_RE.test(input.campaignId)) {
    throw new AppError("VALIDATION_ERROR", "Invalid campaign.");
  }
  const page = Math.max(1, Number(input.page ?? 1) || 1);
  const offset = (page - 1) * CAMPAIGN_REPORT_PAGE_SIZE;
  const table = input.channel === "EMAIL" ? "admission_email_campaigns" : "admission_whatsapp_campaigns";
  const supabase = await createAuthenticatedServerClient();
  if (input.channel === "EMAIL") {
    const { reconcileEmailCampaignProgress } = await import(
      "@/server/services/admissions/communications/email-campaigns"
    );
    await reconcileEmailCampaignProgress(input.campaignId);
  }
  const { data: campaign, error } = await supabase
    .from(table)
    .select("id, name, status, selected_count, eligible_count, queued_count")
    .eq("id", input.campaignId)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (error) {
    if (tablesMissing(error, table)) {
      throw new AppError("NOT_FOUND", "Campaign reports need the communications campaign tables.");
    }
    logger.error("getCampaignReport campaign load failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load the campaign report.");
  }
  if (!campaign) throw new AppError("NOT_FOUND", "Campaign was not found.");

  const prefix = `${campaignJobIdempotencyPrefix(input.channel, input.campaignId)}%`;
  const counts = emptyCampaignReportJobCounts(input.channel);
  const countResults = await Promise.all(
    CAMPAIGN_REPORT_JOB_STATUSES.map((status) =>
      supabase
        .from("admission_communication_jobs")
        .select("id", { count: "exact", head: true })
        .eq("institution_id", ctx.session.user.institution_id)
        .eq("channel", input.channel)
        .like("idempotency_key", prefix)
        .eq("status", status),
    ),
  );
  for (let i = 0; i < CAMPAIGN_REPORT_JOB_STATUSES.length; i += 1) {
    const result = countResults[i];
    if (result.error) {
      logger.error("getCampaignReport status count failed", { code: result.error.code });
      throw new AppError("INTERNAL_ERROR", "Unable to load campaign status counts.");
    }
    const status = CAMPAIGN_REPORT_JOB_STATUSES[i];
    const value = result.count ?? 0;
    if (status === "PENDING") counts.pending = value;
    if (status === "PROCESSING") counts.processing = value;
    if (status === "SENT") counts.sent = value;
    if (status === "DELIVERED") counts.delivered = value;
    if (status === "READ") counts.read = value;
    if (status === "FAILED") counts.failed = value;
    if (status === "CANCELLED") counts.cancelled = value;
    if (status === "SKIPPED") counts.skipped = value;
  }

  if (input.channel === "EMAIL") {
    const bounce = await supabase
      .from("admission_communication_jobs")
      .select("id", { count: "exact", head: true })
      .eq("institution_id", ctx.session.user.institution_id)
      .eq("channel", "EMAIL")
      .like("idempotency_key", prefix)
      .eq("status", "FAILED")
      .eq("last_error_message", "Provider reported a hard bounce.");
    if (bounce.error) {
      logger.error("getCampaignReport bounce count failed", { code: bounce.error.code });
      throw new AppError("INTERNAL_ERROR", "Unable to load campaign bounce counts.");
    }
    counts.bounced = bounce.count ?? 0;
  }

  const recipientQuery = await supabase
    .from("admission_communication_jobs")
    .select(
      "id, lead_id, recipient_address_redacted, status, sent_at, delivered_at, read_at, last_error_message",
      { count: "exact" },
    )
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("channel", input.channel)
    .like("idempotency_key", prefix)
    .order("created_at", { ascending: true })
    .range(offset, offset + CAMPAIGN_REPORT_PAGE_SIZE - 1);
  if (recipientQuery.error) {
    logger.error("getCampaignReport recipients failed", { code: recipientQuery.error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load campaign recipients.");
  }

  const selected = Number(campaign.selected_count ?? 0);
  const eligible = Number(campaign.eligible_count ?? 0);
  return {
    campaignId: String(campaign.id),
    name: String(campaign.name ?? "Campaign"),
    status: String(campaign.status ?? ""),
    selected,
    eligible,
    excluded: Math.max(0, selected - eligible),
    queued: Number(campaign.queued_count ?? 0),
    jobs: counts,
    recipients: (recipientQuery.data ?? []).map((row) => ({
      jobId: String(row.id),
      leadId: row.lead_id ? String(row.lead_id) : null,
      address: (row.recipient_address_redacted as string | null) ?? null,
      status: String(row.status ?? ""),
      sentAt: (row.sent_at as string | null) ?? null,
      deliveredAt: (row.delivered_at as string | null) ?? null,
      readAt: (row.read_at as string | null) ?? null,
      lastErrorMessage: (row.last_error_message as string | null) ?? null,
    })),
    page,
    pageSize: CAMPAIGN_REPORT_PAGE_SIZE,
    recipientTotal: recipientQuery.count ?? 0,
  };
}

export async function attachCampaignOutcomeCounts<T extends { id: string }>(
  channel: CampaignReportChannel,
  institutionId: string,
  rows: T[],
): Promise<Array<T & { successful_count: number; failed_count: number }>> {
  const empty = rows.map((row) => ({ ...row, successful_count: 0, failed_count: 0 }));
  if (rows.length === 0) return empty;
  const supabase = await createAuthenticatedServerClient();
  const prefix = channel === "EMAIL" ? "email-campaign:" : "whatsapp-campaign:";
  const jobs: Array<{ idempotency_key: string; status: string }> = [];
  const pageSize = 1000;
  for (let offset = 0; offset < 20000; offset += pageSize) {
    const { data, error } = await supabase
      .from("admission_communication_jobs")
      .select("idempotency_key, status")
      .eq("institution_id", institutionId)
      .eq("channel", channel)
      .like("idempotency_key", `${prefix}%`)
      .order("created_at", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) {
      logger.error("attachCampaignOutcomeCounts failed", { code: error.code });
      return empty;
    }
    for (const row of data ?? []) {
      jobs.push({
        idempotency_key: String(row.idempotency_key ?? ""),
        status: String(row.status ?? ""),
      });
    }
    if ((data ?? []).length < pageSize) break;
  }
  const byCampaign = new Map<string, Array<{ status: string }>>();
  for (const job of jobs) {
    if (job.idempotency_key.startsWith("email-campaign-test:")) continue;
    const campaignId = job.idempotency_key.slice(prefix.length).split(":")[0] ?? "";
    if (!UUID_RE.test(campaignId)) continue;
    const list = byCampaign.get(campaignId) ?? [];
    list.push({ status: job.status });
    byCampaign.set(campaignId, list);
  }
  return rows.map((row) => {
    const outcome = campaignOutcomeCounts(byCampaign.get(String(row.id)) ?? []);
    return { ...row, successful_count: outcome.successful, failed_count: outcome.failed };
  });
}
