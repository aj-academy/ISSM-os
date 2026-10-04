import { canonicalIntakeMobile, normalizeIntakeEmail } from "@/lib/admissions/lead-intake-helpers";

export const CANONICAL_MAPPING_KEYS = [
  "FULL_NAME",
  "FIRST_NAME",
  "LAST_NAME",
  "MOBILE",
  "EMAIL",
  "DOB",
  "OFFERING",
  "PROGRAMME",
  "CITY",
  "QUALIFICATION",
  "GRADUATION_YEAR",
] as const;

export type CanonicalMappingKey = (typeof CANONICAL_MAPPING_KEYS)[number];

export function isCanonicalMappingKey(value: string | null | undefined): value is CanonicalMappingKey {
  if (!value) return false;
  return (CANONICAL_MAPPING_KEYS as readonly string[]).includes(value);
}

export type FormQuestionMappingSource = {
  question_key: string;
  mapping_key: string | null;
};

export type MappedApplicationFormIntakeFields = {
  firstName: string;
  middleName: string | null;
  lastName: string;
  mobile: string;
  email: string | null;
  dateOfBirth: string | null;
  offeringId: string | null;
  programmeCode: string | null;
  city: string | null;
  qualification: string | null;
  graduationYear: string | null;
};

function splitFullName(fullName: string): {
  firstName: string;
  lastName: string;
  middleName: string | null;
} {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { firstName: "", lastName: "", middleName: null };
  if (parts.length === 1) return { firstName: parts[0]!, lastName: parts[0]!, middleName: null };
  if (parts.length === 2) return { firstName: parts[0]!, lastName: parts[1]!, middleName: null };
  return {
    firstName: parts[0]!,
    lastName: parts[parts.length - 1]!,
    middleName: parts.slice(1, -1).join(" "),
  };
}

function answerAsString(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map((v) => answerAsString(v)).filter(Boolean).join(", ");
  return String(value).trim();
}

function valueForQuestion(answers: Record<string, unknown>, questionKey: string): unknown {
  if (Object.prototype.hasOwnProperty.call(answers, questionKey)) {
    return answers[questionKey];
  }
  return undefined;
}

/**
 * Maps public form answers (keyed by question_key) to canonical intake identity/offering fields.
 */
export function mapAnswersToIntakeFields(
  questions: FormQuestionMappingSource[],
  answers: Record<string, unknown>,
): MappedApplicationFormIntakeFields {
  let firstName = "";
  let lastName = "";
  let middleName: string | null = null;
  let mobile = "";
  let email: string | null = null;
  let dateOfBirth: string | null = null;
  let offeringId: string | null = null;
  let programmeCode: string | null = null;
  let city: string | null = null;
  let qualification: string | null = null;
  let graduationYear: string | null = null;

  for (const question of questions) {
    const raw = valueForQuestion(answers, question.question_key);
    if (raw === undefined || raw === null) continue;
    const text = answerAsString(raw);
    if (!text && typeof raw !== "string") continue;

    switch (question.mapping_key) {
      case "FIRST_NAME":
        firstName = text || firstName;
        break;
      case "LAST_NAME":
        lastName = text || lastName;
        break;
      case "FULL_NAME": {
        const split = splitFullName(text);
        if (!firstName) firstName = split.firstName;
        if (!lastName) lastName = split.lastName;
        if (!middleName) middleName = split.middleName;
        break;
      }
      case "MOBILE":
        mobile = text || mobile;
        break;
      case "EMAIL":
        email = text || email;
        break;
      case "DOB":
        dateOfBirth = text || dateOfBirth;
        break;
      case "OFFERING":
        offeringId = text || offeringId;
        break;
      case "PROGRAMME":
        programmeCode = text || programmeCode;
        break;
      case "CITY":
        city = text || city;
        break;
      case "QUALIFICATION":
        qualification = text || qualification;
        break;
      case "GRADUATION_YEAR":
        graduationYear = text || graduationYear;
        break;
      default:
        break;
    }
  }

  if ((!firstName || !lastName) && answers.full_name) {
    const split = splitFullName(answerAsString(answers.full_name));
    firstName = firstName || split.firstName;
    lastName = lastName || split.lastName;
    middleName = middleName ?? split.middleName;
  }

  return {
    firstName,
    middleName,
    lastName,
    mobile: canonicalIntakeMobile(mobile),
    email: normalizeIntakeEmail(email),
    dateOfBirth,
    offeringId: offeringId?.trim() || null,
    programmeCode: programmeCode?.trim() || null,
    city,
    qualification,
    graduationYear,
  };
}
