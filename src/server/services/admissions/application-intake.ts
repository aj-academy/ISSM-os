import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { placeholderApplicantEmail } from "@/lib/admissions/application-import";
import { canonicalIntakeMobile, normalizeIntakeEmail } from "@/lib/admissions/lead-intake-helpers";
import { createServiceRoleClient } from "@/server/db/service-role-client";

function requireConfigured() {
  if (!isPublicSupabaseConfigured()) {
    throw new AppError("INTERNAL_ERROR", "This page cannot be loaded right now. Try again later or contact your administrator.");
  }
}

export const ADMISSION_APPLICATION_INTAKE_CHANNELS = [
  "EXTERNAL_WEBSITE",
  "PUBLIC_FORM",
  "STAFF_MANUAL",
  "BULK_IMPORT",
  "STUDENT_PORTAL",
] as const;
export type AdmissionApplicationIntakeChannel =
  (typeof ADMISSION_APPLICATION_INTAKE_CHANNELS)[number];

export const ADMISSION_APPLICATION_CHANNELS = [
  "WEBSITE",
  "PUBLIC_FORM",
  "STAFF_ASSISTED",
  "BULK_IMPORT",
  "STUDENT_PORTAL",
] as const;
export type AdmissionApplicationChannel = (typeof ADMISSION_APPLICATION_CHANNELS)[number];

const INTAKE_TO_APPLICATION_CHANNEL: Record<
  AdmissionApplicationIntakeChannel,
  AdmissionApplicationChannel
> = {
  EXTERNAL_WEBSITE: "WEBSITE",
  PUBLIC_FORM: "PUBLIC_FORM",
  STAFF_MANUAL: "STAFF_ASSISTED",
  BULK_IMPORT: "BULK_IMPORT",
  STUDENT_PORTAL: "STUDENT_PORTAL",
};

export type VerifiedApplicationPaymentInput = {
  verified: boolean;
  status: "PAID" | "UNVERIFIED";
  gateway?: string | null;
  gatewayStatusCode?: string | null;
  amountPaid?: string | null;
  currency?: string;
  paymentReference?: string | null;
  bankRefNo?: string | null;
  applicationRef?: string | null;
};

export type ProcessAdmissionApplicationIntakeInput = {
  institutionId: string;
  channel: AdmissionApplicationIntakeChannel;
  firstName: string;
  middleName?: string | null;
  lastName: string;
  email?: string | null;
  mobile: string;
  dateOfBirth?: string | null;
  admissionProgramOfferingId: string;
  /** Optional awarding university (auto-resolved when a single ACTIVE mapping exists). */
  awardingUniversityId?: string | null;
  /** Optional existing applicant (staff flows). */
  applicantId?: string | null;
  /** Optional existing application (resume). */
  applicationId?: string | null;
  externalSubmissionId?: string | null;
  idempotencyKey?: string | null;
  /** Persist raw payload on receipt (never secrets). */
  payload?: Record<string, unknown> | null;
  formId?: string | null;
  formSubmissionId?: string | null;
  /** When true, submit DRAFT → SUBMITTED after create/reuse. */
  submit?: boolean;
  actorUserId?: string | null;
  /**
   * Bulk import: create applicant with a synthetic placeholder email when none is
   * supplied (applicants.email is NOT NULL). Receipt is stored as NEEDS_REVIEW.
   */
  allowMissingEmail?: boolean;
  /** Existing failed receipt (intake inbox retry) to update instead of inserting. */
  retryReceiptId?: string | null;
  /** Verified payment reference from gateway callback (e.g. Camspay RC111). */
  verifiedPayment?: VerifiedApplicationPaymentInput | null;
};

export type AdmissionApplicationIntakeFailureResult =
  | "INVALID"
  | "FAILED_MAPPING"
  | "AMBIGUOUS";

const OPEN_FAILURE_RESULTS = ["INVALID", "FAILED_MAPPING", "AMBIGUOUS"] as const;

export type ProcessAdmissionApplicationIntakeResult = {
  outcome: "CREATED" | "EXISTING_APPLICATION" | "SUBMITTED" | "INVALID" | "DUPLICATE";
  reason: string | null;
  applicantId: string | null;
  applicationId: string | null;
  applicationNumber: string | null;
  applicationChannel: AdmissionApplicationChannel | null;
  status: "DRAFT" | "SUBMITTED" | "CANCELLED" | null;
  receiptId: string | null;
  linkedLeadId?: string | null;
  linkedLeadNumber?: string | null;
  paymentVerified?: boolean;
  paymentStatus?: "PAID" | "UNVERIFIED" | null;
  paymentReference?: string | null;
};

