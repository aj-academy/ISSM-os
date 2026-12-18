import "server-only";

import { logger } from "@/lib/logger/logger";
import { LEAD_CONVERSION_ACKNOWLEDGEMENT_RULE_KEY } from "@/lib/admissions/communications/default-automation-rules";
import {
  automationConditionsMatch,
  isValidCommunicationEmail,
} from "@/lib/admissions/communications/policy";
import type { AdmissionDomainEvent } from "@/server/services/admissions/domain-events";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { insertAutomationJobIdempotent } from "@/server/services/admissions/communications/jobs";
import {
  loadInstitutionApplicant,
  loadInstitutionUser,
  verifyInstitutionReferences,
} from "@/server/services/admissions/communications/scope";
import { assertRecipientMayReceiveEmail } from "@/server/services/email/consent-store";
import {
  cancelWhatsAppJourneysForLifecycleEvent,
  evaluateWhatsAppAutomationEnqueue,
} from "@/server/services/admissions/communications/whatsapp-journeys";
import type {
  AdmissionAutomationRule,
  AdmissionCommunicationChannel,
  AdmissionCommunicationRecipientType,
} from "@/types/admissions";

export type AutomationEngineResult = {
  matchedRules: number;
  jobsCreated: number;
  jobsDuplicate: number;
  jobsSkipped: number;
};

function ruleMatchesEvent(rule: AdmissionAutomationRule, event: AdmissionDomainEvent) {
  if (event.event_type === "REMINDER_DUE") {
    const reminderRuleId = event.payload?.rule_id;
    if (typeof reminderRuleId === "string" && reminderRuleId !== rule.id) return false;
  }
  return automationConditionsMatch(rule.conditions ?? {}, event);
}

function isStudentEmail(rule: AdmissionAutomationRule): boolean {
  return rule.channel === "EMAIL" && ["LEAD", "APPLICANT"].includes(rule.recipient_type);
}

