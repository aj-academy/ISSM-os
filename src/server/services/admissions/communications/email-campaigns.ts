import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { logger } from "@/lib/logger/logger";
import {
  EMAIL_CAMPAIGN_ENQUEUE_BATCH,
  EMAIL_CAMPAIGN_PAUSE_SENTINEL,
  canCancelEmailCampaign,
  canPauseEmailCampaign,
  canResumeEmailCampaign,
  emailCampaignJobIdempotencyKey,
  nextEmailCampaignStatusAfterEnqueue,
  nextEmailCampaignStatusAfterJobs,
  summarizeEmailCampaignJobs,
} from "@/lib/admissions/communications/email-campaign-policy";
import { renderTemplate } from "@/lib/admissions/communications/policy";
import {
  MANUAL_EMAIL_BODY_MAX,
  MANUAL_EMAIL_SUBJECT_MAX,
  normalizeEmailAddress,
  sanitizeManualEmailHtml,
} from "@/lib/email/manual-composer-policy";
import { evaluateOutboundConsent, type EmailConsentRecord } from "@/lib/email/consent-policy";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { ensureDefaultAdmissionsTemplates } from "@/server/services/admissions/communications/default-templates";
import { redactRecipientAddress } from "@/server/services/admissions/communications/jobs";
import {
  evaluateCampaignRecipientSelection,
  revalidateCampaignRecipientSnapshot,
} from "@/server/services/admissions/communications/recipient-selector";
import { listCommunicationTemplates } from "@/server/services/admissions/communications/templates";
import type { RecipientDecision } from "@/lib/admissions/communications/recipient-selector-policy";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type EmailCampaignRow = {
  id: string;
  name: string;
  subject: string;
  body_text: string;
  status: string;
  scheduled_for: string | null;
  selected_count: number;
  eligible_count: number;
  queued_count: number;
  successful_count: number;
  failed_count: number;
  enqueue_offset: number;
  snapshot_id: string | null;
  created_at: string;
};

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function campaignTablesMissing(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === "PGRST205" || Boolean(error.message?.includes("admission_email_campaigns"));
}

function asText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

async function loadManualTemplateId(institutionId: string): Promise<string> {
  const service = createServiceRoleClient();
  const { data, error } = await service
    .from("admission_communication_templates")
    .select("id")
    .eq("institution_id", institutionId)
    .eq("channel", "EMAIL")
    .eq("code", "MANUAL_CUSTOM_EMAIL")
    .eq("active", true)
    .maybeSingle();
  if (error || !data?.id) {
    throw new AppError("NOT_FOUND", "Manual custom email template is not available.");
  }
  return String(data.id);
}

async function resolveEligibleRecipients(input: {
  snapshotId?: string | null;
  leadIds?: string[];
}): Promise<RecipientDecision[]> {
  if (input.snapshotId && UUID_RE.test(input.snapshotId)) {
    const result = await revalidateCampaignRecipientSnapshot(input.snapshotId);
    return result.decisions.filter((row) => row.eligible && row.address);
  }
  const leadIds = (input.leadIds ?? []).filter((id) => UUID_RE.test(id));
  const result = await evaluateCampaignRecipientSelection({ channel: "EMAIL", leadIds });
  return result.decisions.filter((row) => row.eligible && row.address);
}

export async function getEmailCampaignWorkspace() {
  const [campaigns, templates] = await Promise.all([
    listEmailCampaigns(),
    listCommunicationTemplates({ channel: "EMAIL", activeOnly: true }),
  ]);
  return {
    campaigns,
    templates: templates.map((row) => ({
      id: row.id,
      name: row.name,
      code: row.code,
      subject: row.subject,
      body_text: row.body_text,
    })),
  };
}