async function emitEvent(input: {
  institutionId: string;
  eventType: string;
  aggregateId: string;
  eventKey: string;
  payload: Record<string, unknown>;
}) {
  const service = createServiceRoleClient();
  try {
    await service.rpc("admissions_emit_domain_event", {
      p_institution_id: input.institutionId,
      p_event_type: input.eventType,
      p_aggregate_type: "ADMISSION_APPLICATION",
      p_aggregate_id: input.aggregateId,
      p_event_key: input.eventKey,
      p_payload: input.payload,
    });
  } catch {
    // optional until constraint/event worker available
  }
}

async function hydrateReplayReceipt(
  institutionId: string,
  data: {
    id: string;
    result: string;
    reason: string | null;
    applicant_id: string | null;
    application_id: string;
    payload?: unknown;
  },
): Promise<ProcessAdmissionApplicationIntakeResult> {
  const service = createServiceRoleClient();
  const [{ data: app }, { data: linkedLead }] = await Promise.all([
    service
      .from("admission_applications")
      .select("id, application_number, status, application_channel, applicant_id")
      .eq("id", data.application_id)
      .maybeSingle(),
    service
      .from("admission_leads")
      .select("id, lead_number")
      .eq("institution_id", institutionId)
      .is("deleted_at", null)
      .eq("converted_application_id", data.application_id)
      .maybeSingle(),
  ]);
  const rawPayload =
    data.payload && typeof data.payload === "object" && !Array.isArray(data.payload)
      ? (data.payload as Record<string, unknown>)
      : {};
  const paymentMeta =
    rawPayload._payment && typeof rawPayload._payment === "object"
      ? (rawPayload._payment as Record<string, unknown>)
      : null;
  const leadMeta =
    rawPayload._linked_lead && typeof rawPayload._linked_lead === "object"
      ? (rawPayload._linked_lead as Record<string, unknown>)
      : null;

  const paymentVerified = Boolean(paymentMeta?.verified);
  const paymentStatus: "PAID" | "UNVERIFIED" = paymentVerified ? "PAID" : "UNVERIFIED";
  const paymentReference =
    typeof paymentMeta?.payment_reference === "string"
      ? paymentMeta.payment_reference
      : null;

  return {
    outcome: "DUPLICATE",
    reason: data.reason ?? "IDEMPOTENT_REPLAY",
    applicantId: (app?.applicant_id as string) ?? (data.applicant_id as string | null),
    applicationId: (app?.id as string) ?? (data.application_id as string | null),
    applicationNumber: (app?.application_number as string) ?? null,
    applicationChannel: (app?.application_channel as AdmissionApplicationChannel) ?? null,
    status: (app?.status as ProcessAdmissionApplicationIntakeResult["status"]) ?? null,
    receiptId: data.id,
    linkedLeadId:
      (linkedLead?.id as string | undefined) ??
      (typeof leadMeta?.lead_id === "string" ? leadMeta.lead_id : null),
    linkedLeadNumber:
      (linkedLead?.lead_number as string | undefined) ??
      (typeof leadMeta?.lead_number === "string" ? leadMeta.lead_number : null),
    paymentVerified,
    paymentStatus,
    paymentReference,
  };
}

/** Only paid website intake requires a durable receipt to report success. */
function throwWebsiteReceiptError(channel: AdmissionApplicationIntakeChannel): void {
  if (channel === "EXTERNAL_WEBSITE") {
    throw new AppError("INTERNAL_ERROR", "Unable to verify or persist website application receipt.");
  }
}

async function findExistingReceipt(input: {
  institutionId: string;
  channel: AdmissionApplicationIntakeChannel;
  idempotencyKey?: string | null;
  externalSubmissionId?: string | null;
}): Promise<ProcessAdmissionApplicationIntakeResult | null> {
  const service = createServiceRoleClient();
  if (input.idempotencyKey) {
    const { data, error } = await service
      .from("admission_application_intake_receipts")
      .select("id, result, reason, applicant_id, application_id, payload")
      .eq("institution_id", input.institutionId)
      .eq("channel", input.channel)
      .eq("idempotency_key", input.idempotencyKey)
      .maybeSingle();
    if (error) throwWebsiteReceiptError(input.channel);
    if (data?.application_id) {
      return hydrateReplayReceipt(input.institutionId, {
        id: data.id as string,
        result: data.result as string,
        reason: (data.reason as string | null) ?? null,
        applicant_id: (data.applicant_id as string | null) ?? null,
        application_id: data.application_id as string,
        payload: data.payload,
      });
    }
  }
  if (input.externalSubmissionId) {
    const { data, error } = await service
      .from("admission_application_intake_receipts")
      .select("id, result, reason, applicant_id, application_id, payload")
      .eq("institution_id", input.institutionId)
      .eq("channel", input.channel)
      .eq("external_submission_id", input.externalSubmissionId)
      .maybeSingle();
    if (error) throwWebsiteReceiptError(input.channel);
    if (data?.application_id) {
      return hydrateReplayReceipt(input.institutionId, {
        id: data.id as string,
        result: data.result as string,
        reason: (data.reason as string | null) ?? null,
        applicant_id: (data.applicant_id as string | null) ?? null,
        application_id: data.application_id as string,
        payload: data.payload,
      });
    }
  }
  return null;
}

