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
  nextEmailCampaignStatusAfterEnqueue,
} from "@/lib/admissions/communications/email-campaign-policy";
import { estimateWhatsAppBillableMessages, whatsappCampaignJobIdempotencyKey } from "@/lib/admissions/communications/whatsapp-campaign-policy";
import {
  evaluateWhatsAppSendGate,
  parseWhatsAppChannelSecurityConfig,
} from "@/lib/admissions/communications/whatsapp-security";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { loadCommunicationChannelSecrets } from "@/server/services/admissions/communications/channels";
import { redactRecipientAddress } from "@/server/services/admissions/communications/jobs";
import {
  evaluateCampaignRecipientSelection,
  revalidateCampaignRecipientSnapshot,
} from "@/server/services/admissions/communications/recipient-selector";
import { loadWhatsAppConsentBundle } from "@/server/services/admissions/communications/whatsapp-consent";
import type { RecipientDecision } from "@/lib/admissions/communications/recipient-selector-policy";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

function tablesMissing(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  return error.code === "PGRST205" || Boolean(error.message?.includes("admission_whatsapp_campaigns"));
}

async function loadLiveGate(institutionId: string) {
  const { secrets, config, enabled } = await loadCommunicationChannelSecrets(institutionId, "WHATSAPP");
  const security = parseWhatsAppChannelSecurityConfig(config);
  return {
    enabled,
    liveEnabled: security.liveEnabled,
    hasAccessToken: Boolean(secrets.access_token ?? secrets.ACCESS_TOKEN ?? secrets.whatsapp_access_token),
    hasPhoneNumberId: Boolean(security.phoneNumberId ?? secrets.phone_number_id ?? secrets.PHONE_NUMBER_ID),
  };
}

async function resolveEligible(input: { snapshotId?: string | null; leadIds?: string[] }) {
  if (input.snapshotId && UUID_RE.test(input.snapshotId)) {
    const result = await revalidateCampaignRecipientSnapshot(input.snapshotId);
    return result.decisions.filter((row) => row.eligible && row.address);
  }
  const result = await evaluateCampaignRecipientSelection({
    channel: "WHATSAPP",
    leadIds: (input.leadIds ?? []).filter((id) => UUID_RE.test(id)),
  });
  return result.decisions.filter((row) => row.eligible && row.address);
}

export async function getWhatsAppCampaignWorkspace() {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const gate = await loadLiveGate(institutionId);
  const supabase = await createAuthenticatedServerClient();
  const [{ data: templates }, campaignsResult] = await Promise.all([
    supabase
      .from("admission_communication_templates")
      .select("id, name, code, meta_status, meta_category, whatsapp_template_name, active")
      .eq("institution_id", institutionId)
      .eq("channel", "WHATSAPP")
      .eq("active", true)
      .order("name")
      .limit(100),
    supabase
      .from("admission_whatsapp_campaigns")
      .select("id, name, template_id, status, scheduled_for, selected_count, eligible_count, queued_count, created_at")
      .eq("institution_id", institutionId)
      .order("created_at", { ascending: false })
      .limit(50),
  ]);
  return {
    liveEnabled: gate.liveEnabled,
    channelEnabled: gate.enabled,
    templates: templates ?? [],
    campaigns:
      campaignsResult.error && tablesMissing(campaignsResult.error)
        ? []
        : await (
            await import("@/server/services/admissions/communications/campaign-reports")
          ).attachCampaignOutcomeCounts("WHATSAPP", institutionId, campaignsResult.data ?? []),
    campaignsReady: !(campaignsResult.error && tablesMissing(campaignsResult.error)),
  };
}

