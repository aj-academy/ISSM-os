import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  ADMISSION_INTAKE_AUTO_RETRY_RESULTS,
  ADMISSION_INTAKE_MAX_AUTO_ATTEMPTS,
  ADMISSION_INTAKE_PROCESSING_STALE_SECONDS,
  describeIntakeReceiptDisposition,
  isAutoRetryableIntakeResult,
} from "@/lib/admissions/intake-policy";
import { safeIntakeErrorMessage } from "@/server/services/admissions/intake/safe-intake-error-message";
import {
  applyFieldMappings,
  canonicalIntakeMobile,
  escapeLikePattern,
  isValidIntakeEmail,
  isValidIntakeSource,
  normalizeIntakeMobile,
  type MappedIntakeFields,
} from "@/lib/admissions/lead-intake-helpers";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  buildSafeRetryPayload,
  createAdmissionIntakeEngine,
  intakeResultFromReceipt,
  payloadFromSafeRetry,
  type AdmissionIntakeEngine,
  type IntakeAssignmentGateway,
  type IntakeLeadGateway,
  type IntakeProcessOptions,
  type IntakeReceiptRecord,
  type IntakeSideEffects,
  type IntakeStore,
  type ProgrammeResolution,
  type ResolveAndCreateOutcome,
} from "@/server/services/admissions/intake/engine";
import type {
  AdmissionLeadIntakePayload,
  AdmissionLeadIntakeResult,
} from "@/types/admissions";

export {
  applyFieldMappings,
  canonicalIntakeMobile,
  isValidIntakeEmail,
  isValidIntakeSource,
  normalizeIntakeMobile,
  type MappedIntakeFields,
};

const INTAKE_EVENTS = "admission_integration_intake_events";
const RECEIPT_COLUMNS =
  "id, institution_id, integration_id, provider, idempotency_key, external_lead_id, result, error_category, error_summary, lead_id, existing_lead_id, source, assignment_mode, assigned_to_user_id, attempt_number, retry_eligible, needs_review, last_attempt_at, received_at, form_or_campaign, receipt_ref, safe_retry_payload, is_test, receipt_code, vendor_id, batch_id, acknowledgement_status";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

async function allocateVendorReceiptCode(
  supabase: ServiceClient,
  institutionId: string,
): Promise<string | null> {
  try {
    const { data, error } = await supabase.rpc("admissions_next_vendor_receipt_code", {
      p_institution_id: institutionId,
    });
    if (error || data == null) return null;
    const code = String(data).trim();
    return code || null;
  } catch {
    return null;
  }
}

function toReceipt(row: Record<string, unknown>): IntakeReceiptRecord {
  return {
    id: row.id as string,
    institution_id: row.institution_id as string,
    integration_id: (row.integration_id as string | null) ?? null,
    provider: row.provider as string,
    idempotency_key: row.idempotency_key as string,
    external_lead_id: (row.external_lead_id as string | null) ?? null,
    result: row.result as IntakeReceiptRecord["result"],
    error_category: (row.error_category as string | null) ?? null,
    error_summary: (row.error_summary as string | null) ?? null,
    lead_id: (row.lead_id as string | null) ?? null,
    existing_lead_id: (row.existing_lead_id as string | null) ?? null,
    source: (row.source as string | null) ?? null,
    assignment_mode: (row.assignment_mode as string | null) ?? null,
    assigned_to_user_id: (row.assigned_to_user_id as string | null) ?? null,
    attempt_number: Number(row.attempt_number ?? 0),
    retry_eligible: row.retry_eligible === true,
    needs_review: row.needs_review === true,
    last_attempt_at: (row.last_attempt_at as string | null) ?? null,
    received_at: row.received_at as string,
    form_or_campaign: (row.form_or_campaign as string | null) ?? null,
    receipt_ref: (row.receipt_ref as IntakeReceiptRecord["receipt_ref"]) ?? {},
    safe_retry_payload: (row.safe_retry_payload as Record<string, unknown>) ?? {},
    is_test: row.is_test === true,
    receipt_code: (row.receipt_code as string | null) ?? null,
    vendor_id: (row.vendor_id as string | null) ?? null,
    batch_id: (row.batch_id as string | null) ?? null,
    acknowledgement_status: (row.acknowledgement_status as string | null) ?? null,
  };
}

