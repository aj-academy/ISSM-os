import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  applyFieldMappings,
  isValidIntakeEmail,
  isValidIntakeSource,
  normalizeIntakeMobile,
  type MappedIntakeFields,
} from "@/lib/admissions/lead-intake-helpers";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import {
  type AdmissionIntakeErrorCategory,
  type AdmissionLead,
  type AdmissionLeadIntakePayload,
  type AdmissionLeadIntakeResult,
  type AdmissionLeadSource,
} from "@/types/admissions";

export {
  applyFieldMappings,
  isValidIntakeEmail,
  isValidIntakeSource,
  normalizeIntakeMobile,
  type MappedIntakeFields,
};

const MOBILE_DIGITS_MIN = 10;
const MOBILE_DIGITS_MAX = 15;

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "Database is not configured.");
  }
}

function validatePayload(payload: AdmissionLeadIntakePayload): {
  ok: true;
  firstName: string;
  lastName: string;
  middleName: string | null;
  mobile: string;
  email: string | null;
  source: AdmissionLeadSource;
} | { ok: false; reason: string; category: AdmissionIntakeErrorCategory } {
  const firstName = (payload.firstName ?? "").trim();
  const lastName = (payload.lastName ?? "").trim();
  if (!firstName || !lastName) {
    return { ok: false, reason: "MISSING_NAME", category: "INVALID_DATA" };
  }
  const mobileDigits = normalizeIntakeMobile(payload.mobile ?? "");
  if (mobileDigits.length < MOBILE_DIGITS_MIN || mobileDigits.length > MOBILE_DIGITS_MAX) {
    return { ok: false, reason: "INVALID_MOBILE", category: "INVALID_DATA" };
  }
  const emailRaw = payload.email?.trim() || null;
  if (emailRaw && !isValidIntakeEmail(emailRaw)) {
    return { ok: false, reason: "INVALID_EMAIL", category: "INVALID_DATA" };
  }
  if (!isValidIntakeSource(payload.source)) {
    return { ok: false, reason: "INVALID_SOURCE", category: "INVALID_DATA" };
  }
  return {
    ok: true,
    firstName,
    lastName,
    middleName: payload.middleName?.trim() || null,
    mobile: mobileDigits,
    email: emailRaw ? emailRaw.toLowerCase() : null,
    source: payload.source,
  };
}

async function resolveProgrammeIds(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  institutionId: string,
  payload: AdmissionLeadIntakePayload,
): Promise<
  | { ok: true; programmeId: string | null; offeringId: string | null }
  | { ok: false; reason: string }
> {
  let programmeId = payload.programmeId ?? null;
  let offeringId = payload.admissionProgramOfferingId ?? null;

  if (!programmeId && payload.programmeCode) {
    const { data } = await supabase
      .from("programmes")
      .select("id")
      .eq("institution_id", institutionId)
      .ilike("code", payload.programmeCode.trim())
      .maybeSingle();
    if (!data) return { ok: false, reason: "UNKNOWN_PROGRAMME" };
    programmeId = data.id as string;
  }

  if (!offeringId && payload.offeringCode) {
    // Offerings don't have a code column — accept "INTAKE:PROGRAMME" composite when provided.
    const parts = payload.offeringCode.split(":");
    if (parts.length === 2) {
      const [intakeCode, programmeCode] = parts;
      const { data: intake } = await supabase
        .from("admission_intakes")
        .select("id")
        .eq("institution_id", institutionId)
        .ilike("code", intakeCode!.trim())
        .maybeSingle();
      const { data: programme } = await supabase
        .from("programmes")
        .select("id")
        .eq("institution_id", institutionId)
        .ilike("code", programmeCode!.trim())
        .maybeSingle();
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
    } else {
      return { ok: false, reason: "UNKNOWN_OFFERING" };
    }
  }

  if (payload.integrationId && payload.programmeCode) {
    const { data: mapping } = await supabase
      .from("admission_integration_programme_mappings")
      .select("programme_id, admission_program_offering_id, default_source")
      .eq("institution_id", institutionId)
      .eq("integration_id", payload.integrationId)
      .ilike("external_value", payload.programmeCode.trim())
      .maybeSingle();
    if (mapping) {
      programmeId = (mapping.programme_id as string | null) ?? programmeId;
      offeringId = (mapping.admission_program_offering_id as string | null) ?? offeringId;
    }
  }

  return { ok: true, programmeId, offeringId };
}

