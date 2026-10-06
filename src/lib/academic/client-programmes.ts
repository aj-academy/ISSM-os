/** Client-facing ISSM academic programmes. */
export const CLIENT_ACADEMIC_PROGRAMME_CODES = ["MBA", "PGPM"] as const;

export type ClientAcademicProgrammeCode = (typeof CLIENT_ACADEMIC_PROGRAMME_CODES)[number];

const DUMMY_CODE_PATTERNS = [/^TEST[_-]/i, /^DEVTEST/i, /^AAA$/i, /^DUMMY/i, /^UAT[_-]/i];

export function isClientAcademicProgrammeCode(code: string | null | undefined): boolean {
  const normalized = String(code ?? "")
    .trim()
    .toUpperCase();
  return (CLIENT_ACADEMIC_PROGRAMME_CODES as readonly string[]).includes(normalized);
}

/** Proven development fixtures only — never treat uncertain codes as disposable. */
export function isProvenDummyProgrammeCode(code: string | null | undefined): boolean {
  const normalized = String(code ?? "").trim();
  if (!normalized) return false;
  if (isClientAcademicProgrammeCode(normalized)) return false;
  return DUMMY_CODE_PATTERNS.some((pattern) => pattern.test(normalized));
}

/** Optional name check used only by controlled cleanup tooling (never for UI filtering). */
export function isProvenDummyProgrammeName(name: string | null | undefined): boolean {
  const normalized = String(name ?? "").trim();
  if (!normalized) return false;
  return (
    /^TEST[_-]/i.test(normalized) ||
    /^DEVTEST/i.test(normalized) ||
    /^AAA$/i.test(normalized) ||
    /^DUMMY/i.test(normalized) ||
    /^devtest$/i.test(normalized)
  );
}

export const CLIENT_PROGRAMMES_HELPER =
  "ISSM currently offers MBA and PGPM.";