function createSupabaseIntakeStore(supabase: ServiceClient): IntakeStore {
  return {
    async insertReceiptIfAbsent(input) {
      const vendorId = input.vendorId ?? input.vendor_id ?? null;
      const batchId = input.batchId ?? input.batch_id ?? null;
      const receiptCode =
        input.receipt_code ?? (await allocateVendorReceiptCode(supabase, input.institutionId));
      const { data, error } = await supabase
        .from(INTAKE_EVENTS)
        .upsert(
          {
            institution_id: input.institutionId,
            integration_id: input.integrationId,
            provider: input.provider,
            idempotency_key: input.idempotencyKey,
            external_lead_id: input.externalLeadId,
            form_or_campaign: input.formOrCampaign,
            received_at: input.receivedAt,
            receipt_ref: input.receiptRef,
            is_test: input.isTest,
            safe_retry_payload: input.safeRetryPayload ?? {},
            result: "RECEIVED",
            attempt_number: 0,
            processed_at: null,
            ...(receiptCode ? { receipt_code: receiptCode } : {}),
            ...(vendorId ? { vendor_id: vendorId } : {}),
            ...(batchId ? { batch_id: batchId } : {}),
            ...(input.originalPayload
              ? { original_payload: input.originalPayload }
              : {}),
            ...(input.acknowledgement_status
              ? { acknowledgement_status: input.acknowledgement_status }
              : {}),
          },
          { onConflict: "institution_id,provider,idempotency_key", ignoreDuplicates: true },
        )
        .select(RECEIPT_COLUMNS);
      if (error) throw new Error(`RECEIPT_INSERT_FAILED:${error.code ?? "UNKNOWN"}`);
      const insertedRow = (data ?? [])[0] as Record<string, unknown> | undefined;
      if (insertedRow) return { receipt: toReceipt(insertedRow), inserted: true };

      const { data: existing, error: existingError } = await supabase
        .from(INTAKE_EVENTS)
        .select(RECEIPT_COLUMNS)
        .eq("institution_id", input.institutionId)
        .eq("provider", input.provider)
        .eq("idempotency_key", input.idempotencyKey)
        .maybeSingle();
      if (existingError || !existing) {
        throw new Error(`RECEIPT_LOOKUP_FAILED:${existingError?.code ?? "MISSING"}`);
      }
      return { receipt: toReceipt(existing as Record<string, unknown>), inserted: false };
    },

    async getReceipt(institutionId, eventId) {
      if (!UUID_RE.test(eventId)) return null;
      const { data, error } = await supabase
        .from(INTAKE_EVENTS)
        .select(RECEIPT_COLUMNS)
        .eq("id", eventId)
        .eq("institution_id", institutionId)
        .maybeSingle();
      if (error) throw new Error(`RECEIPT_LOOKUP_FAILED:${error.code ?? "UNKNOWN"}`);
      return data ? toReceipt(data as Record<string, unknown>) : null;
    },

    async claimReceipt(institutionId, eventId, options) {
      const { data, error } = await supabase.rpc("admissions_intake_claim_receipt", {
        p_event_id: eventId,
        p_institution_id: institutionId,
        p_max_attempts: options.maxAttempts,
        p_stale_seconds: options.staleSeconds,
      });
      if (error) throw new Error(`RECEIPT_CLAIM_FAILED:${error.code ?? "UNKNOWN"}`);
      const row = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null | undefined;
      return row ? toReceipt(row) : null;
    },

    async finalizeReceipt(institutionId, eventId, patch, fence) {
      const { data, error } = await supabase
        .from(INTAKE_EVENTS)
        .update({
          result: patch.result,
          error_category: patch.errorCategory,
          error_summary: patch.errorSummary,
          lead_id: patch.leadId,
          existing_lead_id: patch.existingLeadId,
          source: patch.source,
          assignment_mode: patch.assignmentMode,
          assigned_to_user_id: patch.assignedToUserId,
          needs_review: patch.needsReview,
          retry_eligible: patch.retryEligible,
          safe_retry_payload: patch.safeRetryPayload,
          external_programme_value: patch.externalProgrammeValue,
          processed_at: new Date().toISOString(),
        })
        .eq("id", eventId)
        .eq("institution_id", institutionId)
        .eq("result", fence.result)
        .eq("attempt_number", fence.attemptNumber)
        .select("id");
      if (error) throw new Error(`RECEIPT_FINALIZE_FAILED:${error.code ?? "UNKNOWN"}`);
      return (data ?? []).length > 0;
    },

    async recordLeadCheckpoint(institutionId, eventId, leadId, fence) {
      const { data, error } = await supabase
        .from(INTAKE_EVENTS)
        .update({ lead_id: leadId })
        .eq("id", eventId)
        .eq("institution_id", institutionId)
        .eq("result", fence.result)
        .eq("attempt_number", fence.attemptNumber)
        .select("id");
      if (error) throw new Error(`RECEIPT_CHECKPOINT_FAILED:${error.code ?? "UNKNOWN"}`);
      return (data ?? []).length > 0;
    },

    async hasCreatedReceiptForLead(institutionId, leadId) {
      const { data, error } = await supabase
        .from(INTAKE_EVENTS)
        .select("id")
        .eq("institution_id", institutionId)
        .eq("lead_id", leadId)
        .eq("result", "CREATED")
        .limit(1);
      if (error) throw new Error(`RECEIPT_LOOKUP_FAILED:${error.code ?? "UNKNOWN"}`);
      return (data ?? []).length > 0;
    },

    async enrichReceiptAttribution(institutionId, eventId, patch, fence) {
      const current = await this.getReceipt(institutionId, eventId);
      if (!current) return false;
      if (current.result !== fence.result || current.attempt_number !== fence.attemptNumber) {
        return false;
      }
      const nextRef = { ...(current.receipt_ref ?? {}), ...(patch.receiptRef ?? {}) };
      const update: Record<string, unknown> = { receipt_ref: nextRef };
      if (patch.formOrCampaign !== undefined && patch.formOrCampaign !== null && patch.formOrCampaign !== "") {
        update.form_or_campaign = patch.formOrCampaign;
      }
      const { data, error } = await supabase
        .from(INTAKE_EVENTS)
        .update(update)
        .eq("id", eventId)
        .eq("institution_id", institutionId)
        .eq("result", fence.result)
        .eq("attempt_number", fence.attemptNumber)
        .select("id");
      if (error) throw new Error(`RECEIPT_ENRICH_FAILED:${error.code ?? "UNKNOWN"}`);
      return (data ?? []).length > 0;
    },
  };
}