async function resolveRecipient(input: {
  institutionId: string;
  recipientType: AdmissionCommunicationRecipientType;
  channel: AdmissionCommunicationChannel;
  event: AdmissionDomainEvent;
  conditions: Record<string, unknown>;
}): Promise<{ recipientKey: string; address: string; leadId: string | null; applicationId: string | null } | null> {
  const service = createServiceRoleClient();
  const payload = input.event.payload ?? {};
  const scoped = await verifyInstitutionReferences(service, input.institutionId, {
    leadId: typeof payload.lead_id === "string" ? payload.lead_id : null,
    applicationId:
      (typeof payload.application_id === "string" ? payload.application_id : null) ??
      (input.event.aggregate_type === "ADMISSION_APPLICATION" ? input.event.aggregate_id : null),
  });
  if (!scoped) {
    logger.warn("automation event references data outside its institution", {
      domainEventId: input.event.id,
    });
    return null;
  }
  const { leadId, applicationId } = scoped;

  if (input.recipientType === "CUSTOM_EMAIL") {
    const email = typeof input.conditions.custom_email === "string" ? input.conditions.custom_email.trim() : "";
    if (!email || input.channel !== "EMAIL" || !isValidCommunicationEmail(email)) return null;
    return { recipientKey: `custom:${email.toLowerCase()}`, address: email, leadId, applicationId };
  }

  if (input.recipientType === "LEAD") {
    const resolvedLeadId = leadId;
    if (resolvedLeadId) {
      const { data: lead } = await service
        .from("admission_leads")
        .select("id, mobile, email, assigned_to_user_id")
        .eq("id", resolvedLeadId)
        .eq("institution_id", input.institutionId)
        .maybeSingle();
      if (!lead) return null;
      if (input.channel === "WHATSAPP") {
        if (!lead.mobile) return null;
        return {
          recipientKey: `lead:${lead.id}:mobile`,
          address: lead.mobile,
          leadId: lead.id,
          applicationId,
        };
      }
      if (!lead.email) return null;
      return {
        recipientKey: `lead:${lead.id}:email`,
        address: lead.email,
        leadId: lead.id,
        applicationId,
      };
    }
  }

  if (input.recipientType === "APPLICANT" || (input.recipientType === "LEAD" && applicationId)) {
    let applicantId: string | null =
      typeof payload.applicant_id === "string" ? payload.applicant_id : null;
    if (!applicantId && applicationId) {
      const { data: app } = await service
        .from("admission_applications")
        .select("applicant_id")
        .eq("id", applicationId)
        .eq("institution_id", input.institutionId)
        .maybeSingle();
      applicantId = app?.applicant_id ?? null;
    }
    if (!applicantId) return null;
    const applicant = await loadInstitutionApplicant(service, input.institutionId, applicantId);
    if (!applicant) return null;
    if (input.channel === "WHATSAPP") {
      if (!applicant.mobile) return null;
      return {
        recipientKey: `applicant:${applicant.id}:mobile`,
        address: applicant.mobile,
        leadId,
        applicationId,
      };
    }
    if (!applicant.email) return null;
    return {
      recipientKey: `applicant:${applicant.id}:email`,
      address: applicant.email,
      leadId,
      applicationId,
    };
  }

  if (input.recipientType === "ASSIGNED_COUNSELLOR") {
    let assignedUserId: string | null =
      typeof payload.new_owner_user_id === "string" ? payload.new_owner_user_id : null;
    const resolvedLeadId = leadId;
    if (!assignedUserId && resolvedLeadId) {
      const { data: lead } = await service
        .from("admission_leads")
        .select("id, assigned_to_user_id")
        .eq("id", resolvedLeadId)
        .eq("institution_id", input.institutionId)
        .maybeSingle();
      assignedUserId = lead?.assigned_to_user_id ?? null;
    }
    if (!assignedUserId) return null;
    const user = await loadInstitutionUser(service, input.institutionId, assignedUserId);
    if (!user?.email || input.channel !== "EMAIL") return null;
    return {
      recipientKey: `counsellor:${user.id}`,
      address: user.email,
      leadId: resolvedLeadId,
      applicationId,
    };
  }

  return null;
}

/**
 * Process one claimed domain event into communication jobs.
 * Completing delivery is the communication worker's job — this only enqueues.
 */
