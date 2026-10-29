import "server-only";

import { logger } from "@/lib/logger/logger";
import {
  buildVendorAcknowledgementEmail,
  isVendorAckEligibleProvider,
  parseVendorAckSettings,
  safeVendorRejectionReason,
  shouldQueueIndividualVendorEmail,
  shouldSendBatchSummaryEmail,
  type VendorAckSettings,
} from "@/lib/admissions/vendor-acknowledgement";
import { plainTextBodyToEmailHtml } from "@/lib/email/institution-email-layout";
import { prepareInstitutionEmail } from "@/lib/email/prepare-institution-email";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { createEmailProvider } from "@/server/services/email/create-email-provider";
import type { EmailProvider } from "@/server/services/email/provider";
import type { AdmissionLeadIntakePayload, AdmissionLeadIntakeResult } from "@/types/admissions";

const ACK_TABLE = "admission_vendor_acknowledgements";

export type VendorAckQueueResult = {
  queued: boolean;
  acknowledgementId: string | null;
  reason?: string;
};

function safeLog(message: string, meta?: Record<string, unknown>) {
  try {
    logger.warn(message, meta);
  } catch {
    // Never throw into the intake path.
  }
}

async function loadIntegrationAckContext(
  institutionId: string,
  integrationId: string | null | undefined,
): Promise<{
  settings: VendorAckSettings;
  vendorId: string | null;
  vendorName: string | null;
  displayName: string | null;
} | null> {
  if (!integrationId) return null;
  try {
    const supabase = createServiceRoleClient();
    const { data } = await supabase
      .from("admission_integrations")
      .select("config, vendor_id, display_name")
      .eq("id", integrationId)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (!data) return null;
    let vendorName: string | null = null;
    const vendorId = (data.vendor_id as string | null) ?? null;
    if (vendorId) {
      const { data: vendor } = await supabase
        .from("admission_vendors")
        .select("name")
        .eq("id", vendorId)
        .eq("institution_id", institutionId)
        .maybeSingle();
      vendorName = (vendor?.name as string | undefined) ?? null;
    }
    return {
      settings: parseVendorAckSettings((data.config as Record<string, unknown>) ?? {}),
      vendorId,
      vendorName,
      displayName: (data.display_name as string | null) ?? null,
    };
  } catch {
    return null;
  }
}

/**
 * Queue an individual vendor acknowledgement email. Never throws into intake.
 */