async function resolveProgrammeFromMasters(
  supabase: ServiceClient,
  institutionId: string,
  input: Parameters<IntakeLeadGateway["resolveProgramme"]>[1],
): Promise<ProgrammeResolution> {
  let programmeId: string | null = null;
  let offeringId: string | null = null;

  if (input.offeringId) {
    if (!UUID_RE.test(input.offeringId)) return { ok: false, reason: "UNKNOWN_OFFERING" };
    const { data } = await supabase
      .from("admission_program_offerings")
      .select("id, programme_id")
      .eq("id", input.offeringId)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (!data) return { ok: false, reason: "UNKNOWN_OFFERING" };
    offeringId = data.id as string;
    programmeId = (data.programme_id as string | null) ?? null;
  }

  if (input.programmeId) {
    if (!UUID_RE.test(input.programmeId)) return { ok: false, reason: "UNKNOWN_PROGRAMME" };
    const { data } = await supabase
      .from("programmes")
      .select("id")
      .eq("id", input.programmeId)
      .eq("institution_id", institutionId)
      .maybeSingle();
    if (!data) return { ok: false, reason: "UNKNOWN_PROGRAMME" };
    if (programmeId && programmeId !== data.id) return { ok: false, reason: "UNKNOWN_OFFERING" };
    programmeId = data.id as string;
  }

  if (!programmeId && !offeringId && input.programmeCode) {
    const pattern = escapeLikePattern(input.programmeCode);
    // Integration-specific mapping wins over a direct programme code match.
    if (input.integrationId) {
      const { data: mapping, error: mappingError } = await supabase
        .from("admission_integration_programme_mappings")
        .select("programme_id, admission_program_offering_id")
        .eq("institution_id", institutionId)
        .eq("integration_id", input.integrationId)
        .ilike("external_value", pattern)
        .limit(1)
        .maybeSingle();
      // Permission / infra failures must not look like an unknown programme.
      if (mappingError) {
        return { ok: false, reason: "MAPPING_LOOKUP_FAILED" };
      }
      if (mapping) {
        programmeId = (mapping.programme_id as string | null) ?? null;
        offeringId = (mapping.admission_program_offering_id as string | null) ?? null;
        if (offeringId && !programmeId) {
          const { data: offering } = await supabase
            .from("admission_program_offerings")
            .select("programme_id")
            .eq("id", offeringId)
            .eq("institution_id", institutionId)
            .maybeSingle();
          programmeId = (offering?.programme_id as string | null) ?? null;
        }
      }
    }
    if (!programmeId && !offeringId) {
      const { data: matches } = await supabase
        .from("programmes")
        .select("id")
        .eq("institution_id", institutionId)
        .ilike("code", pattern)
        .limit(2);
      if (!matches || matches.length !== 1) return { ok: false, reason: "UNKNOWN_PROGRAMME" };
      programmeId = matches[0]!.id as string;
    }
  }

  if (!offeringId && input.offeringCode) {
    // Offerings have no code column — accept the "INTAKE:PROGRAMME" composite.
    const parts = input.offeringCode.split(":");
    if (parts.length !== 2 || !parts[0]!.trim() || !parts[1]!.trim()) {
      return { ok: false, reason: "UNKNOWN_OFFERING" };
    }
    const [intakeCode, programmeCode] = parts;
    const [{ data: intake }, { data: programme }] = await Promise.all([
      supabase
        .from("admission_intakes")
        .select("id")
        .eq("institution_id", institutionId)
        .ilike("code", escapeLikePattern(intakeCode!.trim()))
        .limit(1)
        .maybeSingle(),
      supabase
        .from("programmes")
        .select("id")
        .eq("institution_id", institutionId)
        .ilike("code", escapeLikePattern(programmeCode!.trim()))
        .limit(1)
        .maybeSingle(),
    ]);
    if (!intake || !programme) return { ok: false, reason: "UNKNOWN_OFFERING" };
    const { data: offering } = await supabase
      .from("admission_program_offerings")
      .select("id, programme_id")
      .eq("institution_id", institutionId)
      .eq("admission_intake_id", intake.id)
      .eq("programme_id", programme.id)
      .maybeSingle();
    if (!offering) return { ok: false, reason: "UNKNOWN_OFFERING" };
    offeringId = offering.id as string;
    programmeId = programmeId ?? (offering.programme_id as string);
  }

  return { ok: true, programmeId, offeringId };
}

