import "server-only";

import {
  findUnresolvedTemplateVariables,
  formatTemplateDateTime,
  isPermanentCommunicationFailure,
  isRetryableCommunicationFailure,
  renderTemplate,
  safeCommunicationErrorMessage,
} from "@/lib/admissions/communications/policy";
import { isDiagnosticCommunicationJob } from "@/lib/admissions/communications/email-diagnostics-policy";
import { isWhatsAppDiagnosticCommunicationJob } from "@/lib/admissions/communications/whatsapp-diagnostics-policy";
import { communicationDeliveryDecision } from "@/server/services/admissions/communications/delivery-scope";
import { emailCampaignIdFromJobKey } from "@/lib/admissions/communications/email-campaign-policy";
import { isManualStudentRecordJob } from "@/lib/admissions/manual-student-email-revalidation";
import { revalidateClaimedManualStudentEmail } from "@/server/services/admissions/communications/manual-student-email-revalidation";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { sendCommunicationEmail } from "@/server/services/admissions/communications/email-adapter";
import { assertRecipientMayReceiveEmail } from "@/server/services/email/consent-store";
import {
  createAdmissionCommunicationJobQueue,
  recordCommunicationAttempt,
  type AdmissionCommunicationJobClaimed,
} from "@/server/services/admissions/communications/jobs";
import {
  loadInstitutionApplicant,
  loadInstitutionUser,
  recipientKeyId,
  verifyInstitutionReferences,
} from "@/server/services/admissions/communications/scope";
import {
  WHATSAPP_CONVERSATION_ID_KEY,
  WHATSAPP_SESSION_BODY_KEY,
  WHATSAPP_SESSION_MEDIA_FILENAME_KEY,
  WHATSAPP_SESSION_MEDIA_LINK_KEY,
  WHATSAPP_SESSION_MEDIA_TYPE_KEY,
} from "@/lib/admissions/communications/whatsapp-inbox-policy";
import {
  sendWhatsAppSessionMedia,
  sendWhatsAppSessionText,
  sendWhatsAppTemplate,
} from "@/server/services/admissions/communications/whatsapp";
import { persistWhatsAppOutboundMessage } from "@/server/services/admissions/communications/whatsapp-outbound-persist";
import { evaluateWhatsAppQaDiagnosticOnlyOutbound } from "@/server/services/admissions/communications/whatsapp-qa-diagnostic-only";
import { loadCommunicationChannelSecrets } from "@/server/services/admissions/communications/channels";
import {
  parseWhatsAppChannelSecurityConfig,
  type WhatsAppSessionMediaType,
} from "@/lib/admissions/communications/whatsapp-security";
import {
  formatInterviewSchedule,
  interviewAccessInstruction,
  interviewIdFromInvitationKey,
  interviewModeLabel,
  safePersistedMeetingLink,
} from "@/lib/admissions/interview-invitation";
import { resolveConfiguredSupportEmail } from "@/lib/email/institution-branding-url";
import { listMissingRequiredDocuments } from "@/server/services/admissions/document-requests";
import type { AdmissionCommunicationTemplate } from "@/types/admissions";

type ServiceClient = ReturnType<typeof createServiceRoleClient>;
type JobQueue = ReturnType<typeof createAdmissionCommunicationJobQueue>;

export type CommunicationWorkerSummary = {
  claimed: number;
  sent: number;
  failed: number;
  skipped: number;
};

/** Diagnostic QA jobs never schedule automatic retries (max_attempts=1 + force terminal). */
async function failJob(
  queue: JobQueue,
  job: AdmissionCommunicationJobClaimed,
  failure: { retryable: boolean; category: string; message: string },
) {
  const retryable = isDiagnosticCommunicationJob(job) ? false : failure.retryable;
  return queue.fail(job, { ...failure, retryable });
}

async function loadTemplate(
  institutionId: string,
  templateId: string | null | undefined,
): Promise<AdmissionCommunicationTemplate | null> {
  if (!templateId) return null;
  const service = createServiceRoleClient();
  const { data } = await service
    .from("admission_communication_templates")
    .select("*")
    .eq("id", templateId)
    .eq("institution_id", institutionId)
    .maybeSingle();
  return (data as AdmissionCommunicationTemplate | null) ?? null;
}

/**
 * The job row is only trusted for its institution. Referenced lead,
 * application and recipient ids must all resolve inside that institution.
 */
export async function isJobWithinInstitution(
  service: ServiceClient,
  job: AdmissionCommunicationJobClaimed,
): Promise<boolean> {
  const scoped = await verifyInstitutionReferences(service, job.institution_id, {
    leadId: job.lead_id,
    applicationId: job.application_id,
  });
  if (!scoped) return false;
  if (job.recipient_key.startsWith("lead:")) {
    const keyLeadId = recipientKeyId(job.recipient_key, "lead");
    return Boolean(keyLeadId && job.lead_id && keyLeadId === job.lead_id);
  }
  if (job.recipient_key.startsWith("applicant:")) {
    const applicantId = recipientKeyId(job.recipient_key, "applicant");
    if (!applicantId) return false;
    return Boolean(await loadInstitutionApplicant(service, job.institution_id, applicantId));
  }
  if (job.recipient_key.startsWith("counsellor:")) {
    const userId = recipientKeyId(job.recipient_key, "counsellor");
    if (!userId) return false;
    return Boolean(await loadInstitutionUser(service, job.institution_id, userId));
  }
  return job.recipient_key.startsWith("custom:");
}

