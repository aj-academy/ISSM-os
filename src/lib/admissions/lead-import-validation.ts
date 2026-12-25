/**
 * College-side lead import validation.
 * Mandatory: Name + Mobile. All other CRM enrichment fields are optional.
 */
import { canonicalIntakeMobile, resolveIntakeSource } from "@/lib/admissions/lead-intake-helpers";
import type { AdmissionLeadImportRowNormalizedPayload } from "@/types/admissions";

export const LEAD_IMPORT_SINGLE_NAME_LAST = "-";
export const LEAD_IMPORT_DEFAULT_SOURCE = "MANUAL_IMPORT";

const MOBILE_DIGITS_MIN = 10;
const MOBILE_DIGITS_MAX = 15;

export type LeadImportUnresolvedOptional = {
  programmeCode?: string | null;
  offeringCode?: string | null;
  counsellorEmail?: string | null;
  sourceRaw?: string | null;
  emailRaw?: string | null;
};

export type LeadImportNormalizedPayload = AdmissionLeadImportRowNormalizedPayload & {
  unresolved?: LeadImportUnresolvedOptional;
};

export type LeadImportRowValidation = {
  status: "VALID" | "NEEDS_REVIEW" | "INVALID";
  reason: string | null;
  normalized: Partial<LeadImportNormalizedPayload>;
};

export type LeadImportLookupMaps = {
  programmesByCode: Map<string, { id: string }>;
  offeringsByCode: Map<string, { id: string; programmeId: string }>;
  counsellorsByEmail: Map<string, { id: string }>;
};

export function splitStudentName(value: string): { firstName: string; lastName: string } {
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (!trimmed) return { firstName: "", lastName: "" };
  const spaceIndex = trimmed.indexOf(" ");
  if (spaceIndex === -1) {
    // Single-token college names are valid; last-name column stays a DB-safe sentinel.
    return { firstName: trimmed, lastName: LEAD_IMPORT_SINGLE_NAME_LAST };
  }
  return {
    firstName: trimmed.slice(0, spaceIndex),
    lastName: trimmed.slice(spaceIndex + 1),
  };
}

/** True when stored last_name is the single-name import sentinel. */
export function isLeadImportSingleNameLast(lastName: string | null | undefined) {
  return (lastName ?? "").trim() === LEAD_IMPORT_SINGLE_NAME_LAST;
}

export function normalizeMobileForImport(value: string) {
  return canonicalIntakeMobile(value);
}

/**
 * Validates one import row for college bulk upload.
 * Blocking: missing name, missing/unusable mobile.
 * Optional mismatches → NEEDS_REVIEW (not INVALID).
 */