function createSupabaseLeadGateway(supabase: ServiceClient): IntakeLeadGateway {
  return {
    resolveProgramme: (institutionId, input) =>
      resolveProgrammeFromMasters(supabase, institutionId, input),

    async resolveAndCreateLead(input): Promise<ResolveAndCreateOutcome> {
      const { data, error } = await supabase.rpc("admissions_intake_resolve_and_create_lead", {
        p_institution_id: input.institutionId,
        p_first_name: input.firstName,
        p_middle_name: input.middleName,
        p_last_name: input.lastName,
        p_email: input.email,
        p_mobile: input.mobile,
        p_programme_id: input.programmeId,
        p_admission_program_offering_id: input.offeringId,
        p_source: input.source,
        p_enquiry_summary: input.enquirySummary,
        p_external_provider: input.externalProvider,
        p_external_lead_id: input.externalLeadId,
        p_external_form_or_campaign: input.formOrCampaign,
        p_intake_received_at: input.receivedAt,
      });
      if (error || !data) {
        throw new Error(safeIntakeErrorMessage(error?.message ?? "Lead intake resolve failed"));
      }
      const resolved = data as {
        outcome: string;
        reason: string | null;
        existing_lead_id: string | null;
        email_match_lead_id?: string | null;
        lead: { id: string; programme_id: string | null; admission_program_offering_id: string | null } | null;
      };
      if (resolved.outcome === "CREATED" && resolved.lead) {
        return { outcome: "CREATED", lead: resolved.lead };
      }
      if (resolved.outcome === "AMBIGUOUS_DUPLICATE") {
        return {
          outcome: "AMBIGUOUS_DUPLICATE",
          reason: resolved.reason ?? "AMBIGUOUS_MOBILE_EMAIL_CONFLICT",
          existingLeadId: resolved.existing_lead_id,
          emailMatchLeadId: resolved.email_match_lead_id ?? null,
        };
      }
      if (resolved.outcome === "DUPLICATE") {
        return {
          outcome: "DUPLICATE",
          reason: resolved.reason ?? "DUPLICATE",
          existingLeadId: resolved.existing_lead_id,
        };
      }
      throw new Error(resolved.reason ?? "Lead creation failed");
    },

    async getLead(institutionId, leadId) {
      const { data } = await supabase
        .from("admission_leads")
        .select("id, assigned_to_user_id, programme_id, admission_program_offering_id")
        .eq("id", leadId)
        .eq("institution_id", institutionId)
        .maybeSingle();
      return (data as Awaited<ReturnType<IntakeLeadGateway["getLead"]>>) ?? null;
    },
  };
}

