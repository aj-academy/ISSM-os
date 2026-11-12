/**
 * Default admissions communication templates (pure data).
 *
 * Only variables in ADMISSION_TEMPLATE_VARIABLE_ALLOWLIST may be used, and each
 * template sticks to variables the worker can resolve for its recipient
 * (unresolved variables fail the job permanently).
 *
 * Secret links (MET / apply tokens) are never persisted, so no template can
 * embed them; wording tells the student the secure link is shared separately.
 */
import { findUnknownTemplateVariables } from "@/lib/admissions/domain-event-policy";

export const ADMISSION_DEFAULT_TEMPLATE_CODES = [
  "APPLICATION_RECEIVED",
  "APPLICATION_SUBMITTED",
  "DOCUMENTS_REQUIRED",
  "DOCUMENT_REUPLOAD_REQUIRED",
  "ELIGIBILITY_UPDATE",
  "MET_INVITATION",
  "MET_REMINDER",
  "ASSESSMENT_SUBMITTED",
  "INTERVIEW_INVITATION_STUDENT",
  "INTERVIEW_ASSIGNMENT_PANEL",
  "INTERVIEW_REMINDER",
  "COUNSELLING_SCHEDULED",
  "COUNSELLING_REMINDER",
  "FEE_DISCUSSION_SCHEDULED",
  "FEE_DISCUSSION_REMINDER",
  "SELECTION_UPDATE",
  "OFFER_ISSUED",
  "OFFER_EXPIRY_REMINDER",
  "ADMISSION_CONFIRMATION_PENDING",
  "ADMISSION_CONFIRMED",
  "STUDENT_ONBOARDING",
  "LEAD_ASSIGNED_COUNSELLOR",
  "ENQUIRY_ACKNOWLEDGEMENT",
  "MANUAL_CUSTOM_EMAIL",
  /** Explicit SMTP/provider acceptance diagnostic — allowlisted recipients only. */
  "SMTP_LIVE_QA",
] as const;
export type AdmissionDefaultTemplateCode = (typeof ADMISSION_DEFAULT_TEMPLATE_CODES)[number];

export type AdmissionDefaultTemplate = {
  code: AdmissionDefaultTemplateCode;
  name: string;
  subject: string;
  bodyText: string;
};

const SIGN_OFF = "\n\nRegards,\n{{institution_name}} Admissions";

/** Exact shipped invitation text. Only an unchanged copy of one of these may be upgraded. */
export const SHIPPED_INTERVIEW_INVITATION_HISTORY = [
  {
    subject: "Round 2 — Personal Interview Scheduled | {{application_number}}",
    bodyText:
      "Dear {{applicant_name}},\n\nYour Round 2 — Personal Interview for {{programme_name}} (application {{application_number}}) is scheduled for {{interview_at}}. The admissions team will share venue or meeting details with you. Please be available on time." +
      SIGN_OFF,
  },
] as const;

const INTERVIEW_INVITATION_SUBJECT = "Round 2 — Personal Interview Scheduled | {{application_number}}";
const INTERVIEW_INVITATION_BODY =
  "Dear {{applicant_name}},\n\nYour Round 2 — Personal Interview for {{programme_name}} (application {{application_number}}) at {{institution_name}} is scheduled.\n\nDate: {{interview_date}}\nTime: {{interview_time}}\nTimezone: {{interview_timezone}}\nMode: {{interview_mode}}\n\n{{interview_access}}\n\nPlease be available on time." +
  SIGN_OFF;

export function replacementForShippedInterviewInvitation(current: {
  subject: string | null;
  bodyText: string | null;
  bodyHtml?: string | null;
}) {
  if ((current.bodyHtml ?? "").trim()) return null;
  const subject = current.subject ?? "";
  const bodyText = current.bodyText ?? "";
  const matchesHistory = SHIPPED_INTERVIEW_INVITATION_HISTORY.some(
    (item) => item.subject === subject && item.bodyText === bodyText,
  );
  if (!matchesHistory) return null;
  if (subject === INTERVIEW_INVITATION_SUBJECT && bodyText === INTERVIEW_INVITATION_BODY) return null;
  return { subject: INTERVIEW_INVITATION_SUBJECT, bodyText: INTERVIEW_INVITATION_BODY };
}