export async function listEmailCampaigns(): Promise<EmailCampaignRow[]> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_email_campaigns")
    .select(
      "id, name, subject, body_text, status, scheduled_for, selected_count, eligible_count, queued_count, enqueue_offset, snapshot_id, created_at",
    )
    .eq("institution_id", ctx.session.user.institution_id)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) {
    if (campaignTablesMissing(error)) return [];
    logger.error("listEmailCampaigns failed", { code: error.code });
    throw new AppError("INTERNAL_ERROR", "Unable to load email campaigns.");
  }
  const rows = (data ?? []) as EmailCampaignRow[];
  const reconciled = await Promise.all(
    rows.map(async (row) => {
      if (!["QUEUING", "SENDING", "SCHEDULED"].includes(String(row.status))) return row;
      const next = await reconcileEmailCampaignProgress(String(row.id));
      return next ? { ...row, status: next.status, queued_count: next.queued_count } : row;
    }),
  );
  const { attachCampaignOutcomeCounts } = await import(
    "@/server/services/admissions/communications/campaign-reports"
  );
  return attachCampaignOutcomeCounts("EMAIL", ctx.session.user.institution_id, reconciled);
}

async function loadEmailCampaignJobs(campaignId: string, institutionId: string) {
  const service = createServiceRoleClient();
  const jobs: Array<{ status: string; nextAttemptAt: string | null }> = [];
  const pageSize = 1000;
  for (let offset = 0; offset < 20000; offset += pageSize) {
    const { data, error } = await service
      .from("admission_communication_jobs")
      .select("status, next_attempt_at")
      .eq("institution_id", institutionId)
      .eq("channel", "EMAIL")
      .like("idempotency_key", `email-campaign:${campaignId}:%`)
      .order("created_at", { ascending: true })
      .range(offset, offset + pageSize - 1);
    if (error) {
      logger.error("loadEmailCampaignJobs failed", { code: error.code });
      return null;
    }
    for (const row of data ?? []) {
      jobs.push({
        status: String(row.status ?? ""),
        nextAttemptAt: (row.next_attempt_at as string | null) ?? null,
      });
    }
    if ((data ?? []).length < pageSize) break;
  }
  return jobs;
}

export async function reconcileEmailCampaignProgress(campaignId: string): Promise<{
  status: string;
  queued_count: number;
} | null> {
  if (!UUID_RE.test(campaignId)) return null;
  const service = createServiceRoleClient();
  const { data: campaign, error } = await service
    .from("admission_email_campaigns")
    .select("id, institution_id, status, scheduled_for, eligible_count, enqueue_offset, queued_count")
    .eq("id", campaignId)
    .maybeSingle();
  if (error) {
    if (campaignTablesMissing(error)) return null;
    logger.error("reconcileEmailCampaignProgress load failed", { code: error.code });
    return null;
  }
  if (!campaign) return null;
  const currentStatus = String(campaign.status ?? "");
  if (!["QUEUING", "SENDING", "SCHEDULED"].includes(currentStatus)) {
    return { status: currentStatus, queued_count: Number(campaign.queued_count ?? 0) };
  }
  const jobs = await loadEmailCampaignJobs(campaignId, String(campaign.institution_id));
  if (!jobs) return { status: currentStatus, queued_count: Number(campaign.queued_count ?? 0) };
  const summary = summarizeEmailCampaignJobs(jobs);
  const remainingToEnqueue = Math.max(
    0,
    Number(campaign.eligible_count ?? 0) - Number(campaign.enqueue_offset ?? 0),
  );
  const nextStatus =
    nextEmailCampaignStatusAfterJobs({
      currentStatus,
      remainingToEnqueue,
      openJobCount: summary.open,
      scheduledFor: campaign.scheduled_for ? String(campaign.scheduled_for) : null,
    }) ?? currentStatus;
  if (nextStatus === currentStatus && summary.queued === Number(campaign.queued_count ?? 0)) {
    return { status: currentStatus, queued_count: summary.queued };
  }
  const { error: updateError } = await service
    .from("admission_email_campaigns")
    .update({
      status: nextStatus,
      queued_count: summary.queued,
      updated_at: new Date().toISOString(),
    })
    .eq("id", campaignId)
    .in("status", ["QUEUING", "SENDING", "SCHEDULED"]);
  if (updateError) {
    logger.error("reconcileEmailCampaignProgress update failed", { code: updateError.code });
    return { status: currentStatus, queued_count: Number(campaign.queued_count ?? 0) };
  }
  return { status: nextStatus, queued_count: summary.queued };
}

