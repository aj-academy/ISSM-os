/**
 * WhatsApp Template Manager V1 catalog (pure data).
 * Idempotent install by `code`. Existing rows are never overwritten or restored.
 * Meta names use lowercase snake_case; body uses named CRM placeholders;
 * variable_map maps Meta positional {{1}}… to CRM fields.
 */
import { findUnknownTemplateVariables } from "@/lib/admissions/domain-event-policy";
import type {
  AdmissionTemplateMetaCategory,
  AdmissionTemplateProductCategory,
} from "@/lib/admissions/communications/template-manager-policy";

export const ADMISSION_DEFAULT_WHATSAPP_TEMPLATE_CODES = [
  "WA_JOURNEY_NEW_LEAD_ACK",
  "WA_TMPL_APPLICATION_RECEIVED",
  "WA_JOURNEY_INCOMPLETE_APPLICATION_REMINDER",
  "WA_JOURNEY_MISSING_DOCUMENT_REMINDER",
  "WA_TMPL_MET_INVITATION",
  "WA_TMPL_MET_REMINDER",
  "WA_JOURNEY_INTERVIEW_INVITATION",
  "WA_JOURNEY_INTERVIEW_REMINDER",
  "WA_JOURNEY_APPLICATION_STATUS_UPDATE",
  "WA_TMPL_FEE_PAYMENT_REMINDER",
  "WA_JOURNEY_ADMISSION_CONFIRMATION",
  "WA_TMPL_JOINING_INSTRUCTIONS",
  "WA_TMPL_CLASS_SCHEDULE_UPDATE",
  "WA_TMPL_ADMISSIONS_OPEN",
  "WA_TMPL_NEW_PROGRAMME_LAUNCH",
  "WA_TMPL_MBA_HIGHLIGHTS",
  "WA_TMPL_SCHOLARSHIP_PROMO",
  "WA_TMPL_WEBINAR_INVITE",
  "WA_TMPL_CAMPUS_VISIT_INVITE",
  "WA_TMPL_ENQUIRY_FOLLOW_UP",
] as const;

export type AdmissionDefaultWhatsAppTemplateCode =
  (typeof ADMISSION_DEFAULT_WHATSAPP_TEMPLATE_CODES)[number];

export type AdmissionDefaultWhatsAppTemplate = {
  code: AdmissionDefaultWhatsAppTemplateCode;
  name: string;
  /** Meta-compatible lowercase snake_case name (not yet submitted). */
  whatsappTemplateName: string;
  productCategory: AdmissionTemplateProductCategory;
  metaCategory: AdmissionTemplateMetaCategory;
  bodyText: string;
  /** Positional Meta body params → CRM allowlisted field names. */
  variableMap: Record<string, string>;
  /** Example values for Meta submission / staff guidance (not sent automatically). */
  exampleValues: Record<string, string>;
  usageNotes: string;
  audienceNotes: string;
  /** Existing journey/shell codes that this catalog reuses instead of duplicating. */
  reusedExistingCode?: boolean;
};

const SIGN =
  "\n\nISSM Business School\nAdmissions Office\nReply STOP to opt out of WhatsApp messages.";