async function recordIntakeEvent(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  payload: AdmissionLeadIntakePayload,
  result: AdmissionLeadIntakeResult,
  options: { attemptNumber?: number; retryOfEventId?: string | null } = {},
): Promise<string | null> {
  const needsReview =
    result.result === "AMBIGUOUS_DUPLICATE" || result.needsReview === true;
  // Persist only non-secret fields needed for a safe manual retry.
  const safeRetryPayload =
    result.result === "FAILED"
      ? {
          firstName: payload.firstName,
          middleName: payload.middleName ?? null,
          lastName: payload.lastName,
          mobile: payload.mobile,
          email: payload.email ?? null,
          source: payload.source,
          programmeId: payload.programmeId ?? null,
          admissionProgramOfferingId: payload.admissionProgramOfferingId ?? null,
          programmeCode: payload.programmeCode ?? null,
          offeringCode: payload.offeringCode ?? null,
          enquirySummary: payload.enquirySummary ?? null,
          formOrCampaign: payload.formOrCampaign ?? null,
          preferredAssigneeId: payload.preferredAssigneeId ?? null,
          externalLeadId: payload.externalLeadId ?? null,
          integrationId: payload.integrationId ?? null,
          provider: payload.provider,
        }
      : {};
  const { data, error } = await supabase
    .from("admission_integration_intake_events")
    .insert({
      institution_id: payload.institutionId,
      integration_id: payload.integrationId ?? null,
      provider: payload.provider,
      external_lead_id: payload.externalLeadId ?? null,
      idempotency_key: payload.idempotencyKey,
      result: result.result,
      error_category: result.errorCategory,
      error_summary: result.reason,
      lead_id: result.leadId,
      existing_lead_id: result.existingLeadId,
      form_or_campaign: payload.formOrCampaign ?? null,
      source: result.source,
      assignment_mode: result.assignmentMode,
      assigned_to_user_id: result.assignedToUserId,
      received_at: payload.receivedAt ?? new Date().toISOString(),
      processed_at: new Date().toISOString(),
      attempt_number: options.attemptNumber ?? 1,
      retry_of_event_id: options.retryOfEventId ?? null,
      needs_review: needsReview,
      safe_retry_payload: safeRetryPayload,
    })
    .select("id")
    .maybeSingle();
  if (error) {
    // Unique violation = prior idempotent success
    if (error.code === "23505") {
      const { data: existing } = await supabase
        .from("admission_integration_intake_events")
        .select(
          "id, result, lead_id, existing_lead_id, error_summary, source, assignment_mode, assigned_to_user_id, error_category, needs_review",
        )
        .eq("institution_id", payload.institutionId)
        .eq("provider", payload.provider)
        .eq("idempotency_key", payload.idempotencyKey)
        .maybeSingle();
      if (existing) return existing.id as string;
    }
    logger.warn("Intake event insert failed", { code: error.code ?? "UNKNOWN" });
    return null;
  }
  return (data?.id as string | null) ?? null;
}