export async function queueVendorAcknowledgementSafe(input: {
  institutionId: string;
  intakeEventId: string;
  vendorId?: string | null;
  integrationId?: string | null;
  vendorName?: string | null;
  receiptCode?: string | null;
  result: string;
  receivedAt?: string | null;
  programmeLabel?: string | null;
  institutionName?: string | null;
  settings?: VendorAckSettings | null;
  isBatchMember?: boolean;
  reason?: string | null;
}): Promise<VendorAckQueueResult> {
  try {
    const ctx =
      input.settings != null
        ? {
            settings: input.settings,
            vendorId: input.vendorId ?? null,
            vendorName: input.vendorName ?? null,
            displayName: null as string | null,
          }
        : await loadIntegrationAckContext(input.institutionId, input.integrationId);

    const settings = ctx?.settings ?? null;
    if (!settings) {
      return { queued: false, acknowledgementId: null, reason: "NO_SETTINGS" };
    }
    if (
      !shouldQueueIndividualVendorEmail({
        enabled: settings.enabled,
        emailEnabled: settings.emailEnabled,
        individualEmail: settings.individualEmail,
        notifyNewLead: settings.notifyNewLead,
        notifyMatched: settings.notifyMatched,
        notifyReview: settings.notifyReview,
        notifyRejected: settings.notifyRejected,
        result: input.result,
        isBatchMember: input.isBatchMember === true,
      })
    ) {
      return { queued: false, acknowledgementId: null, reason: "SKIPPED_BY_SETTINGS" };
    }
    if (settings.toEmails.length === 0) {
      return { queued: false, acknowledgementId: null, reason: "NO_RECIPIENTS" };
    }
    if (!input.receiptCode) {
      return { queued: false, acknowledgementId: null, reason: "NO_RECEIPT_CODE" };
    }

    const email = buildVendorAcknowledgementEmail({
      vendorName: input.vendorName?.trim() || ctx?.vendorName || ctx?.displayName || "Partner",
      receiptCode: input.receiptCode,
      receivedAt: input.receivedAt ?? new Date().toISOString(),
      programmeLabel: input.programmeLabel,
      result: input.result,
      institutionName: input.institutionName,
      safeReason: safeVendorRejectionReason(input.reason),
    });

    const idempotencyKey = `vendor-ack:event:${input.intakeEventId}:EMAIL`;
    const supabase = createServiceRoleClient();
    const { data, error } = await supabase
      .from(ACK_TABLE)
      .upsert(
        {
          institution_id: input.institutionId,
          intake_event_id: input.intakeEventId,
          vendor_id: input.vendorId ?? ctx?.vendorId ?? null,
          channel: "EMAIL",
          acknowledgement_type: "INDIVIDUAL",
          status: "QUEUED",
          idempotency_key: idempotencyKey,
          to_emails: settings.toEmails,
          cc_emails: settings.ccEmails,
          subject: email.subject,
          body_text: email.text,
          next_attempt_at: new Date().toISOString(),
          attempt_count: 0,
        },
        { onConflict: "institution_id,idempotency_key", ignoreDuplicates: true },
      )
      .select("id")
      .maybeSingle();

    if (error) {
      safeLog("queueVendorAcknowledgementSafe upsert failed", { code: error.code });
      return { queued: false, acknowledgementId: null, reason: "UPSERT_FAILED" };
    }

    if (data?.id) {
      await supabase
        .from("admission_integration_intake_events")
        .update({
          acknowledgement_status: "QUEUED",
          acknowledgement_channel: "EMAIL",
        })
        .eq("id", input.intakeEventId)
        .eq("institution_id", input.institutionId);
      return { queued: true, acknowledgementId: data.id as string };
    }

    const { data: existing } = await supabase
      .from(ACK_TABLE)
      .select("id")
      .eq("institution_id", input.institutionId)
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    return {
      queued: false,
      acknowledgementId: (existing?.id as string | undefined) ?? null,
      reason: "ALREADY_QUEUED",
    };
  } catch {
    safeLog("queueVendorAcknowledgementSafe failed");
    return { queued: false, acknowledgementId: null, reason: "INTERNAL_ERROR" };
  }
}

/**
 * After intake finalization: queue vendor email when eligible. Never throws / never rolls back lead.
 */
export async function maybeQueueVendorAckAfterIntake(input: {
  payload: Pick<
    AdmissionLeadIntakePayload,
    "institutionId" | "provider" | "integrationId" | "programmeCode" | "enquirySummary"
  > & { batchId?: string | null };
  result: AdmissionLeadIntakeResult;
  institutionName?: string | null;
}): Promise<void> {
  try {
    if (!isVendorAckEligibleProvider(input.payload.provider)) return;
    if (!input.result.intakeEventId) return;
    const terminal = ["CREATED", "DUPLICATE", "AMBIGUOUS_DUPLICATE", "INVALID"].includes(
      input.result.result,
    );
    if (!terminal) return;

    await queueVendorAcknowledgementSafe({
      institutionId: input.payload.institutionId,
      intakeEventId: input.result.intakeEventId,
      integrationId: input.payload.integrationId,
      receiptCode: input.result.receiptCode,
      result: input.result.result,
      programmeLabel: input.payload.programmeCode,
      institutionName: input.institutionName,
      isBatchMember: Boolean(input.payload.batchId),
      reason: input.result.reason,
    });

    if (input.payload.batchId) {
      await maybeFinalizeVendorBatchAcknowledgement({
        institutionId: input.payload.institutionId,
        batchId: input.payload.batchId,
        integrationId: input.payload.integrationId,
        institutionName: input.institutionName,
      });
    }

    // Terminal technical/business processing failure → vendor + staff alerts (once).
    if (input.result.result === "FAILED" && input.result.intakeEventId) {
      try {
        const { notifyVendorProcessingFailure } = await import(
          "@/server/services/admissions/vendor-operational-alerts"
        );
        await notifyVendorProcessingFailure({
          institutionId: input.payload.institutionId,
          integrationId: input.payload.integrationId,
          receiptCode: input.result.receiptCode,
          batchReference: input.payload.batchId,
          safeErrorCategory: input.result.errorCategory ?? input.result.reason ?? null,
        });
      } catch {
        /* best-effort */
      }
      try {
        const { notifyStaffCriticalIntakeFailure } = await import(
          "@/server/services/admissions/communications/staff-operational-alerts"
        );
        await notifyStaffCriticalIntakeFailure({
          institutionId: input.payload.institutionId,
          intakeEventId: input.result.intakeEventId,
          receiptCode: input.result.receiptCode,
          safeErrorCategory: input.result.errorCategory ?? input.result.reason ?? null,
        });
      } catch {
        /* best-effort */
      }
    }
  } catch {
    safeLog("maybeQueueVendorAckAfterIntake failed");
  }
}