function createSupabaseAssignmentGateway(supabase: ServiceClient): IntakeAssignmentGateway {
  return {
    /**
     * Institution-scoped SECURITY DEFINER RPC — avoids broad service_role SELECT
     * on admissions_staff_memberships / assignment_settings (cross-tenant risk).
     */
    async resolveAssignee(input) {
      const { data, error } = await supabase.rpc("admissions_resolve_intake_assignee", {
        p_institution_id: input.institutionId,
        p_programme_id: input.programmeId,
        p_offering_id: input.offeringId,
        p_preferred_assignee_id: input.preferredAssigneeId,
      });
      if (error) throw new Error(`RESOLVE_ASSIGNEE_FAILED:${error.code ?? "UNKNOWN"}`);
      const row = Array.isArray(data) ? data[0] : data;
      if (!row || typeof row !== "object") {
        return { assigneeUserId: null, mode: "MANUAL", fromPreferred: false };
      }
      const record = row as {
        assignee_user_id?: string | null;
        mode?: string | null;
        from_preferred?: boolean | null;
      };
      return {
        assigneeUserId: record.assignee_user_id ?? null,
        mode: record.mode ?? "MANUAL",
        fromPreferred: Boolean(record.from_preferred),
      };
    },

    async assignOnce(input) {
      const { data, error } = await supabase.rpc("admissions_intake_assign_lead_once", {
        p_institution_id: input.institutionId,
        p_lead_id: input.leadId,
        p_assignee_user_id: input.assigneeUserId,
        p_mode: input.mode,
        p_event_type: input.eventType,
        p_reason: input.reason,
      });
      if (error) throw new Error(`ASSIGN_ONCE_FAILED:${error.code ?? "UNKNOWN"}`);
      return data === true;
    },
  };
}

function createSupabaseSideEffects(supabase: ServiceClient): IntakeSideEffects {
  return {
    async bumpCounters(delta) {
      const { error } = await supabase.rpc("admissions_bump_integration_counters", {
        p_institution_id: delta.institutionId,
        p_integration_id: delta.integrationId,
        p_received: delta.received,
        p_created: delta.created,
        p_duplicate: delta.duplicate,
        p_invalid: delta.invalid,
        p_failed: delta.failed,
        p_outcome: delta.outcome,
        p_error_category: delta.errorCategory,
        p_error_summary: delta.errorSummary,
      });
      if (error) throw new Error("COUNTER_UPDATE_FAILED");
    },
    async recordTimeline(institutionId, leadId, eventType, remarks) {
      // Least privilege: institution-checked SECURITY DEFINER RPC (no table INSERT grant).
      const { data, error } = await supabase.rpc("admissions_record_intake_crm_event", {
        p_institution_id: institutionId,
        p_lead_id: leadId,
        p_event_type: eventType,
        p_remarks: remarks,
      });
      if (error) {
        logger.warn("Intake CRM timeline write failed", { code: error.code ?? "UNKNOWN" });
        throw new Error(`TIMELINE_WRITE_FAILED:${error.code ?? "UNKNOWN"}`);
      }
      if (data !== true) {
        logger.warn("Intake CRM timeline write rejected", { leadId });
        throw new Error("TIMELINE_WRITE_REJECTED");
      }
    },
    warn(message, context) {
      logger.warn(message, context);
    },
  };
}