export type IntakeReceiptSaveInput = {
  institutionId: string;
  channel: AdmissionApplicationIntakeChannel;
  /** Update this receipt row directly (inbox retry). */
  receiptId?: string | null;
  idempotencyKey?: string | null;
  externalSubmissionId?: string | null;
  payload?: Record<string, unknown> | null;
  result:
    | "CREATED"
    | "EXISTING_APPLICATION"
    | "NEEDS_REVIEW"
    | "INVALID"
    | "FAILED_MAPPING"
    | "AMBIGUOUS";
  reason?: string | null;
  applicantId?: string | null;
  applicationId?: string | null;
  formId?: string | null;
  formSubmissionId?: string | null;
  actorUserId?: string | null;
};

/**
 * Inserts or updates the intake receipt. Failure receipts (INVALID / FAILED_MAPPING /
 * AMBIGUOUS) are persisted so they appear in the intake inbox; a later successful
 * processing of the same submission updates the same row (idempotency keys are unique).
 * Never throws: receipts are an audit trail and must not break intake.
 */
export async function saveAdmissionApplicationIntakeReceipt(
  input: IntakeReceiptSaveInput,
): Promise<string | null> {
  const service = createServiceRoleClient();
  try {
    let existing: { id: string; result: string } | null = null;

    if (input.receiptId) {
      const { data, error } = await service
        .from("admission_application_intake_receipts")
        .select("id, result")
        .eq("id", input.receiptId)
        .eq("institution_id", input.institutionId)
        .maybeSingle();
      if (error) throwWebsiteReceiptError(input.channel);
      existing = (data as { id: string; result: string } | null) ?? null;
    }
    if (!existing && input.idempotencyKey) {
      const { data, error } = await service
        .from("admission_application_intake_receipts")
        .select("id, result")
        .eq("institution_id", input.institutionId)
        .eq("channel", input.channel)
        .eq("idempotency_key", input.idempotencyKey)
        .maybeSingle();
      if (error) throwWebsiteReceiptError(input.channel);
      existing = (data as { id: string; result: string } | null) ?? null;
    }
    if (!existing && input.externalSubmissionId) {
      const { data, error } = await service
        .from("admission_application_intake_receipts")
        .select("id, result")
        .eq("institution_id", input.institutionId)
        .eq("channel", input.channel)
        .eq("external_submission_id", input.externalSubmissionId)
        .maybeSingle();
      if (error) throwWebsiteReceiptError(input.channel);
      existing = (data as { id: string; result: string } | null) ?? null;
    }

    const isFailure = (OPEN_FAILURE_RESULTS as readonly string[]).includes(input.result);
    const wasFailure = existing
      ? (OPEN_FAILURE_RESULTS as readonly string[]).includes(existing.result)
      : false;

    // A replayed submission must never downgrade an already-processed receipt.
    if (existing && isFailure && !wasFailure) return existing.id;

    if (existing) {
      const patch: Record<string, unknown> = {
        result: input.result,
        reason: input.reason ?? null,
        applicant_id: input.applicantId ?? null,
        application_id: input.applicationId ?? null,
      };
      if (input.payload) patch.payload = input.payload;
      if (!isFailure && wasFailure) {
        patch.resolved_at = new Date().toISOString();
        patch.resolved_by = input.actorUserId ?? null;
      }
      const { error: updateError } = await service
        .from("admission_application_intake_receipts")
        .update(patch)
        .eq("id", existing.id)
        .eq("institution_id", input.institutionId);
      if (updateError) throwWebsiteReceiptError(input.channel);
      return existing.id;
    }

    const { data: inserted, error: insertError } = await service
      .from("admission_application_intake_receipts")
      .insert({
        institution_id: input.institutionId,
        channel: input.channel,
        external_submission_id: input.externalSubmissionId ?? null,
        idempotency_key: input.idempotencyKey ?? null,
        payload: input.payload ?? {},
        result: input.result,
        reason: input.reason ?? null,
        applicant_id: input.applicantId ?? null,
        application_id: input.applicationId ?? null,
        form_id: input.formId ?? null,
        form_submission_id: input.formSubmissionId ?? null,
      })
      .select("id")
      .maybeSingle();
    if (insertError || !inserted?.id) throwWebsiteReceiptError(input.channel);
    return (inserted?.id as string | undefined) ?? null;
  } catch {
    if (input.channel === "EXTERNAL_WEBSITE") {
      throw new AppError("INTERNAL_ERROR", "Unable to persist website application receipt. Retry with the same submission reference.");
    }
    return null;
  }
}

