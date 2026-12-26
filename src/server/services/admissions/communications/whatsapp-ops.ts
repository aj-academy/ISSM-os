import "server-only";

import {
  WHATSAPP_FAILURE_ALERT_THRESHOLD,
  WHATSAPP_FAILURE_ALERT_WINDOW_HOURS,
  WHATSAPP_STUCK_PROCESSING_SECONDS,
  classifyWhatsAppJobDeliveryBucket,
  evaluateWhatsAppStaffRetryEligibility,
  isWhatsAppJobStuck,
  isWhatsAppPermanentFailureCategory,
  isWhatsAppWebhookBacklogged,
  sanitizeWhatsAppOpsErrorMessage,
  sanitizeWhatsAppWebhookEnvelopeForPersistence,
  type WhatsAppOpsAlertView,
  type WhatsAppOpsDashboardView,
  type WhatsAppOpsJobView,
  type WhatsAppOpsMetricsView,
  type WhatsAppOpsWebhookView,
} from "@/lib/admissions/communications/whatsapp-ops-policy";
import {
  evaluateWhatsAppSendGate,
  isApprovedWhatsAppTemplateName,
  parseWhatsAppChannelSecurityConfig,
} from "@/lib/admissions/communications/whatsapp-security";
import { ADMISSION_COMMUNICATION_MAX_ATTEMPTS } from "@/lib/admissions/domain-event-policy";
import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { writeAuditLog } from "@/server/audit/write-audit";
import { requireAdmissionsLeadOpsManager } from "@/server/authz/admissions";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  filterVisibleRows,
  loadActorScopeContext,
  selectWithOptionalScope,
} from "@/server/identity/service-scope";
import { loadCommunicationChannelSecrets } from "@/server/services/admissions/communications/channels";
import { loadWhatsAppConsentStatus } from "@/server/services/admissions/communications/whatsapp-consent";
import { processWhatsAppInboundWebhook } from "@/server/services/admissions/communications/whatsapp-inbound";
import type { RoleCode } from "@/types/roles";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

export type WhatsAppOpsMetrics = WhatsAppOpsMetricsView;
export type WhatsAppOpsJobRow = WhatsAppOpsJobView;
export type WhatsAppOpsWebhookRow = WhatsAppOpsWebhookView;
export type { WhatsAppOpsAlertView };
export type WhatsAppOpsDashboard = WhatsAppOpsDashboardView;

function emptyMetrics(): WhatsAppOpsMetrics {
  return {
    pending: 0,
    processing: 0,
    providerAccepted: 0,
    delivered: 0,
    read: 0,
    failed: 0,
    cancelled: 0,
    retryEligible: 0,
    stuck: 0,
    webhookFailed: 0,
    webhookPending: 0,
    webhookBacklog: 0,
    disabledJourneys: 0,
    enabledJourneys: 0,
    liveEnabled: false,
    channelEnabled: false,
    lastWebhookAt: null,
    windowHours: WHATSAPP_FAILURE_ALERT_WINDOW_HOURS,
  };
}

