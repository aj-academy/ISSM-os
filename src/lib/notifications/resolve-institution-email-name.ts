import { ISSM_INSTITUTION_DISPLAY_NAME } from "@/lib/email/institution-branding";

/**
 * Resolve the institution display name for Academics transactional email.
 * Prefers event metadata, then a DB-provided name, then the ISSM brand default.
 * Never returns the legacy placeholder "Your college".
 */
export function resolveInstitutionEmailName(input: {
  metadataInstitutionName?: string | null;
  lookedUpInstitutionName?: string | null;
  fallback?: string;
}): string {
  const fromMeta = String(input.metadataInstitutionName ?? "").trim();
  if (fromMeta && !isPlaceholderInstitutionName(fromMeta)) return fromMeta;
  const fromDb = String(input.lookedUpInstitutionName ?? "").trim();
  if (fromDb && !isPlaceholderInstitutionName(fromDb)) return fromDb;
  const fallback = String(input.fallback ?? ISSM_INSTITUTION_DISPLAY_NAME).trim();
  return fallback || ISSM_INSTITUTION_DISPLAY_NAME;
}

export function isPlaceholderInstitutionName(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return (
    normalized.length === 0 ||
    normalized === "your college" ||
    normalized === "your college." ||
    normalized === "college"
  );
}