export async function processDomainEvent(event: AdmissionDomainEvent): Promise<AutomationEngineResult> {
  const service = createServiceRoleClient();
  const { data: rules, error } = await service
    .from("admission_automation_rules")
    .select("*")
    .eq("institution_id", event.institution_id)
    .eq("event_type", event.event_type)
    .eq("enabled", true);
  if (error) {
    logger.error("processDomainEvent rules load failed", { code: error.code });
    throw new Error(`AUTOMATION_RULES_LOAD_FAILED:${error.code ?? "UNKNOWN"}`);
  }

  let matched = ((rules ?? []) as AdmissionAutomationRule[]).filter((rule) =>
    ruleMatchesEvent(rule, event),
  );
  const conversionAcknowledgement =
    event.event_type === "APPLICATION_CREATED" && event.payload?.converted_from_lead === true;

  if (event.event_type === "LEAD_CREATED") {
    matched = matched.filter((rule) => !isStudentEmail(rule));
  } else if (event.event_type === "APPLICATION_CREATED") {
    matched = matched.filter((rule) => {
      const isConversionRule =
        rule.conditions?.default_rule_key === LEAD_CONVERSION_ACKNOWLEDGEMENT_RULE_KEY;
      return conversionAcknowledgement && isStudentEmail(rule)
        ? isConversionRule && rule.recipient_type === "APPLICANT"
        : !isConversionRule;
    });
  } else if (
    event.event_type === "APPLICATION_STARTED" &&
    event.aggregate_type === "ADMISSION_APPLICATION" &&
    matched.some(isStudentEmail)
  ) {
    const { data: created, error: creationError } = await service
      .from("admission_domain_events")
      .select("payload")
      .eq("institution_id", event.institution_id)
      .eq("event_key", `APPLICATION_CREATED:${event.aggregate_id}`)
      .maybeSingle();
    if (creationError) throw new Error("APPLICATION_CREATION_EVENT_LOAD_FAILED");
    if (created?.payload?.converted_from_lead === true) {
      matched = matched.filter((rule) => !isStudentEmail(rule));
    }
  }

  let jobsCreated = 0;
  let jobsDuplicate = 0;
  let jobsSkipped = 0;

  // Lifecycle cancellations for WhatsApp journeys (stale reminders / withdrawn apps).
  const lifecycleLeadId =
    typeof event.payload?.lead_id === "string" ? event.payload.lead_id : null;
  await cancelWhatsAppJourneysForLifecycleEvent({
    institutionId: event.institution_id,
    leadId: lifecycleLeadId,
    eventType: event.event_type,
  });

  for (const rule of matched) {
    const recipient = await resolveRecipient({
      institutionId: event.institution_id,
      recipientType: rule.recipient_type,
      channel: rule.channel,
      event,
      conditions: rule.conditions ?? {},
    });
    if (!recipient) {
      jobsSkipped += 1;
      continue;
    }
    const isApplicationSubmittedStudentEmail =
      event.event_type === "APPLICATION_SUBMITTED" && isStudentEmail(rule);
    if (
      (conversionAcknowledgement || isApplicationSubmittedStudentEmail) &&
      isStudentEmail(rule) &&
      !recipient.applicationId
    ) {
      jobsSkipped += 1;
      continue;
    }
    // Automatic EMAIL to leads/applicants must honour consent ledger (same gate
    // as manual composer). Assigned-counsellor notifications are institution
    // staff addresses and are not suppressed by applicant consent revoke.
    if (rule.channel === "EMAIL" && rule.recipient_type !== "ASSIGNED_COUNSELLOR") {
      const consent = await assertRecipientMayReceiveEmail({
        institutionId: event.institution_id,
        messageClass: "TRANSACTIONAL",
        email: recipient.address,
        leadId: recipient.leadId,
        applicationId: recipient.applicationId,
      });
      if (!consent.ok) {
        jobsSkipped += 1;
        continue;
      }
    }

    let delaySeconds = rule.delay_seconds;
    if (rule.channel === "WHATSAPP") {
      const gate = await evaluateWhatsAppAutomationEnqueue({
        institutionId: event.institution_id,
        channel: "WHATSAPP",
        leadId: recipient.leadId,
        templateId: rule.template_id,
        ruleId: rule.id,
        conditions: rule.conditions ?? {},
        delaySeconds: rule.delay_seconds,
      });
      if (!gate.ok) {
        jobsSkipped += 1;
        continue;
      }
      delaySeconds = gate.delaySeconds;
    }
    const result = await insertAutomationJobIdempotent({
      institutionId: event.institution_id,
      domainEventId: event.id,
      ruleId: rule.id,
      templateId: rule.template_id,
      channel: rule.channel,
      recipientType: rule.recipient_type,
      recipientKey: recipient.recipientKey,
      recipientAddress: recipient.address,
      leadId: recipient.leadId,
      applicationId: recipient.applicationId,
      scopeId: event.scope_id ?? null,
      delaySeconds,
      triggerSource: event.event_type === "REMINDER_DUE" ? "REMINDER" : "AUTOMATION",
      ...(conversionAcknowledgement && isStudentEmail(rule) && recipient.applicationId
        ? { idempotencyKey: `application-conversion-acknowledgement:${recipient.applicationId}` }
        : isApplicationSubmittedStudentEmail && recipient.applicationId
          ? { idempotencyKey: `application-submitted-confirmation:${recipient.applicationId}` }
          : {}),
    });
    if (result === "created") jobsCreated += 1;
    else jobsDuplicate += 1;
  }

  return {
    matchedRules: matched.length,
    jobsCreated,
    jobsDuplicate,
    jobsSkipped,
  };
}
