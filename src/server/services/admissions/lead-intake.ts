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
const OPEN_STATUSES_EXCLUDED = ["CLOSED", "NOT_INTERESTED"] as const;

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

async function findDuplicateLead(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  institutionId: string,
  mobile: string,
  email: string | null,
): Promise<{ id: string } | null> {
  const { data: byMobile } = await supabase
    .from("admission_leads")
    .select("id, mobile, email, status")
    .eq("institution_id", institutionId)
    .not("status", "in", `(${OPEN_STATUSES_EXCLUDED.join(",")})`)
    .limit(500);
  for (const row of byMobile ?? []) {
    if (normalizeIntakeMobile(row.mobile as string) === mobile) {
      return { id: row.id as string };
    }
  }
  if (email) {
    for (const row of byMobile ?? []) {
      const rowEmail = (row.email as string | null)?.toLowerCase() ?? null;
      if (rowEmail && rowEmail === email) {
        return { id: row.id as string };
      }
    }
  }
  return null;
}

async function recordIntakeEvent(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: any,
  payload: AdmissionLeadIntakePayload,
  result: AdmissionLeadIntakeResult,
): Promise<string | null> {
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
    })
    .select("id")
    .maybeSingle();
  if (error) {
    // Unique violation = prior idempotent success
    if (error.code === "23505") {
      const { data: existing } = await supabase
        .from("admission_integration_intake_events")
        .select("id, result, lead_id, existing_lead_id, error_summary, source, assignment_mode, assigned_to_user_id, error_category")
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
  } else if (result === "DUPLICATE") {
    patch.duplicate_count = ((current.duplicate_count as number) ?? 0) + 1;
    patch.last_success_at = new Date().toISOString();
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

  // External lead id uniqueness (second defense)
  if (payload.externalLeadId && payload.provider !== "MANUAL_IMPORT") {
    const { data: byExternal } = await supabase
      .from("admission_leads")
      .select("id")
      .eq("institution_id", payload.institutionId)
      .eq("external_provider", payload.provider)
      .eq("external_lead_id", payload.externalLeadId)
      .maybeSingle();
    if (byExternal) {
      const result: AdmissionLeadIntakeResult = {
        ...base,
        result: "DUPLICATE",
        existingLeadId: byExternal.id as string,
        reason: "DUPLICATE_EXTERNAL_LEAD_ID",
        errorCategory: "DUPLICATE",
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
      await recordCrmTimeline(
        supabase,
        payload.institutionId,
        byExternal.id as string,
        "INTEGRATION_DUPLICATE",
        `Duplicate external lead from ${payload.provider}`,
      );
      return result;
    }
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

  const duplicate = await findDuplicateLead(
    supabase,
    payload.institutionId,
    validated.mobile,
    validated.email,
  );
  if (duplicate) {
    const result: AdmissionLeadIntakeResult = {
      ...base,
      result: "DUPLICATE",
      existingLeadId: duplicate.id,
      reason: "DUPLICATE_MOBILE_OR_EMAIL",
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
    await recordCrmTimeline(
      supabase,
      payload.institutionId,
      duplicate.id,
      "INTEGRATION_DUPLICATE",
      `Duplicate intake from ${payload.provider}; primary source preserved`,
    );
    return result;
  }

  try {
    const { data: leadRow, error: createError } = await supabase.rpc(
      "create_admission_lead_via_intake",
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
    if (createError || !leadRow) {
      throw new Error(createError?.message ?? "Lead creation failed");
    }
    const created = leadRow as AdmissionLead;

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