export async function saveEmailCampaignDraft(input: Record<string, unknown>) {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const name = asText(input.name, 120) || "Untitled campaign";
  const subject = asText(input.subject, MANUAL_EMAIL_SUBJECT_MAX);
  const bodyText = asText(input.bodyText, MANUAL_EMAIL_BODY_MAX);
  if (!subject || !bodyText) {
    throw new AppError("VALIDATION_ERROR", "Subject and body are required.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_email_campaigns")
    .insert({
      institution_id: ctx.session.user.institution_id,
      created_by_user_id: ctx.session.user.id,
      name,
      subject,
      body_text: bodyText,
      body_html: sanitizeManualEmailHtml(asText(input.bodyHtml, MANUAL_EMAIL_BODY_MAX)) || null,
      snapshot_id: typeof input.snapshotId === "string" && UUID_RE.test(input.snapshotId) ? input.snapshotId : null,
      status: "DRAFT",
    })
    .select("id")
    .maybeSingle();
  if (error || !data?.id) {
    if (campaignTablesMissing(error)) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Email campaign drafts cannot be stored yet. Contact your administrator.",
      );
    }
    throw new AppError("INTERNAL_ERROR", "Unable to save the campaign draft.");
  }
  return { campaignId: String(data.id) };
}

export async function previewEmailCampaign(input: Record<string, unknown>) {
  requireConfigured();
  await requireAdmissionsLeadOpsManager();
  const subject = asText(input.subject, MANUAL_EMAIL_SUBJECT_MAX);
  const bodyText = asText(input.bodyText, MANUAL_EMAIL_BODY_MAX);
  const recipients = await resolveEligibleRecipients({
    snapshotId: typeof input.snapshotId === "string" ? input.snapshotId : null,
    leadIds: Array.isArray(input.leadIds)
      ? input.leadIds.filter((id): id is string => typeof id === "string")
      : [],
  });
  const sample = recipients[0];
  return {
    eligible: recipients.length,
    preview: sample
      ? {
          leadNumber: sample.leadNumber,
          displayName: sample.displayName,
          subject: renderTemplate(subject, { lead_name: sample.displayName }),
          bodyText: renderTemplate(bodyText, { lead_name: sample.displayName }),
        }
      : null,
  };
}

