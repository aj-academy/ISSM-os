/**
 * High-frequency Admissions triage routes.
 * Prefer hover/focus `router.prefetch` over Link `prefetch={true}` so closed-group
 * sidebar mounts do not storm RSC payloads on every page.
 */
const TRIAGE_PREFETCH_HREFS = new Set([
  "/admissions/dashboard",
  "/admissions/leads",
  "/admissions/applications",
  "/admissions/work",
  "/admissions/duplicates",
  "/admissions/imports",
  "/admissions/counselling",
  "/admissions/assessments",
  "/admissions/interviews",
  "/admissions/confirmed",
  "/admissions/fees",
  "/admissions/offers",
  "/admissions/selected",
  "/admissions/team",
  "/admissions/settings",
]);

export function normalizeAdmissionsHref(href: string): string {
  const path = href.split("?")[0]?.split("#")[0] ?? "";
  return path.length > 1 && path.endsWith("/") ? path.slice(0, -1) : path;
}

/** True for common list/triage destinations (intent prefetch priority). */
export function shouldPrefetchAdmissionsHref(href: string): boolean {
  return TRIAGE_PREFETCH_HREFS.has(normalizeAdmissionsHref(href));
}

/**
 * Soft-nav intent prefetch. Safe for every authorized sidebar link.
 * Call on mouse enter / focus — not on mount.
 */
export function prefetchAdmissionsHref(
  prefetch: (href: string) => void,
  href: string,
): void {
  const normalized = normalizeAdmissionsHref(href);
  if (!normalized.startsWith("/admissions")) return;
  prefetch(href);
}