/**
 * When every intake event for a batch is terminal, queue exactly one BATCH_SUMMARY.
 * Idempotent via acknowledgement uniqueness + batch acknowledgement_status.
 */
export async function maybeFinalizeVendorBatchAcknowledgement(input: {
  institutionId: string;
  batchId: string;
  integrationId?: string | null;
  institutionName?: string | null;
}): Promise<VendorAckQueueResult> {
  try {
    const supabase = createServiceRoleClient();
    const { data: batch } = await supabase
      .from("admission_integration_batches")
      .select(
        "id, batch_code, vendor_id, integration_id, acknowledgement_status, received_count, created_count, duplicate_count, invalid_count, failed_count, needs_review_count",
      )
      .eq("id", input.batchId)
      .eq("institution_id", input.institutionId)
      .maybeSingle();
    if (!batch) {
      return { queued: false, acknowledgementId: null, reason: "BATCH_NOT_FOUND" };
    }
    if (batch.acknowledgement_status !== "PENDING") {
      return { queued: false, acknowledgementId: null, reason: "ALREADY_QUEUED" };
    }

    const { data: events } = await supabase
      .from("admission_integration_intake_events")
      .select("result, needs_review")
      .eq("institution_id", input.institutionId)
      .eq("batch_id", input.batchId);

    const rows = events ?? [];
    if (rows.length === 0) {
      return { queued: false, acknowledgementId: null, reason: "NO_EVENTS" };
    }

    const open = rows.some((row) => {
      const result = String(row.result ?? "");
      return result === "RECEIVED" || result === "PROCESSING" || result === "";
    });
    if (open) {
      return { queued: false, acknowledgementId: null, reason: "BATCH_IN_PROGRESS" };
    }

    let created = 0;
    let duplicate = 0;
    let invalid = 0;
    let failed = 0;
    let needsReview = 0;
    for (const row of rows) {
      const result = String(row.result ?? "");
      if (result === "CREATED") created += 1;
      else if (result === "DUPLICATE" || result === "AMBIGUOUS_DUPLICATE") duplicate += 1;
      else if (result === "INVALID") invalid += 1;
      else if (result === "FAILED") failed += 1;
      if (row.needs_review === true) needsReview += 1;
    }

    await supabase
      .from("admission_integration_batches")
      .update({
        received_count: rows.length,
        created_count: created,
        duplicate_count: duplicate,
        invalid_count: invalid,
        failed_count: failed,
        needs_review_count: needsReview,
        completed_at: new Date().toISOString(),
      })
      .eq("id", input.batchId)
      .eq("institution_id", input.institutionId)
      .eq("acknowledgement_status", "PENDING");

    return queueBatchAcknowledgementSafe({
      institutionId: input.institutionId,
      batchId: input.batchId,
      batchCode: (batch.batch_code as string | null) ?? null,
      vendorId: (batch.vendor_id as string | null) ?? null,
      integrationId:
        input.integrationId ?? (batch.integration_id as string | null) ?? null,
      institutionName: input.institutionName,
      receivedCount: rows.length,
      createdCount: created,
      duplicateCount: duplicate,
      needsReviewCount: needsReview,
      invalidCount: invalid,
      failedCount: failed,
    });
  } catch {
    safeLog("maybeFinalizeVendorBatchAcknowledgement failed");
    return { queued: false, acknowledgementId: null, reason: "INTERNAL_ERROR" };
  }
}

