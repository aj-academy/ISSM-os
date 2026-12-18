/**
 * High-frequency Admissions triage routes.
 * Use pointer-down `router.prefetch` instead of Link viewport or hover/focus
 * prefetching so sidebar mounts and layout shifts do not storm RSC payloads.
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
 * Call on pointer-down immediately before navigation — never on mount, hover, or focus.
 */
export function prefetchAdmissionsHref(
  prefetch: (href: string) => void,
  href: string,
): void {
  const normalized = normalizeAdmissionsHref(href);
  if (!normalized.startsWith("/admissions")) return;
  prefetch(href);
}