async function resolveOrCreateApplicant(input: {
  institutionId: string;
  applicantId?: string | null;
  firstName: string;
  middleName?: string | null;
  lastName: string;
  email: string | null;
  mobile: string;
  dateOfBirth?: string | null;
  actorUserId?: string | null;
  allowMissingEmail?: boolean;
}): Promise<{ id: string; placeholderEmail: boolean }> {
  const service = createServiceRoleClient();
  if (input.applicantId) {
    const { data } = await service
      .from("admission_applicants")
      .select("id, status")
      .eq("id", input.applicantId)
      .eq("institution_id", input.institutionId)
      .maybeSingle();
    if (!data) throw new AppError("NOT_FOUND", "Applicant was not found.");
    if (data.status !== "ACTIVE") {
      throw new AppError("VALIDATION_ERROR", "Archived applicants cannot receive new applications.");
    }
    return { id: data.id as string, placeholderEmail: false };
  }

  if (input.email) {
    const { data: byBoth } = await service
      .from("admission_applicants")
      .select("id")
      .eq("institution_id", input.institutionId)
      .eq("status", "ACTIVE")
      .ilike("email", input.email)
      .eq("mobile", input.mobile)
      .limit(1);
    if (byBoth?.[0]?.id) return { id: byBoth[0].id as string, placeholderEmail: false };

    // Unique email match covers legacy rows stored with non-canonical mobiles.
    const { data: byEmail } = await service
      .from("admission_applicants")
      .select("id")
      .eq("institution_id", input.institutionId)
      .eq("status", "ACTIVE")
      .ilike("email", input.email)
      .limit(2);
    if ((byEmail ?? []).length === 1) {
      return { id: byEmail![0]!.id as string, placeholderEmail: false };
    }
    if ((byEmail ?? []).length > 1) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Multiple applicant records match this email. Resolve in Applicants before continuing.",
      );
    }
  }

  const { data: byMobile } = await service
    .from("admission_applicants")
    .select("id")
    .eq("institution_id", input.institutionId)
    .eq("status", "ACTIVE")
    .eq("mobile", input.mobile)
    .limit(2);
  if ((byMobile ?? []).length === 1) {
    return { id: byMobile![0]!.id as string, placeholderEmail: false };
  }
  if ((byMobile ?? []).length > 1) {
    throw new AppError(
      "VALIDATION_ERROR",
      "Multiple applicant records match this mobile. Resolve in Applicants before continuing.",
    );
  }

  let createEmail = input.email;
  let placeholderEmail = false;
  if (!createEmail) {
    if (!input.allowMissingEmail) {
      throw new AppError("VALIDATION_ERROR", "MISSING_EMAIL");
    }
    createEmail = placeholderApplicantEmail(input.mobile);
    placeholderEmail = true;
  }

  const { data: created, error } = await service
    .from("admission_applicants")
    .insert({
      institution_id: input.institutionId,
      first_name: input.firstName.trim(),
      middle_name: input.middleName?.trim() || null,
      last_name: input.lastName.trim(),
      email: createEmail,
      mobile: input.mobile,
      date_of_birth: input.dateOfBirth || null,
      status: "ACTIVE",
      created_by: input.actorUserId ?? null,
      updated_by: input.actorUserId ?? null,
    })
    .select("id")
    .single();
  if (error || !created) {
    throw new AppError("INTERNAL_ERROR", "Unable to create applicant.");
  }
  return { id: created.id as string, placeholderEmail };
}

async function resolveAwardingUniversityId(input: {
  institutionId: string;
  offeringId: string;
  awardingUniversityId?: string | null;
}): Promise<string | null> {
  const service = createServiceRoleClient();
  const { data: mappings } = await service
    .from("admission_program_offering_universities")
    .select("awarding_university_id")
    .eq("institution_id", input.institutionId)
    .eq("admission_program_offering_id", input.offeringId)
    .eq("status", "ACTIVE");
  const universityIds = [...new Set((mappings ?? []).map((row) => row.awarding_university_id as string))];
  const activeUniversityIds = new Set<string>();
  if (universityIds.length > 0) {
    const { data: universities } = await service
      .from("admission_awarding_universities")
      .select("id, status")
      .eq("institution_id", input.institutionId)
      .eq("status", "ACTIVE")
      .in("id", universityIds);
    for (const row of universities ?? []) {
      activeUniversityIds.add(row.id as string);
    }
  }
  const active = (mappings ?? []).filter((row) =>
    activeUniversityIds.has(row.awarding_university_id as string),
  );
  if (input.awardingUniversityId) {
    const allowed = active.some(
      (row) => row.awarding_university_id === input.awardingUniversityId,
    );
    if (!allowed) {
      throw new AppError(
        "VALIDATION_ERROR",
        "Awarding university is not allowed for this programme offering.",
      );
    }
    return input.awardingUniversityId;
  }
  if (active.length === 1) {
    return active[0].awarding_university_id as string;
  }
  return null;
}