/** Builds the common intake engine bound to the service-role client. */
export function getAdmissionIntakeEngine(): AdmissionIntakeEngine {
  requireConfigured();
  const supabase = createServiceRoleClient();
  return createAdmissionIntakeEngine({
    store: createSupabaseIntakeStore(supabase),
    leads: createSupabaseLeadGateway(supabase),
    assignment: createSupabaseAssignmentGateway(supabase),
    effects: createSupabaseSideEffects(supabase),
  });
}

export async function getAdmissionIntakeReceipt(institutionId: string, eventId: string) {
  requireConfigured();
  return createSupabaseIntakeStore(createServiceRoleClient()).getReceipt(institutionId, eventId);
}

/**
 * Authoritative common lead intake engine.
 *
 * All external providers (Meta / Google / Sheets / Website / Manual import)
 * MUST call this instead of inserting into admission_leads directly. Callers
 * must already have verified signatures / API keys and resolved institutionId.
 * Intake events written via the service role keep `scope_id = NULL`; rows marked
 * `is_test = true` are the deterministic TEST backfill source for
 * `admission_integration_intake_events` under Migration 8.
 * A durable receipt is persisted before processing; replays of the same
 * idempotency key return the stored outcome, and retryable outcomes are
 * re-attempted on the same receipt.
 */
/**
 * One bounded automatic reclaim after a transient sync-path failure.
 * Awaited on the request path (durable for that invocation) — not Next.js
 * `after()` and not dependent on GitHub Actions cadence.
 * Claim fencing + idempotency keys keep retries from creating a second lead.
 */
export async function reclaimRetryableIntakeReceipt(input: {
  institutionId: string;
  eventId: string;
  delayMs?: number;
}): Promise<AdmissionLeadIntakeResult | null> {
  try {
    await new Promise((resolve) => setTimeout(resolve, input.delayMs ?? 750));
    requireConfigured();
    const store = createSupabaseIntakeStore(createServiceRoleClient());
    const receipt = await store.getReceipt(input.institutionId, input.eventId);
    if (!receipt) return null;
    const disposition = describeIntakeReceiptDisposition(receipt, { manual: false });
    if (disposition !== "CLAIMABLE") return null;
    return reprocessReceipt(receipt, { manual: false, deferred: true });
  } catch (error) {
    logger.warn("Inline intake reclaim failed", {
      eventId: input.eventId,
      message: error instanceof Error ? safeIntakeErrorMessage(error.message) : "unknown",
    });
    return null;
  }
}

/** @deprecated Use reclaimRetryableIntakeReceipt — kept name alias for older tests. */
export async function scheduleDeferredIntakeRetry(input: {
  institutionId: string;
  eventId: string;
}): Promise<void> {
  await reclaimRetryableIntakeReceipt(input);
}