async function resolveDeliveryAddress(
  service: ServiceClient,
  job: AdmissionCommunicationJobClaimed,
): Promise<string | null> {
  if (job.recipient_key.startsWith("custom:")) {
    const email = job.recipient_key.slice("custom:".length).trim();
    return email || null;
  }
  // Prefer explicit TO row from manual composer recipient ledger when present.
  if ((job.custom_subject ?? "").trim() && (job.custom_body_text ?? "").trim()) {
    const { data: toRow } = await service
      .from("admission_communication_job_recipients")
      .select("address_normalized")
      .eq("institution_id", job.institution_id)
      .eq("job_id", job.id)
      .eq("kind", "TO")
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (toRow?.address_normalized) return String(toRow.address_normalized);
  }
  if (job.recipient_key.startsWith("wa:")) {
    const mobile = job.recipient_key.slice("wa:".length).trim();
    return mobile || null;
  }
  if (job.recipient_key.startsWith("lead:") && job.lead_id) {
    const { data: lead } = await service
      .from("admission_leads")
      .select("mobile, email")
      .eq("id", job.lead_id)
      .eq("institution_id", job.institution_id)
      .maybeSingle();
    if (!lead) return null;
    return job.channel === "WHATSAPP" ? lead.mobile : lead.email;
  }
  // Inbox session jobs may use bare lead UUID as recipient_key.
  if (job.channel === "WHATSAPP" && job.lead_id && !job.recipient_key.includes(":")) {
    const { data: lead } = await service
      .from("admission_leads")
      .select("mobile")
      .eq("id", job.lead_id)
      .eq("institution_id", job.institution_id)
      .maybeSingle();
    return (lead?.mobile as string | null) ?? null;
  }
  const applicantId = recipientKeyId(job.recipient_key, "applicant");
  if (applicantId) {
    const applicant = await loadInstitutionApplicant(service, job.institution_id, applicantId);
    if (!applicant) return null;
    return job.channel === "WHATSAPP" ? applicant.mobile : applicant.email;
  }
  const userId = recipientKeyId(job.recipient_key, "counsellor");
  if (userId) {
    const user = await loadInstitutionUser(service, job.institution_id, userId);
    return user?.email ?? null;
  }
  return null;
}

function isWhatsAppSessionJob(job: AdmissionCommunicationJobClaimed) {
  const overrides = (job.variable_overrides ?? {}) as Record<string, string>;
  return Boolean(
    overrides[WHATSAPP_SESSION_BODY_KEY] || overrides[WHATSAPP_SESSION_MEDIA_LINK_KEY],
  );
}

async function processWhatsAppSessionJob(
  job: AdmissionCommunicationJobClaimed,
  address: string,
) {
  const queue = createAdmissionCommunicationJobQueue();
  const service = createServiceRoleClient();
  const overrides = (job.variable_overrides ?? {}) as Record<string, string>;
  const conversationId = overrides[WHATSAPP_CONVERSATION_ID_KEY] ?? null;

  let windowExpires: string | null = null;
  if (conversationId) {
    const { data: conversation } = await service
      .from("admission_whatsapp_conversations")
      .select("service_window_expires_at, mobile_e164")
      .eq("id", conversationId)
      .eq("institution_id", job.institution_id)
      .maybeSingle();
    windowExpires = (conversation?.service_window_expires_at as string | null) ?? null;
  }

  const sessionBody = overrides[WHATSAPP_SESSION_BODY_KEY];
  const mediaLink = overrides[WHATSAPP_SESSION_MEDIA_LINK_KEY];
  let result;
  if (mediaLink) {
    const mediaType = (overrides[WHATSAPP_SESSION_MEDIA_TYPE_KEY] ??
      "document") as WhatsAppSessionMediaType;
    result = await sendWhatsAppSessionMedia({
      institutionId: job.institution_id,
      to: address,
      mediaType,
      link: mediaLink,
      filename: overrides[WHATSAPP_SESSION_MEDIA_FILENAME_KEY] ?? null,
      leadId: job.lead_id,
      customerServiceWindowExpiresAt: windowExpires,
    });
  } else {
    result = await sendWhatsAppSessionText({
      institutionId: job.institution_id,
      to: address,
      body: sessionBody ?? "",
      leadId: job.lead_id,
      customerServiceWindowExpiresAt: windowExpires,
    });
  }

  if (result.ok) {
    await recordCommunicationAttempt({
      institutionId: job.institution_id,
      jobId: job.id,
      attemptNumber: job.attempt_count,
      result: "SENT",
      providerMessageId: result.providerMessageId,
    });
    await queue.complete(job, { providerMessageId: result.providerMessageId });
    if (result.providerMessageId) {
      await service
        .from("admission_whatsapp_messages")
        .update({
          provider_message_id: result.providerMessageId,
          delivery_status: "SENT",
        })
        .eq("institution_id", job.institution_id)
        .eq("outbound_job_id", job.id);
    }
    return "sent" as const;
  }

  await recordCommunicationAttempt({
    institutionId: job.institution_id,
    jobId: job.id,
    attemptNumber: job.attempt_count,
    result: "FAILED",
    errorCategory: result.category,
    errorSummary: safeCommunicationErrorMessage(result.message),
  });
  const waRetryable =
    isRetryableCommunicationFailure(result.category) &&
    !isPermanentCommunicationFailure(result.category);
  await failJob(queue, job, {
    retryable: waRetryable,
    category: result.category,
    message: safeCommunicationErrorMessage(result.message),
  });
  await service
    .from("admission_whatsapp_messages")
    .update({ delivery_status: "FAILED" })
    .eq("institution_id", job.institution_id)
    .eq("outbound_job_id", job.id);
  await maybeAlertTerminalCommunicationFailure(job, {
    retryable: waRetryable,
    category: result.category,
  });
  return "failed" as const;
}