async function resolveApplicationIntakeScopeId(
  service: ReturnType<typeof createServiceRoleClient>,
  institutionId: string,
  actorUserId: string | null,
): Promise<string | null> {
  try {
    if (actorUserId) {
      const { data: user, error: userError } = await service
        .from("users")
        .select("data_class")
        .eq("id", actorUserId)
        .maybeSingle();
      if (userError || !user) return null;
      const dataClass = String((user as { data_class?: string | null }).data_class ?? "")
        .trim()
        .toUpperCase();
      if (dataClass === "TEST") {
        const { data: scopes } = await service
          .from("data_scopes")
          .select("id")
          .eq("institution_id", institutionId)
          .eq("kind", "TEST")
          .eq("owner_user_id", actorUserId)
          .limit(2);
        return Array.isArray(scopes) && scopes.length === 1 ? String(scopes[0]!.id) : null;
      }
      if (dataClass !== "REAL") return null;
    }
    const { data: scopes } = await service
      .from("data_scopes")
      .select("id")
      .eq("institution_id", institutionId)
      .eq("kind", "REAL")
      .limit(2);
    return Array.isArray(scopes) && scopes.length === 1 ? String(scopes[0]!.id) : null;
  } catch {
    return null;
  }
}

async function resolveOrCreateApplication(input: {
  institutionId: string;
  applicantId: string;
  offeringId: string;
  awardingUniversityId?: string | null;
  applicationId?: string | null;
  channel: AdmissionApplicationChannel;
  actorUserId?: string | null;
}): Promise<{
  id: string;
  application_number: string;
  status: string;
  application_channel: string | null;
  created: boolean;
}> {
  const service = createServiceRoleClient();
  if (input.applicationId) {
    const { data } = await service
      .from("admission_applications")
      .select("id, application_number, status, application_channel")
      .eq("id", input.applicationId)
      .eq("institution_id", input.institutionId)
      .maybeSingle();
    if (!data) throw new AppError("NOT_FOUND", "Application was not found.");
    return {
      id: data.id as string,
      application_number: data.application_number as string,
      status: data.status as string,
      application_channel: (data.application_channel as string | null) ?? null,
      created: false,
    };
  }

  const { data: active } = await service
    .from("admission_applications")
    .select("id, application_number, status, application_channel")
    .eq("institution_id", input.institutionId)
    .eq("applicant_id", input.applicantId)
    .eq("admission_program_offering_id", input.offeringId)
    .in("status", ["DRAFT", "SUBMITTED"])
    .maybeSingle();
  if (active) {
    if (!active.application_channel) {
      await service
        .from("admission_applications")
        .update({
          application_channel: input.channel,
          started_at: new Date().toISOString(),
        })
        .eq("id", active.id)
        .is("application_channel", null);
    }
    return {
      id: active.id as string,
      application_number: active.application_number as string,
      status: active.status as string,
      application_channel: (active.application_channel as string | null) ?? null,
      created: false,
    };
  }

  let applicationNumber = `ISSM-ADM-TMP-${Date.now()}`;
  try {
    const { data: number } = await service.rpc("admissions_next_application_number", {
      p_institution_id: input.institutionId,
    });
    if (typeof number === "string" && number) applicationNumber = number;
  } catch {
    // fallback
  }

  const awardingUniversityId = await resolveAwardingUniversityId({
    institutionId: input.institutionId,
    offeringId: input.offeringId,
    awardingUniversityId: input.awardingUniversityId,
  });

  const scopeId = await resolveApplicationIntakeScopeId(
    service,
    input.institutionId,
    input.actorUserId ?? null,
  );

  const now = new Date().toISOString();
  const baseInsert = {
    institution_id: input.institutionId,
    applicant_id: input.applicantId,
    admission_program_offering_id: input.offeringId,
    awarding_university_id: awardingUniversityId,
    application_number: applicationNumber,
    status: "DRAFT",
    started_at: now,
    application_channel: input.channel,
    created_by: input.actorUserId ?? null,
    updated_by: input.actorUserId ?? null,
  };
  let { data: created, error } = await service
    .from("admission_applications")
    .insert((scopeId ? { ...baseInsert, scope_id: scopeId } : baseInsert) as typeof baseInsert)
    .select("id, application_number, status, application_channel")
    .single();
  if (
    error &&
    scopeId &&
    (error.code === "PGRST204" || error.code === "42703" || /scope_id/i.test(error.message ?? ""))
  ) {
    ({ data: created, error } = await service
      .from("admission_applications")
      .insert(baseInsert)
      .select("id, application_number, status, application_channel")
      .single());
  }
  if (error || !created) {
    if (error?.code === "23505") {
      const { data: raced } = await service
        .from("admission_applications")
        .select("id, application_number, status, application_channel")
        .eq("institution_id", input.institutionId)
        .eq("applicant_id", input.applicantId)
        .eq("admission_program_offering_id", input.offeringId)
        .in("status", ["DRAFT", "SUBMITTED"])
        .maybeSingle();
      if (raced) {
        return {
          id: raced.id as string,
          application_number: raced.application_number as string,
          status: raced.status as string,
          application_channel: (raced.application_channel as string | null) ?? null,
          created: false,
        };
      }
    }
    throw new AppError("INTERNAL_ERROR", "Unable to create application.");
  }

  await emitEvent({
    institutionId: input.institutionId,
    eventType: "APPLICATION_CREATED",
    aggregateId: created.id as string,
    eventKey: `APPLICATION_CREATED:${created.id}`,
    payload: { application_channel: input.channel },
  });
  await emitEvent({
    institutionId: input.institutionId,
    eventType: "APPLICATION_STARTED",
    aggregateId: created.id as string,
    eventKey: `APPLICATION_STARTED:${created.id}`,
    payload: { application_channel: input.channel },
  });

  return {
    id: created.id as string,
    application_number: created.application_number as string,
    status: created.status as string,
    application_channel: (created.application_channel as string | null) ?? null,
    created: true,
  };
}

