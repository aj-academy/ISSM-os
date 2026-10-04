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
  "ELIGIBILITY_UPDATE",
  "MET_INVITATION",
  "MET_REMINDER",
  "INTERVIEW_INVITATION_STUDENT",
  "INTERVIEW_ASSIGNMENT_PANEL",
  "INTERVIEW_REMINDER",
  "SELECTION_UPDATE",
  "OFFER_ISSUED",
] as const;
export type AdmissionDefaultTemplateCode = (typeof ADMISSION_DEFAULT_TEMPLATE_CODES)[number];

export type AdmissionDefaultTemplate = {
  code: AdmissionDefaultTemplateCode;
  name: string;
  subject: string;
  bodyText: string;
};

const SIGN_OFF = "\n\nRegards,\n{{institution_name}} Admissions";

export const ADMISSION_DEFAULT_TEMPLATES: readonly AdmissionDefaultTemplate[] = [
  {
    code: "APPLICATION_RECEIVED",
    name: "Application Received",
    subject: "We received your application {{application_number}}",
    bodyText:
      "Dear {{applicant_name}},\n\nWe have received your application {{application_number}} for {{programme_name}}. Our admissions team will review it and contact you with next steps." +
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
    subject: "Documents required for application {{application_number}}",
    bodyText:
      "Dear {{applicant_name}},\n\nTo continue processing application {{application_number}} for {{programme_name}}, please submit the following documents: {{missing_documents}}.\n\nUpload them securely using your personal link:\n{{documents_url}}\n\nDo not forward this link. It is unique to you and expires." +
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
    subject: "Merit Entrance Test for application {{application_number}}",
    bodyText:
      "Dear {{applicant_name}},\n\nYou have been invited to take the Merit Entrance Test (MET) for {{programme_name}}. The test is available from {{assessment_at}}.\n\nOpen your secure personal test link:\n{{assessment_url}}\n\nDo not forward this link. It is unique to you and expires." +
      SIGN_OFF,
  },
  {
    code: "MET_REMINDER",
    name: "MET Reminder",
    subject: "Reminder: Merit Entrance Test for application {{application_number}}",
    bodyText:
      "Dear {{applicant_name}},\n\nThis is a reminder about your Merit Entrance Test (MET) for {{programme_name}}, scheduled from {{assessment_at}}. Please use the secure link shared with you by the admissions team." +
      SIGN_OFF,
  },
  {
    code: "INTERVIEW_INVITATION_STUDENT",
    name: "Interview Invitation (Student)",
    subject: "Interview scheduled for application {{application_number}}",
    bodyText:
      "Dear {{applicant_name}},\n\nYour interview for {{programme_name}} (application {{application_number}}) is scheduled for {{interview_at}}. The admissions team will share venue or meeting details with you. Please be available on time." +
      SIGN_OFF,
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
    subject: "Reminder: interview on {{interview_at}}",
    bodyText:
      "Dear {{applicant_name}},\n\nThis is a reminder that your interview for {{programme_name}} (application {{application_number}}) is scheduled for {{interview_at}}." +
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
    subject: "Admission offer {{offer_number}}",
    bodyText:
      "Dear {{applicant_name}},\n\nCongratulations! An admission offer ({{offer_number}}) has been issued for {{programme_name}} against application {{application_number}}. Please contact the admissions office to review and accept your offer." +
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