/**
 * Client-safe lead source catalogue constants and row shape.
 * Server CRUD lives in src/server/services/admissions/lead-sources.ts.
 */

export const ADMISSION_LEAD_SOURCE_CATEGORIES = [
  "DIGITAL",
  "WEBSITE",
  "WHATSAPP",
  "WALK_IN",
  "REFERRAL",
  "COLLEGE",
  "EVENT",
  "PARTNER",
  "VENDOR",
  "PHONE",
  "EMAIL",
  "IMPORT",
  "OTHER",
] as const;
export type AdmissionLeadSourceCategory = (typeof ADMISSION_LEAD_SOURCE_CATEGORIES)[number];

export const ADMISSION_LEAD_SOURCE_CATEGORY_LABELS: Record<AdmissionLeadSourceCategory, string> = {
  DIGITAL: "Digital",
  WEBSITE: "Website",
  WHATSAPP: "WhatsApp",
  WALK_IN: "Walk-in",
  REFERRAL: "Referral",
  COLLEGE: "College",
  EVENT: "Event",
  PARTNER: "Partner",
  VENDOR: "Vendor",
  PHONE: "Phone",
  EMAIL: "Email",
  IMPORT: "Import",
  OTHER: "Other",
};

export type AdmissionLeadSourceOption = {
  id: string;
  code: string;
  name: string;
  category: AdmissionLeadSourceCategory | string;
  is_active: boolean;
};

export type AdmissionLeadSourceRow = AdmissionLeadSourceOption & {
  institution_id: string;
  is_system: boolean;
  created_at: string;
  updated_at: string;
};

export type AdmissionLeadSourceAttributionView = {
  id: string;
  institution_id: string;
  lead_id: string;
  source_id: string;
  origin: string;
  is_primary: boolean;
  first_seen_at: string;
  last_seen_at: string;
  import_batch_id: string | null;
  form_or_campaign: string | null;
  captured_by_user_id?: string | null;
  captured_by_name?: string | null;
  source_code?: string | null;
  source_name?: string | null;
};