/** Sweep PENDING batches that became terminal (worker / cron). */
export async function finalizePendingVendorBatchAcknowledgements(options: {
  limit?: number;
} = {}): Promise<{ scanned: number; queued: number }> {
  const supabase = createServiceRoleClient();
  const { data: batches } = await supabase
    .from("admission_integration_batches")
    .select("id, institution_id, integration_id")
    .eq("acknowledgement_status", "PENDING")
    .order("received_at", { ascending: true })
    .limit(options.limit ?? 25);

  let queued = 0;
  for (const batch of batches ?? []) {
    const result = await maybeFinalizeVendorBatchAcknowledgement({
      institutionId: String(batch.institution_id),
      batchId: String(batch.id),
      integrationId: (batch.integration_id as string | null) ?? null,
    });
    if (result.queued) queued += 1;
  }
  return { scanned: (batches ?? []).length, queued };
}

/**
 * Consolidated vendor ack backlog alert per institution (once per day key).
 */
export async function scanVendorAckBacklogAndAlert(): Promise<{ institutions: number }> {
  const supabase = createServiceRoleClient();
  const stuckBefore = new Date(Date.now() - 30 * 60_000).toISOString();

  const [{ data: failedRows }, { data: stuckAck }, { data: stuckReceipts }] = await Promise.all([
    supabase
      .from(ACK_TABLE)
      .select("institution_id")
      .eq("status", "FAILED")
      .limit(500),
    supabase
      .from(ACK_TABLE)
      .select("institution_id")
      .eq("status", "PROCESSING")
      .lt("last_attempt_at", stuckBefore)
      .limit(500),
    supabase
      .from("admission_integration_intake_events")
      .select("institution_id")
      .eq("acknowledgement_status", "PROCESSING")
      .lt("last_attempt_at", stuckBefore)
      .limit(500),
  ]);

  const byInst = new Map<
    string,
    { failed: number; stuckProcessing: number; stuckReceipt: number }
  >();
  const bump = (
    rows: Array<{ institution_id: string }> | null | undefined,
    key: "failed" | "stuckProcessing" | "stuckReceipt",
  ) => {
    for (const row of rows ?? []) {
      const id = String(row.institution_id);
      const cur = byInst.get(id) ?? { failed: 0, stuckProcessing: 0, stuckReceipt: 0 };
      cur[key] += 1;
      byInst.set(id, cur);
    }
  };
  bump(failedRows as Array<{ institution_id: string }> | null, "failed");
  bump(stuckAck as Array<{ institution_id: string }> | null, "stuckProcessing");
  bump(stuckReceipts as Array<{ institution_id: string }> | null, "stuckReceipt");

  const { notifyStaffVendorAckBacklog } = await import(
    "@/server/services/admissions/communications/staff-operational-alerts"
  );
  for (const [institutionId, counts] of byInst) {
    await notifyStaffVendorAckBacklog({
      institutionId,
      failedCount: counts.failed,
      stuckProcessingCount: counts.stuckProcessing,
      stuckReceiptCount: counts.stuckReceipt,
    });
  }
  return { institutions: byInst.size };
}

/**
 * Queue a batch summary acknowledgement. Never throws into intake.
 */
