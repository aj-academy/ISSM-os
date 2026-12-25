/**
 * Client helpers for the Lead Details edit modal.
 * Server writes reuse admissionLeadDetailsUpdateSchema and updateLead.
 */

import { admissionLeadDetailsUpdateSchema } from "@/lib/validation/admissions";
import { admissionLeadDisplayName, type AdmissionLeadListItem } from "@/types/admissions";

export type LeadEditDraft = {
  firstName: string;
  lastName: string;
  email: string;
  mobile: string;
  alternateMobile: string;
  programmeId: string;
  admissionProgramOfferingId: string;
  collegeName: string;
  collegeDegree: string;
};

export type LeadEditFieldErrors = Partial<Record<keyof LeadEditDraft, string>>;

export function leadEditDraftFromLead(lead: AdmissionLeadListItem): LeadEditDraft {
  return {
    firstName: lead.first_name ?? "",
    lastName: lead.last_name === "-" ? "" : (lead.last_name ?? ""),
    email: lead.email ?? "",
    mobile: lead.mobile ?? "",
    alternateMobile: lead.alternate_mobile ?? "",
    programmeId: lead.programme_id ?? "",
    admissionProgramOfferingId: lead.admission_program_offering_id ?? "",
    collegeName: lead.college_name ?? "",
    collegeDegree: lead.college_degree ?? "",
  };
}

export function validateLeadEditDraft(draft: LeadEditDraft): LeadEditFieldErrors {
  const parsed = admissionLeadDetailsUpdateSchema.safeParse({
    id: "00000000-0000-4000-8000-000000000000",
    ...draft,
  });
  if (parsed.success) return {};
  const errors: LeadEditFieldErrors = {};
  for (const issue of parsed.error.issues) {
    const key = issue.path[0];
    if (typeof key === "string" && key !== "id" && !(key in errors)) {
      errors[key as keyof LeadEditDraft] = issue.message;
    }
  }
  return errors;
}

export function leadEditNameLabel(lead: AdmissionLeadListItem): string {
  return admissionLeadDisplayName(lead) || lead.lead_number;
}
