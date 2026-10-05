/**
 * Extracts the applicant identity/offering hints stored on a failed intake receipt
 * payload (website API stores `_normalized`; bulk import stores camelCase keys).
 */
export type RetryIdentity = {
  firstName: string;
  lastName: string;
  mobile: string;
  email: string | null;
  dateOfBirth: string | null;
  offeringId: string | null;
  offeringCode: string | null;
  programmeCode: string | null;
};

export const INTAKE_INBOX_RESULTS = ["FAILED_MAPPING", "INVALID", "AMBIGUOUS"] as const;
export type IntakeInboxResult = (typeof INTAKE_INBOX_RESULTS)[number];

function str(value: unknown): string {
  return value === null || value === undefined ? "" : String(value).trim();
}

function pick(source: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = str(source[key]);
    if (value) return value;
  }
  return "";
}

export function extractRetryIdentity(payload: unknown): RetryIdentity {
  const root =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : {};
  const normalizedRaw = root._normalized;
  const source =
    normalizedRaw && typeof normalizedRaw === "object" && !Array.isArray(normalizedRaw)
      ? { ...root, ...(normalizedRaw as Record<string, unknown>) }
      : root;

  return {
    firstName: pick(source, "firstName", "first_name"),
    lastName: pick(source, "lastName", "last_name"),
    mobile: pick(source, "mobile", "phone"),
    email: pick(source, "email") || null,
    dateOfBirth: pick(source, "dateOfBirth", "date_of_birth", "dob") || null,
    offeringId: pick(source, "offeringId", "offering_id") || null,
    offeringCode: pick(source, "offeringCode", "offering_code") || null,
    programmeCode: pick(source, "programmeCode", "programme_code") || null,
  };
}