function normalizeNameToken(value: string | null | undefined): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/**
 * Safely links an existing open Lead to the Application when canonical mobile and
 * identity match without conflict.
 * - Never creates an artificial lead when none exists.
 * - Never overwrites lead acquisition source, owner, or student name.
 * - Never links if name or email conflicts with the existing lead.
 */
async function tryLinkMatchingOpenLeadToApplication(input: {
  institutionId: string;
  applicantId: string;
  applicationId: string;
  applicationNumber: string;
  firstName: string;
  lastName: string;
  mobile: string;
  email: string | null;
  actorUserId?: string | null;
}): Promise<{ linkedLeadId: string | null; linkedLeadNumber: string | null }> {
  const service = createServiceRoleClient();
  try {
    const { data: alreadyLinked } = await service
      .from("admission_leads")
      .select("id, lead_number")
      .eq("institution_id", input.institutionId)
      .is("deleted_at", null)
      .eq("converted_application_id", input.applicationId)
      .maybeSingle();
    if (alreadyLinked?.id) {
      return {
        linkedLeadId: alreadyLinked.id as string,
        linkedLeadNumber: (alreadyLinked.lead_number as string | null) ?? null,
      };
    }

    const { data: candidates } = await service
      .from("admission_leads")
      .select(
        "id, lead_number, first_name, middle_name, last_name, email, mobile, mobile_canonical, status, converted_application_id",
      )
      .eq("institution_id", input.institutionId)
      .is("deleted_at", null)
      .or(`mobile_canonical.eq.${input.mobile},mobile.eq.${input.mobile}`)
      .limit(5);

    const openStatuses = new Set(["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"]);
    const matchingOpen = (candidates ?? []).filter((row) => {
      const rowMobile = canonicalIntakeMobile(
        String(row.mobile_canonical ?? row.mobile ?? ""),
      );
      if (rowMobile !== input.mobile) return false;
      if (row.converted_application_id) return false;
      return openStatuses.has(String(row.status ?? ""));
    });

    if (matchingOpen.length !== 1) {
      return { linkedLeadId: null, linkedLeadNumber: null };
    }

    const candidate = matchingOpen[0]!;
    const leadFirst = normalizeNameToken(candidate.first_name as string);
    const leadLast = normalizeNameToken(candidate.last_name as string);
    const incomingFirst = normalizeNameToken(input.firstName);
    const incomingLast = normalizeNameToken(input.lastName);

    const leadFull = normalizeNameToken(
      [leadFirst, leadLast !== "-" ? leadLast : ""].filter(Boolean).join(" "),
    );
    const incomingFull = normalizeNameToken(
      [incomingFirst, incomingLast !== "-" ? incomingLast : ""].filter(Boolean).join(" "),
    );

    const firstMatches = Boolean(leadFirst && incomingFirst && leadFirst === incomingFirst);
    const fullMatches = Boolean(leadFull && incomingFull && leadFull === incomingFull);
    if (!firstMatches && !fullMatches) {
      return { linkedLeadId: null, linkedLeadNumber: null };
    }

    const leadEmail = normalizeIntakeEmail(candidate.email as string | null);
    const incomingEmail = normalizeIntakeEmail(input.email);
    if (leadEmail && incomingEmail && leadEmail !== incomingEmail) {
      return { linkedLeadId: null, linkedLeadNumber: null };
    }

    const previousLeadStatus = String(candidate.status);
    const now = new Date().toISOString();
    const { data: convertedLead, error: convertError } = await service
      .from("admission_leads")
      .update({
        status: "CONVERTED",
        converted_applicant_id: input.applicantId,
        converted_application_id: input.applicationId,
        converted_at: now,
        updated_by: input.actorUserId ?? null,
      })
      .eq("id", candidate.id as string)
      .eq("institution_id", input.institutionId)
      .in("status", ["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"])
      .is("converted_application_id", null)
      .select("id, lead_number")
      .maybeSingle();

    if (convertError || !convertedLead) {
      return { linkedLeadId: null, linkedLeadNumber: null };
    }

    try {
      await service.from("admission_lead_crm_events").insert({
        institution_id: input.institutionId,
        lead_id: convertedLead.id as string,
        event_type: "STATUS_CHANGED",
        from_value: previousLeadStatus,
        to_value: "CONVERTED",
        remarks: `Linked to paid application ${input.applicationNumber}`,
        performed_by: input.actorUserId ?? null,
      });
    } catch {
      // best-effort timeline log
    }

    return {
      linkedLeadId: convertedLead.id as string,
      linkedLeadNumber: (convertedLead.lead_number as string | null) ?? null,
    };
  } catch {
    return { linkedLeadId: null, linkedLeadNumber: null };
  }
}