export async function processAdmissionLeadIntake(
  payload: AdmissionLeadIntakePayload,
  options: IntakeProcessOptions = {},
): Promise<AdmissionLeadIntakeResult> {
  let result = await getAdmissionIntakeEngine().process(payload, options);

  // Sync-path recovery: one awaited reclaim when the first attempt left a
  // retryable receipt. Durable for this request; skipped for operator retries
  // and for the reclaim pass itself so we never recurse.
  if (
    !options.manual &&
    !options.deferred &&
    result.intakeEventId &&
    result.retryEligible === true &&
    isAutoRetryableIntakeResult(result.result)
  ) {
    const recovered = await reclaimRetryableIntakeReceipt({
      institutionId: payload.institutionId,
      eventId: result.intakeEventId,
    });
    if (recovered) result = recovered;
  }

  // Acknowledgement is decoupled from lead finalization — never rolls back intake.
  // Queued only for the final outcome after reclaim, so a recovered CREATED does
  // not miss ack and a transient FAILED does not enqueue outbound mail early.
  try {
    const { maybeQueueVendorAckAfterIntake } = await import(
      "@/server/services/admissions/vendor-acknowledgements"
    );
    await maybeQueueVendorAckAfterIntake({
      payload: {
        institutionId: payload.institutionId,
        provider: payload.provider,
        integrationId: payload.integrationId,
        programmeCode: payload.programmeCode,
        enquirySummary: payload.enquirySummary,
        batchId: (payload as { batchId?: string | null }).batchId ?? null,
      },
      result,
    });
  } catch {
    logger.warn("Vendor acknowledgement queue skipped after intake");
  }
  // College bulk import creates hundreds/thousands of leads per chunk. Flushing
  // notifications synchronously per row dominates wall time; domain-event worker
  // still drains LEAD_CREATED / LEAD_ASSIGNED for MANUAL_IMPORT asynchronously.
  if (result.result === "CREATED" && result.leadId && payload.provider !== "MANUAL_IMPORT") {
    try {
      const { flushNotificationsForAggregateBestEffort } = await import(
        "@/server/services/notifications/admissions-events"
      );
      await flushNotificationsForAggregateBestEffort(payload.institutionId, result.leadId);
    } catch {
      // Never block or roll back intake receipts.
    }
  }
  if (
    result.result === "AUTH_ERROR" ||
    result.result === "PROVIDER_ERROR" ||
    result.result === "PERMANENT_FAILURE"
  ) {
    try {
      const { notifyAdmissionsOperationalFailure } = await import(
        "@/server/services/notifications/admissions-events"
      );
      await notifyAdmissionsOperationalFailure({
        institutionId: payload.institutionId,
        scopeId: (result as { scopeId?: string | null }).scopeId ?? null,
        eventType: "WEBSITE_INTEGRATION_FAILURE",
        sourceEntityType: "ADMISSION_INTEGRATION_INTAKE",
        sourceEntityId: result.intakeEventId ?? payload.integrationId ?? payload.institutionId,
        title: "Lead integration delivery failure",
        bodyText: `An inbound lead integration (${payload.provider}) reported ${result.result.toLowerCase().replace(/_/g, " ")}.`,
        ctaPath: "/admissions/integrations/history",
        targetType: "INTEGRATIONS",
        cooldownKey: `intake-fail:${payload.provider}:${payload.integrationId ?? "default"}`,
      });
    } catch {
      // Never block or roll back intake receipts because notifications failed.
    }
  }
  return result;
}

/** Categories that may be manually retried without creating duplicates. */
export const ADMISSION_INTAKE_RETRYABLE_CATEGORIES = [
  "AUTH_ERROR",
  "PROVIDER_ERROR",
  "RATE_LIMITED",
  "INTERNAL_ERROR",
  "PERMANENT_FAILURE",
] as const;

function notRetryable(receipt: IntakeReceiptRecord | null, reason: string): AdmissionLeadIntakeResult {
  if (receipt) return intakeResultFromReceipt(receipt, { reason, replayed: true });
  return {
    result: "FAILED",
    leadId: null,
    existingLeadId: null,
    reason,
    errorCategory: "INTERNAL_ERROR",
    source: null,
    externalLeadId: null,
    intakeEventId: null,
    assignmentMode: null,
    assignedToUserId: null,
  };
}