export async function queueBatchAcknowledgementSafe(input: {
  institutionId: string;
  batchId: string;
  batchCode?: string | null;
  vendorId?: string | null;
  integrationId?: string | null;
  vendorName?: string | null;
  institutionName?: string | null;
  receivedCount: number;
  createdCount: number;
  duplicateCount: number;
  needsReviewCount?: number;
  invalidCount: number;
  failedCount: number;
  settings?: VendorAckSettings | null;
}): Promise<VendorAckQueueResult> {
  try {
    const ctx = input.settings
      ? { settings: input.settings, vendorId: input.vendorId ?? null, vendorName: input.vendorName ?? null }
      : await loadIntegrationAckContext(input.institutionId, input.integrationId);
    const settings = ctx && "settings" in ctx ? ctx.settings : null;
    if (!settings || !shouldSendBatchSummaryEmail(settings)) {
      return { queued: false, acknowledgementId: null, reason: "SKIPPED_BY_SETTINGS" };
    }
    if (settings.toEmails.length === 0) {
      return { queued: false, acknowledgementId: null, reason: "NO_RECIPIENTS" };
    }

    const fromLabel = input.institutionName?.trim()
      ? `${input.institutionName.trim()} Admissions`
      : "Admissions";
    const vendor =
      input.vendorName?.trim() ||
      (ctx && "vendorName" in ctx ? ctx.vendorName : null) ||
      "Partner";
    const batchLabel = input.batchCode?.trim() || input.batchId.slice(0, 8);
    const subject = `Lead Batch Summary – ${batchLabel}`;
    const text = [
      `Hello ${vendor},`,
      "",
      "Your lead batch has been processed.",
      "",
      `Batch: ${batchLabel}`,
      `Total Received: ${input.receivedCount}`,
      `New Leads: ${input.createdCount}`,
      `Existing Matches: ${input.duplicateCount}`,
      `Needs Review: ${input.needsReviewCount ?? 0}`,
      `Rejected: ${input.invalidCount}`,
      `Failed: ${input.failedCount}`,
      "",
      "Regards,",
      fromLabel,
    ].join("\n");

    const idempotencyKey = `vendor-ack:batch:${input.batchId}:BATCH_SUMMARY`;
    const supabase = createServiceRoleClient();
    const { data, error } = await supabase
      .from(ACK_TABLE)
      .upsert(
        {
          institution_id: input.institutionId,
          batch_id: input.batchId,
          vendor_id: input.vendorId ?? (ctx && "vendorId" in ctx ? ctx.vendorId : null) ?? null,
          channel: "BATCH_SUMMARY",
          acknowledgement_type: "BATCH_SUMMARY",
          status: "QUEUED",
          idempotency_key: idempotencyKey,
          to_emails: settings.toEmails,
          cc_emails: settings.ccEmails,
          subject,
          body_text: text,
          next_attempt_at: new Date().toISOString(),
          attempt_count: 0,
        },
        { onConflict: "institution_id,idempotency_key", ignoreDuplicates: true },
      )
      .select("id")
      .maybeSingle();

    if (error) {
      safeLog("queueBatchAcknowledgementSafe upsert failed", { code: error.code });
      return { queued: false, acknowledgementId: null, reason: "UPSERT_FAILED" };
    }

    if (data?.id) {
      await supabase
        .from("admission_integration_batches")
        .update({ acknowledgement_status: "QUEUED" })
        .eq("id", input.batchId)
        .eq("institution_id", input.institutionId);
      return { queued: true, acknowledgementId: data.id as string };
    }

    return { queued: false, acknowledgementId: null, reason: "ALREADY_QUEUED" };
  } catch {
    safeLog("queueBatchAcknowledgementSafe failed");
    return { queued: false, acknowledgementId: null, reason: "INTERNAL_ERROR" };
  }
}

/**
 * Retry a FAILED acknowledgement on the same record (no duplicate email job).
 */