/**
 * Canonical application intake for all channels.
 * Does NOT overwrite lead acquisition source / owner.
 */
export async function processAdmissionApplicationIntake(
  input: ProcessAdmissionApplicationIntakeInput,
): Promise<ProcessAdmissionApplicationIntakeResult> {
  requireConfigured();

  const firstName = input.firstName?.trim() ?? "";
  const lastName = input.lastName?.trim() ?? "";
  const mobile = canonicalIntakeMobile(input.mobile);
  const email = normalizeIntakeEmail(input.email);
  if (!firstName || !lastName || !mobile) {
    return {
      outcome: "INVALID",
      reason: "MISSING_IDENTITY",
      applicantId: null,
      applicationId: null,
      applicationNumber: null,
      applicationChannel: null,
      status: null,
      receiptId: null,
    };
  }
  if (!input.admissionProgramOfferingId) {
    return {
      outcome: "INVALID",
      reason: "MISSING_OFFERING",
      applicantId: null,
      applicationId: null,
      applicationNumber: null,
      applicationChannel: null,
      status: null,
      receiptId: null,
    };
  }

  const prior = await findExistingReceipt({
    institutionId: input.institutionId,
    channel: input.channel,
    idempotencyKey: input.idempotencyKey,
    externalSubmissionId: input.externalSubmissionId,
  });
  if (prior) return prior;

  const service = createServiceRoleClient();
  const { data: offering, error: offeringError } = await service
    .from("admission_program_offerings")
    .select("id, status, institution_id")
    .eq("id", input.admissionProgramOfferingId)
    .eq("institution_id", input.institutionId)
    .maybeSingle();
  if (offeringError) {
    const detail = offeringError.message ?? "";
    const permissionDenied =
      offeringError.code === "42501" || /permission denied/i.test(detail);
    if (permissionDenied) {
      throw new AppError(
        "INTERNAL_ERROR",
        "Programme offering lookup is unavailable. Contact an administrator.",
      );
    }
    throw new AppError("INTERNAL_ERROR");
  }
  if (!offering || offering.status !== "OPEN") {
    return {
      outcome: "INVALID",
      reason: "UNKNOWN_OR_CLOSED_OFFERING",
      applicantId: null,
      applicationId: null,
      applicationNumber: null,
      applicationChannel: null,
      status: null,
      receiptId: null,
    };
  }

  const applicationChannel = INTAKE_TO_APPLICATION_CHANNEL[input.channel];
  let applicantId: string;
  let placeholderEmail = false;
  try {
    const applicant = await resolveOrCreateApplicant({
      institutionId: input.institutionId,
      applicantId: input.applicantId,
      firstName,
      middleName: input.middleName,
      lastName,
      email,
      mobile,
      dateOfBirth: input.dateOfBirth,
      actorUserId: input.actorUserId,
      allowMissingEmail: input.allowMissingEmail,
    });
    applicantId = applicant.id;
    placeholderEmail = applicant.placeholderEmail;
  } catch (error) {
    if (error instanceof AppError && error.code === "VALIDATION_ERROR") {
      return {
        outcome: "INVALID",
        reason: error.safeMessage,
        applicantId: null,
        applicationId: null,
        applicationNumber: null,
        applicationChannel: null,
        status: null,
        receiptId: null,
      };
    }
    throw error;
  }

  const application = await resolveOrCreateApplication({
    institutionId: input.institutionId,
    applicantId,
    offeringId: input.admissionProgramOfferingId,
    awardingUniversityId: input.awardingUniversityId,
    applicationId: input.applicationId,
    channel: applicationChannel,
    actorUserId: input.actorUserId,
  });

  let status = application.status as ProcessAdmissionApplicationIntakeResult["status"];
  let outcome: ProcessAdmissionApplicationIntakeResult["outcome"] = application.created
    ? "CREATED"
    : "EXISTING_APPLICATION";

  if (input.submit && status === "DRAFT") {
    const now = new Date().toISOString();
    const { data: submitted, error } = await service
      .from("admission_applications")
      .update({
        status: "SUBMITTED",
        submitted_at: now,
        started_at: now,
        application_channel: application.application_channel ?? applicationChannel,
        updated_by: input.actorUserId ?? null,
      })
      .eq("id", application.id)
      .eq("institution_id", input.institutionId)
      .eq("status", "DRAFT")
      .select("id, status, application_channel")
      .single();
    if (!error && submitted) {
      status = "SUBMITTED";
      outcome = "SUBMITTED";
      await emitEvent({
        institutionId: input.institutionId,
        eventType: "APPLICATION_SUBMITTED",
        aggregateId: application.id,
        eventKey: `APPLICATION_SUBMITTED:${application.id}`,
        payload: { application_channel: applicationChannel, channel: input.channel },
      });
      try {
        const { maybeEmitDocumentsRequiredAfterSubmission } = await import(
          "@/server/services/admissions/document-requests"
        );
        await maybeEmitDocumentsRequiredAfterSubmission({
          institutionId: input.institutionId,
          applicationId: application.id,
        });
      } catch {
        // best-effort
      }
    }
  }

  const linkedLead = await tryLinkMatchingOpenLeadToApplication({
    institutionId: input.institutionId,
    applicantId,
    applicationId: application.id,
    applicationNumber: application.application_number,
    firstName,
    lastName,
    mobile,
    email,
    actorUserId: input.actorUserId,
  });

  const paymentVerified = Boolean(input.verifiedPayment?.verified);
  const paymentStatus: "PAID" | "UNVERIFIED" = paymentVerified ? "PAID" : "UNVERIFIED";
  const paymentReference = paymentVerified
    ? (input.verifiedPayment?.paymentReference ?? null)
    : null;

  if (paymentVerified) {
    await emitEvent({
      institutionId: input.institutionId,
      eventType: "APPLICATION_FEE_PAID",
      aggregateId: application.id,
      eventKey: `APPLICATION_FEE_PAID:${application.id}:${paymentReference ?? "VERIFIED"}`,
      payload: {
        application_channel: applicationChannel,
        gateway: input.verifiedPayment?.gateway ?? null,
        gateway_status_code: input.verifiedPayment?.gatewayStatusCode ?? null,
        amount_paid: input.verifiedPayment?.amountPaid ?? null,
        currency: input.verifiedPayment?.currency ?? "INR",
        payment_reference: paymentReference,
        bank_ref_no: input.verifiedPayment?.bankRefNo ?? null,
        application_ref: input.verifiedPayment?.applicationRef ?? null,
      },
    });
  }

  const enrichedPayload: Record<string, unknown> = {
    ...(input.payload ?? {}),
    _payment: {
      verified: paymentVerified,
      status: paymentStatus,
      gateway: input.verifiedPayment?.gateway ?? null,
      gateway_status_code: input.verifiedPayment?.gatewayStatusCode ?? null,
      amount_paid: paymentVerified ? (input.verifiedPayment?.amountPaid ?? null) : null,
      currency: input.verifiedPayment?.currency ?? "INR",
      payment_reference: paymentReference,
      bank_ref_no: paymentVerified ? (input.verifiedPayment?.bankRefNo ?? null) : null,
      application_ref: input.verifiedPayment?.applicationRef ?? null,
    },
    _linked_lead: {
      lead_id: linkedLead.linkedLeadId,
      lead_number: linkedLead.linkedLeadNumber,
    },
  };

  const reason = placeholderEmail ? "MISSING_EMAIL" : null;
  const receiptId = await saveAdmissionApplicationIntakeReceipt({
    institutionId: input.institutionId,
    channel: input.channel,
    receiptId: input.retryReceiptId,
    idempotencyKey: input.idempotencyKey,
    externalSubmissionId: input.externalSubmissionId,
    payload: enrichedPayload,
    result: placeholderEmail
      ? "NEEDS_REVIEW"
      : outcome === "EXISTING_APPLICATION"
        ? "EXISTING_APPLICATION"
        : "CREATED",
    reason,
    applicantId,
    applicationId: application.id,
    formId: input.formId,
    formSubmissionId: input.formSubmissionId,
    actorUserId: input.actorUserId,
  });

  return {
    outcome,
    reason,
    applicantId,
    applicationId: application.id,
    applicationNumber: application.application_number,
    applicationChannel,
    status,
    receiptId,
    linkedLeadId: linkedLead.linkedLeadId,
    linkedLeadNumber: linkedLead.linkedLeadNumber,
    paymentVerified,
    paymentStatus,
    paymentReference,
  };
}
