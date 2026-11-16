/**
 * Authoritative identity / record data class for REAL vs TEST isolation.
 *
 * Server-side only classification helpers. Never trust a client-supplied
 * data_class / account_category flag for authorization.
 *
 * Until `users.data_class` is applied and backfilled, email-domain heuristics
 * are used only to *exclude* known synthetic identities from real institutional
 * directories and KPIs — never to grant elevated access.
 */

export const DATA_CLASSES = ["REAL", "TEST"] as const;
export type DataClass = (typeof DATA_CLASSES)[number];

/** Domains reserved for developer / fixture Auth identities. */
const SYNTHETIC_EMAIL_DOMAINS = ["issm.test", "issm.example", "pending-email.issm.invalid"] as const;

export function normalizeIdentityEmail(value: string | null | undefined): string {
  return String(value ?? "")
    .trim()
    .toLowerCase();
}

export function isSyntheticIdentityEmail(value: string | null | undefined): boolean {
  const email = normalizeIdentityEmail(value);
  if (!email.includes("@")) return false;
  const domain = email.slice(email.lastIndexOf("@") + 1);
  if (SYNTHETIC_EMAIL_DOMAINS.includes(domain as (typeof SYNTHETIC_EMAIL_DOMAINS)[number])) {
    return true;
  }
  return domain.endsWith(".issm.test") || domain.endsWith(".issm.invalid");
}

/**
 * Prefer an explicit server-stored class when present; otherwise fall back to
 * synthetic-email detection for exclusion-only paths.
 */
export function resolveDataClass(input: {
  dataClass?: string | null;
  email?: string | null;
}): DataClass {
  const stored = String(input.dataClass ?? "")
    .trim()
    .toUpperCase();
  if (stored === "TEST" || stored === "REAL") return stored;
  return isSyntheticIdentityEmail(input.email) ? "TEST" : "REAL";
}

export function isTestDataClass(input: {
  dataClass?: string | null;
  email?: string | null;
}): boolean {
  return resolveDataClass(input) === "TEST";
}

export function isRealDataClass(input: {
  dataClass?: string | null;
  email?: string | null;
}): boolean {
  return resolveDataClass(input) === "REAL";
}

export function sameDataClass(actor: DataClass, record: DataClass): boolean {
  return actor === record;
}

/**
 * Apply a PostgREST exclusion for known @issm.test fixture mailboxes.
 * Exclusion-only — never used to grant elevated access.
 */
export function applyExcludeSyntheticEmails<
  T extends { not: (column: string, operator: string, value: string) => T },
>(query: T, column = "email"): T {
  return query
    .not(column, "ilike", "%@issm.test")
    .not(column, "ilike", "%.issm.test")
    .not(column, "ilike", "%@issm.example")
    .not(column, "ilike", "%@pending-email.issm.invalid");
}

/**
 * Institutional counts.
 * Before users.data_class exists, known synthetic emails are excluded.
 * When the column exists, stored REAL membership replaces that email filter.
 * Unknown rows are not moved into TEST by this filter.
 */
export function applyInstitutionalUserScope<T>(
  query: T,
  options: { storedDataClass: boolean },
  column = "email",
): T {
  if (!options.storedDataClass) {
    return applyExcludeSyntheticEmails(
      query as Parameters<typeof applyExcludeSyntheticEmails>[0],
      column,
    ) as T;
  }
  return (query as unknown as { eq: (column: string, value: string) => T }).eq(
    "data_class",
    "REAL",
  );
}

export function dataClassColumnMissing(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const message = error.message ?? "";
  return error.code === "42703" || error.code === "PGRST204" || message.includes("data_class");
}