async function enqueueCampaignBatch(campaignId: string, actorUserId?: string | null) {
  const service = createServiceRoleClient();
  const { data: campaign, error } = await service
    .from("admission_email_campaigns")
    .select("*")
    .eq("id", campaignId)
    .maybeSingle();
  if (error) {
    if (campaignTablesMissing(error)) return { queued: 0, remaining: 0 };
    throw new AppError("INTERNAL_ERROR", "Unable to load the email campaign.");
  }
  if (!campaign) throw new AppError("NOT_FOUND", "Campaign was not found.");
  if (!["QUEUING", "SENDING", "SCHEDULED"].includes(String(campaign.status))) {
    return { queued: 0, remaining: 0 };
  }

  const institutionId = String(campaign.institution_id);
  const snapshotId = campaign.snapshot_id ? String(campaign.snapshot_id) : null;
  let recipients: Array<{ leadId: string; address: string }> = [];
  if (snapshotId) {
    const { data: rows, error: rowsError } = await service
      .from("admission_communication_recipient_snapshot_rows")
      .select("lead_id, address_normalized")
      .eq("snapshot_id", snapshotId)
      .eq("institution_id", institutionId)
      .eq("eligible", true)
      .order("lead_id")
      .range(Number(campaign.enqueue_offset ?? 0), Number(campaign.enqueue_offset ?? 0) + EMAIL_CAMPAIGN_ENQUEUE_BATCH - 1);
    if (rowsError) throw new AppError("INTERNAL_ERROR", "Unable to load campaign recipients.");
    recipients = (rows ?? [])
      .filter((row) => row.address_normalized)
      .map((row) => ({ leadId: String(row.lead_id), address: String(row.address_normalized) }));
  }

  if (!snapshotId) {
    await service
      .from("admission_email_campaigns")
      .update({ status: "DRAFT", updated_at: new Date().toISOString() })
      .eq("id", campaignId);
    return { queued: 0, remaining: Number(campaign.eligible_count ?? 0) };
  }

  const templateId = await loadManualTemplateId(institutionId);
  const scheduledFor =
    campaign.scheduled_for && Date.parse(String(campaign.scheduled_for)) > Date.now()
      ? String(campaign.scheduled_for)
      : new Date().toISOString();
  const leadIds = recipients.map((row) => row.leadId);
  if (leadIds.length === 0) {
    const nextOffset = Number(campaign.enqueue_offset ?? 0);
    const remaining = Math.max(0, Number(campaign.eligible_count ?? 0) - nextOffset);
    return { queued: 0, remaining };
  }
  const { data: leads, error: leadsError } = await service
    .from("admission_leads")
    .select("id, email, deleted_at")
    .eq("institution_id", institutionId)
    .in("id", leadIds);
  if (leadsError) throw new AppError("INTERNAL_ERROR", "Unable to revalidate campaign recipients.");
  const leadById = new Map((leads ?? []).map((row) => [String(row.id), row]));
  const emails = (leads ?? [])
    .map((row) => normalizeEmailAddress(String(row.email ?? "")))
    .filter(Boolean);
  const consentByKey = new Map<string, EmailConsentRecord[]>();
  if (emails.length > 0) {
    const { data: emailConsents, error: emailConsentError } = await service
      .from("institution_email_consents")
      .select("purpose, channel, status, source, granted_at, revoked_at, evidence_ref, email_normalized, lead_id")
      .eq("institution_id", institutionId)
      .in("email_normalized", emails)
      .limit(500);
    if (emailConsentError && emailConsentError.code !== "PGRST205") {
      throw new AppError("INTERNAL_ERROR", "Unable to revalidate campaign email consent.");
    }
    for (const row of emailConsents ?? []) {
      const record: EmailConsentRecord = {
        purpose: row.purpose as EmailConsentRecord["purpose"],
        channel: "EMAIL",
        status: row.status as EmailConsentRecord["status"],
        source: row.source as EmailConsentRecord["source"],
        grantedAt: (row.granted_at as string | null) ?? null,
        revokedAt: (row.revoked_at as string | null) ?? null,
        evidenceRef: (row.evidence_ref as string | null) ?? null,
      };
      const email = normalizeEmailAddress(String(row.email_normalized ?? ""));
      if (email) {
        const list = consentByKey.get(`e:${email}`) ?? [];
        list.push(record);
        consentByKey.set(`e:${email}`, list);
      }
      if (row.lead_id) {
        const list = consentByKey.get(`l:${String(row.lead_id)}`) ?? [];
        list.push(record);
        consentByKey.set(`l:${String(row.lead_id)}`, list);
      }
    }
  }
  if (leadIds.length > 0) {
    const { data: leadConsents, error: leadConsentError } = await service
      .from("institution_email_consents")
      .select("purpose, channel, status, source, granted_at, revoked_at, evidence_ref, email_normalized, lead_id")
      .eq("institution_id", institutionId)
      .in("lead_id", leadIds)
      .limit(500);
    if (leadConsentError && leadConsentError.code !== "PGRST205") {
      throw new AppError("INTERNAL_ERROR", "Unable to revalidate campaign email consent.");
    }
    for (const row of leadConsents ?? []) {
      const record: EmailConsentRecord = {
        purpose: row.purpose as EmailConsentRecord["purpose"],
        channel: "EMAIL",
        status: row.status as EmailConsentRecord["status"],
        source: row.source as EmailConsentRecord["source"],
        grantedAt: (row.granted_at as string | null) ?? null,
        revokedAt: (row.revoked_at as string | null) ?? null,
        evidenceRef: (row.evidence_ref as string | null) ?? null,
      };
      if (row.lead_id) {
        const list = consentByKey.get(`l:${String(row.lead_id)}`) ?? [];
        list.push(record);
        consentByKey.set(`l:${String(row.lead_id)}`, list);
      }
    }
  }

  let queued = 0;
  for (const recipient of recipients) {
    const lead = leadById.get(recipient.leadId);
    if (!lead || lead.deleted_at || !lead.email) continue;
    const email = normalizeEmailAddress(String(lead.email));
    const records = [...(consentByKey.get(`e:${email}`) ?? []), ...(consentByKey.get(`l:${recipient.leadId}`) ?? [])];
    const consent = evaluateOutboundConsent({ messageClass: "PROMOTIONAL", records });
    if (!consent.allowed) continue;
    const insert = await service.from("admission_communication_jobs").insert({
      institution_id: institutionId,
      template_id: templateId,
      channel: "EMAIL",
      status: "PENDING",
      recipient_type: "LEAD",
      recipient_key: `lead:${recipient.leadId}`,
      recipient_address_redacted: redactRecipientAddress(String(lead.email), "EMAIL"),
      lead_id: recipient.leadId,
      idempotency_key: emailCampaignJobIdempotencyKey(campaignId, recipient.leadId),
      scheduled_for: scheduledFor,
      trigger_source: "MANUAL",
      created_by_user_id: actorUserId ?? campaign.created_by_user_id,
      custom_subject: campaign.subject,
      custom_body_text: campaign.body_text,
      custom_body_html: campaign.body_html,
      origin: "MANUAL",
      message_class: "PROMOTIONAL",
      module_code: "ADMISSIONS",
    });
    if (!insert.error || insert.error.code === "23505") queued += 1;
  }

  const nextOffset = Number(campaign.enqueue_offset ?? 0) + recipients.length;
  const remaining = Math.max(0, Number(campaign.eligible_count ?? 0) - nextOffset);
  const status = nextEmailCampaignStatusAfterEnqueue({
    remaining,
    scheduledFor: campaign.scheduled_for ? String(campaign.scheduled_for) : null,
  });
  await service
    .from("admission_email_campaigns")
    .update({
      enqueue_offset: nextOffset,
      queued_count: Number(campaign.queued_count ?? 0) + queued,
      status,
      updated_at: new Date().toISOString(),
    })
    .eq("id", campaignId);
  await reconcileEmailCampaignProgress(campaignId);
  return { queued, remaining };
}

