import {
  ADMISSION_IMPORT_TARGET_FIELDS,
  type AdmissionImportTargetField,
} from "@/types/admissions";

const ALIAS_TO_TARGET: Record<string, AdmissionImportTargetField> = {
  name: "student_name",
  student_name: "student_name",
  full_name: "student_name",
  first_name: "first_name",
  last_name: "last_name",
  middle_name: "middle_name",
  phone: "mobile",
  phone_number: "mobile",
  mobile: "mobile",
  mobile_number: "mobile",
  mobile_no: "mobile",
  contact: "mobile",
  email: "email",
  email_id: "email",
  email_address: "email",
  college: "college_name",
  college_name: "college_name",
  college_name_optional: "college_name",
  feeder_college: "college_name",
  prior_college: "college_name",
  institution: "college_name",
  college_degree: "college_degree",
  college_degree_dept: "college_degree",
  college_degree_department: "college_degree",
  degree_dept: "college_degree",
  degree_department: "college_degree",
  department_degree: "college_degree",
  dept_degree: "college_degree",
  degree: "college_degree",
  dept: "college_degree",
  department: "college_degree",
  departments: "college_degree",
  college_dept: "college_degree",
  college_department: "college_degree",
  qualification: "college_degree",
  course: "programme_code",
  programme: "programme_code",
  programme_code: "programme_code",
  program: "programme_code",
  program_code: "programme_code",
  offering: "offering_code",
  offering_code: "offering_code",
  source: "source",
  source_name: "source",
  lead_source: "source",
  counsellor_email: "counsellor_email",
  counsellor: "counsellor_email",
  enquiry_summary: "enquiry_summary",
  remarks: "enquiry_summary",
  message: "enquiry_summary",
};

export type ImportColumnMapping = Record<string, AdmissionImportTargetField>;

export function normalizeImportHeader(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

/** Suggest target fields from incoming spreadsheet headers. */
export function suggestImportColumnMapping(headers: string[]): ImportColumnMapping {
  const mapping: ImportColumnMapping = {};
  const used = new Set<AdmissionImportTargetField>();
  for (const header of headers) {
    const key = normalizeImportHeader(header);
    const suggested = ALIAS_TO_TARGET[key] ?? "ignore";
    if (suggested !== "ignore" && used.has(suggested)) {
      mapping[header] = "ignore";
      continue;
    }
    mapping[header] = suggested;
    if (suggested !== "ignore") used.add(suggested);
  }
  return mapping;
}

export function validateImportColumnMapping(
  mapping: ImportColumnMapping,
  options: { requireSource?: boolean } = {},
): string | null {
  // College import: Name + Mobile only. Source remains optional (batch default applies).
  void options.requireSource;
  const targets = Object.values(mapping).filter((t) => t !== "ignore");
  const seen = new Set<string>();
  for (const target of targets) {
    if (!(ADMISSION_IMPORT_TARGET_FIELDS as readonly string[]).includes(target)) {
      return `Unknown target field "${target}".`;
    }
    if (seen.has(target)) {
      return `Multiple columns cannot map to the same field (${target}).`;
    }
    seen.add(target);
  }
  const hasStudentName = seen.has("student_name");
  const hasFirst = seen.has("first_name");
  // Last name is optional for college bulk capture (single-token names are valid).
  if (!hasStudentName && !hasFirst) {
    return "Map Name (or First Name).";
  }
  if (!seen.has("mobile")) return "Mobile Number must be mapped.";
  return null;
}

/**
 * Remap a raw row (keys = original headers, already normalized OR original)
 * onto canonical ISSM import keys using the interactive mapping.
 */
export function applyImportColumnMapping(
  row: Record<string, string>,
  mapping: ImportColumnMapping,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [sourceHeader, target] of Object.entries(mapping)) {
    if (target === "ignore") continue;
    const normalizedHeader = normalizeImportHeader(sourceHeader);
    const value =
      row[sourceHeader] ??
      row[normalizedHeader] ??
      "";
    if (!value) continue;
    if (target === "student_name") {
      out.student_name = value;
    } else {
      out[target] = value;
    }
  }
  return out;
}
