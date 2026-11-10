/**
 * Placements transactional email — product-gated (pure).
 * Staff welcome email remains independent (existing invite path).
 * Student/employer journey emails stay OFF until ISSM_PLACEMENTS_TRANSACTIONAL_EMAIL_ENABLED=true
 * and per-event product approval.
 */

function truthyFlag(raw: string | undefined | null): boolean {
  const normalized = String(raw ?? "")
    .trim()
    .toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "yes";
}

export function isPlacementsTransactionalEmailEnabled(
  raw: string | undefined | null = process.env.ISSM_PLACEMENTS_TRANSACTIONAL_EMAIL_ENABLED,
): boolean {
  return truthyFlag(raw);
}

export const PLACEMENT_EMAIL_EVENT_KEYS = [
  "PLACEMENT_INTERVIEW_SCHEDULED",
  "PLACEMENT_INTERVIEW_RESCHEDULED",
  "PLACEMENT_INTERVIEW_CANCELLED",
  "PLACEMENT_OFFER_PUBLISHED",
  "PLACEMENT_JOINING_FINALIZED",
] as const;

export type PlacementEmailEventKey = (typeof PLACEMENT_EMAIL_EVENT_KEYS)[number];

/** Per-event defaults — all false until product enables individually via env JSON or future policy table. */
export const DEFAULT_PLACEMENT_EMAIL_EVENT_POLICY: Record<PlacementEmailEventKey, boolean> = {
  PLACEMENT_INTERVIEW_SCHEDULED: false,
  PLACEMENT_INTERVIEW_RESCHEDULED: false,
  PLACEMENT_INTERVIEW_CANCELLED: false,
  PLACEMENT_OFFER_PUBLISHED: false,
  PLACEMENT_JOINING_FINALIZED: false,
};

export function isPlacementEmailEventEnabled(
  eventKey: PlacementEmailEventKey,
  masterEnabled: boolean = isPlacementsTransactionalEmailEnabled(),
  policy: Partial<Record<PlacementEmailEventKey, boolean>> = DEFAULT_PLACEMENT_EMAIL_EVENT_POLICY,
): boolean {
  if (!masterEnabled) return false;
  return Boolean(policy[eventKey]);
}
