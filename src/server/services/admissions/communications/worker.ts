import "server-only";

import {
  findUnresolvedTemplateVariables,
  formatTemplateDateTime,
  isPermanentCommunicationFailure,
  isRetryableCommunicationFailure,
  renderTemplate,
  safeCommunicationErrorMessage,
} from "@/lib/admissions/communications/policy";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { sendCommunicationEmail } from "@/server/services/admissions/communications/email-adapter";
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
import { sendWhatsAppTemplate } from "@/server/services/admissions/communications/whatsapp";
import { listMissingRequiredDocuments } from "@/server/services/admissions/document-requests";
import type { AdmissionCommunicationTemplate } from "@/types/admissions";

type ServiceClient = ReturnType<typeof createServiceRoleClient>;

export type CommunicationWorkerSummary = {
  claimed: number;
  sent: number;
  failed: number;
  skipped: number;
};

async function loadTemplate(
  institutionId: string,
  templateId: string,
): Promise<AdmissionCommunicationTemplate | null> {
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
  for (const [key, value] of Object.entries(overrides)) {
    if (typeof value === "string" && value.trim()) {
      vars[key] = value.trim();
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
  vars.status = payloadString(payload, "status") ?? payloadString(payload, "decision");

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
      .select("application_number, applicant_id, admission_program_offering_id")
      .eq("id", job.application_id)
      .eq("institution_id", inst)
      .maybeSingle();
    if (app) {
      vars.application_number = app.application_number;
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

      const interviewId = payloadString(payload, "interview_id");
      let interviewQuery = service
        .from("admission_interviews")
        .select("scheduled_at")
        .eq("application_id", job.application_id)
        .eq("institution_id", inst);
      interviewQuery = interviewId
        ? interviewQuery.eq("id", interviewId)
        : interviewQuery.eq("status", "SCHEDULED");
      const { data: interviews } = await interviewQuery
        .order("scheduled_at", { ascending: true })
        .limit(1);
      vars.interview_at = formatTemplateDateTime(interviews?.[0]?.scheduled_at ?? null, timeZone);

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

      if (referencesVariable(options.templateTexts, "missing_documents")) {
        const missingDocuments = await listMissingRequiredDocuments(service, inst, job.application_id);
        vars.missing_documents =
          missingDocuments.length > 0 ? missingDocuments.map((doc) => doc.name).join(", ") : null;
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

  counsellorUserId = recipientKeyId(job.recipient_key, "counsellor") ?? counsellorUserId;
  if (counsellorUserId) {
    const counsellor = await loadInstitutionUser(service, inst, counsellorUserId);
    vars.counsellor_name = counsellor?.full_name ?? null;
  }

  return vars;
}

function templateTexts(template: AdmissionCommunicationTemplate) {
  if (template.channel === "WHATSAPP") {
    return Object.values(template.variable_map ?? {}).map((key) => `{{${key}}}`);
  }
  return [template.subject, template.body_text, template.body_html];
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
  await queue.fail(job, { retryable: false, category, message });
  return "failed" as const;
}

async function processOneJob(job: AdmissionCommunicationJobClaimed) {
  const queue = createAdmissionCommunicationJobQueue();
  const service = createServiceRoleClient();

  if (!(await isJobWithinInstitution(service, job))) {
    return failPermanently(job, "INVALID_DATA", "Job references data outside its institution");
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

  const address = await resolveDeliveryAddress(service, job);
  if (!address) {
    return failPermanently(job, "INVALID_DATA", "Recipient address unavailable");
  }

  const vars = await buildTemplateVars(service, job, { templateTexts: templateTexts(template) });
  const unresolved = findUnresolvedTemplateVariables(templateTexts(template), vars);
  if (unresolved.length > 0) {
    return failPermanently(
      job,
      "INVALID_DATA",
      `Template variables unavailable for this recipient: ${unresolved.join(", ")}`,
    );
  }

  if (job.channel === "WHATSAPP") {
    if (!template.whatsapp_template_name) {
      await queue.fail(job, {
        retryable: false,
        category: "CONFIG_ERROR",
        message: "WhatsApp template name is not set",
      });
      return "failed" as const;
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
    await queue.fail(job, {
      retryable:
        isRetryableCommunicationFailure(result.category) &&
        !isPermanentCommunicationFailure(result.category),
      category: result.category,
      message: safeCommunicationErrorMessage(result.message),
    });
    return "failed" as const;
  }

  const result = await sendCommunicationEmail({
    to: address,
    template,
    vars,
    idempotencyKey: job.idempotency_key,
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
  await queue.fail(job, {
    retryable:
      isRetryableCommunicationFailure(result.category) &&
      !isPermanentCommunicationFailure(result.category),
    category: result.category,
    message: safeCommunicationErrorMessage(result.message),
  });
  return "failed" as const;
}

export async function processClaimedJobs(options: { limit?: number } = {}): Promise<CommunicationWorkerSummary> {
  const queue = createAdmissionCommunicationJobQueue();
  const claimed = await queue.claim({ limit: options.limit ?? 25 });
  let sent = 0;
  let failed = 0;
  let skipped = 0;
  for (const job of claimed) {
    try {
      const outcome = await processOneJob(job);
      if (outcome === "sent") sent += 1;
      else if (outcome === "skipped") skipped += 1;
      else failed += 1;
    } catch (error) {
      failed += 1;
      await queue.fail(job, {
        retryable: true,
        category: "INTERNAL_ERROR",
        message: safeCommunicationErrorMessage(error instanceof Error ? error.message : "Worker error"),
      });
    }
  }
  return { claimed: claimed.length, sent, failed, skipped };
}