async function bumpIntegrationCounters(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  integrationId: string | null | undefined,
  institutionId: string,
  result: AdmissionLeadIntakeResult["result"],
  errorCategory: string | null,
  errorSummary: string | null,
) {
  if (!integrationId) return;
  const { data: current } = await supabase
    .from("admission_integrations")
    .select(
      "received_count, created_count, duplicate_count, invalid_count, failed_count, status",
    )
    .eq("id", integrationId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  if (!current) return;

  const patch: Record<string, unknown> = {
    received_count: ((current.received_count as number) ?? 0) + 1,
    updated_at: new Date().toISOString(),
  };
  if (result === "CREATED") {
    patch.created_count = ((current.created_count as number) ?? 0) + 1;
    patch.last_success_at = new Date().toISOString();
    patch.last_error_category = null;
    patch.last_error_summary = null;
    if (current.status !== "DISABLED") patch.status = "CONNECTED";
  } else if (result === "DUPLICATE" || result === "AMBIGUOUS_DUPLICATE") {
    patch.duplicate_count = ((current.duplicate_count as number) ?? 0) + 1;
    patch.last_success_at = new Date().toISOString();
    if (result === "AMBIGUOUS_DUPLICATE") {
      patch.last_error_category = "DUPLICATE";
      patch.last_error_summary = errorSummary;
    }
  } else if (result === "INVALID") {
    patch.invalid_count = ((current.invalid_count as number) ?? 0) + 1;
    patch.last_failure_at = new Date().toISOString();
    patch.last_error_category = errorCategory;
    patch.last_error_summary = errorSummary;
  } else if (result === "FAILED") {
    patch.failed_count = ((current.failed_count as number) ?? 0) + 1;
    patch.last_failure_at = new Date().toISOString();
    patch.last_error_category = errorCategory;
    patch.last_error_summary = errorSummary;
    if (current.status !== "DISABLED") patch.status = "ERROR";
  }

  await supabase
    .from("admission_integrations")
    .update(patch)
    .eq("id", integrationId)
    .eq("institution_id", institutionId);
}

async function recordCrmTimeline(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  institutionId: string,
  leadId: string,
  eventType: string,
  remarks: string,
) {
  try {
    await supabase.from("admission_lead_crm_events").insert({
      institution_id: institutionId,
      lead_id: leadId,
      event_type: eventType,
      remarks,
      performed_at: new Date().toISOString(),
    });
  } catch {
    // CRM events table may not be migrated yet in some envs — non-fatal.
  }
}

async function listActiveCounsellorIds(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  institutionId: string,
): Promise<string[]> {
  const { data } = await supabase
    .from("admissions_staff_memberships")
    .select("user_id")
    .eq("institution_id", institutionId)
    .eq("status", "ACTIVE")
    .eq("role_code", "COUNSELLOR");
  return (data ?? []).map((row: { user_id: string }) => row.user_id);
}

async function persistAssignmentEvent(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  input: {
    institutionId: string;
    leadId: string;
    assigneeId: string;
    mode: string;
    reason: string;
  },
) {
  await supabase
    .from("admission_leads")
    .update({ assigned_to_user_id: input.assigneeId })
    .eq("id", input.leadId)
    .eq("institution_id", input.institutionId)
    .is("assigned_to_user_id", null);

  await supabase.from("admission_lead_assignment_events").insert({
    institution_id: input.institutionId,
    lead_id: input.leadId,
    event_type: input.mode === "MANUAL" ? "LEAD_ASSIGNED" : "ASSIGNMENT_ENGINE_APPLIED",
    previous_owner_user_id: null,
    new_owner_user_id: input.assigneeId,
    assignment_mode: input.mode,
    reason: input.reason,
  });
}

/**
 * Applies the institution assignment engine for a newly created intake lead.
 * Uses service-role-safe helpers (no session-bound RPCs).
 */
async function assignCreatedIntakeLead(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  input: {
    institutionId: string;
    leadId: string;
    programmeId: string | null;
    preferredAssigneeId: string | null;
    provider: string;
  },
): Promise<string | null> {
  const { data: settings } = await supabase
    .from("admission_lead_assignment_settings")
    .select("mode")
    .eq("institution_id", input.institutionId)
    .maybeSingle();
  const mode = (settings?.mode as string | null) ?? "MANUAL";

  if (input.preferredAssigneeId) {
    await persistAssignmentEvent(supabase, {
      institutionId: input.institutionId,
      leadId: input.leadId,
      assigneeId: input.preferredAssigneeId,
      mode,
      reason: `Assigned from ${input.provider} intake`,
    });
    return input.preferredAssigneeId;
  }

  if (mode === "MANUAL") return null;

  if (mode === "ROUND_ROBIN") {
    const eligible = await listActiveCounsellorIds(supabase, input.institutionId);
    if (eligible.length === 0) return null;
    const { data: assignee } = await supabase.rpc("admissions_next_round_robin_assignee_intake", {
      p_institution_id: input.institutionId,
      p_eligible_user_ids: eligible,
    });
    if (!assignee) return null;
    await persistAssignmentEvent(supabase, {
      institutionId: input.institutionId,
      leadId: input.leadId,
      assigneeId: assignee as string,
      mode: "ROUND_ROBIN",
      reason: `Auto-assigned from ${input.provider} intake`,
    });
    return assignee as string;
  }

  if (mode === "PROGRAMME_BASED" && input.programmeId) {
    const { data: rule } = await supabase
      .from("admission_lead_programme_assignment_rules")
      .select("counsellor_user_id")
      .eq("institution_id", input.institutionId)
      .eq("programme_id", input.programmeId)
      .eq("status", "ACTIVE")
      .maybeSingle();
    if (!rule?.counsellor_user_id) return null;
    await persistAssignmentEvent(supabase, {
      institutionId: input.institutionId,
      leadId: input.leadId,
      assigneeId: rule.counsellor_user_id as string,
      mode: "PROGRAMME_BASED",
      reason: `Programme-based assignment from ${input.provider}`,
    });
    return rule.counsellor_user_id as string;
  }

  if (mode === "LOAD_BALANCED") {
    const counsellors = await listActiveCounsellorIds(supabase, input.institutionId);
    let best: string | null = null;
    let bestCount = Number.POSITIVE_INFINITY;
    for (const userId of counsellors) {
      const { count } = await supabase
        .from("admission_leads")
        .select("id", { count: "exact", head: true })
        .eq("institution_id", input.institutionId)
        .eq("assigned_to_user_id", userId)
        .not("status", "in", "(CONVERTED,CLOSED,NOT_INTERESTED)");
      const openCount = count ?? 0;
      if (openCount < bestCount) {
        bestCount = openCount;
        best = userId;
      }
    }
    if (!best) return null;
    await persistAssignmentEvent(supabase, {
      institutionId: input.institutionId,
      leadId: input.leadId,
      assigneeId: best,
      mode: "LOAD_BALANCED",
      reason: `Load-balanced assignment from ${input.provider}`,
    });
    return best;
  }

  return null;
}

/**
 * Authoritative common lead intake engine.
 *
 * All external providers (Meta / Google / Sheets / Website / Manual import)
 * MUST call this instead of inserting into admission_leads directly.
 *
 * Uses the service-role client so webhook/public callers can write under
 * controlled server authorization (callers must already validate signatures /
 * API keys and resolve institutionId themselves).
 */
export async function processAdmissionLeadIntake(
  payload: AdmissionLeadIntakePayload,
): Promise<AdmissionLeadIntakeResult> {
  requireConfigured();

  const base: AdmissionLeadIntakeResult = {
    result: "FAILED",
    leadId: null,
    existingLeadId: null,
    reason: null,
    errorCategory: "INTERNAL_ERROR",
    source: payload.source ?? null,
    externalLeadId: payload.externalLeadId ?? null,
    intakeEventId: null,
    assignmentMode: null,
    assignedToUserId: null,
  };

  if (!payload.institutionId || !payload.idempotencyKey || !payload.provider) {
    return {
      ...base,
      result: "INVALID",
      reason: "MISSING_INTAKE_CONTEXT",
      errorCategory: "INVALID_DATA",
    };
  }

  const supabase = createServiceRoleClient();

  // Idempotency short-circuit
  const { data: prior } = await supabase
    .from("admission_integration_intake_events")
    .select(
      "id, result, lead_id, existing_lead_id, error_summary, error_category, source, assignment_mode, assigned_to_user_id",
    )
    .eq("institution_id", payload.institutionId)
    .eq("provider", payload.provider)
    .eq("idempotency_key", payload.idempotencyKey)
    .maybeSingle();
  if (prior) {
    return {
      result: prior.result as AdmissionLeadIntakeResult["result"],
      leadId: (prior.lead_id as string | null) ?? null,
      existingLeadId: (prior.existing_lead_id as string | null) ?? null,
      reason: (prior.error_summary as string | null) ?? "IDEMPOTENT_REPLAY",
      errorCategory: (prior.error_category as AdmissionIntakeErrorCategory | null) ?? null,
      source: (prior.source as AdmissionLeadSource | null) ?? payload.source,
      externalLeadId: payload.externalLeadId ?? null,
      intakeEventId: prior.id as string,
      assignmentMode: (prior.assignment_mode as string | null) ?? null,
      assignedToUserId: (prior.assigned_to_user_id as string | null) ?? null,
    };
  }

  const validated = validatePayload(payload);
  if (!validated.ok) {
    const result: AdmissionLeadIntakeResult = {
      ...base,
      result: "INVALID",
      reason: validated.reason,
      errorCategory: validated.category,
    };
    result.intakeEventId = await recordIntakeEvent(supabase, payload, result);
    await bumpIntegrationCounters(
      supabase,
      payload.integrationId,
      payload.institutionId,
      "INVALID",
      validated.category,
      validated.reason,
    );
    return result;
  }

  const programme = await resolveProgrammeIds(supabase, payload.institutionId, payload);
  if (!programme.ok) {
    const result: AdmissionLeadIntakeResult = {
      ...base,
      result: "INVALID",
      reason: programme.reason,
      errorCategory: "INVALID_DATA",
      source: validated.source,
    };
    result.intakeEventId = await recordIntakeEvent(supabase, payload, result);
    await bumpIntegrationCounters(
      supabase,
      payload.integrationId,
      payload.institutionId,
      "INVALID",
      "INVALID_DATA",
      programme.reason,
    );
    return result;
  }

  try {
    // Concurrent-safe resolve+create: advisory locks + indexed normalized lookups.
    const { data: resolveRaw, error: resolveError } = await supabase.rpc(
      "admissions_intake_resolve_and_create_lead",
      {
        p_institution_id: payload.institutionId,
        p_first_name: validated.firstName,
        p_middle_name: validated.middleName,
        p_last_name: validated.lastName,
        p_email: validated.email,
        p_mobile: validated.mobile,
        p_programme_id: programme.programmeId,
        p_admission_program_offering_id: programme.offeringId,
        p_source: validated.source,
        p_enquiry_summary: payload.enquirySummary ?? null,
        p_external_provider: payload.provider,
        p_external_lead_id: payload.externalLeadId ?? null,
        p_external_form_or_campaign: payload.formOrCampaign ?? null,
        p_intake_received_at: payload.receivedAt ?? new Date().toISOString(),
      },
    );
    if (resolveError || !resolveRaw) {
      throw new Error(resolveError?.message ?? "Lead intake resolve failed");
    }
    const resolved = resolveRaw as {
      outcome: string;
      reason: string | null;
      existing_lead_id: string | null;
      email_match_lead_id?: string | null;
      lead: AdmissionLead | null;
    };

    if (resolved.outcome === "AMBIGUOUS_DUPLICATE") {
      const result: AdmissionLeadIntakeResult = {
        ...base,
        result: "AMBIGUOUS_DUPLICATE",
        existingLeadId: resolved.existing_lead_id,
        emailMatchLeadId: resolved.email_match_lead_id ?? null,
        reason: resolved.reason ?? "AMBIGUOUS_MOBILE_EMAIL_CONFLICT",
        errorCategory: "DUPLICATE",
        source: validated.source,
        needsReview: true,
      };
      result.intakeEventId = await recordIntakeEvent(supabase, payload, result);
      await bumpIntegrationCounters(
        supabase,
        payload.integrationId,
        payload.institutionId,
        "AMBIGUOUS_DUPLICATE",
        "DUPLICATE",
        result.reason,
      );
      if (resolved.existing_lead_id) {
        await recordCrmTimeline(
          supabase,
          payload.institutionId,
          resolved.existing_lead_id,
          "INTEGRATION_DUPLICATE",
          `Ambiguous duplicate from ${payload.provider}; needs review (email matched another lead)`,
        );
      }
      return result;
    }

    if (resolved.outcome === "DUPLICATE") {
      const result: AdmissionLeadIntakeResult = {
        ...base,
        result: "DUPLICATE",
        existingLeadId: resolved.existing_lead_id,
        reason: resolved.reason ?? "DUPLICATE",
        errorCategory: "DUPLICATE",
        source: validated.source,
      };
      result.intakeEventId = await recordIntakeEvent(supabase, payload, result);
      await bumpIntegrationCounters(
        supabase,
        payload.integrationId,
        payload.institutionId,
        "DUPLICATE",
        "DUPLICATE",
        result.reason,
      );
      if (resolved.existing_lead_id) {
        await recordCrmTimeline(
          supabase,
          payload.institutionId,
          resolved.existing_lead_id,
          "INTEGRATION_DUPLICATE",
          `Duplicate intake from ${payload.provider}; primary source preserved`,
        );
      }
      return result;
    }

    if (resolved.outcome !== "CREATED" || !resolved.lead) {
      throw new Error(resolved.reason ?? "Lead creation failed");
    }
    const created = resolved.lead;

    let assignmentMode: string | null = null;
    let assignedToUserId: string | null = null;
    try {
      assignedToUserId = await assignCreatedIntakeLead(supabase, {
        institutionId: payload.institutionId,
        leadId: created.id,
        programmeId: programme.programmeId,
        preferredAssigneeId: payload.preferredAssigneeId ?? null,
        provider: payload.provider,
      });
      const { data: settings } = await supabase
        .from("admission_lead_assignment_settings")
        .select("mode")
        .eq("institution_id", payload.institutionId)
        .maybeSingle();
      assignmentMode = (settings?.mode as string | null) ?? "MANUAL";
    } catch (assignError) {
      logger.warn("Intake assignment failed (lead still created)", {
        leadId: created.id,
        message: assignError instanceof Error ? assignError.message : "unknown",
      });
    }

    const result: AdmissionLeadIntakeResult = {
      result: "CREATED",
      leadId: created.id,
      existingLeadId: null,
      reason: null,
      errorCategory: "SUCCESS",
      source: validated.source,
      externalLeadId: payload.externalLeadId ?? null,
      intakeEventId: null,
      assignmentMode,
      assignedToUserId,
    };
    result.intakeEventId = await recordIntakeEvent(supabase, payload, result);
    await bumpIntegrationCounters(
      supabase,
      payload.integrationId,
      payload.institutionId,
      "CREATED",
      null,
      null,
    );
    await recordCrmTimeline(
      supabase,
      payload.institutionId,
      created.id,
      payload.provider === "MANUAL_IMPORT"
        ? "LEAD_IMPORTED"
        : "LEAD_CREATED_FROM_INTEGRATION",
      `Created via ${payload.provider}`,
    );
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : "INTERNAL_ERROR";
    // Never leak secrets
    const safe = message.replace(/token|secret|password|key=/gi, "[redacted]");
    const result: AdmissionLeadIntakeResult = {
      ...base,
      result: "FAILED",
      reason: safe.slice(0, 240),
      errorCategory: "INTERNAL_ERROR",
      source: validated.source,
    };
    result.intakeEventId = await recordIntakeEvent(supabase, payload, result);
    await bumpIntegrationCounters(
      supabase,
      payload.integrationId,
      payload.institutionId,
      "FAILED",
      "INTERNAL_ERROR",
      result.reason,
    );
    return result;
  }
}

/** Categories that may be manually retried without creating duplicates. */
export const ADMISSION_INTAKE_RETRYABLE_CATEGORIES = [
  "AUTH_ERROR",
  "PROVIDER_ERROR",
  "RATE_LIMITED",
  "INTERNAL_ERROR",
] as const;

/**
 * Manual retry for a prior FAILED intake event. Reuses the original idempotency
 * key when the prior result was FAILED so a successful prior CREATED cannot be
 * duplicated. Non-retryable results are rejected.
 */
export async function retryAdmissionLeadIntakeEvent(input: {
  institutionId: string;
  eventId: string;
  /** Fresh normalized payload for provider re-processing. Optional when safe_retry_payload exists. */
  payload?: AdmissionLeadIntakePayload | null;
}): Promise<AdmissionLeadIntakeResult> {
  requireConfigured();
  const supabase = createServiceRoleClient();
  const { data: prior, error } = await supabase
    .from("admission_integration_intake_events")
    .select("*")
    .eq("id", input.eventId)
    .eq("institution_id", input.institutionId)
    .maybeSingle();
  if (error || !prior) {
    return {
      result: "FAILED",
      leadId: null,
      existingLeadId: null,
      reason: "RETRY_EVENT_NOT_FOUND",
      errorCategory: "INTERNAL_ERROR",
      source: null,
      externalLeadId: null,
      intakeEventId: null,
      assignmentMode: null,
      assignedToUserId: null,
    };
  }
  const category = (prior.error_category as string | null) ?? "";
  const priorResult = prior.result as string;
  if (
    priorResult === "INVALID" ||
    priorResult === "DUPLICATE" ||
    priorResult === "AMBIGUOUS_DUPLICATE" ||
    priorResult === "CREATED"
  ) {
    return {
      result: priorResult as AdmissionLeadIntakeResult["result"],
      leadId: (prior.lead_id as string | null) ?? null,
      existingLeadId: (prior.existing_lead_id as string | null) ?? null,
      reason: "RETRY_NOT_ALLOWED",
      errorCategory: (prior.error_category as AdmissionIntakeErrorCategory | null) ?? null,
      source: (prior.source as AdmissionLeadSource | null) ?? null,
      externalLeadId: (prior.external_lead_id as string | null) ?? null,
      intakeEventId: prior.id as string,
      assignmentMode: (prior.assignment_mode as string | null) ?? null,
      assignedToUserId: (prior.assigned_to_user_id as string | null) ?? null,
    };
  }
  if (
    !(ADMISSION_INTAKE_RETRYABLE_CATEGORIES as readonly string[]).includes(category) &&
    priorResult !== "FAILED"
  ) {
    return {
      result: "FAILED",
      leadId: null,
      existingLeadId: null,
      reason: "RETRY_CATEGORY_NOT_ALLOWED",
      errorCategory: "INTERNAL_ERROR",
      source: null,
      externalLeadId: null,
      intakeEventId: prior.id as string,
      assignmentMode: null,
      assignedToUserId: null,
    };
  }

  const stored = (prior.safe_retry_payload ?? {}) as Record<string, unknown>;
  const basePayload: AdmissionLeadIntakePayload | null =
    input.payload ??
    (stored.firstName && stored.lastName && stored.mobile
      ? {
          institutionId: input.institutionId,
          provider: (stored.provider as AdmissionLeadIntakePayload["provider"]) ??
            (prior.provider as AdmissionLeadIntakePayload["provider"]),
          integrationId:
            (stored.integrationId as string | null) ??
            (prior.integration_id as string | null) ??
            null,
          idempotencyKey: prior.idempotency_key as string,
          externalLeadId:
            (stored.externalLeadId as string | null) ??
            (prior.external_lead_id as string | null) ??
            null,
          formOrCampaign: (stored.formOrCampaign as string | null) ?? null,
          source: (stored.source as AdmissionLeadSource) ?? "OTHER",
          firstName: String(stored.firstName),
          middleName: (stored.middleName as string | null) ?? null,
          lastName: String(stored.lastName),
          mobile: String(stored.mobile),
          email: (stored.email as string | null) ?? null,
          programmeId: (stored.programmeId as string | null) ?? null,
          admissionProgramOfferingId:
            (stored.admissionProgramOfferingId as string | null) ?? null,
          programmeCode: (stored.programmeCode as string | null) ?? null,
          offeringCode: (stored.offeringCode as string | null) ?? null,
          enquirySummary: (stored.enquirySummary as string | null) ?? null,
          preferredAssigneeId: (stored.preferredAssigneeId as string | null) ?? null,
        }
      : null);

  if (!basePayload) {
    return {
      result: "FAILED",
      leadId: null,
      existingLeadId: null,
      reason: "RETRY_PAYLOAD_UNAVAILABLE",
      errorCategory: "INTERNAL_ERROR",
      source: null,
      externalLeadId: (prior.external_lead_id as string | null) ?? null,
      intakeEventId: prior.id as string,
      assignmentMode: null,
      assignedToUserId: null,
    };
  }

  // Use a distinct idempotency key for the retry attempt while still protecting
  // via external lead id / mobile locks inside the resolve RPC.
  const attemptNumber = ((prior.attempt_number as number | null) ?? 1) + 1;
  const retryPayload: AdmissionLeadIntakePayload = {
    ...basePayload,
    institutionId: input.institutionId,
    idempotencyKey: `${prior.idempotency_key as string}:retry:${attemptNumber}`,
    externalLeadId:
      basePayload.externalLeadId ?? (prior.external_lead_id as string | null) ?? null,
  };
  const result = await processAdmissionLeadIntake(retryPayload);
  // Annotate attempt linkage when a new event was written.
  if (result.intakeEventId) {
    await supabase
      .from("admission_integration_intake_events")
      .update({
        attempt_number: attemptNumber,
        retry_of_event_id: input.eventId,
      })
      .eq("id", result.intakeEventId)
      .eq("institution_id", input.institutionId);
  }
  return result;
}