export async function getWhatsAppOpsDashboard(input: {
  status?: string;
  q?: string;
  from?: string | null;
  to?: string | null;
  limit?: number;
  offset?: number;
} = {}): Promise<WhatsAppOpsDashboard> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const service = createServiceRoleClient();
  const scopeCtx = await loadActorScopeContext(ctx.session.user.id, service);
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 100);
  const offset = Math.max(input.offset ?? 0, 0);
  const now = new Date();
  const windowStart = new Date(
    now.getTime() - WHATSAPP_FAILURE_ALERT_WINDOW_HOURS * 3600 * 1000,
  ).toISOString();

  const metrics = emptyMetrics();
  const { enabled, config, secrets } = await loadCommunicationChannelSecrets(
    institutionId,
    "WHATSAPP",
  );
  const security = parseWhatsAppChannelSecurityConfig(config);
  metrics.channelEnabled = enabled;
  metrics.liveEnabled = security.liveEnabled;

  const accessToken =
    secrets.access_token ?? secrets.ACCESS_TOKEN ?? secrets.whatsapp_access_token ?? "";
  const phoneNumberId =
    security.phoneNumberId ?? secrets.phone_number_id ?? secrets.PHONE_NUMBER_ID ?? "";
  const configIssues: string[] = [];
  if (!enabled) configIssues.push("WhatsApp channel is disabled.");
  if (!security.liveEnabled) {
    configIssues.push("Live sending is off.");
  }
  if (!accessToken || !phoneNumberId) {
    configIssues.push("WhatsApp credentials or phone number id incomplete.");
  }
  if (!security.wabaId) configIssues.push("WABA id is not configured.");

  // Aggregate job counts (institution-scoped, scope_id-filtered, WhatsApp only)
  const { data: rawJobAgg } = await selectWithOptionalScope(
    (cols) =>
      service
        .from("admission_communication_jobs")
        .select(cols)
        .eq("institution_id", institutionId)
        .eq("channel", "WHATSAPP")
        .gte("created_at", windowStart)
        .limit(2000),
    "id, status, provider_message_id, attempt_count, last_error_category, updated_at, created_at",
  );
  const jobAgg = await filterVisibleRows(
    (rawJobAgg ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>,
    scopeCtx,
    service,
  );

  for (const row of jobAgg) {
    const bucket = classifyWhatsAppJobDeliveryBucket({
      status: String(row.status),
      providerMessageId: row.provider_message_id as string | null,
      attemptCount: Number(row.attempt_count ?? 0),
      lastErrorCategory: row.last_error_category as string | null,
      updatedAt: row.updated_at as string | null,
      now,
    });
    switch (bucket) {
      case "pending":
        metrics.pending += 1;
        break;
      case "processing":
        metrics.processing += 1;
        break;
      case "stuck":
        metrics.stuck += 1;
        metrics.processing += 1;
        break;
      case "provider_accepted":
        metrics.providerAccepted += 1;
        break;
      case "delivered":
        metrics.delivered += 1;
        break;
      case "read":
        metrics.read += 1;
        break;
      case "failed":
        metrics.failed += 1;
        break;
      case "retry_eligible":
        metrics.retryEligible += 1;
        metrics.failed += 1;
        break;
      case "cancelled":
        metrics.cancelled += 1;
        break;
      default:
        break;
    }
  }

  // Also count currently PENDING/PROCESSING regardless of window (ops queue depth, scope-filtered)
  const { data: rawOpenJobs } = await selectWithOptionalScope(
    (cols) =>
      service
        .from("admission_communication_jobs")
        .select(cols)
        .eq("institution_id", institutionId)
        .eq("channel", "WHATSAPP")
        .in("status", ["PENDING", "PROCESSING"])
        .limit(2000),
    "id, status, updated_at",
  );
  const openJobs = await filterVisibleRows(
    (rawOpenJobs ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>,
    scopeCtx,
    service,
  );
  const openPendingCount = openJobs.filter((r) => String(r.status) === "PENDING").length;
  const openProcessingRows = openJobs.filter((r) => String(r.status) === "PROCESSING");
  metrics.pending = openPendingCount;
  metrics.processing = openProcessingRows.length;
  metrics.stuck = openProcessingRows.filter((r) =>
    isWhatsAppJobStuck({
      status: String(r.status),
      updatedAt: r.updated_at as string | null,
      now,
      stuckSeconds: WHATSAPP_STUCK_PROCESSING_SECONDS,
    }),
  ).length;

  // Webhooks (W6 columns optional until migration applied)
  let webhookRows: Array<Record<string, unknown>> = [];
  {
    const withEnvelope = await service
      .from("admission_whatsapp_webhook_events")
      .select(
        "id, event_key, process_status, received_at, processed_at, error_summary, inbound_count, status_count, sanitized_envelope, replay_count, acknowledged_at",
      )
      .eq("institution_id", institutionId)
      .order("received_at", { ascending: false })
      .limit(100);
    if (withEnvelope.error) {
      const basic = await service
        .from("admission_whatsapp_webhook_events")
        .select(
          "id, event_key, process_status, received_at, processed_at, error_summary, inbound_count, status_count",
        )
        .eq("institution_id", institutionId)
        .order("received_at", { ascending: false })
        .limit(100);
      webhookRows = (basic.data ?? []) as Array<Record<string, unknown>>;
    } else {
      webhookRows = (withEnvelope.data ?? []) as Array<Record<string, unknown>>;
    }
  }

  const webhooks: WhatsAppOpsWebhookRow[] = [];
  for (const row of webhookRows) {
    const processStatus = String(row.process_status ?? "");
    if (processStatus === "FAILED") metrics.webhookFailed += 1;
    if (processStatus === "PENDING") metrics.webhookPending += 1;
    const backlogged = isWhatsAppWebhookBacklogged({
      processStatus,
      receivedAt: String(row.received_at ?? ""),
      now,
    });
    if (backlogged) metrics.webhookBacklog += 1;
    if (!metrics.lastWebhookAt) metrics.lastWebhookAt = String(row.received_at ?? "");
    webhooks.push({
      id: String(row.id),
      event_key: String(row.event_key),
      process_status: processStatus,
      received_at: String(row.received_at ?? ""),
      processed_at: (row.processed_at as string | null) ?? null,
      error_summary: sanitizeWhatsAppOpsErrorMessage(row.error_summary as string | null),
      inbound_count: Number(row.inbound_count ?? 0),
      status_count: Number(row.status_count ?? 0),
      backlogged,
      hasSanitizedEnvelope: Boolean(row.sanitized_envelope),
      replay_count: Number(row.replay_count ?? 0),
      acknowledged_at: (row.acknowledged_at as string | null) ?? null,
    });
  }

  // Journeys
  const { data: journeys } = await service
    .from("admission_whatsapp_journey_configs")
    .select("enabled")
    .eq("institution_id", institutionId);
  for (const j of journeys ?? []) {
    if (j.enabled) metrics.enabledJourneys += 1;
    else metrics.disabledJourneys += 1;
  }

  // Inactive templates referenced by enabled journeys / WA templates
  const { count: inactiveWaTemplates } = await service
    .from("admission_communication_templates")
    .select("id", { count: "exact", head: true })
    .eq("institution_id", institutionId)
    .eq("channel", "WHATSAPP")
    .eq("active", false);

  // Job list with filters
  const { data: rawJobRows } = await selectWithOptionalScope((cols) => {
    let jobQuery = service
      .from("admission_communication_jobs")
      .select(cols)
      .eq("institution_id", institutionId)
      .eq("channel", "WHATSAPP")
      .order("created_at", { ascending: false })
      .range(offset, offset + limit - 1);

    if (input.status && input.status !== "ALL") {
      if (input.status === "STUCK") {
        jobQuery = jobQuery.eq("status", "PROCESSING");
      } else if (input.status === "RETRY_ELIGIBLE") {
        jobQuery = jobQuery.eq("status", "FAILED");
      } else {
        jobQuery = jobQuery.eq("status", input.status);
      }
    }
    if (input.from) jobQuery = jobQuery.gte("created_at", input.from);
    if (input.to) jobQuery = jobQuery.lte("created_at", input.to);
    const q = String(input.q ?? "").trim();
    if (q) {
      jobQuery = jobQuery.or(
        `recipient_address_redacted.ilike.%${q}%,last_error_category.ilike.%${q}%,provider_message_id.ilike.%${q}%,id.eq.${q}`,
      );
    }
    return jobQuery;
  }, "id, status, channel, trigger_source, recipient_type, recipient_address_redacted, attempt_count, last_error_category, last_error_message, provider_message_id, created_at, updated_at, scheduled_for");
  const jobRows = await filterVisibleRows(
    (rawJobRows ?? []) as unknown as Array<Record<string, unknown> & { scope_id?: string | null }>,
    scopeCtx,
    service,
  );
  const jobs: WhatsAppOpsJobRow[] = [];
  for (const row of jobRows) {
    const status = String(row.status);
    const attemptCount = Number(row.attempt_count ?? 0);
    const lastErrorCategory = row.last_error_category as string | null;
    const stuck = isWhatsAppJobStuck({
      status,
      updatedAt: row.updated_at as string | null,
      now,
    });
    const retry = evaluateWhatsAppStaffRetryEligibility({
      status,
      attemptCount,
      lastErrorCategory,
      isDiagnostic: String(row.trigger_source) === "DIAGNOSTIC",
    });
    if (input.status === "STUCK" && !stuck) continue;
    if (input.status === "RETRY_ELIGIBLE" && !retry.eligible) continue;
    jobs.push({
      id: String(row.id),
      status,
      channel: String(row.channel),
      trigger_source: String(row.trigger_source),
      recipient_type: String(row.recipient_type),
      recipient_address_redacted: (row.recipient_address_redacted as string | null) ?? null,
      attempt_count: attemptCount,
      last_error_category: lastErrorCategory,
      last_error_message: sanitizeWhatsAppOpsErrorMessage(
        row.last_error_message as string | null,
      ),
      provider_message_id: (row.provider_message_id as string | null) ?? null,
      created_at: String(row.created_at),
      updated_at: String(row.updated_at),
      scheduled_for: (row.scheduled_for as string | null) ?? null,
      bucket: classifyWhatsAppJobDeliveryBucket({
        status,
        providerMessageId: row.provider_message_id as string | null,
        attemptCount,
        lastErrorCategory,
        updatedAt: row.updated_at as string | null,
        now,
      }),
      retryEligible: retry.eligible,
      retryBlockReason: retry.reason,
      stuck,
    });
  }

  const alerts = await evaluateWhatsAppOpsAlerts({
    institutionId,
    metrics,
    configIssues,
    inactiveWaTemplateCount: inactiveWaTemplates ?? 0,
    actorUserId: ctx.session.user.id,
  });

  return { metrics, jobs, webhooks: webhooks.slice(0, 40), alerts, configIssues };
}

async function evaluateWhatsAppOpsAlerts(input: {
  institutionId: string;
  metrics: WhatsAppOpsMetrics;
  configIssues: string[];
  inactiveWaTemplateCount: number;
  actorUserId: string;
}): Promise<WhatsAppOpsAlertView[]> {
  const computed: WhatsAppOpsAlertView[] = [];
  const m = input.metrics;

  if (m.failed + m.retryEligible >= WHATSAPP_FAILURE_ALERT_THRESHOLD) {
    computed.push({
      alertKey: "WA_FAILURE_THRESHOLD",
      severity: "CRITICAL",
      title: "WhatsApp failures above threshold",
      summary: `${m.failed + m.retryEligible} failed WhatsApp jobs in the last ${WHATSAPP_FAILURE_ALERT_WINDOW_HOURS}h (threshold ${WHATSAPP_FAILURE_ALERT_THRESHOLD}).`,
      metricValue: m.failed + m.retryEligible,
      persistent: false,
      acknowledgedAt: null,
    });
  }
  if (m.stuck > 0) {
    computed.push({
      alertKey: "WA_STUCK_JOBS",
      severity: "WARNING",
      title: "Stuck WhatsApp jobs",
      summary: `${m.stuck} ${m.stuck === 1 ? "message is" : "messages are"} still processing longer than ${WHATSAPP_STUCK_PROCESSING_SECONDS} seconds.`,
      metricValue: m.stuck,
      persistent: false,
      acknowledgedAt: null,
    });
  }
  if (m.webhookBacklog > 0 || m.webhookFailed > 0) {
    computed.push({
      alertKey: "WA_WEBHOOK_BACKLOG",
      severity: m.webhookFailed > 0 ? "CRITICAL" : "WARNING",
      title: "Webhook processing issues",
      summary: `${m.webhookFailed} failed, ${m.webhookPending} pending, ${m.webhookBacklog} backlogged webhook event(s).`,
      metricValue: m.webhookFailed + m.webhookBacklog,
      persistent: false,
      acknowledgedAt: null,
    });
  }
  if (input.inactiveWaTemplateCount > 0) {
    computed.push({
      alertKey: "WA_INACTIVE_TEMPLATES",
      severity: "WARNING",
      title: "Inactive WhatsApp templates",
      summary: `${input.inactiveWaTemplateCount} WhatsApp template(s) are inactive.`,
      metricValue: input.inactiveWaTemplateCount,
      persistent: false,
      acknowledgedAt: null,
    });
  }
  if (input.configIssues.some((c) => /incomplete|credentials/i.test(c))) {
    computed.push({
      alertKey: "WA_CHANNEL_CONFIG",
      severity: "CRITICAL",
      title: "WhatsApp channel configuration incomplete",
      summary: "Phone number id and/or access token configuration is incomplete.",
      metricValue: null,
      persistent: false,
      acknowledgedAt: null,
    });
  }
  if (m.enabledJourneys === 0 && m.disabledJourneys > 0) {
    computed.push({
      alertKey: "WA_JOURNEYS_DISABLED",
      severity: "INFO",
      title: "All WhatsApp journeys disabled",
      summary: `${m.disabledJourneys} journey(s) installed and disabled (safe default).`,
      metricValue: m.disabledJourneys,
      persistent: false,
      acknowledgedAt: null,
    });
  }

  // Best-effort persist when W6 migration applied (ignore if table missing).
  const service = createServiceRoleClient();
  for (const alert of computed) {
    const { error } = await service.from("admission_whatsapp_ops_alerts").upsert(
      {
        institution_id: input.institutionId,
        alert_key: alert.alertKey,
        severity: alert.severity,
        title: alert.title,
        summary: alert.summary,
        metric_value: alert.metricValue,
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: "institution_id,alert_key" },
    );
    if (error) break;
  }

  const { data: persisted, error: listError } = await service
    .from("admission_whatsapp_ops_alerts")
    .select("alert_key, severity, title, summary, metric_value, acknowledged_at")
    .eq("institution_id", input.institutionId)
    .order("last_seen_at", { ascending: false })
    .limit(30);
  if (!listError && persisted && persisted.length > 0) {
    return persisted
      .filter((row) => !String(row.alert_key ?? "").startsWith("STAFF_EMAIL:"))
      .map((row) => ({
        alertKey: String(row.alert_key),
        severity: row.severity as WhatsAppOpsAlertView["severity"],
        title: String(row.title),
        summary: String(row.summary),
        metricValue: (row.metric_value as number | null) ?? null,
        persistent: true,
        acknowledgedAt: (row.acknowledged_at as string | null) ?? null,
      }));
  }

  void input.actorUserId;
  return computed;
}

export async function acknowledgeWhatsAppOpsAlert(alertKey: string): Promise<void> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const service = createServiceRoleClient();
  const { error } = await service
    .from("admission_whatsapp_ops_alerts")
    .update({
      acknowledged_at: new Date().toISOString(),
      acknowledged_by: ctx.session.user.id,
    })
    .eq("institution_id", institutionId)
    .eq("alert_key", alertKey);
  if (error) {
    throw new AppError(
      "NOT_FOUND",
      "Alert could not be acknowledged. Try again or contact your administrator.",
    );
  }
  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "WHATSAPP_OPS_ALERT_ACKNOWLEDGED",
    entityType: "ADMISSION_WHATSAPP_OPS_ALERT",
    entityId: alertKey,
    after: { alertKey },
  });
}