export async function previewWhatsAppCampaign(input: Record<string, unknown>) {
  requireConfigured();
  await requireAdmissionsLeadOpsManager();
  const recipients = await resolveEligible({
    snapshotId: typeof input.snapshotId === "string" ? input.snapshotId : null,
    leadIds: Array.isArray(input.leadIds) ? input.leadIds.filter((id): id is string => typeof id === "string") : [],
  });
  return {
    eligible: recipients.length,
    estimate: estimateWhatsAppBillableMessages(recipients.length),
    preview: recipients[0]
      ? { displayName: recipients[0].displayName, leadNumber: recipients[0].leadNumber }
      : null,
  };
}

export async function saveWhatsAppCampaignDraft(input: Record<string, unknown>) {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const name = typeof input.name === "string" ? input.name.trim().slice(0, 120) : "";
  const templateId = typeof input.templateId === "string" ? input.templateId : "";
  if (!name || !UUID_RE.test(templateId)) {
    throw new AppError("VALIDATION_ERROR", "Campaign name and template are required.");
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_whatsapp_campaigns")
    .insert({
      institution_id: ctx.session.user.institution_id,
      created_by_user_id: ctx.session.user.id,
      name,
      template_id: templateId,
      snapshot_id: typeof input.snapshotId === "string" && UUID_RE.test(input.snapshotId) ? input.snapshotId : null,
      status: "DRAFT",
    })
    .select("id")
    .maybeSingle();
  if (error || !data?.id) {
    if (tablesMissing(error)) {
      throw new AppError("INTERNAL_ERROR", "WhatsApp campaign drafts cannot be stored yet. Contact your administrator.");
    }
    throw new AppError("INTERNAL_ERROR", "Unable to save the WhatsApp campaign draft.");
  }
  return { campaignId: String(data.id) };
}

async function assertLiveSendAllowed(institutionId: string, templateId: string, sample: RecipientDecision | undefined) {
  const gate = await loadLiveGate(institutionId);
  const service = createServiceRoleClient();
  const { data: template } = await service
    .from("admission_communication_templates")
    .select("id, meta_status, meta_category, active, channel")
    .eq("id", templateId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!template || !template.active || template.channel !== "WHATSAPP") {
    throw new AppError("NOT_FOUND", "Active WhatsApp template was not found.");
  }
  const consent = sample
    ? await loadWhatsAppConsentBundle({ institutionId, leadId: sample.leadId })
    : { status: null, marketingStatus: null };
  const decision = evaluateWhatsAppSendGate({
    channelEnabled: gate.enabled,
    liveEnabled: gate.liveEnabled,
    consentStatus: consent.status,
    marketingConsentStatus: consent.marketingStatus,
    hasAccessToken: gate.hasAccessToken,
    hasPhoneNumberId: gate.hasPhoneNumberId,
    metaCategory: typeof template.meta_category === "string" ? template.meta_category : null,
    metaStatus: typeof template.meta_status === "string" ? template.meta_status : null,
    requireMetaApproved: true,
  });
  if (!decision.allowed) {
    throw new AppError("VALIDATION_ERROR", decision.message);
  }
}

export async function queueWhatsAppCampaign(input: Record<string, unknown>) {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const templateId = typeof input.templateId === "string" ? input.templateId : "";
  const recipients = await resolveEligible({
    snapshotId: typeof input.snapshotId === "string" ? input.snapshotId : null,
    leadIds: Array.isArray(input.leadIds) ? input.leadIds.filter((id): id is string => typeof id === "string") : [],
  });
  if (recipients.length === 0) {
    throw new AppError("VALIDATION_ERROR", "No eligible WhatsApp recipients remain after consent checks.");
  }
  await assertLiveSendAllowed(institutionId, templateId, recipients[0]);
  const name = typeof input.name === "string" && input.name.trim() ? input.name.trim().slice(0, 120) : "WhatsApp campaign";
  const scheduledForRaw = typeof input.scheduledFor === "string" ? input.scheduledFor : "";
  const scheduledFor = scheduledForRaw && Number.isFinite(Date.parse(scheduledForRaw))
    ? new Date(scheduledForRaw).toISOString()
    : null;
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_whatsapp_campaigns")
    .insert({
      institution_id: institutionId,
      created_by_user_id: ctx.session.user.id,
      name,
      template_id: templateId,
      snapshot_id: typeof input.snapshotId === "string" && UUID_RE.test(input.snapshotId) ? input.snapshotId : null,
      status: "QUEUING",
      scheduled_for: scheduledFor,
      selected_count: Array.isArray(input.leadIds) ? input.leadIds.length : recipients.length,
      eligible_count: recipients.length,
    })
    .select("id")
    .maybeSingle();
  if (error || !data?.id) {
    if (tablesMissing(error)) {
      throw new AppError("INTERNAL_ERROR", "WhatsApp campaign sends cannot be queued yet. Contact your administrator.");
    }
    throw new AppError("INTERNAL_ERROR", "Unable to create the WhatsApp campaign.");
  }
  if (!(typeof input.snapshotId === "string" && UUID_RE.test(input.snapshotId))) {
    const snapshotInsert = await supabase
      .from("admission_communication_recipient_snapshots")
      .insert({
        institution_id: institutionId,
        channel: "WHATSAPP",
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
          institution_id: institutionId,
          lead_id: row.leadId,
          lead_number: row.leadNumber,
          display_name: row.displayName,
          address_normalized: row.address,
          eligible: true,
        })),
      );
      await supabase.from("admission_whatsapp_campaigns").update({ snapshot_id: snapshotInsert.data.id }).eq("id", data.id);
    }
  }
  const batch = await enqueueWhatsAppCampaignBatch(String(data.id), ctx.session.user.id);
  return {
    campaignId: String(data.id),
    queued: batch.queued,
    remaining: batch.remaining,
    eligible: recipients.length,
    estimate: estimateWhatsAppBillableMessages(recipients.length),
  };
}

