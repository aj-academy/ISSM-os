import type { AdmissionFormQuestion, AdmissionFormQuestionType } from "@/server/services/admissions/application-forms";
import { FORM_DOCUMENT_MAPPING_PREFIX } from "@/lib/admissions/form-upload-policy";

export type FormQuestionPreset = {
  id: string;
  label: string;
  group: "type" | "canonical";
  question_type: AdmissionFormQuestionType;
  field_label: string;
  mapping_key?: string | null;
  required?: boolean;
  options?: string[];
  description?: string | null;
};

/** One-click type chips for the form builder. */
export const FORM_QUESTION_TYPE_PRESETS: FormQuestionPreset[] = [
  { id: "short", label: "Short text", group: "type", question_type: "SHORT_TEXT", field_label: "Short answer" },
  { id: "long", label: "Long text", group: "type", question_type: "LONG_TEXT", field_label: "Long answer" },
  { id: "email", label: "Email", group: "type", question_type: "EMAIL", field_label: "Email", mapping_key: "EMAIL", required: true },
  { id: "mobile", label: "Mobile", group: "type", question_type: "PHONE", field_label: "Mobile", mapping_key: "MOBILE", required: true },
  { id: "dropdown", label: "Dropdown", group: "type", question_type: "DROPDOWN", field_label: "Choose one", options: ["Option A", "Option B"] },
  { id: "radio", label: "Radio", group: "type", question_type: "RADIO", field_label: "Select one", options: ["Yes", "No"] },
  { id: "checkbox", label: "Checkbox", group: "type", question_type: "CHECKBOX", field_label: "Select all that apply", options: ["Option A", "Option B"] },
  { id: "file", label: "File upload", group: "type", question_type: "FILE_UPLOAD", field_label: "Upload file" },
  { id: "date", label: "Date", group: "type", question_type: "DATE", field_label: "Date" },
  { id: "number", label: "Number", group: "type", question_type: "NUMBER", field_label: "Number" },
  { id: "declaration", label: "Declaration", group: "type", question_type: "DECLARATION", field_label: "I confirm the information provided is accurate", required: true },
];

/** Canonical / common admissions field templates. */
export const FORM_CANONICAL_PRESETS: FormQuestionPreset[] = [
  { id: "full_name", label: "Full Name", group: "canonical", question_type: "SHORT_TEXT", field_label: "Full name", mapping_key: "FULL_NAME", required: true },
  { id: "mobile_c", label: "Mobile", group: "canonical", question_type: "PHONE", field_label: "Mobile number", mapping_key: "MOBILE", required: true },
  { id: "email_c", label: "Email", group: "canonical", question_type: "EMAIL", field_label: "Email address", mapping_key: "EMAIL", required: true },
  { id: "programme", label: "Programme", group: "canonical", question_type: "SHORT_TEXT", field_label: "Programme", mapping_key: "PROGRAMME", required: true },
  { id: "offering", label: "Offering", group: "canonical", question_type: "SHORT_TEXT", field_label: "Programme offering", mapping_key: "OFFERING", required: true },
  { id: "qualification", label: "Qualification", group: "canonical", question_type: "SHORT_TEXT", field_label: "Highest qualification", mapping_key: "QUALIFICATION" },
  { id: "grad_year", label: "Graduation Year", group: "canonical", question_type: "NUMBER", field_label: "Graduation year", mapping_key: "GRADUATION_YEAR" },
  { id: "city", label: "City", group: "canonical", question_type: "SHORT_TEXT", field_label: "City", mapping_key: "CITY" },
  { id: "address", label: "Address", group: "canonical", question_type: "LONG_TEXT", field_label: "Address" },
  { id: "sop", label: "Statement of Purpose", group: "canonical", question_type: "LONG_TEXT", field_label: "Statement of purpose" },
  {
    id: "id_proof",
    label: "ID proof",
    group: "canonical",
    question_type: "FILE_UPLOAD",
    field_label: "Upload ID proof",
    mapping_key: `${FORM_DOCUMENT_MAPPING_PREFIX}ID_PROOF`,
    required: true,
  },
  {
    id: "marksheet",
    label: "Marksheet",
    group: "canonical",
    question_type: "FILE_UPLOAD",
    field_label: "Upload marksheet",
    mapping_key: `${FORM_DOCUMENT_MAPPING_PREFIX}MARKSHEET`,
  },
  {
    id: "resume",
    label: "Resume",
    group: "canonical",
    question_type: "FILE_UPLOAD",
    field_label: "Upload resume / CV",
    mapping_key: `${FORM_DOCUMENT_MAPPING_PREFIX}RESUME`,
  },
];

export function questionFromPreset(
  preset: FormQuestionPreset,
  index: number,
): AdmissionFormQuestion {
  const keyBase = preset.id.replace(/[^a-z0-9]+/gi, "_").toLowerCase();
  return {
    question_key: `${keyBase}_${index + 1}`,
    label: preset.field_label,
    question_type: preset.question_type,
    required: Boolean(preset.required),
    options: preset.options ?? [],
    mapping_key: preset.mapping_key ?? null,
    description: preset.description ?? null,
    sort_order: index,
  };
}

export function questionsFingerprint(questions: AdmissionFormQuestion[]) {
  return JSON.stringify(
    questions.map((q) => ({
      question_key: q.question_key,
      label: q.label,
      question_type: q.question_type,
      required: Boolean(q.required),
      options: q.options ?? [],
      mapping_key: q.mapping_key ?? null,
      description: q.description ?? null,
      sort_order: q.sort_order ?? 0,
    })),
  );
}