/**
 * Set WhatsApp live kill switch via existing channel config path (no second switch).
 * Defaults to leaving live disabled when clearing.
 */
export async function setWhatsAppLiveKillSwitch(liveEnabled: boolean): Promise<{
  liveEnabled: boolean;
}> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  if (liveEnabled === true) {
    // W6 implementation / QA must not flip live on via ops controls.
    throw new AppError(
      "FORBIDDEN",
      "Enabling live WhatsApp from ops monitoring is blocked. Use Channels only under explicit production change control.",
    );
  }
  const { upsertCommunicationChannelConfig, listCommunicationChannels } = await import(
    "@/server/services/admissions/communications/channels"
  );
  const channels = await listCommunicationChannels();
  const wa = channels.find((c) => c.channel === "WHATSAPP");
  const existingConfig =
    wa?.config && typeof wa.config === "object" && !Array.isArray(wa.config)
      ? { ...(wa.config as Record<string, unknown>) }
      : {};
  existingConfig.live_enabled = false;
  await upsertCommunicationChannelConfig({
    channel: "WHATSAPP",
    enabled: wa?.enabled ?? true,
    config: existingConfig,
  });
  await writeAuditLog({
    institutionId: ctx.session.user.institution_id,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "WHATSAPP_LIVE_DISABLED",
    entityType: "ADMISSION_COMMUNICATION_CHANNEL",
    entityId: wa?.id ?? null,
    after: { live_enabled: false, source: "WHATSAPP_OPS" },
  });
  return { liveEnabled: false };
}