export const ADMISSION_DEFAULT_TEMPLATES: readonly AdmissionDefaultTemplate[] = [
  {
    code: "APPLICATION_RECEIVED",
    name: "Application Received",
    subject: "Application Received — {{application_number}}",
    bodyText:
      "Dear {{applicant_name}},\n\nThank you for applying to {{institution_name}}.\n\nWe have successfully received your application.\n\nApplication Number: {{application_number}}\nProgramme: {{programme_name}}\nAdmission Cycle: {{cycle_name}}\n\nOur Admissions Team will contact you regarding the next step." +
      SIGN_OFF,
  },
  {
    code: "APPLICATION_SUBMITTED",
    name: "Application Submitted",
    subject: "Application {{application_number}} submitted",
    bodyText:
      "Dear {{applicant_name}},\n\nYour application {{application_number}} for {{programme_name}} has been submitted successfully. Please keep this number for future reference." +
      SIGN_OFF,
  },
  {
    code: "DOCUMENTS_REQUIRED",
    name: "Documents Required",
    subject: "Action Required — Complete Your Admission Documents",
    bodyText:
      "Dear {{applicant_name}},\n\nTo continue processing application {{application_number}} for {{programme_name}}, please submit the following documents: {{missing_documents}}.\n\nUpload them securely using your personal link:\n{{documents_url}}\n\nDo not forward this link. It is unique to you and expires." +
      SIGN_OFF,
  },
  {
    code: "DOCUMENT_REUPLOAD_REQUIRED",
    name: "Document Re-upload Required",
    subject: "Document Re-upload Required — ISSM Admissions",
    bodyText:
      "Dear {{applicant_name}},\n\nA document for application {{application_number}} needs to be re-uploaded.\n\nDocument: {{document_name}}\nReason: {{rejection_reason}}\n\nPlease upload a corrected copy using your secure personal link:\n{{documents_url}}\n\nDo not forward this link." +
      SIGN_OFF,
  },
  {
    code: "ELIGIBILITY_UPDATE",
    name: "Eligibility Update",
    subject: "Eligibility update for application {{application_number}}",
    bodyText:
      "Dear {{applicant_name}},\n\nThe eligibility review for application {{application_number}} ({{programme_name}}) has been updated. Current status: {{status}}." +
      SIGN_OFF,
  },
  {
    code: "MET_INVITATION",
    name: "MET Invitation",
    subject: "Round 1 — MET Scheduled | {{application_number}}",
    bodyText:
      "Dear {{applicant_name}},\n\nYour Round 1 — Management Entrance Test (MET) has been scheduled for {{programme_name}}.\n\nAvailable from: {{assessment_at}}\nApplication Number: {{application_number}}\n\nOpen your secure personal test link:\n{{assessment_url}}\n\nDo not forward this link. It is unique to you and expires. Please be ready at least 10 minutes before the scheduled time." +
      SIGN_OFF,
  },
  {
    code: "ASSESSMENT_SUBMITTED",
    name: "Assessment Submitted",
    subject: "Your Admission Assessment Has Been Submitted Successfully",
    bodyText:
      "Dear {{applicant_name}},\n\nYour admission assessment has been successfully submitted.\n\nAssessment: {{assessment_name}}\n\nSubmission Date: {{assessment_at}}\n\nStatus: Submitted Successfully\n\nOur Admissions Team will review your assessment and contact you regarding the next steps.\n\nThank you,\n{{institution_name}} Admissions Team",
  },
  {
    code: "MET_REMINDER",
    name: "MET Reminder",
    subject: "Reminder: Round 1 MET for application {{application_number}}",
    bodyText:
      "Dear {{applicant_name}},\n\nThis is a reminder about your Round 1 — Management Entrance Test (MET) for {{programme_name}}, scheduled from {{assessment_at}}. Please use the secure link shared with you by the admissions team." +
      SIGN_OFF,
  },
  {
    code: "INTERVIEW_INVITATION_STUDENT",
    name: "Interview Invitation (Student)",
    subject: INTERVIEW_INVITATION_SUBJECT,
    bodyText: INTERVIEW_INVITATION_BODY,
  },
  {
    code: "INTERVIEW_ASSIGNMENT_PANEL",
    name: "Interview Assignment (Panel)",
    subject: "Interview assignment: {{applicant_name}} ({{application_number}})",
    bodyText:
      "Hello,\n\nYou have been assigned to the interview panel for {{applicant_name}} (application {{application_number}}, {{programme_name}}). The interview is scheduled for {{interview_at}}. Please open the interview in the Admissions workspace to review details and submit your evaluation." +
      SIGN_OFF,
  },
  {
    code: "INTERVIEW_REMINDER",
    name: "Interview Reminder",
    subject: "Reminder: Round 2 interview on {{interview_at}}",
    bodyText:
      "Dear {{applicant_name}},\n\nThis is a reminder that your Round 2 — Personal Interview for {{programme_name}} (application {{application_number}}) is scheduled for {{interview_at}}." +
      SIGN_OFF,
  },
  {
    code: "COUNSELLING_SCHEDULED",
    name: "Counsellor Discussion Scheduled",
    subject: "Round 3 — Counsellor Discussion Scheduled | {{application_number}}",
    bodyText:
      "Dear {{applicant_name}},\n\nYour Round 3 — Counsellor Discussion for {{programme_name}} (application {{application_number}}) has been scheduled for {{interview_at}}.\n\nThis session will help us understand your programme preference, career goals and admission requirements.\n\nPlease contact Admissions if you need to reschedule." +
      SIGN_OFF,
  },
  {
    code: "COUNSELLING_REMINDER",
    name: "Counsellor Discussion Reminder",
    subject: "Reminder: Round 3 Counsellor Discussion | {{application_number}}",
    bodyText:
      "Dear {{applicant_name}},\n\nThis is a reminder that your Round 3 — Counsellor Discussion for {{programme_name}} (application {{application_number}}) is scheduled for {{interview_at}}. Please be available as scheduled." +
      SIGN_OFF,
  },
  {
    code: "FEE_DISCUSSION_SCHEDULED",
    name: "Fee Discussion Scheduled",
    subject: "Round 4 — Fee Discussion Scheduled | {{application_number}}",
    bodyText:
      "Dear {{applicant_name}},\n\nYour Round 4 — Fee Discussion for {{programme_name}} (application {{application_number}}) has been scheduled for {{interview_at}}.\n\nPlease contact Admissions if you need to reschedule. This message does not include fee negotiation details." +
      SIGN_OFF,
  },
  {
    code: "FEE_DISCUSSION_REMINDER",
    name: "Fee Discussion Reminder",
    subject: "Reminder: Round 4 Fee Discussion | {{application_number}}",
    bodyText:
      "Dear {{applicant_name}},\n\nThis is a reminder that your Round 4 — Fee Discussion for {{programme_name}} (application {{application_number}}) is scheduled for {{interview_at}}. Please contact Admissions if you need help." +
      SIGN_OFF,
  },
  {
    code: "SELECTION_UPDATE",
    name: "Selection Update",
    subject: "Selection update for application {{application_number}}",
    bodyText:
      "Dear {{applicant_name}},\n\nThere is an update on the selection decision for application {{application_number}} ({{programme_name}}). Status: {{status}}." +
      SIGN_OFF,
  },
  {
    code: "OFFER_ISSUED",
    name: "Offer Issued",
    subject: "Admission Offer Issued — {{programme_name}}",
    bodyText:
      "Dear {{applicant_name}},\n\nCongratulations! An admission offer ({{offer_number}}) has been issued for {{programme_name}} (Awarding University: {{awarding_university_name}}) against application {{application_number}}.\n\nPlease contact the admissions office or use the secure offer link shared by the college to review and respond to your offer before it expires." +
      SIGN_OFF,
  },
  {
    code: "OFFER_EXPIRY_REMINDER",
    name: "Offer Expiry Reminder",
    subject: "Reminder: Admission offer {{offer_number}} expires soon",
    bodyText:
      "Dear {{applicant_name}},\n\nThis is a reminder that your admission offer {{offer_number}} for {{programme_name}} (application {{application_number}}) is still awaiting your response. Please respond before the offer expires." +
      SIGN_OFF,
  },
  {
    code: "ADMISSION_CONFIRMATION_PENDING",
    name: "Admission Confirmation Pending",
    subject: "Offer Acceptance Received — Confirmation In Progress",
    bodyText:
      "Dear {{applicant_name}},\n\nWe have received your offer acceptance for {{programme_name}} under {{awarding_university_name}} (application {{application_number}}).\n\nYour application is now undergoing final admission confirmation checks.\n\nYour admission is not yet confirmed. We will notify you once final confirmation is complete." +
      SIGN_OFF,
  },
  {
    code: "ADMISSION_CONFIRMED",
    name: "Admission Confirmed",
    subject: "Congratulations — Your Admission is Confirmed",
    bodyText:
      "Dear {{applicant_name}},\n\nCongratulations!\n\nYour admission to {{programme_name}} at {{institution_name}} (Awarding University: {{awarding_university_name}}) has been officially confirmed.\n\nAdmission Number: {{admission_number}}\nApplication Number: {{application_number}}\nProgramme: {{programme_name}}\nAwarding University: {{awarding_university_name}}\nAcademic Year / Cycle: {{cycle_name}}\n\nFurther onboarding instructions will be shared with you shortly.\n\nWelcome to {{institution_name}}." +
      SIGN_OFF,
  },
  {
    code: "STUDENT_ONBOARDING",
    name: "Student Onboarding",
    subject: "Welcome to {{institution_name}} — Student Onboarding",
    bodyText:
      "Dear {{applicant_name}},\n\nWelcome to {{institution_name}}.\n\nYour student onboarding for {{programme_name}} (Awarding University: {{awarding_university_name}}) is ready to continue.\n\nAdmission Number: {{admission_number}}\nApplication Number: {{application_number}}\n\nPlease use the secure student portal / activation link shared by the college to complete setup. Account credentials are never sent by email. Contact Admissions if you need help." +
      SIGN_OFF,
  },
  {
    code: "LEAD_ASSIGNED_COUNSELLOR",
    name: "Lead Assigned — Counsellor Notice",
    subject: "New enquiry assigned — {{lead_name}}",
    bodyText:
      "Dear {{counsellor_name}},\n\nA new admissions enquiry has been assigned to you at {{institution_name}}.\n\nLead: {{lead_name}}\nProgramme interest: {{programme_name}}\n\nPlease review the lead in Admissions and complete the next follow-up." +
      SIGN_OFF,
  },
  {
    code: "ENQUIRY_ACKNOWLEDGEMENT",
    name: "Enquiry Acknowledgement",
    subject: "We received your enquiry — {{institution_name}}",
    bodyText:
      "Dear {{lead_name}},\n\nThank you for contacting {{institution_name}}.\n\nWe have received your enquiry and our Admissions team will follow up shortly.\n\nIf you did not submit this enquiry, you can ignore this message." +
      SIGN_OFF,
  },
  {
    /**
     * Shell for authorized manual custom sends.
     * Worker uses job.custom_subject / custom_body_* when set; tokens are safety fallbacks.
     */
    code: "MANUAL_CUSTOM_EMAIL",
    name: "Manual Custom Email",
    subject: "Message from {{institution_name}}",
    bodyText:
      "{{institution_name}} Admissions sent you a message. Please contact the college if details are missing." +
      SIGN_OFF,
  },
  {
    /**
     * Fixed diagnostic body for provider acceptance tests (code SMTP_LIVE_QA).
     * Queued only via Lead Ops diagnostics with an exact allowlisted recipient.
     * Wording avoids embedding provider/secret tokens (catalog safety checks).
     */
    code: "SMTP_LIVE_QA",
    name: "Outbound email connectivity check",
    subject: "Admissions outbound email check — {{institution_name}}",
    bodyText:
      "This is a controlled Admissions outbound email check from {{institution_name}}.\n\n" +
      "It confirms the configured mail provider accepted a single operator-authorized test send.\n\n" +
      "If you received this unexpectedly, contact Admissions." +
      SIGN_OFF,
  },
] as const;

/** Variables referenced by a default template that are not allowlisted (should be empty). */
export function unknownVariablesInDefaultTemplate(template: AdmissionDefaultTemplate) {
  return findUnknownTemplateVariables([template.subject, template.bodyText]);
}

export function defaultTemplateByCode(code: AdmissionDefaultTemplateCode) {
  return ADMISSION_DEFAULT_TEMPLATES.find((t) => t.code === code) ?? null;
}