async function enqueueWhatsAppCampaignBatch(campaignId: string, actorUserId?: string | null) {
  const service = createServiceRoleClient();
  const { data: campaign, error } = await service
    .from("admission_whatsapp_campaigns")
    .select("*")
    .eq("id", campaignId)
    .maybeSingle();
  if (error) {
    if (tablesMissing(error)) return { queued: 0, remaining: 0 };
    throw new AppError("INTERNAL_ERROR", "Unable to load the WhatsApp campaign.");
  }
  if (!campaign || !["QUEUING", "SENDING", "SCHEDULED"].includes(String(campaign.status))) {
    return { queued: 0, remaining: 0 };
  }
  const institutionId = String(campaign.institution_id);
  const gate = await loadLiveGate(institutionId);
  if (!gate.liveEnabled) {
    return { queued: 0, remaining: Number(campaign.eligible_count ?? 0) };
  }
  const snapshotId = campaign.snapshot_id ? String(campaign.snapshot_id) : null;
  if (!snapshotId) return { queued: 0, remaining: Number(campaign.eligible_count ?? 0) };
  const offset = Number(campaign.enqueue_offset ?? 0);
  const { data: rows, error: rowsError } = await service
    .from("admission_communication_recipient_snapshot_rows")
    .select("lead_id, address_normalized")
    .eq("snapshot_id", snapshotId)
    .eq("institution_id", institutionId)
    .eq("eligible", true)
    .order("lead_id")
    .range(offset, offset + EMAIL_CAMPAIGN_ENQUEUE_BATCH - 1);
  if (rowsError) throw new AppError("INTERNAL_ERROR", "Unable to load WhatsApp campaign recipients.");
  const leadIds = (rows ?? []).map((row) => String(row.lead_id));
  if (leadIds.length === 0) {
    return { queued: 0, remaining: Math.max(0, Number(campaign.eligible_count ?? 0) - offset) };
  }
  const { data: leads, error: leadsError } = await service
    .from("admission_leads")
    .select("id, mobile, deleted_at")
    .eq("institution_id", institutionId)
    .in("id", leadIds);
  if (leadsError) throw new AppError("INTERNAL_ERROR", "Unable to revalidate WhatsApp campaign recipients.");
  const leadById = new Map((leads ?? []).map((row) => [String(row.id), row]));
  const { data: consents, error: consentError } = await service
    .from("admission_whatsapp_consent")
    .select("lead_id, status, marketing_status")
    .eq("institution_id", institutionId)
    .in("lead_id", leadIds);
  if (consentError && consentError.code !== "PGRST205") {
    throw new AppError("INTERNAL_ERROR", "Unable to revalidate WhatsApp campaign consent.");
  }
  const consentByLead = new Map(
    (consents ?? []).map((row) => [
      String(row.lead_id),
      {
        status: (row.status as string | null) ?? null,
        marketingStatus: (row.marketing_status as string | null) ?? "UNKNOWN",
      },
    ]),
  );
  const { data: template } = await service
    .from("admission_communication_templates")
    .select("id, meta_status, meta_category, active, channel")
    .eq("id", campaign.template_id)
    .eq("institution_id", institutionId)
    .maybeSingle();
  const scheduledFor =
    campaign.scheduled_for && Date.parse(String(campaign.scheduled_for)) > Date.now()
      ? String(campaign.scheduled_for)
      : new Date().toISOString();
  let queued = 0;
  for (const row of rows ?? []) {
    const leadId = String(row.lead_id);
    const lead = leadById.get(leadId);
    if (!lead || lead.deleted_at || !lead.mobile) continue;
    const consent = consentByLead.get(leadId);
    const decision = evaluateWhatsAppSendGate({
      channelEnabled: gate.enabled,
      liveEnabled: gate.liveEnabled,
      consentStatus: (consent?.status as "UNKNOWN" | "GRANTED" | "DENIED" | "OPTED_OUT" | null) ?? null,
      marketingConsentStatus:
        (consent?.marketingStatus as "UNKNOWN" | "GRANTED" | "DENIED" | "OPTED_OUT" | null) ?? "UNKNOWN",
      hasAccessToken: gate.hasAccessToken,
      hasPhoneNumberId: gate.hasPhoneNumberId,
      metaCategory: typeof template?.meta_category === "string" ? template.meta_category : null,
      metaStatus: typeof template?.meta_status === "string" ? template.meta_status : null,
      requireMetaApproved: true,
    });
    if (!decision.allowed) continue;
    const insert = await service.from("admission_communication_jobs").insert({
      institution_id: institutionId,
      template_id: campaign.template_id,
      channel: "WHATSAPP",
      status: "PENDING",
      recipient_type: "LEAD",
      recipient_key: `lead:${leadId}`,
      recipient_address_redacted: redactRecipientAddress(String(lead.mobile), "WHATSAPP"),
      lead_id: leadId,
      idempotency_key: whatsappCampaignJobIdempotencyKey(campaignId, leadId),
      scheduled_for: scheduledFor,
      trigger_source: "MANUAL",
      created_by_user_id: actorUserId ?? campaign.created_by_user_id,
    });
    if (!insert.error || insert.error.code === "23505") queued += 1;
  }
  const nextOffset = offset + (rows ?? []).length;
  const remaining = Math.max(0, Number(campaign.eligible_count ?? 0) - nextOffset);
  await service
    .from("admission_whatsapp_campaigns")
    .update({
      enqueue_offset: nextOffset,
      queued_count: Number(campaign.queued_count ?? 0) + queued,
      status: nextEmailCampaignStatusAfterEnqueue({
        remaining,
        scheduledFor: campaign.scheduled_for ? String(campaign.scheduled_for) : null,
      }),
      updated_at: new Date().toISOString(),
    })
    .eq("id", campaignId);
  return { queued, remaining };
}