export async function retryVendorAcknowledgement(input: {
  institutionId: string;
  acknowledgementId: string;
}): Promise<VendorAckQueueResult> {
  try {
    const supabase = createServiceRoleClient();
    const { data: row, error } = await supabase
      .from(ACK_TABLE)
      .select("id, status, attempt_count, max_attempts")
      .eq("id", input.acknowledgementId)
      .eq("institution_id", input.institutionId)
      .maybeSingle();
    if (error || !row) {
      return { queued: false, acknowledgementId: null, reason: "NOT_FOUND" };
    }
    if (row.status !== "FAILED") {
      return {
        queued: false,
        acknowledgementId: row.id as string,
        reason: "NOT_RETRYABLE",
      };
    }
    const { error: updateError } = await supabase
      .from(ACK_TABLE)
      .update({
        status: "QUEUED",
        next_attempt_at: new Date().toISOString(),
        error_summary: null,
      })
      .eq("id", input.acknowledgementId)
      .eq("institution_id", input.institutionId)
      .eq("status", "FAILED");
    if (updateError) {
      return { queued: false, acknowledgementId: row.id as string, reason: "UPDATE_FAILED" };
    }
    return { queued: true, acknowledgementId: row.id as string };
  } catch {
    return { queued: false, acknowledgementId: null, reason: "INTERNAL_ERROR" };
  }
}

export type VendorAckWorkerResult = {
  ok: boolean;
  processed: number;
  sent: number;
  failed: number;
  skipped: number;
  message: string;
};

type ClaimedAckRow = {
  id: string;
  institution_id: string;
  intake_event_id: string | null;
  batch_id: string | null;
  channel: string;
  status: string;
  to_emails: string[] | null;
  subject: string | null;
  body_text: string | null;
  idempotency_key: string;
  attempt_count: number | null;
  max_attempts: number | null;
};

async function claimVendorAckRows(
  supabase: ReturnType<typeof createServiceRoleClient>,
  limit: number,
): Promise<ClaimedAckRow[]> {
  const { data, error } = await supabase.rpc("admissions_claim_vendor_acknowledgements", {
    p_limit: limit,
    p_stale_seconds: 600,
  });
  if (!error && Array.isArray(data)) {
    return data as ClaimedAckRow[];
  }

  // Fallback when claim RPC is not yet applied: optimistic status claim.
  const nowIso = new Date().toISOString();
  const { data: queued } = await supabase
    .from(ACK_TABLE)
    .select(
      "id, institution_id, intake_event_id, batch_id, channel, status, to_emails, subject, body_text, idempotency_key, attempt_count, max_attempts",
    )
    .eq("status", "QUEUED")
    .or(`next_attempt_at.is.null,next_attempt_at.lte.${nowIso}`)
    .order("created_at", { ascending: true })
    .limit(limit);

  const claimed: ClaimedAckRow[] = [];
  for (const row of queued ?? []) {
    const { data: taken } = await supabase
      .from(ACK_TABLE)
      .update({
        status: "PROCESSING",
        last_attempt_at: nowIso,
        attempt_count: Number(row.attempt_count ?? 0) + 1,
      })
      .eq("id", row.id)
      .eq("status", "QUEUED")
      .select(
        "id, institution_id, intake_event_id, batch_id, channel, status, to_emails, subject, body_text, idempotency_key, attempt_count, max_attempts",
      )
      .maybeSingle();
    if (taken) claimed.push(taken as ClaimedAckRow);
  }
  return claimed;
}

/**
 * Process queued vendor acknowledgement emails (service-role worker).
 * Email failure never affects lead/receipt finalization.
 * Concurrent workers use SKIP LOCKED claim (or optimistic fallback).
 */
