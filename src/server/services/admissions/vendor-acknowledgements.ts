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
  } catch {
    safeLog("maybeQueueVendorAckAfterIntake failed");
  }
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
        const result = await provider.send({
          to,
          subject: String(row.subject),
          text: String(row.body_text),
          html: `<pre style="font-family:sans-serif;white-space:pre-wrap">${String(row.body_text)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")}</pre>`,
          idempotencyKey: `${row.idempotency_key}:${to}`,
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