export function validateLeadImportRow(
  row: Record<string, string>,
  lookups: LeadImportLookupMaps,
  fixedSource: string | null,
  options: { validateCounsellorColumn?: boolean } = {},
): LeadImportRowValidation {
  const validateCounsellorColumn = options.validateCounsellorColumn !== false;
  const blocking: string[] = [];
  const optionalWarnings: string[] = [];
  const unresolved: LeadImportUnresolvedOptional = {};

  let firstName = (row.first_name ?? "").trim();
  let lastName = (row.last_name ?? "").trim();
  const studentName = (row.student_name ?? row.name ?? "").trim();
  if ((!firstName || !lastName) && studentName) {
    const split = splitStudentName(studentName);
    firstName = firstName || split.firstName;
    lastName = lastName || split.lastName;
  } else if (firstName && !lastName) {
    lastName = LEAD_IMPORT_SINGLE_NAME_LAST;
  } else if (!firstName && lastName) {
    // Last-only column: treat as full display name.
    firstName = lastName;
    lastName = LEAD_IMPORT_SINGLE_NAME_LAST;
  }

  if (!firstName) {
    blocking.push("Name is required.");
  }

  const middleName = (row.middle_name ?? "").trim() || null;

  const mobileRaw = (row.mobile ?? row.mobile_number ?? "").trim();
  const mobileDigits = normalizeMobileForImport(mobileRaw);
  if (!mobileRaw) {
    blocking.push("Mobile number is required.");
  } else if (mobileDigits.length < MOBILE_DIGITS_MIN || mobileDigits.length > MOBILE_DIGITS_MAX) {
    blocking.push("Mobile number must have 10 to 15 digits.");
  }

  const emailRaw = (row.email ?? "").trim();
  let email: string | null = null;
  if (emailRaw) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) {
      optionalWarnings.push(`Email appears invalid: ${emailRaw}`);
      unresolved.emailRaw = emailRaw;
    } else {
      email = emailRaw.toLowerCase();
    }
  }

  const sourceRaw = (fixedSource ?? row.source ?? row.lead_source ?? "").trim();
  let source: string | null = null;
  if (!sourceRaw) {
    source = LEAD_IMPORT_DEFAULT_SOURCE;
  } else {
    const resolved = resolveIntakeSource(sourceRaw);
    if (!resolved) {
      optionalWarnings.push(`Source "${sourceRaw}" needs mapping.`);
      unresolved.sourceRaw = sourceRaw;
      source = LEAD_IMPORT_DEFAULT_SOURCE;
    } else if (!/^[A-Z][A-Z0-9_]{0,63}$/.test(resolved)) {
      optionalWarnings.push(`Source "${sourceRaw}" needs mapping.`);
      unresolved.sourceRaw = sourceRaw;
      source = LEAD_IMPORT_DEFAULT_SOURCE;
    } else {
      source = resolved;
    }
  }

  let programmeId: string | null = null;
  const programmeCode = (row.programme_code ?? row.programme ?? "").trim();
  if (programmeCode) {
    const match = lookups.programmesByCode.get(programmeCode.toLowerCase());
    if (!match) {
      optionalWarnings.push(`Programme "${programmeCode}" needs mapping.`);
      unresolved.programmeCode = programmeCode;
    } else {
      programmeId = match.id;
    }
  }

  let admissionProgramOfferingId: string | null = null;
  const offeringCode = (row.offering_code ?? row.offering ?? "").trim();
  if (offeringCode) {
    const key = offeringCode.toLowerCase();
    const match =
      lookups.offeringsByCode.get(key) ??
      // Also accept bare programme codes when offerings were keyed intake:programme.
      [...lookups.offeringsByCode.entries()].find(([k]) => k.endsWith(`:${key}`))?.[1] ??
      null;
    if (!match) {
      optionalWarnings.push(`Offering "${offeringCode}" needs mapping.`);
      unresolved.offeringCode = offeringCode;
    } else {
      admissionProgramOfferingId = match.id;
      programmeId = programmeId ?? match.programmeId;
    }
  }

  let counsellorUserId: string | null = null;
  const counsellorEmail = (row.counsellor_email ?? "").trim();
  if (validateCounsellorColumn && counsellorEmail) {
    const match = lookups.counsellorsByEmail.get(counsellorEmail.toLowerCase());
    if (!match) {
      optionalWarnings.push(`Counsellor not found: ${counsellorEmail}`);
      unresolved.counsellorEmail = counsellorEmail;
    } else {
      counsellorUserId = match.id;
    }
  }

  const enquirySummary = (row.enquiry_summary ?? "").trim() || null;

  const collegeNameRaw = (
    row.college_name ??
    row.college ??
    row.feeder_college ??
    row.prior_college ??
    row.college_name_optional ??
    row.institution ??
    ""
  ).trim();
  const collegeName = collegeNameRaw ? collegeNameRaw.slice(0, 160) : null;

  const collegeDegreeRaw = (
    row.college_degree ??
    row.college_degree_dept ??
    row.college_degree_department ??
    row.degree_dept ??
    row.degree_department ??
    row.department_degree ??
    row.dept_degree ??
    row.degree ??
    row.dept ??
    row.department ??
    row.departments ??
    row.college_dept ??
    row.college_department ??
    row.qualification ??
    ""
  ).trim();
  const collegeDegree = collegeDegreeRaw ? collegeDegreeRaw.slice(0, 80) : null;

  const hasUnresolved = Object.values(unresolved).some((value) => Boolean(value));
  const normalized: Partial<LeadImportNormalizedPayload> = {
    firstName,
    middleName,
    lastName: lastName || LEAD_IMPORT_SINGLE_NAME_LAST,
    mobile: mobileRaw,
    email,
    programmeId,
    admissionProgramOfferingId,
    source: source ?? LEAD_IMPORT_DEFAULT_SOURCE,
    counsellorUserId,
    enquirySummary,
    collegeName,
    collegeDegree,
    ...(hasUnresolved ? { unresolved } : {}),
  };

  if (blocking.length > 0) {
    return { status: "INVALID", reason: blocking.join(" "), normalized };
  }
  if (optionalWarnings.length > 0) {
    return {
      status: "NEEDS_REVIEW",
      reason: optionalWarnings.join(" "),
      normalized,
    };
  }
  return { status: "VALID", reason: null, normalized };
}

/** Discard unresolved optional fields so a NEEDS_REVIEW row becomes READY. */
export function discardLeadImportOptionalWarnings(
  normalized: Partial<LeadImportNormalizedPayload>,
): Partial<LeadImportNormalizedPayload> {
  const unresolved = normalized.unresolved ?? {};
  const next: Partial<LeadImportNormalizedPayload> = {
    ...normalized,
    email: unresolved.emailRaw ? null : normalized.email ?? null,
    programmeId: unresolved.programmeCode ? null : normalized.programmeId ?? null,
    admissionProgramOfferingId: unresolved.offeringCode
      ? null
      : normalized.admissionProgramOfferingId ?? null,
    counsellorUserId: unresolved.counsellorEmail ? null : normalized.counsellorUserId ?? null,
    source: unresolved.sourceRaw
      ? LEAD_IMPORT_DEFAULT_SOURCE
      : normalized.source ?? LEAD_IMPORT_DEFAULT_SOURCE,
  };
  delete next.unresolved;
  return next;
}

/**
 * Apply an explicitly selected optional-field policy before staging. Mandatory
 * validation failures are never changed, and previously matched values remain.
 */
export function applyLeadImportOptionalPolicy(
  validation: LeadImportRowValidation,
  discardOptional: boolean,
): LeadImportRowValidation {
  if (!discardOptional || validation.status !== "NEEDS_REVIEW") return validation;
  return {
    status: "VALID",
    reason: validation.reason ? `Optional values cleared: ${validation.reason}` : "Unresolved optional values cleared.",
    normalized: discardLeadImportOptionalWarnings(validation.normalized),
  };
}