function personName(row: { first_name?: string | null; last_name?: string | null } | null) {
  if (!row) return null;
  const name = `${row.first_name ?? ""} ${row.last_name ?? ""}`.trim();
  return name || null;
}

function payloadString(payload: Record<string, unknown>, key: string) {
  const value = payload[key];
  return typeof value === "string" && value.trim() ? value : null;
}

/** True when a template references `{{key}}`; used to skip optional lookups. */
function referencesVariable(texts: Array<string | null | undefined> | undefined, key: string) {
  if (!texts) return false;
  const pattern = new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`);
  return texts.some((text) => pattern.test(String(text ?? "")));
}

/** Resolves every allowlisted template variable, strictly within `job.institution_id`. */
export async function buildTemplateVars(
  service: ServiceClient,
  job: AdmissionCommunicationJobClaimed,
  options: { templateTexts?: Array<string | null | undefined> } = {},
): Promise<Record<string, string | null>> {
  const inst = job.institution_id;
  const vars: Record<string, string | null> = {
    event_type: job.trigger_source,
    status: null,
  };

  const overrides =
    job.variable_overrides && typeof job.variable_overrides === "object"
      ? (job.variable_overrides as Record<string, unknown>)
      : {};
  const overrideKeys = new Set<string>();
  for (const [key, value] of Object.entries(overrides)) {
    if (typeof value === "string" && value.trim()) {
      vars[key] = value.trim();
      overrideKeys.add(key);
    }
  }

  const { data: institution } = await service
    .from("institutions")
    .select("name, timezone")
    .eq("id", inst)
    .maybeSingle();
  vars.institution_name = institution?.name ?? null;
  const timeZone = (institution?.timezone as string | null | undefined) ?? null;

  let payload: Record<string, unknown> = {};
  if (job.domain_event_id) {
    const { data: event } = await service
      .from("admission_domain_events")
      .select("event_type, payload")
      .eq("id", job.domain_event_id)
      .eq("institution_id", inst)
      .maybeSingle();
    if (event) {
      vars.event_type = event.event_type;
      payload = (event.payload as Record<string, unknown> | null) ?? {};
    }
  }
  if (!overrideKeys.has("status")) {
    vars.status = payloadString(payload, "status") ?? payloadString(payload, "decision");
  }
  vars.document_name =
    payloadString(payload, "document_name") ??
    payloadString(payload, "document_type_name") ??
    payloadString(payload, "document_type_code");
  // Applicant-visible rejection copy only — never internal reviewer notes.
  vars.rejection_reason =
    payloadString(payload, "applicant_visible_reason") ??
    payloadString(payload, "rejection_reason") ??
    payloadString(payload, "reason");
  const documentId = payloadString(payload, "document_id");
  if (documentId && (!vars.document_name || !vars.rejection_reason)) {
    const { data: docRow } = await service
      .from("admission_application_documents")
      .select("document_type_id, rejection_reason")
      .eq("id", documentId)
      .eq("institution_id", inst)
      .maybeSingle();
    if (docRow) {
      if (!vars.rejection_reason) {
        vars.rejection_reason = (docRow.rejection_reason as string | null) ?? null;
      }
      if (!vars.document_name && docRow.document_type_id) {
        const { data: docType } = await service
          .from("admission_document_types")
          .select("name, code")
          .eq("id", docRow.document_type_id)
          .eq("institution_id", inst)
          .maybeSingle();
        vars.document_name =
          (docType?.name as string | null) ?? (docType?.code as string | null) ?? null;
      }
    }
  } else if (!vars.document_name) {
    const documentTypeId = payloadString(payload, "document_type_id");
    if (documentTypeId) {
      const { data: docType } = await service
        .from("admission_document_types")
        .select("name, code")
        .eq("id", documentTypeId)
        .eq("institution_id", inst)
        .maybeSingle();
      vars.document_name = (docType?.name as string | null) ?? (docType?.code as string | null) ?? null;
    }
  }

  let programmeId: string | null = null;
  let counsellorUserId: string | null = null;

  if (job.lead_id) {
    const { data: lead } = await service
      .from("admission_leads")
      .select("first_name, last_name, programme_id, assigned_to_user_id")
      .eq("id", job.lead_id)
      .eq("institution_id", inst)
      .maybeSingle();
    if (lead) {
      vars.lead_name = personName(lead);
      programmeId = lead.programme_id ?? null;
      counsellorUserId = lead.assigned_to_user_id ?? null;
    }
  }

  if (job.application_id) {
    const { data: app } = await service
      .from("admission_applications")
      .select(
        "application_number, applicant_id, admission_program_offering_id, awarding_university_id",
      )
      .eq("id", job.application_id)
      .eq("institution_id", inst)
      .maybeSingle();
    if (app) {
      vars.application_number = app.application_number;
      if (app.awarding_university_id) {
        const { data: univ } = await service
          .from("admission_awarding_universities")
          .select("name, code")
          .eq("id", app.awarding_university_id)
          .eq("institution_id", inst)
          .maybeSingle();
        vars.awarding_university_name = (univ?.name as string | null) ?? null;
        vars.awarding_university_code = (univ?.code as string | null) ?? null;
      }
      if (app.applicant_id) {
        vars.applicant_name = personName(await loadInstitutionApplicant(service, inst, app.applicant_id));
      }
      if (app.admission_program_offering_id) {
        const { data: offering } = await service
          .from("admission_program_offerings")
          .select("programme_id, admission_intake_id")
          .eq("id", app.admission_program_offering_id)
          .eq("institution_id", inst)
          .maybeSingle();
        if (offering) {
          programmeId = offering.programme_id ?? programmeId;
          const { data: intake } = await service
            .from("admission_intakes")
            .select("name, admission_cycle_id")
            .eq("id", offering.admission_intake_id)
            .eq("institution_id", inst)
            .maybeSingle();
          if (intake) {
            vars.intake_name = intake.name;
            const { data: cycle } = await service
              .from("admission_cycles")
              .select("name")
              .eq("id", intake.admission_cycle_id)
              .eq("institution_id", inst)
              .maybeSingle();
            vars.cycle_name = cycle?.name ?? null;
          }
        }
      }

      vars.offer_number = payloadString(payload, "offer_number");
      if (!vars.offer_number) {
        const { data: offers } = await service
          .from("admission_offers")
          .select("offer_number")
          .eq("application_id", job.application_id)
          .eq("institution_id", inst)
          .in("status", ["ISSUED", "ACCEPTED"])
          .order("created_at", { ascending: false })
          .limit(1);
        vars.offer_number = offers?.[0]?.offer_number ?? null;
      }

      vars.admission_number = payloadString(payload, "admission_number");
      if (!vars.admission_number) {
        const { data: confirmation } = await service
          .from("admission_confirmations")
          .select("admission_number")
          .eq("application_id", job.application_id)
          .eq("institution_id", inst)
          .eq("status", "CONFIRMED")
          .maybeSingle();
        vars.admission_number = confirmation?.admission_number ?? null;
      }

      const interviewId =
        interviewIdFromInvitationKey(job.idempotency_key) ?? payloadString(payload, "interview_id");
      let interviewQuery = service
        .from("admission_interviews")
        .select("scheduled_at, mode, meeting_link, venue")
        .eq("application_id", job.application_id)
        .eq("institution_id", inst);
      interviewQuery = interviewId
        ? interviewQuery.eq("id", interviewId)
        : interviewQuery.eq("status", "SCHEDULED");
      const { data: interviews } = await interviewQuery
        .order("scheduled_at", { ascending: true })
        .limit(1);
      const interview = interviews?.[0];
      vars.interview_at = formatTemplateDateTime(interview?.scheduled_at ?? null, timeZone);
      if (interview) {
        const schedule = formatInterviewSchedule(interview.scheduled_at as string | null, timeZone);
        vars.interview_date = schedule?.interview_date ?? null;
        vars.interview_time = schedule?.interview_time ?? null;
        vars.interview_timezone = schedule?.interview_timezone ?? null;
        vars.interview_mode = interviewModeLabel(interview.mode as string | null);
        vars.interview_access = interviewAccessInstruction({
          mode: interview.mode as string | null,
          meetingLink: interview.meeting_link as string | null,
          venue: interview.venue as string | null,
        });
        vars.meeting_link = safePersistedMeetingLink({
          mode: interview.mode as string | null,
          meetingLink: interview.meeting_link as string | null,
        });
      }

      if (!overrideKeys.has("assessment_at")) {
      const attemptId = payloadString(payload, "assessment_attempt_id");
      const metAttemptId = payloadString(payload, "met_attempt_id");
      let attemptQuery = service
        .from("admission_assessment_attempts")
        .select("scheduled_at")
        .eq("application_id", job.application_id)
        .eq("institution_id", inst);
      attemptQuery = attemptId
        ? attemptQuery.eq("id", attemptId)
        : attemptQuery.eq("attempt_status", "SCHEDULED");
      // A MET reminder names its MET attempt; never borrow an unrelated Phase 5 attempt.
      if (!metAttemptId) {
        const { data: attempts } = await attemptQuery
          .order("scheduled_at", { ascending: true })
          .limit(1);
        vars.assessment_at = formatTemplateDateTime(attempts?.[0]?.scheduled_at ?? null, timeZone);
      }

      if (!vars.assessment_at && referencesVariable(options.templateTexts, "assessment_at")) {
        // MET attempts: window start (or issue time when available immediately).
        let metQuery = service
          .from("admission_met_attempts")
          .select("available_from, created_at")
          .eq("application_id", job.application_id)
          .eq("institution_id", inst);
        metQuery = metAttemptId ? metQuery.eq("id", metAttemptId) : metQuery.eq("status", "SCHEDULED");
        const { data: metAttempts } = await metQuery
          .order("created_at", { ascending: false })
          .limit(1);
        const met = metAttempts?.[0];
        vars.assessment_at = formatTemplateDateTime(
          (met?.available_from as string | null) ?? (met?.created_at as string | null) ?? null,
          timeZone,
        );
      }
      }

      if (referencesVariable(options.templateTexts, "missing_documents")) {
        const missingDocuments = await listMissingRequiredDocuments(service, inst, job.application_id);
        vars.missing_documents =
          missingDocuments.length > 0 ? missingDocuments.map((doc) => doc.name).join(", ") : null;
        if (
          !vars.documents_url &&
          referencesVariable(options.templateTexts, "documents_url") &&
          missingDocuments.length > 0
        ) {
          try {
            const { mintDocumentUploadAccessSystem } = await import(
              "@/server/services/admissions/document-upload-portal"
            );
            const access = await mintDocumentUploadAccessSystem({
              institutionId: inst,
              applicationId: job.application_id,
              documentTypeIds: missingDocuments.map((doc) => doc.documentTypeId),
            });
            vars.documents_url = access.documentsUrl;
          } catch {
            // leave unresolved → permanent fail (safer than exposing storage paths)
          }
        }
      }

      // Counselling / fee discussion schedule → reuse interview_at allowlisted slot.
      if (!vars.interview_at && referencesVariable(options.templateTexts, "interview_at")) {
        const counsellorDiscussionId = payloadString(payload, "counsellor_discussion_id");
        if (counsellorDiscussionId) {
          const { data: discussion } = await service
            .from("admission_counsellor_discussions")
            .select("scheduled_at")
            .eq("id", counsellorDiscussionId)
            .eq("institution_id", inst)
            .maybeSingle();
          vars.interview_at = formatTemplateDateTime(
            (discussion?.scheduled_at as string | null) ?? null,
            timeZone,
          );
        }
        const feeDiscussionId = payloadString(payload, "fee_discussion_id");
        if (!vars.interview_at && feeDiscussionId) {
          const { data: discussion } = await service
            .from("admission_fee_discussions")
            .select("scheduled_at")
            .eq("id", feeDiscussionId)
            .eq("institution_id", inst)
            .maybeSingle();
          vars.interview_at = formatTemplateDateTime(
            (discussion?.scheduled_at as string | null) ?? null,
            timeZone,
          );
        }
      }
    }
  }

  if (programmeId) {
    const { data: programme } = await service
      .from("programmes")
      .select("name")
      .eq("id", programmeId)
      .eq("institution_id", inst)
      .maybeSingle();
    vars.programme_name = programme?.name ?? null;
  }

  if (vars.meeting_link && !isSafePersistedOverride(vars.meeting_link)) {
    vars.meeting_link = null;
  }

  counsellorUserId = recipientKeyId(job.recipient_key, "counsellor") ?? counsellorUserId;
  if (counsellorUserId) {
    const counsellor = await loadInstitutionUser(service, inst, counsellorUserId);
    vars.counsellor_name = counsellor?.full_name ?? null;
  }

  // Resolve allowlisted support_email from verified env only — never invent contacts.
  if (!vars.support_email) {
    vars.support_email = resolveConfiguredSupportEmail();
  }

  return vars;
}

function isSafePersistedOverride(value: string | null | undefined) {
  return safePersistedMeetingLink({ mode: "ONLINE", meetingLink: value }) !== null;
}

function templateTexts(template: AdmissionCommunicationTemplate) {
  if (template.channel === "WHATSAPP") {
    return Object.values(template.variable_map ?? {}).map((key) => `{{${key}}}`);
  }
  return [template.subject, template.body_text, template.body_html];
}

/**
 * Staff alert only after the job is terminal FAILED (not on transient retry).
 * Never recurses: staff-ops-alert idempotency keys and alert markers are skipped.
 */
async function maybeAlertTerminalCommunicationFailure(
  job: AdmissionCommunicationJobClaimed,
  options: { retryable: boolean; category: string },
) {
  if (job.idempotency_key?.startsWith("staff-ops-alert:")) return;
  if (options.category === "STAFF_OPS_ALERT_SKIP") return;

  const service = createServiceRoleClient();
  const { data } = await service
    .from("admission_communication_jobs")
    .select("status, attempt_count, last_error_category")
    .eq("id", job.id)
    .eq("institution_id", job.institution_id)
    .maybeSingle();
  if (!data || data.status !== "FAILED") return;
  if (
    options.retryable &&
    data.last_error_category !== "ATTEMPTS_EXHAUSTED" &&
    data.last_error_category !== "PERMANENT_FAILURE"
  ) {
    return;
  }

  try {
    const { notifyStaffCommunicationJobTerminalFailure } = await import(
      "@/server/services/admissions/communications/staff-operational-alerts"
    );
    await notifyStaffCommunicationJobTerminalFailure({
      institutionId: job.institution_id,
      jobId: job.id,
      category: (data.last_error_category as string | null) ?? options.category,
      attemptCount: Number(data.attempt_count ?? job.attempt_count ?? 1),
    });
  } catch {
    // Never fail the worker because an alert failed; never recurse.
  }

  try {
    const { notifyAdmissionsOperationalFailure } = await import(
      "@/server/services/notifications/admissions-events"
    );
    const isWhatsApp = job.channel === "WHATSAPP";
    await notifyAdmissionsOperationalFailure({
      institutionId: job.institution_id,
      scopeId: (job as { scope_id?: string | null }).scope_id ?? null,
      eventType: isWhatsApp ? "WHATSAPP_DELIVERY_FAILURE" : "EMAIL_DELIVERY_FAILURE",
      sourceEntityType: "ADMISSION_COMMUNICATION_JOB",
      sourceEntityId: job.id,
      title: isWhatsApp ? "WhatsApp delivery failed" : "Email delivery failed",
      bodyText: isWhatsApp
        ? "An outbound WhatsApp message failed permanently. Open WhatsApp Ops to review."
        : "An outbound admissions email failed permanently. Open Email Center to review.",
      ctaPath: isWhatsApp
        ? "/admissions/communications/whatsapp-automation?tab=ops"
        : "/admissions/communications/email-campaigns",
      targetType: isWhatsApp ? "WHATSAPP_OPS" : "EMAIL_CENTER",
      cooldownKey: `${isWhatsApp ? "wa" : "email"}-fail:${job.institution_id}`,
    });
  } catch {
    // Never fail the worker because a notification failed.
  }
}

async function failPermanently(
  job: AdmissionCommunicationJobClaimed,
  category: "INVALID_DATA" | "CONFIG_ERROR",
  message: string,
) {
  const queue = createAdmissionCommunicationJobQueue();
  await recordCommunicationAttempt({
    institutionId: job.institution_id,
    jobId: job.id,
    attemptNumber: job.attempt_count,
    result: "FAILED",
    errorCategory: category,
    errorSummary: message,
  });
  await failJob(queue, job, { retryable: false, category, message });
  await maybeAlertTerminalCommunicationFailure(job, { retryable: false, category });
  return "failed" as const;
}

async function jobDeliveryDecision(
  service: ReturnType<typeof createServiceRoleClient>,
  job: AdmissionCommunicationJobClaimed,
) {
  return communicationDeliveryDecision(service, {
    creatorUserId: job.created_by_user_id ?? null,
    leadId: job.lead_id,
    applicationId: job.application_id,
    triggerSource: job.trigger_source,
    jobScopeId: (job as { scope_id?: string | null }).scope_id ?? null,
  });
}

async function processOneJob(job: AdmissionCommunicationJobClaimed) {
  const queue = createAdmissionCommunicationJobQueue();
  const service = createServiceRoleClient();

  if (!(await isJobWithinInstitution(service, job))) {
    return failPermanently(job, "INVALID_DATA", "Job references data outside its institution");
  }

  const delivery = await jobDeliveryDecision(service, job);
  if (!delivery.deliver) {
    return failPermanently(
      job,
      "INVALID_DATA",
      delivery.code === "TEST_SCOPE"
        ? "TEST scope cannot send live messages."
        : "Message scope is not verified.",
    );
  }

  if (isManualStudentRecordJob(job)) {
    const decision = await revalidateClaimedManualStudentEmail(service, job);
    if (!decision.dispatch) {
      const suppressed = await service.rpc("admissions_suppress_claimed_communication_job", {
        p_job_id: job.id,
        p_claim_token: job.claim_token,
        p_category: decision.category,
        p_message: decision.message,
      });
      if (!suppressed.error && suppressed.data === true) return "skipped" as const;
      return failPermanently(job, "INVALID_DATA", decision.message);
    }
  }

  const address = await resolveDeliveryAddress(service, job);
  if (!address) {
    return failPermanently(job, "INVALID_DATA", "Recipient address unavailable");
  }

  if (
    job.channel === "EMAIL" &&
    String(job.idempotency_key ?? "").startsWith("email-campaign:") &&
    !String(job.idempotency_key ?? "").startsWith("email-campaign-test:")
  ) {
    const consent = await assertRecipientMayReceiveEmail({
      institutionId: job.institution_id,
      messageClass: "PROMOTIONAL",
      email: address,
      leadId: job.lead_id,
    });
    if (!consent.ok) {
      return failPermanently(job, "INVALID_DATA", consent.reason);
    }
  }

  if (job.channel === "WHATSAPP" && isWhatsAppSessionJob(job)) {
    // Final worker boundary: session jobs never pass QA diagnostic-only mode.
    const { config } = await loadCommunicationChannelSecrets(job.institution_id, "WHATSAPP");
    const security = parseWhatsAppChannelSecurityConfig(config);
    const qaSessionGate = evaluateWhatsAppQaDiagnosticOnlyOutbound({
      isSessionMessage: true,
      triggerSource: job.trigger_source,
      templateCode: null,
      phoneNumberId: security.phoneNumberId,
      recipientMobile: address,
    });
    if (!qaSessionGate.allowed) {
      return failPermanently(job, "INVALID_DATA", qaSessionGate.message);
    }
    return processWhatsAppSessionJob(job, address);
  }

  const template = await loadTemplate(job.institution_id, job.template_id);
  if (!template || !template.active) {
    await recordCommunicationAttempt({
      institutionId: job.institution_id,
      jobId: job.id,
      attemptNumber: job.attempt_count,
      result: "SKIPPED",
      errorCategory: "CONFIG_ERROR",
      errorSummary: "Template missing or inactive",
    });
    await queue.complete(job, { skipped: true });
    return "skipped" as const;
  }

  const customSubject = (job.custom_subject ?? "").trim();
  const customBodyText = (job.custom_body_text ?? "").trim();
  const useCustomContent = customSubject.length > 0 && customBodyText.length > 0;

  const vars = await buildTemplateVars(service, job, { templateTexts: templateTexts(template) });
  if (!useCustomContent) {
    const unresolved = findUnresolvedTemplateVariables(templateTexts(template), vars);
    if (unresolved.length > 0) {
      return failPermanently(
        job,
        "INVALID_DATA",
        `Template variables unavailable for this recipient: ${unresolved.join(", ")}`,
      );
    }
  }

  if (job.channel === "WHATSAPP") {
    if (!template.whatsapp_template_name) {
      await failJob(queue, job, {
        retryable: false,
        category: "CONFIG_ERROR",
        message: "WhatsApp template name is not set",
      });
      return "failed" as const;
    }
    const diagnostic = isWhatsAppDiagnosticCommunicationJob(job);
    const { config } = await loadCommunicationChannelSecrets(job.institution_id, "WHATSAPP");
    const security = parseWhatsAppChannelSecurityConfig(config);
    // Final worker/send boundary: re-check allowlist + diagnostic-only constraints.
    const qaGate = evaluateWhatsAppQaDiagnosticOnlyOutbound({
      isSessionMessage: false,
      triggerSource: job.trigger_source,
      templateCode: template.code ?? null,
      phoneNumberId: security.phoneNumberId,
      recipientMobile: address,
    });
    if (!qaGate.allowed) {
      return failPermanently(job, "INVALID_DATA", qaGate.message);
    }
    const bodyParams = Object.values(template.variable_map ?? {})
      .map((key) => renderTemplate(`{{${key}}}`, vars))
      .filter(Boolean);
    const result = await sendWhatsAppTemplate({
      institutionId: job.institution_id,
      to: address,
      templateName: template.whatsapp_template_name,
      languageCode: template.whatsapp_language ?? "en",
      bodyParameters: bodyParams,
      leadId: job.lead_id,
      diagnosticExplicitConsent: diagnostic,
      consentStatus: diagnostic ? "GRANTED" : undefined,
      triggerSource: job.trigger_source,
      templateCode: template.code ?? null,
    });
    if (result.ok) {
      await recordCommunicationAttempt({
        institutionId: job.institution_id,
        jobId: job.id,
        attemptNumber: job.attempt_count,
        result: "SENT",
        providerMessageId: result.providerMessageId,
      });
      await queue.complete(job, { providerMessageId: result.providerMessageId });
      await persistWhatsAppOutboundMessage({
        service,
        institutionId: job.institution_id,
        conversationId:
          ((job.variable_overrides ?? {}) as Record<string, string>)[WHATSAPP_CONVERSATION_ID_KEY] ??
          null,
        leadId: job.lead_id,
        mobileE164: address,
        bodyText: template.name,
        messageType: "TEMPLATE",
        providerMessageId: result.providerMessageId,
        outboundJobId: job.id,
        deliveryStatus: "SENT",
        sentByUserId: job.created_by_user_id ?? null,
      });
      return "sent" as const;
    }
    await recordCommunicationAttempt({
      institutionId: job.institution_id,
      jobId: job.id,
      attemptNumber: job.attempt_count,
      result: "FAILED",
      errorCategory: result.category,
      errorSummary: safeCommunicationErrorMessage(result.message),
    });
    const waRetryable =
      isRetryableCommunicationFailure(result.category) &&
      !isPermanentCommunicationFailure(result.category);
    await failJob(queue, job, {
      retryable: waRetryable,
      category: result.category,
      message: safeCommunicationErrorMessage(result.message),
    });
    await maybeAlertTerminalCommunicationFailure(job, {
      retryable: isDiagnosticCommunicationJob(job) ? false : waRetryable,
      category: result.category,
    });
    return "failed" as const;
  }

  const cc: string[] = [];
  const bcc: string[] = [];
  if (useCustomContent) {
    const { data: recipientRows } = await service
      .from("admission_communication_job_recipients")
      .select("kind, address_normalized")
      .eq("institution_id", job.institution_id)
      .eq("job_id", job.id);
    for (const row of recipientRows ?? []) {
      const email = String(row.address_normalized ?? "").trim();
      if (!email) continue;
      if (row.kind === "CC") cc.push(email);
      if (row.kind === "BCC") bcc.push(email);
      if (row.kind === "TO" && email.toLowerCase() !== address.toLowerCase()) {
        // Extra To addresses beyond the primary delivery address travel as CC.
        cc.push(email);
      }
    }
  }

  const result = await sendCommunicationEmail({
    to: address,
    cc,
    bcc,
    template,
    vars,
    idempotencyKey: job.idempotency_key,
    customSubject: useCustomContent ? customSubject : null,
    customBodyText: useCustomContent ? customBodyText : null,
    customBodyHtml: useCustomContent ? (job.custom_body_html ?? null) : null,
  });
  if (result.ok) {
    await recordCommunicationAttempt({
      institutionId: job.institution_id,
      jobId: job.id,
      attemptNumber: job.attempt_count,
      result: "SENT",
      providerMessageId: result.providerMessageId,
    });
    await queue.complete(job, { providerMessageId: result.providerMessageId });
    return "sent" as const;
  }
  await recordCommunicationAttempt({
    institutionId: job.institution_id,
    jobId: job.id,
    attemptNumber: job.attempt_count,
    result: "FAILED",
    errorCategory: result.category,
    errorSummary: safeCommunicationErrorMessage(result.message),
  });
  const emailRetryable =
    isRetryableCommunicationFailure(result.category) &&
    !isPermanentCommunicationFailure(result.category);
  await failJob(queue, job, {
    retryable: emailRetryable,
    category: result.category,
    message: safeCommunicationErrorMessage(result.message),
  });
  await maybeAlertTerminalCommunicationFailure(job, {
    retryable: isDiagnosticCommunicationJob(job) ? false : emailRetryable,
    category: result.category,
  });
  return "failed" as const;
}

export async function processClaimedJobs(options: { limit?: number } = {}): Promise<CommunicationWorkerSummary> {
  try {
    const { drainQueuedEmailCampaigns } = await import(
      "@/server/services/admissions/communications/email-campaigns"
    );
    await drainQueuedEmailCampaigns(2);
    const { drainQueuedWhatsAppCampaigns } = await import(
      "@/server/services/admissions/communications/whatsapp-campaigns"
    );
    await drainQueuedWhatsAppCampaigns(2);
  } catch {
    // Campaign tables may be absent until the QA migration is applied.
  }
  const queue = createAdmissionCommunicationJobQueue();
  const claimed = await queue.claim({ limit: options.limit ?? 25 });
  let sent = 0;
  let failed = 0;
  let skipped = 0;
  const campaignIds = new Set<string>();
  for (const job of claimed) {
    const campaignId = emailCampaignIdFromJobKey(job.idempotency_key);
    if (campaignId) campaignIds.add(campaignId);
    try {
      const outcome = await processOneJob(job);
      if (outcome === "sent") sent += 1;
      else if (outcome === "skipped") skipped += 1;
      else failed += 1;
    } catch (error) {
      failed += 1;
      await failJob(queue, job, {
        retryable: true,
        category: "INTERNAL_ERROR",
        message: safeCommunicationErrorMessage(error instanceof Error ? error.message : "Worker error"),
      });
      await maybeAlertTerminalCommunicationFailure(job, {
        retryable: isDiagnosticCommunicationJob(job) ? false : true,
        category: "INTERNAL_ERROR",
      });
    }
  }
  if (campaignIds.size > 0) {
    try {
      const { reconcileEmailCampaignProgress } = await import(
        "@/server/services/admissions/communications/email-campaigns"
      );
      for (const campaignId of campaignIds) {
        await reconcileEmailCampaignProgress(campaignId);
      }
    } catch {
      // Campaign tables may be absent until the campaign migration is applied.
    }
  }
  return { claimed: claimed.length, sent, failed, skipped };
}