export async function queueEmailCampaign(input: Record<string, unknown>) {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  await ensureDefaultAdmissionsTemplates(ctx.session.user.institution_id);
  const recipients = await resolveEligibleRecipients({
    snapshotId: typeof input.snapshotId === "string" ? input.snapshotId : null,
    leadIds: Array.isArray(input.leadIds)
      ? input.leadIds.filter((id): id is string => typeof id === "string")
      : [],
  });
  if (recipients.length === 0) {
    throw new AppError("VALIDATION_ERROR", "No eligible recipients remain after consent and duplicate checks.");
  }
  const name = asText(input.name, 120) || "Email campaign";
  const subject = asText(input.subject, MANUAL_EMAIL_SUBJECT_MAX);
  const bodyText = asText(input.bodyText, MANUAL_EMAIL_BODY_MAX);
  if (!subject || !bodyText) {
    throw new AppError("VALIDATION_ERROR", "Subject and body are required.");
  }
  const scheduledForRaw = asText(input.scheduledFor, 40);
  const scheduledFor = scheduledForRaw && Number.isFinite(Date.parse(scheduledForRaw))
    ? new Date(scheduledForRaw).toISOString()
    : null;
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_email_campaigns")
    .insert({
      institution_id: ctx.session.user.institution_id,
      created_by_user_id: ctx.session.user.id,
      name,
      subject,
      body_text: bodyText,
      body_html: sanitizeManualEmailHtml(asText(input.bodyHtml, MANUAL_EMAIL_BODY_MAX)) || null,
      snapshot_id: typeof input.snapshotId === "string" && UUID_RE.test(input.snapshotId) ? input.snapshotId : null,
      status: "QUEUING",
      scheduled_for: scheduledFor,
      selected_count: Array.isArray(input.leadIds) ? input.leadIds.length : recipients.length,
      eligible_count: recipients.length,
    })
    .select("id")
    .maybeSingle();
  if (error || !data?.id) {
    if (campaignTablesMissing(error)) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Email campaign sends cannot be queued yet. Contact your administrator.",
      );
    }
    throw new AppError("INTERNAL_ERROR", "Unable to create the email campaign.");
  }

  // Explicit selections without a snapshot still need a durable recipient list.
  if (!(typeof input.snapshotId === "string" && UUID_RE.test(input.snapshotId))) {
    const snapshotInsert = await supabase
      .from("admission_communication_recipient_snapshots")
      .insert({
        institution_id: ctx.session.user.institution_id,
        channel: "EMAIL",
        created_by_user_id: ctx.session.user.id,
        filter_json: { source: "explicit-selection" },
        selected_count: recipients.length,
        eligible_count: recipients.length,
      })
      .select("id")
      .maybeSingle();
    if (snapshotInsert.data?.id) {
      await supabase.from("admission_communication_recipient_snapshot_rows").insert(
        recipients.map((row) => ({
          snapshot_id: snapshotInsert.data!.id,
          institution_id: ctx.session.user.institution_id,
          lead_id: row.leadId,
          lead_number: row.leadNumber,
          display_name: row.displayName,
          address_normalized: row.address,
          eligible: true,
        })),
      );
      await supabase
        .from("admission_email_campaigns")
        .update({ snapshot_id: snapshotInsert.data.id })
        .eq("id", data.id);
    }
  }

  const batch = await enqueueCampaignBatch(String(data.id), ctx.session.user.id);
  return {
    campaignId: String(data.id),
    queued: batch.queued,
    remaining: batch.remaining,
    eligible: recipients.length,
  };
}

