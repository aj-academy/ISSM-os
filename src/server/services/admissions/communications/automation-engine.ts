import "server-only";

import { logger } from "@/lib/logger/logger";
import type { AdmissionDomainEvent } from "@/server/services/admissions/domain-events";
import { createServiceRoleClient } from "@/server/db/service-role-client";
import { insertAutomationJobIdempotent } from "@/server/services/admissions/communications/jobs";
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

function conditionsMatch(conditions: Record<string, unknown>, event: AdmissionDomainEvent) {
  const entries = Object.entries(conditions ?? {});
  if (entries.length === 0) return true;
  const payload = event.payload ?? {};
  for (const [key, expected] of entries) {
    if (key === "aggregate_type") {
      if (event.aggregate_type !== expected) return false;
      continue;
    }
    if (payload[key] !== expected) return false;
  }
  return true;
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
  const applicationId =
    (typeof payload.application_id === "string" ? payload.application_id : null) ??
    (input.event.aggregate_type === "ADMISSION_APPLICATION" ? input.event.aggregate_id : null);
  const leadId = typeof payload.lead_id === "string" ? payload.lead_id : null;

  if (input.recipientType === "CUSTOM_EMAIL") {
    const email = typeof input.conditions.custom_email === "string" ? input.conditions.custom_email.trim() : "";
    if (!email || input.channel !== "EMAIL") return null;
    return { recipientKey: `custom:${email.toLowerCase()}`, address: email, leadId, applicationId };
  }

  if (input.recipientType === "LEAD") {
    const resolvedLeadId = leadId;
    if (!resolvedLeadId && applicationId) {
      const { data: app } = await service
        .from("admission_applications")
        .select("id, applicant_id")
        .eq("id", applicationId)
        .eq("institution_id", input.institutionId)
        .maybeSingle();
      if (app?.applicant_id) {
        // Prefer linked lead via conversion; fall through to applicant contact if none.
      }
    }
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
    const { data: applicant } = await service
      .from("admission_applicants")
      .select("id, mobile, email")
      .eq("id", applicantId)
      .eq("institution_id", input.institutionId)
      .maybeSingle();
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
    const { data: user } = await service
      .from("users")
      .select("id, email, full_name")
      .eq("id", assignedUserId)
      .maybeSingle();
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

  const matched = ((rules ?? []) as AdmissionAutomationRule[]).filter((rule) =>
    conditionsMatch(rule.conditions ?? {}, event),
  );

  let jobsCreated = 0;
  let jobsDuplicate = 0;
  let jobsSkipped = 0;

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
      delaySeconds: rule.delay_seconds,
      triggerSource: event.event_type === "REMINDER_DUE" ? "REMINDER" : "AUTOMATION",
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