export const ADMISSION_DEFAULT_WHATSAPP_TEMPLATES: readonly AdmissionDefaultWhatsAppTemplate[] = [
  {
    code: "WA_JOURNEY_NEW_LEAD_ACK",
    name: "Enquiry acknowledgement",
    whatsappTemplateName: "issm_enquiry_ack_utility",
    productCategory: "ADMISSIONS",
    metaCategory: "UTILITY",
    reusedExistingCode: true,
    bodyText:
      "Hello {{applicant_name}}, thank you for contacting {{institution_name}}. We have received your enquiry about {{programme_name}}. Our admissions team will guide you shortly. For help, write to {{support_email}}." +
      SIGN,
    variableMap: {
      "1": "applicant_name",
      "2": "institution_name",
      "3": "programme_name",
      "4": "support_email",
    },
    exampleValues: {
      applicant_name: "Priya Sharma",
      institution_name: "ISSM Business School",
      programme_name: "MBA (General Management)",
      support_email: "admissions@issm.in",
    },
    usageNotes: "Send after a new enquiry or lead is captured.",
    audienceNotes: "Service/admissions WhatsApp consent required. Not for marketing broadcasts.",
  },
  {
    code: "WA_TMPL_APPLICATION_RECEIVED",
    name: "Application received",
    whatsappTemplateName: "issm_application_received_utility",
    productCategory: "ADMISSIONS",
    metaCategory: "UTILITY",
    bodyText:
      "Hello {{applicant_name}}, we have received your application {{application_number}} for {{programme_name}} at {{institution_name}}. Our team will review it and update you on the next steps." +
      SIGN,
    variableMap: {
      "1": "applicant_name",
      "2": "application_number",
      "3": "programme_name",
      "4": "institution_name",
    },
    exampleValues: {
      applicant_name: "Priya Sharma",
      application_number: "ISSM-APP-2026-0142",
      programme_name: "MBA (General Management)",
      institution_name: "ISSM Business School",
    },
    usageNotes: "Send when an application is submitted or formally received.",
    audienceNotes: "Applicants with service/admissions WhatsApp consent.",
  },
  {
    code: "WA_JOURNEY_INCOMPLETE_APPLICATION_REMINDER",
    name: "Incomplete application reminder",
    whatsappTemplateName: "issm_incomplete_application_reminder",
    productCategory: "STUDENT_REMINDERS",
    metaCategory: "UTILITY",
    reusedExistingCode: true,
    bodyText:
      "Hello {{applicant_name}}, your {{programme_name}} application {{application_number}} is still incomplete. Please finish the pending sections so we can continue your admissions review at {{institution_name}}." +
      SIGN,
    variableMap: {
      "1": "applicant_name",
      "2": "programme_name",
      "3": "application_number",
      "4": "institution_name",
    },
    exampleValues: {
      applicant_name: "Priya Sharma",
      programme_name: "MBA (General Management)",
      application_number: "ISSM-APP-2026-0142",
      institution_name: "ISSM Business School",
    },
    usageNotes: "Remind applicants who started but have not completed their application.",
    audienceNotes: "Service/admissions WhatsApp consent required.",
  },
  {
    code: "WA_JOURNEY_MISSING_DOCUMENT_REMINDER",
    name: "Missing document request",
    whatsappTemplateName: "issm_missing_document_reminder",
    productCategory: "STUDENT_REMINDERS",
    metaCategory: "UTILITY",
    reusedExistingCode: true,
    bodyText:
      "Hello {{applicant_name}}, we still need the following document(s) for application {{application_number}}: {{missing_documents}}. Please upload them to continue your {{programme_name}} review." +
      SIGN,
    variableMap: {
      "1": "applicant_name",
      "2": "application_number",
      "3": "missing_documents",
      "4": "programme_name",
    },
    exampleValues: {
      applicant_name: "Priya Sharma",
      application_number: "ISSM-APP-2026-0142",
      missing_documents: "Class 12 mark sheet, Graduation transcript",
      programme_name: "MBA (General Management)",
    },
    usageNotes: "Request specific missing or re-upload documents.",
    audienceNotes: "Service/admissions WhatsApp consent required.",
  },
  {
    code: "WA_TMPL_MET_INVITATION",
    name: "MET invitation",
    whatsappTemplateName: "issm_met_invitation_utility",
    productCategory: "ADMISSIONS",
    metaCategory: "UTILITY",
    bodyText:
      "Hello {{applicant_name}}, you are invited to take the {{assessment_name}} for {{programme_name}} at {{institution_name}}. Scheduled: {{assessment_at}}. Please follow the secure assessment instructions shared by Admissions." +
      SIGN,
    variableMap: {
      "1": "applicant_name",
      "2": "assessment_name",
      "3": "programme_name",
      "4": "institution_name",
      "5": "assessment_at",
    },
    exampleValues: {
      applicant_name: "Priya Sharma",
      assessment_name: "ISSM MET",
      programme_name: "MBA (General Management)",
      institution_name: "ISSM Business School",
      assessment_at: "10/06/26, 14:00",
    },
    usageNotes: "Invite an applicant to the ISSM MET assessment.",
    audienceNotes: "Service/admissions WhatsApp consent required.",
  },
  {
    code: "WA_TMPL_MET_REMINDER",
    name: "MET reminder",
    whatsappTemplateName: "issm_met_reminder_utility",
    productCategory: "STUDENT_REMINDERS",
    metaCategory: "UTILITY",
    bodyText:
      "Hello {{applicant_name}}, reminder: your {{assessment_name}} for {{programme_name}} is scheduled at {{assessment_at}}. Please be ready on time. Contact {{support_email}} if you need help." +
      SIGN,
    variableMap: {
      "1": "applicant_name",
      "2": "assessment_name",
      "3": "programme_name",
      "4": "assessment_at",
      "5": "support_email",
    },
    exampleValues: {
      applicant_name: "Priya Sharma",
      assessment_name: "ISSM MET",
      programme_name: "MBA (General Management)",
      assessment_at: "10/06/26, 14:00",
      support_email: "admissions@issm.in",
    },
    usageNotes: "Remind applicants before their MET slot.",
    audienceNotes: "Service/admissions WhatsApp consent required.",
  },
  {
    code: "WA_JOURNEY_INTERVIEW_INVITATION",
    name: "Interview invitation",
    whatsappTemplateName: "issm_interview_invitation",
    productCategory: "ADMISSIONS",
    metaCategory: "UTILITY",
    reusedExistingCode: true,
    bodyText:
      "Hello {{applicant_name}}, you are invited to an admissions interview for {{programme_name}} at {{institution_name}}. Date: {{interview_date}}. Time: {{interview_time}} ({{interview_timezone}}). Mode: {{interview_mode}}. Details: {{interview_access}}." +
      SIGN,
    variableMap: {
      "1": "applicant_name",
      "2": "programme_name",
      "3": "institution_name",
      "4": "interview_date",
      "5": "interview_time",
      "6": "interview_timezone",
      "7": "interview_mode",
      "8": "interview_access",
    },
    exampleValues: {
      applicant_name: "Priya Sharma",
      programme_name: "MBA (General Management)",
      institution_name: "ISSM Business School",
      interview_date: "12/06/26",
      interview_time: "10:30",
      interview_timezone: "Asia/Kolkata",
      interview_mode: "Campus",
      interview_access: "Admissions Office, Block A",
    },
    usageNotes: "Send when an interview is scheduled.",
    audienceNotes: "Service/admissions WhatsApp consent required.",
  },
  {
    code: "WA_JOURNEY_INTERVIEW_REMINDER",
    name: "Interview reminder",
    whatsappTemplateName: "issm_interview_reminder",
    productCategory: "STUDENT_REMINDERS",
    metaCategory: "UTILITY",
    reusedExistingCode: true,
    bodyText:
      "Hello {{applicant_name}}, reminder: your {{programme_name}} interview is on {{interview_date}} at {{interview_time}} ({{interview_timezone}}). Mode: {{interview_mode}}. {{interview_access}}" +
      SIGN,
    variableMap: {
      "1": "applicant_name",
      "2": "programme_name",
      "3": "interview_date",
      "4": "interview_time",
      "5": "interview_timezone",
      "6": "interview_mode",
      "7": "interview_access",
    },
    exampleValues: {
      applicant_name: "Priya Sharma",
      programme_name: "MBA (General Management)",
      interview_date: "12/06/26",
      interview_time: "10:30",
      interview_timezone: "Asia/Kolkata",
      interview_mode: "Campus",
      interview_access: "Admissions Office, Block A",
    },
    usageNotes: "Remind applicants before the interview.",
    audienceNotes: "Service/admissions WhatsApp consent required.",
  },
  {
    code: "WA_JOURNEY_APPLICATION_STATUS_UPDATE",
    name: "Application status update",
    whatsappTemplateName: "issm_application_status_update",
    productCategory: "ADMISSIONS",
    metaCategory: "UTILITY",
    reusedExistingCode: true,
    bodyText:
      "Hello {{applicant_name}}, an update on application {{application_number}} for {{programme_name}}: status is now {{status}}. For questions, contact {{support_email}}." +
      SIGN,
    variableMap: {
      "1": "applicant_name",
      "2": "application_number",
      "3": "programme_name",
      "4": "status",
      "5": "support_email",
    },
    exampleValues: {
      applicant_name: "Priya Sharma",
      application_number: "ISSM-APP-2026-0142",
      programme_name: "MBA (General Management)",
      status: "Under review",
      support_email: "admissions@issm.in",
    },
    usageNotes: "Share factual application status changes.",
    audienceNotes: "Service/admissions WhatsApp consent required. Keep content non-promotional.",
  },
  {
    code: "WA_TMPL_FEE_PAYMENT_REMINDER",
    name: "Fee payment reminder",
    whatsappTemplateName: "issm_fee_payment_reminder_utility",
    productCategory: "STUDENT_REMINDERS",
    metaCategory: "UTILITY",
    bodyText:
      "Hello {{applicant_name}}, this is a reminder that the fee payment for {{programme_name}} (application {{application_number}}) is due by {{fee_deadline}}. Please complete payment to secure your place at {{institution_name}}." +
      SIGN,
    variableMap: {
      "1": "applicant_name",
      "2": "programme_name",
      "3": "application_number",
      "4": "fee_deadline",
      "5": "institution_name",
    },
    exampleValues: {
      applicant_name: "Priya Sharma",
      programme_name: "MBA (General Management)",
      application_number: "ISSM-APP-2026-0142",
      fee_deadline: "30/06/26",
      institution_name: "ISSM Business School",
    },
    usageNotes: "Remind applicants or admits about a fee deadline.",
    audienceNotes: "Service/admissions WhatsApp consent required.",
  },
  {
    code: "WA_JOURNEY_ADMISSION_CONFIRMATION",
    name: "Admission confirmation",
    whatsappTemplateName: "issm_admission_confirmed",
    productCategory: "ADMISSIONS",
    metaCategory: "UTILITY",
    reusedExistingCode: true,
    bodyText:
      "Congratulations {{applicant_name}}! Your admission to {{programme_name}} at {{institution_name}} is confirmed. Admission number: {{admission_number}}. Our team will share joining details shortly." +
      SIGN,
    variableMap: {
      "1": "applicant_name",
      "2": "programme_name",
      "3": "institution_name",
      "4": "admission_number",
    },
    exampleValues: {
      applicant_name: "Priya Sharma",
      programme_name: "MBA (General Management)",
      institution_name: "ISSM Business School",
      admission_number: "ISSM-ADM-2026-0061",
    },
    usageNotes: "Confirm admission after formal confirmation in CRM.",
    audienceNotes: "Service/admissions WhatsApp consent required.",
  },
  {
    code: "WA_TMPL_JOINING_INSTRUCTIONS",
    name: "Joining instructions",
    whatsappTemplateName: "issm_joining_instructions_utility",
    productCategory: "STUDENT_COMMUNICATION",
    metaCategory: "UTILITY",
    bodyText:
      "Hello {{applicant_name}}, welcome to {{institution_name}}. For {{programme_name}} (admission {{admission_number}}), intake {{intake_name}}, please follow the joining instructions shared by Admissions. Contact {{support_email}} for help." +
      SIGN,
    variableMap: {
      "1": "applicant_name",
      "2": "institution_name",
      "3": "programme_name",
      "4": "admission_number",
      "5": "intake_name",
      "6": "support_email",
    },
    exampleValues: {
      applicant_name: "Priya Sharma",
      institution_name: "ISSM Business School",
      programme_name: "MBA (General Management)",
      admission_number: "ISSM-ADM-2026-0061",
      intake_name: "July 2026",
      support_email: "admissions@issm.in",
    },
    usageNotes: "Share joining / onboarding instructions after admission.",
    audienceNotes: "Service/admissions WhatsApp consent required.",
  },
  {
    code: "WA_TMPL_CLASS_SCHEDULE_UPDATE",
    name: "Individual class schedule update",
    whatsappTemplateName: "issm_class_schedule_update_utility",
    productCategory: "STUDENT_COMMUNICATION",
    metaCategory: "UTILITY",
    bodyText:
      "Hello {{applicant_name}}, your class schedule for {{programme_name}} at {{institution_name}} has been updated: {{class_schedule}}. Contact {{support_email}} if you have questions." +
      SIGN,
    variableMap: {
      "1": "applicant_name",
      "2": "programme_name",
      "3": "institution_name",
      "4": "class_schedule",
      "5": "support_email",
    },
    exampleValues: {
      applicant_name: "Priya Sharma",
      programme_name: "MBA (General Management)",
      institution_name: "ISSM Business School",
      class_schedule: "Mon–Fri, 09:30–16:00",
      support_email: "admissions@issm.in",
    },
    usageNotes: "Notify an individual student of a personal class schedule change.",
    audienceNotes: "Service/admissions WhatsApp consent required. Not a promotional blast.",
  },
  {
    code: "WA_TMPL_ADMISSIONS_OPEN",
    name: "Admissions open announcement",
    whatsappTemplateName: "issm_admissions_open_marketing",
    productCategory: "PROMOTIONS",
    metaCategory: "MARKETING",
    bodyText:
      "Hello {{applicant_name}}, admissions are now open at {{institution_name}} for {{intake_name}}. Explore {{programme_name}} and other programmes. Reply YES if you would like guidance, or STOP to opt out." +
      SIGN,
    variableMap: {
      "1": "applicant_name",
      "2": "institution_name",
      "3": "intake_name",
      "4": "programme_name",
    },
    exampleValues: {
      applicant_name: "Priya Sharma",
      institution_name: "ISSM Business School",
      intake_name: "July 2026",
      programme_name: "MBA (General Management)",
    },
    usageNotes: "Announce that admissions are open for an intake.",
    audienceNotes: "Marketing WhatsApp opt-in required. Never send to opted-out contacts.",
  },
  {
    code: "WA_TMPL_NEW_PROGRAMME_LAUNCH",
    name: "New programme launch",
    whatsappTemplateName: "issm_new_programme_launch_marketing",
    productCategory: "PROGRAMME_UPDATES",
    metaCategory: "MARKETING",
    bodyText:
      "Hello {{applicant_name}}, {{institution_name}} is launching {{programme_name}} for {{intake_name}}. Learn more with our admissions team or email {{support_email}}. Reply STOP to opt out." +
      SIGN,
    variableMap: {
      "1": "applicant_name",
      "2": "institution_name",
      "3": "programme_name",
      "4": "intake_name",
      "5": "support_email",
    },
    exampleValues: {
      applicant_name: "Priya Sharma",
      institution_name: "ISSM Business School",
      programme_name: "MBA (Business Analytics)",
      intake_name: "July 2026",
      support_email: "admissions@issm.in",
    },
    usageNotes: "Announce a new programme launch.",
    audienceNotes: "Marketing WhatsApp opt-in required.",
  },
  {
    code: "WA_TMPL_MBA_HIGHLIGHTS",
    name: "MBA programme highlights",
    whatsappTemplateName: "issm_mba_highlights_marketing",
    productCategory: "PROGRAMME_UPDATES",
    metaCategory: "MARKETING",
    bodyText:
      "Hello {{applicant_name}}, discover {{programme_name}} at {{institution_name}}: industry-aligned learning, mentoring, and career support for {{intake_name}}. Ask us anything or email {{support_email}}. Reply STOP to opt out." +
      SIGN,
    variableMap: {
      "1": "applicant_name",
      "2": "programme_name",
      "3": "institution_name",
      "4": "intake_name",
      "5": "support_email",
    },
    exampleValues: {
      applicant_name: "Priya Sharma",
      programme_name: "MBA (General Management)",
      institution_name: "ISSM Business School",
      intake_name: "July 2026",
      support_email: "admissions@issm.in",
    },
    usageNotes: "Share MBA programme highlights with interested prospects.",
    audienceNotes: "Marketing WhatsApp opt-in required.",
  },
  {
    code: "WA_TMPL_SCHOLARSHIP_PROMO",
    name: "Scholarship promotion",
    whatsappTemplateName: "issm_scholarship_promo_marketing",
    productCategory: "PROMOTIONS",
    metaCategory: "MARKETING",
    bodyText:
      "Hello {{applicant_name}}, scholarship opportunities are available for {{programme_name}} at {{institution_name}} ({{intake_name}}). Speak with Admissions or email {{support_email}} to check eligibility. Reply STOP to opt out." +
      SIGN,
    variableMap: {
      "1": "applicant_name",
      "2": "programme_name",
      "3": "institution_name",
      "4": "intake_name",
      "5": "support_email",
    },
    exampleValues: {
      applicant_name: "Priya Sharma",
      programme_name: "MBA (General Management)",
      institution_name: "ISSM Business School",
      intake_name: "July 2026",
      support_email: "admissions@issm.in",
    },
    usageNotes: "Promote scholarship opportunities (marketing).",
    audienceNotes: "Marketing WhatsApp opt-in required.",
  },
  {
    code: "WA_TMPL_WEBINAR_INVITE",
    name: "Webinar or workshop invitation",
    whatsappTemplateName: "issm_webinar_invite_marketing",
    productCategory: "EVENTS",
    metaCategory: "MARKETING",
    bodyText:
      "Hello {{applicant_name}}, you are invited to {{event_type}} at {{institution_name}} on {{event_date}} at {{event_time}}. Topic focus: {{programme_name}}. Reply YES to reserve a seat, or STOP to opt out." +
      SIGN,
    variableMap: {
      "1": "applicant_name",
      "2": "event_type",
      "3": "institution_name",
      "4": "event_date",
      "5": "event_time",
      "6": "programme_name",
    },
    exampleValues: {
      applicant_name: "Priya Sharma",
      event_type: "Admissions webinar",
      institution_name: "ISSM Business School",
      event_date: "20/06/26",
      event_time: "11:00",
      programme_name: "MBA (General Management)",
    },
    usageNotes: "Invite prospects to a webinar or workshop.",
    audienceNotes: "Marketing WhatsApp opt-in required.",
  },
  {
    code: "WA_TMPL_CAMPUS_VISIT_INVITE",
    name: "Campus visit invitation",
    whatsappTemplateName: "issm_campus_visit_invite_marketing",
    productCategory: "EVENTS",
    metaCategory: "MARKETING",
    bodyText:
      "Hello {{applicant_name}}, visit {{institution_name}} on {{event_date}} at {{event_time}} ({{event_location}}) to explore {{programme_name}}. Reply YES to book your campus visit, or STOP to opt out." +
      SIGN,
    variableMap: {
      "1": "applicant_name",
      "2": "institution_name",
      "3": "event_date",
      "4": "event_time",
      "5": "event_location",
      "6": "programme_name",
    },
    exampleValues: {
      applicant_name: "Priya Sharma",
      institution_name: "ISSM Business School",
      event_date: "20/06/26",
      event_time: "11:00",
      event_location: "ISSM Campus, Chennai",
      programme_name: "MBA (General Management)",
    },
    usageNotes: "Invite prospects for a campus visit.",
    audienceNotes: "Marketing WhatsApp opt-in required.",
  },
  {
    code: "WA_TMPL_ENQUIRY_FOLLOW_UP",
    name: "General enquiry follow-up",
    whatsappTemplateName: "issm_enquiry_followup_marketing",
    productCategory: "PROMOTIONS",
    metaCategory: "MARKETING",
    bodyText:
      "Hello {{applicant_name}}, following up on your interest in {{programme_name}} at {{institution_name}}. We are happy to help with admissions guidance. Reply YES to continue, or STOP to opt out." +
      SIGN,
    variableMap: {
      "1": "applicant_name",
      "2": "programme_name",
      "3": "institution_name",
    },
    exampleValues: {
      applicant_name: "Priya Sharma",
      programme_name: "MBA (General Management)",
      institution_name: "ISSM Business School",
    },
    usageNotes: "Gentle marketing follow-up after an unanswered enquiry.",
    audienceNotes: "Marketing WhatsApp opt-in required. Do not use as a utility acknowledgement.",
  },
] as const;

export function unknownVariablesInWhatsAppDefaultTemplate(
  template: AdmissionDefaultWhatsAppTemplate,
): string[] {
  return findUnknownTemplateVariables([
    template.bodyText,
    ...Object.values(template.variableMap).map((key) => `{{${key}}}`),
  ]);
}

export function defaultWhatsAppTemplateByCode(
  code: string,
): AdmissionDefaultWhatsAppTemplate | undefined {
  return ADMISSION_DEFAULT_WHATSAPP_TEMPLATES.find((t) => t.code === code);
}