async function loadCampaign(campaignId: string) {
  const ctx = await requireAdmissionsLeadOpsManager();
  if (!UUID_RE.test(campaignId)) throw new AppError("VALIDATION_ERROR", "Invalid campaign.");
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase
    .from("admission_whatsapp_campaigns")
    .select("id, status, scheduled_for")
    .eq("id", campaignId)
    .eq("institution_id", ctx.session.user.institution_id)
    .maybeSingle();
  if (error || !data) throw new AppError("NOT_FOUND", "Campaign was not found.");
  return { ctx, supabase, campaign: data };
}

export async function pauseWhatsAppCampaign(campaignId: string) {
  requireConfigured();
  const { supabase, campaign, ctx } = await loadCampaign(campaignId);
  if (!canPauseEmailCampaign(String(campaign.status))) {
    throw new AppError("VALIDATION_ERROR", "This campaign cannot be paused.");
  }
  await supabase.from("admission_whatsapp_campaigns").update({ status: "PAUSED", updated_at: new Date().toISOString() }).eq("id", campaignId);
  await createServiceRoleClient()
    .from("admission_communication_jobs")
    .update({ scheduled_for: EMAIL_CAMPAIGN_PAUSE_SENTINEL })
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("status", "PENDING")
    .like("idempotency_key", `whatsapp-campaign:${campaignId}:%`);
}