/**
 * Safe replay of a previously signature-verified webhook event using persisted sanitized envelope.
 * Does not accept new unsigned payloads. Does not call Meta.
 */
export async function replayWhatsAppWebhookEvent(eventId: string): Promise<{
  ok: boolean;
  message: string;
}> {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const service = createServiceRoleClient();

  const { data: event, error } = await service
    .from("admission_whatsapp_webhook_events")
    .select("*")
    .eq("id", eventId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (error || !event) throw new AppError("NOT_FOUND", "Webhook event was not found.");

  const envelope = event.sanitized_envelope;
  if (!envelope || typeof envelope !== "object") {
    throw new AppError(
      "CONFLICT",
      "Replay needs a saved webhook event. Wait for a new verified webhook, then try again.",
    );
  }
  if (Number(event.replay_count ?? 0) >= 20) {
    throw new AppError("CONFLICT", "Maximum webhook replay count reached for this event.");
  }

  const phoneNumberId = String(event.phone_number_id ?? "").trim();
  const rawBody = JSON.stringify(envelope);
  const result = await processWhatsAppInboundWebhook({
    institutionId,
    phoneNumberIdExpected: phoneNumberId,
    payload: envelope,
    rawBody,
  });

  await service
    .from("admission_whatsapp_webhook_events")
    .update({
      replay_count: Number(event.replay_count ?? 0) + 1,
      last_replayed_at: new Date().toISOString(),
      process_status: result.ok ? "PROCESSED" : "FAILED",
      processed_at: new Date().toISOString(),
      error_summary: result.ok ? null : "Replay processing incomplete",
    })
    .eq("id", eventId)
    .eq("institution_id", institutionId);

  await writeAuditLog({
    institutionId,
    actorUserId: ctx.session.user.id,
    actorRole: (ctx.session.roles[0] ?? "MODULE_ADMIN") as RoleCode,
    action: "WHATSAPP_WEBHOOK_REPLAYED",
    entityType: "ADMISSION_WHATSAPP_WEBHOOK_EVENT",
    entityId: eventId,
    after: {
      event_key: event.event_key,
      inboundProcessed: result.inboundProcessed,
      statusesProcessed: result.statusesProcessed,
      duplicateWebhook: result.duplicateWebhook,
    },
  });

  return {
    ok: true,
    message: result.duplicateWebhook
      ? "Replay acknowledged duplicate webhook (idempotent)."
      : `Replay completed (${result.inboundProcessed} inbound, ${result.statusesProcessed} statuses).`,
  };
}

/** Persist sanitized envelope after signature verification (no-op if column missing). */
export async function persistWhatsAppWebhookSanitizedEnvelope(input: {
  institutionId: string;
  eventKey: string;
  payload: unknown;
}): Promise<void> {
  const envelope = sanitizeWhatsAppWebhookEnvelopeForPersistence(input.payload);
  if (!envelope) return;
  const service = createServiceRoleClient();
  const { error } = await service
    .from("admission_whatsapp_webhook_events")
    .update({ sanitized_envelope: envelope })
    .eq("institution_id", input.institutionId)
    .eq("event_key", input.eventKey);
  if (error) {
    // Column may not exist until W6 migration is applied.
    logger.warn("WhatsApp webhook sanitized envelope persist skipped", {
      code: error.code,
    });
  }
}

/**
 * Enhanced staff retry gates for WhatsApp (permanent category, template, CS window, live/consent).
 * Delegates status reset to existing retryCommunicationJob after pre-checks.
 */
export async function retryWhatsAppJobWithOpsGates(jobId: string) {
  requireConfigured();
  const ctx = await requireAdmissionsLeadOpsManager();
  const institutionId = ctx.session.user.institution_id;
  const supabase = await createAuthenticatedServerClient();
  const { data: existing } = await supabase
    .from("admission_communication_jobs")
    .select("*")
    .eq("id", jobId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!existing) throw new AppError("NOT_FOUND", "Job was not found.");
  if (existing.channel !== "WHATSAPP") {
    throw new AppError("VALIDATION_ERROR", "Use standard retry for non-WhatsApp jobs.");
  }

  const eligibility = evaluateWhatsAppStaffRetryEligibility({
    status: String(existing.status),
    attemptCount: Number(existing.attempt_count ?? 0),
    lastErrorCategory: existing.last_error_category as string | null,
    isDiagnostic: String(existing.trigger_source) === "DIAGNOSTIC",
    maxAttempts: ADMISSION_COMMUNICATION_MAX_ATTEMPTS,
  });
  if (!eligibility.eligible) {
    throw new AppError("VALIDATION_ERROR", eligibility.reason ?? "Retry not allowed.");
  }
  if (isWhatsAppPermanentFailureCategory(existing.last_error_category as string | null)) {
    throw new AppError("VALIDATION_ERROR", "Permanent provider rejection cannot be retried.");
  }

  const { secrets, config, enabled } = await loadCommunicationChannelSecrets(
    institutionId,
    "WHATSAPP",
  );
  const security = parseWhatsAppChannelSecurityConfig(config);
  const accessToken =
    secrets.access_token ?? secrets.ACCESS_TOKEN ?? secrets.whatsapp_access_token ?? "";
  const phoneNumberId =
    security.phoneNumberId ?? secrets.phone_number_id ?? secrets.PHONE_NUMBER_ID ?? "";
  const service = createServiceRoleClient();
  let templateCode: string | null = null;
  if (existing.template_id) {
    const { data: template } = await service
      .from("admission_communication_templates")
      .select("id, active, channel, whatsapp_template_name, code")
      .eq("id", existing.template_id)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (!template || template.channel !== "WHATSAPP" || !template.active) {
      throw new AppError("VALIDATION_ERROR", "WhatsApp template is missing or inactive.");
    }
    if (!isApprovedWhatsAppTemplateName(template.whatsapp_template_name)) {
      throw new AppError("VALIDATION_ERROR", "WhatsApp template name is not approved.");
    }
    templateCode = (template.code as string | null) ?? null;
  }
  const { evaluateWhatsAppQaDiagnosticOnlyOutbound } = await import(
    "@/server/services/admissions/communications/whatsapp-qa-diagnostic-only"
  );
  const recipientKey = String(existing.recipient_key ?? "");
  const customMatch = recipientKey.match(/^custom:\+?(\d{8,15})$/i);
  const leadMobileMatch = recipientKey.match(/:(\d{8,15})$/);
  const recipientMobile = customMatch?.[1] ?? leadMobileMatch?.[1] ?? null;
  const qaGate = evaluateWhatsAppQaDiagnosticOnlyOutbound({
    isSessionMessage: !existing.template_id,
    triggerSource: String(existing.trigger_source ?? ""),
    templateCode,
    phoneNumberId,
    recipientMobile,
  });
  if (!qaGate.allowed) {
    throw new AppError("FORBIDDEN", qaGate.message);
  }
  const consentStatus = await loadWhatsAppConsentStatus({
    institutionId,
    leadId: existing.lead_id as string | null,
  });
  const gate = evaluateWhatsAppSendGate({
    channelEnabled: enabled,
    liveEnabled: security.liveEnabled,
    consentStatus,
    hasAccessToken: Boolean(accessToken),
    hasPhoneNumberId: Boolean(phoneNumberId),
  });
  if (!gate.allowed) {
    throw new AppError("VALIDATION_ERROR", gate.message);
  }

  if (!existing.template_id) {
    // Session message — require open CS window
    const { loadWhatsAppCustomerServiceWindow } = await import(
      "@/server/services/admissions/communications/whatsapp-inbound"
    );
    const window = await loadWhatsAppCustomerServiceWindow({
      institutionId,
      leadId: existing.lead_id as string | null,
    });
    const expires = window.expiresAt ? Date.parse(window.expiresAt) : 0;
    if (!expires || expires < Date.now()) {
      throw new AppError(
        "VALIDATION_ERROR",
        "The 24-hour reply window is closed. Use an approved template message instead.",
      );
    }
  }

  const { retryCommunicationJob } = await import(
    "@/server/services/admissions/communications/jobs"
  );
  return retryCommunicationJob(jobId);
}