async function reprocessReceipt(
  receipt: IntakeReceiptRecord,
  options: IntakeProcessOptions,
): Promise<AdmissionLeadIntakeResult> {
  if (receipt.provider === "META_LEAD_ADS") {
    const { processMetaLeadReceipt } = await import(
      "@/server/services/admissions/providers/meta-lead-ads"
    );
    return processMetaLeadReceipt({
      institutionId: receipt.institution_id,
      eventId: receipt.id,
      manual: options.manual === true,
    });
  }
  const payload = payloadFromSafeRetry(receipt);
  if (!payload) return notRetryable(receipt, "RETRY_PAYLOAD_UNAVAILABLE");
  return getAdmissionIntakeEngine().process(payload, options);
}

/**
 * Operator retry of a receipt from the Intake Monitor. Reuses the original
 * receipt and idempotency key so a retry can never create a second lead.
 * Non-retryable outcomes (INVALID data, DUPLICATE, AMBIGUOUS_DUPLICATE,
 * CREATED, TEST_EVENT) are refused.
 */
export async function retryAdmissionLeadIntakeEvent(input: {
  institutionId: string;
  eventId: string;
}): Promise<AdmissionLeadIntakeResult> {
  requireConfigured();
  const store = createSupabaseIntakeStore(createServiceRoleClient());
  const receipt = await store.getReceipt(input.institutionId, input.eventId);
  if (!receipt) return notRetryable(null, "RETRY_EVENT_NOT_FOUND");
  const disposition = describeIntakeReceiptDisposition(receipt, { manual: true });
  if (disposition === "REPLAY") return notRetryable(receipt, "RETRY_NOT_ALLOWED");
  if (disposition === "IN_FLIGHT") return notRetryable(receipt, "RETRY_IN_FLIGHT");
  return reprocessReceipt(receipt, { manual: true });
}

/**
 * Bounded automatic retry pass (called by the CRON-authorized internal worker
 * route). Picks RECEIVED receipts that were never processed and receipts in
 * an automatically retryable state below the attempt cap.
 */
export async function processPendingIntakeReceipts(options: { limit?: number } = {}) {
  requireConfigured();
  const supabase = createServiceRoleClient();
  const limit = Math.min(Math.max(options.limit ?? 25, 1), 100);
  const receivedBefore = new Date(Date.now() - 60_000).toISOString();

  const [{ data: received }, { data: retryable }, { data: stale }] = await Promise.all([
    supabase
      .from(INTAKE_EVENTS)
      .select(RECEIPT_COLUMNS)
      .eq("result", "RECEIVED")
      .lt("received_at", receivedBefore)
      .order("received_at", { ascending: true })
      .limit(limit),
    supabase
      .from(INTAKE_EVENTS)
      .select(RECEIPT_COLUMNS)
      .eq("retry_eligible", true)
      .in("result", [...ADMISSION_INTAKE_AUTO_RETRY_RESULTS])
      .lt("attempt_number", ADMISSION_INTAKE_MAX_AUTO_ATTEMPTS)
      .order("last_attempt_at", { ascending: true, nullsFirst: true })
      .limit(limit),
    supabase
      .from(INTAKE_EVENTS)
      .select(RECEIPT_COLUMNS)
      .eq("result", "PROCESSING")
      .lt(
        "last_attempt_at",
        new Date(Date.now() - ADMISSION_INTAKE_PROCESSING_STALE_SECONDS * 1000).toISOString(),
      )
      .limit(limit),
  ]);

  const receipts = [...(received ?? []), ...(retryable ?? []), ...(stale ?? [])]
    .map((row) => toReceipt(row as Record<string, unknown>))
    .slice(0, limit);

  const summary = { picked: receipts.length, created: 0, duplicate: 0, retryable: 0, other: 0 };
  for (const receipt of receipts) {
    try {
      const result = await reprocessReceipt(receipt, { manual: false });
      if (result.result === "CREATED") summary.created += 1;
      else if (result.result === "DUPLICATE" || result.result === "AMBIGUOUS_DUPLICATE") summary.duplicate += 1;
      else if (result.retryEligible) summary.retryable += 1;
      else summary.other += 1;
    } catch (error) {
      summary.retryable += 1;
      logger.warn("Intake retry worker attempt failed", {
        eventId: receipt.id,
        message: error instanceof Error ? safeIntakeErrorMessage(error.message) : "unknown",
      });
    }
  }
  return summary;
}

export { buildSafeRetryPayload };