export async function processVendorAcknowledgementQueue(options?: {
  limit?: number;
  provider?: EmailProvider;
}): Promise<VendorAckWorkerResult> {
  const limit = options?.limit ?? 25;
  const provider = options?.provider ?? createEmailProvider();
  let processed = 0;
  let sent = 0;
  let failed = 0;
  let skipped = 0;

  try {
    const supabase = createServiceRoleClient();
    const rows = await claimVendorAckRows(supabase, limit);

    if (!rows.length) {
      return {
        ok: true,
        processed: 0,
        sent: 0,
        failed: 0,
        skipped: 0,
        message: "No vendor acknowledgements were due.",
      };
    }

    for (const row of rows) {
      processed += 1;
      const toEmails = Array.isArray(row.to_emails)
        ? (row.to_emails as string[]).filter(Boolean)
        : [];
      if (toEmails.length === 0 || !row.subject || !row.body_text) {
        skipped += 1;
        await supabase
          .from(ACK_TABLE)
          .update({
            status: "SKIPPED",
            error_summary: "Missing recipients or email body.",
            sent_at: new Date().toISOString(),
          })
          .eq("id", row.id)
          .eq("status", "PROCESSING");
        continue;
      }

      let allOk = true;
      let lastError: string | null = null;
      let providerMessageId: string | null = null;

      for (const to of toEmails) {
        const subject = String(row.subject);
        const text = String(row.body_text);
        const branded = prepareInstitutionEmail({
          bodyHtml: plainTextBodyToEmailHtml(text),
          previewText: subject,
        });
        const result = await provider.send({
          to,
          subject,
          text,
          html: branded.html,
          idempotencyKey: `${row.idempotency_key}:${to}`,
          attachments: branded.logoAttachment ? [branded.logoAttachment] : undefined,
        });
        if (!result.ok) {
          allOk = false;
          lastError = result.message;
          break;
        }
        providerMessageId = result.providerMessageId;
      }

      if (allOk) {
        sent += 1;
        await supabase
          .from(ACK_TABLE)
          .update({
            status: "SENT",
            provider_message_id: providerMessageId,
            sent_at: new Date().toISOString(),
            error_summary: null,
            next_attempt_at: null,
          })
          .eq("id", row.id)
          .eq("status", "PROCESSING");

        if (row.intake_event_id) {
          await supabase
            .from("admission_integration_intake_events")
            .update({
              acknowledgement_status: "SENT",
              acknowledgement_sent_at: new Date().toISOString(),
              acknowledgement_error: null,
            })
            .eq("id", row.intake_event_id)
            .eq("institution_id", row.institution_id);
        }
        if (row.batch_id) {
          await supabase
            .from("admission_integration_batches")
            .update({ acknowledgement_status: "SENT" })
            .eq("id", row.batch_id)
            .eq("institution_id", row.institution_id);
        }
      } else {
        failed += 1;
        // attempt_count was already incremented by the claim step.
        const attempts = Number(row.attempt_count ?? 1);
        const maxAttempts = Number(row.max_attempts ?? 5);
        const retryable = attempts < maxAttempts;
        await supabase
          .from(ACK_TABLE)
          .update({
            status: retryable ? "QUEUED" : "FAILED",
            error_summary: lastError ?? "Email send failed.",
            next_attempt_at: retryable
              ? new Date(Date.now() + Math.min(attempts, 5) * 60_000).toISOString()
              : null,
          })
          .eq("id", row.id)
          .eq("status", "PROCESSING");

        if (!retryable && row.intake_event_id) {
          await supabase
            .from("admission_integration_intake_events")
            .update({
              acknowledgement_status: "FAILED",
              acknowledgement_error: lastError ?? "Email send failed.",
            })
            .eq("id", row.intake_event_id)
            .eq("institution_id", row.institution_id);
        }
        if (!retryable && row.batch_id) {
          await supabase
            .from("admission_integration_batches")
            .update({ acknowledgement_status: "FAILED" })
            .eq("id", row.batch_id)
            .eq("institution_id", row.institution_id);
        }
      }
    }

    return {
      ok: true,
      processed,
      sent,
      failed,
      skipped,
      message:
        processed === 0
          ? "No vendor acknowledgements were due."
          : "Vendor acknowledgement worker finished.",
    };
  } catch {
    safeLog("processVendorAcknowledgementQueue failed");
    return {
      ok: false,
      processed,
      sent,
      failed,
      skipped,
      message: "Vendor acknowledgement worker failed.",
    };
  }
}