export async function sendEmailCampaignTest(input: Record<string, unknown>) {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const staffEmail = String(ctx.session.user.email ?? "").trim().toLowerCase();
  if (!staffEmail) {
    throw new AppError("VALIDATION_ERROR", "Your staff account has no email for a test send.");
  }
  await ensureDefaultAdmissionsTemplates(ctx.session.user.institution_id);
  const templateId = await loadManualTemplateId(ctx.session.user.institution_id);
  const subject = asText(input.subject, MANUAL_EMAIL_SUBJECT_MAX);
  const bodyText = asText(input.bodyText, MANUAL_EMAIL_BODY_MAX);
  if (!subject || !bodyText) {
    throw new AppError("VALIDATION_ERROR", "Subject and body are required.");
  }
  const service = createServiceRoleClient();
  const { data, error } = await service
    .from("admission_communication_jobs")
    .insert({
      institution_id: ctx.session.user.institution_id,
      template_id: templateId,
      channel: "EMAIL",
      status: "PENDING",
      recipient_type: "CUSTOM_EMAIL",
      recipient_key: `custom:${staffEmail}`,
      recipient_address_redacted: redactRecipientAddress(staffEmail, "EMAIL"),
      idempotency_key: `email-campaign-test:${ctx.session.user.id}:${Date.now()}`,
      scheduled_for: new Date().toISOString(),
      trigger_source: "MANUAL",
      created_by_user_id: ctx.session.user.id,
      custom_subject: `[TEST] ${subject}`.slice(0, 200),
      custom_body_text: bodyText,
      origin: "MANUAL",
      message_class: "TRANSACTIONAL",
      module_code: "ADMISSIONS",
    })
    .select("id")
    .maybeSingle();
  if (error || !data?.id) {
    throw new AppError("INTERNAL_ERROR", "Unable to queue the test email.");
  }
  return { jobId: String(data.id) };
}