export async function resumeWhatsAppCampaign(campaignId: string) {
  requireConfigured();
  const { supabase, campaign, ctx } = await loadCampaign(campaignId);
  if (!canResumeEmailCampaign(String(campaign.status))) {
    throw new AppError("VALIDATION_ERROR", "This campaign cannot be resumed.");
  }
  const scheduledFor =
    campaign.scheduled_for && Date.parse(String(campaign.scheduled_for)) > Date.now()
      ? String(campaign.scheduled_for)
      : new Date().toISOString();
  await supabase.from("admission_whatsapp_campaigns").update({ status: "QUEUING", updated_at: new Date().toISOString() }).eq("id", campaignId);
  await createServiceRoleClient()
    .from("admission_communication_jobs")
    .update({ scheduled_for: scheduledFor })
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("status", "PENDING")
    .like("idempotency_key", `whatsapp-campaign:${campaignId}:%`);
  await enqueueWhatsAppCampaignBatch(campaignId, ctx.session.user.id);
}

export async function cancelWhatsAppCampaign(campaignId: string) {
  requireConfigured();
  const { supabase, campaign, ctx } = await loadCampaign(campaignId);
  if (!canCancelEmailCampaign(String(campaign.status))) {
    throw new AppError("VALIDATION_ERROR", "This campaign cannot be cancelled.");
  }
  await supabase.from("admission_whatsapp_campaigns").update({ status: "CANCELLED", updated_at: new Date().toISOString() }).eq("id", campaignId);
  await createServiceRoleClient()
    .from("admission_communication_jobs")
    .update({
      status: "CANCELLED",
      last_error_category: "CANCELLED_BY_STAFF",
      last_error_message: "Campaign cancelled.",
    })
    .eq("institution_id", ctx.session.user.institution_id)
    .eq("status", "PENDING")
    .like("idempotency_key", `whatsapp-campaign:${campaignId}:%`);
}

export async function drainQueuedWhatsAppCampaigns(limit = 2) {
  const service = createServiceRoleClient();
  const { data, error } = await service
    .from("admission_whatsapp_campaigns")
    .select("id")
    .eq("status", "QUEUING")
    .order("updated_at", { ascending: true })
    .limit(limit);
  if (error) {
    if (tablesMissing(error)) return { drained: 0 };
    logger.error("drainQueuedWhatsAppCampaigns failed", { code: error.code });
    return { drained: 0 };
  }
  for (const row of data ?? []) {
    await enqueueWhatsAppCampaignBatch(String(row.id));
  }
  return { drained: (data ?? []).length };
}
