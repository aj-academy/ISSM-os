/**
 * Default event → EMAIL automation rules (pure data).
 *
 * CRM conversions acknowledge APPLICATION_CREATED. Other submission workflows
 * use APPLICATION_SUBMITTED.
 *
 * Risky applicant-facing policies (selection scores, fee negotiation,
 * internal eligibility notes) are intentionally omitted.
 */
import type { AdmissionDefaultTemplateCode } from "@/lib/admissions/communications/default-templates";
import type { AdmissionDomainEventType } from "@/lib/admissions/domain-event-policy";

export type AdmissionDefaultAutomationRecipientType =
  | "APPLICANT"
  | "ASSIGNED_COUNSELLOR"
  | "LEAD";

export type AdmissionDefaultAutomationRule = {
  /** Stable install key — never rename without a migration-style bump. */
  key: string;
  name: string;
  eventType: AdmissionDomainEventType;
  templateCode: AdmissionDefaultTemplateCode;
  recipientType: AdmissionDefaultAutomationRecipientType;
  conditions?: Record<string, unknown>;
  delaySeconds?: number;
  /** Whether default seeding enables this rule. Unapproved or superseded rules stay false. */
  enabled?: boolean;
};

export const LEAD_CONVERSION_ACKNOWLEDGEMENT_RULE_KEY =
  "APPLICATION_CREATED:EMAIL:APPLICANT:LEAD_CONVERSION";

export const ADMISSION_DEFAULT_AUTOMATION_RULES: readonly AdmissionDefaultAutomationRule[] = [
  {
    key: "LEAD_ASSIGNED:EMAIL:ASSIGNED_COUNSELLOR",
    name: "Lead assigned — counsellor email",
    eventType: "LEAD_ASSIGNED",
    templateCode: "LEAD_ASSIGNED_COUNSELLOR",
    recipientType: "ASSIGNED_COUNSELLOR",
    enabled: false,
  },
  {
    key: LEAD_CONVERSION_ACKNOWLEDGEMENT_RULE_KEY,
    name: "Lead converted to application — applicant email",
    eventType: "APPLICATION_CREATED",
    templateCode: "APPLICATION_RECEIVED",
    recipientType: "APPLICANT",
    conditions: { converted_from_lead: true },
    enabled: false,
  },
  {
    key: "APPLICATION_SUBMITTED:EMAIL:APPLICANT",
    name: "Application submitted — applicant email",
    eventType: "APPLICATION_SUBMITTED",
    templateCode: "APPLICATION_SUBMITTED",
    recipientType: "APPLICANT",
  },
  {
    key: "APPLICATION_DOCUMENTS_REQUIRED:EMAIL:APPLICANT",
    name: "Documents required — applicant email",
    eventType: "APPLICATION_DOCUMENTS_REQUIRED",
    templateCode: "DOCUMENTS_REQUIRED",
    recipientType: "APPLICANT",
  },
  {
    key: "DOCUMENT_REJECTED:EMAIL:APPLICANT",
    name: "Document rejected — re-upload email",
    eventType: "DOCUMENT_REJECTED",
    templateCode: "DOCUMENT_REUPLOAD_REQUIRED",
    recipientType: "APPLICANT",
  },
  {
    key: "DOCUMENT_REUPLOAD_REQUIRED:EMAIL:APPLICANT",
    name: "Document re-upload required — applicant email",
    eventType: "DOCUMENT_REUPLOAD_REQUIRED",
    templateCode: "DOCUMENT_REUPLOAD_REQUIRED",
    recipientType: "APPLICANT",
  },
  {
    key: "COUNSELLOR_DISCUSSION_SCHEDULED:EMAIL:APPLICANT",
    name: "Counsellor discussion scheduled — applicant email",
    eventType: "COUNSELLOR_DISCUSSION_SCHEDULED",
    templateCode: "COUNSELLING_SCHEDULED",
    recipientType: "APPLICANT",
  },
  {
    key: "COUNSELLOR_DISCUSSION_RESCHEDULED:EMAIL:APPLICANT",
    name: "Counsellor discussion rescheduled — applicant email",
    eventType: "COUNSELLOR_DISCUSSION_RESCHEDULED",
    templateCode: "COUNSELLING_SCHEDULED",
    recipientType: "APPLICANT",
  },
  {
    key: "FEE_DISCUSSION_SCHEDULED:EMAIL:APPLICANT",
    name: "Fee discussion scheduled — applicant email",
    eventType: "FEE_DISCUSSION_SCHEDULED",
    templateCode: "FEE_DISCUSSION_SCHEDULED",
    recipientType: "APPLICANT",
  },
  {
    key: "FEE_DISCUSSION_RESCHEDULED:EMAIL:APPLICANT",
    name: "Fee discussion rescheduled — applicant email",
    eventType: "FEE_DISCUSSION_RESCHEDULED",
    templateCode: "FEE_DISCUSSION_SCHEDULED",
    recipientType: "APPLICANT",
  },
  {
    key: "OFFER_ISSUED:EMAIL:APPLICANT",
    name: "Offer issued — applicant email",
    eventType: "OFFER_ISSUED",
    templateCode: "OFFER_ISSUED",
    recipientType: "APPLICANT",
  },
  {
    key: "OFFER_ACCEPTED:EMAIL:APPLICANT:CONFIRMATION_PENDING",
    name: "Offer accepted — confirmation pending notice",
    eventType: "OFFER_ACCEPTED",
    templateCode: "ADMISSION_CONFIRMATION_PENDING",
    recipientType: "APPLICANT",
  },
  {
    key: "ADMISSION_CONFIRMED:EMAIL:APPLICANT",
    name: "Admission confirmed — applicant email",
    eventType: "ADMISSION_CONFIRMED",
    templateCode: "ADMISSION_CONFIRMED",
    recipientType: "APPLICANT",
  },
  {
    key: "STUDENT_HANDOVER_COMPLETED:EMAIL:APPLICANT",
    name: "Student handover completed — onboarding email",
    eventType: "STUDENT_HANDOVER_COMPLETED",
    templateCode: "STUDENT_ONBOARDING",
    recipientType: "APPLICANT",
  },
] as const;

export function missingDefaultAutomationRules(existingKeys: ReadonlySet<string> | readonly string[]) {
  const have = existingKeys instanceof Set ? existingKeys : new Set(existingKeys);
  return ADMISSION_DEFAULT_AUTOMATION_RULES.filter((rule) => !have.has(rule.key));
}