async function updateCampaignStatus(campaignId: string) {
  const ctx = await requireAdmissionsLeadOpsManager();
  if (!UUID_RE.test(campaignId)) throw new AppError("VALIDATION_ERROR", "Invalid campaign.");
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_email_campaigns")
    .select("id, status, scheduled_for")
    .eq("id", campaignId)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (error || !data) throw new AppError("NOT_FOUND", "Campaign was not found.");
  return { ctx, supabase, campaign: data };
}

export async function pauseEmailCampaign(campaignId: string) {
  requireConfigured();
  const { supabase, campaign, ctx } = await updateCampaignStatus(campaignId);
  if (!canPauseEmailCampaign(String(campaign.status))) {
    throw new AppError("VALIDATION_ERROR", "This campaign cannot be paused.");
  }
  await supabase
    .from("admission_email_campaigns")
    .update({ status: "PAUSED", updated_at: new Date().toISOString() })
    .eq("id", campaignId);
  const service = createServiceRoleClient();
  await service
    .from("admission_communication_jobs")
    .update({ scheduled_for: EMAIL_CAMPAIGN_PAUSE_SENTINEL })
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("status", "PENDING")
    .like("idempotency_key", `email-campaign:${campaignId}:%`);
  return { ok: true as const };
}

export async function resumeEmailCampaign(campaignId: string) {
  requireConfigured();
  const { supabase, campaign, ctx } = await updateCampaignStatus(campaignId);
  if (!canResumeEmailCampaign(String(campaign.status))) {
    throw new AppError("VALIDATION_ERROR", "This campaign cannot be resumed.");
  }
  const scheduledFor =
    campaign.scheduled_for && Date.parse(String(campaign.scheduled_for)) > Date.now()
      ? String(campaign.scheduled_for)
      : new Date().toISOString();
  await supabase
    .from("admission_email_campaigns")
    .update({ status: "QUEUING", updated_at: new Date().toISOString() })
    .eq("id", campaignId);
  const service = createServiceRoleClient();
  await service
    .from("admission_communication_jobs")
    .update({ scheduled_for: scheduledFor })
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("status", "PENDING")
    .like("idempotency_key", `email-campaign:${campaignId}:%`);
  await enqueueCampaignBatch(campaignId, ctx.session.user.id);
  return { ok: true as const };
}

export async function cancelEmailCampaign(campaignId: string) {
  requireConfigured();
  const { supabase, campaign, ctx } = await updateCampaignStatus(campaignId);
  if (!canCancelEmailCampaign(String(campaign.status))) {
    throw new AppError("VALIDATION_ERROR", "This campaign cannot be cancelled.");
  }
  await supabase
    .from("admission_email_campaigns")
    .update({ status: "CANCELLED", updated_at: new Date().toISOString() })
    .eq("id", campaignId);
  const service = createServiceRoleClient();
  await service
    .from("admission_communication_jobs")
    .update({
      status: "CANCELLED",
      last_error_category: "CANCELLED_BY_STAFF",
      last_error_message: "Campaign cancelled.",
    })
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("status", "PENDING")
    .like("idempotency_key", `email-campaign:${campaignId}:%`);
  return { ok: true as const };
}

export async function drainQueuedEmailCampaigns(limit = 2) {
  const service = createServiceRoleClient();
  const { data, error } = await service
    .from("admission_email_campaigns")
    .select("id")
    .in("status", ["QUEUING"])
    .order("updated_at", { ascending: true })
    .limit(limit);
  if (error) {
    if (campaignTablesMissing(error)) return { drained: 0 };
    logger.error("drainQueuedEmailCampaigns failed", { code: error.code });
    return { drained: 0 };
  }
  let drained = 0;
  for (const row of data ?? []) {
    await enqueueCampaignBatch(String(row.id));
    drained += 1;
  }
  const open = await service
    .from("admission_email_campaigns")
    .select("id")
    .in("status", ["SENDING", "SCHEDULED"])
    .order("updated_at", { ascending: true })
    .limit(Math.max(limit, 10));
  if (!open.error) {
    for (const row of open.data ?? []) {
      await reconcileEmailCampaignProgress(String(row.id));
    }
  }
  return { drained };
}
