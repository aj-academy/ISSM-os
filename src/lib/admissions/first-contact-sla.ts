/**
 * First-contact SLA (institution-scoped `first_contact_sla_minutes` on
 * admission_lead_assignment_settings). Null means "not configured": no lead
 * is ever flagged and no due time is invented. Bounds mirror the DB check.
 */
export const FIRST_CONTACT_SLA_MIN_MINUTES = 1;
export const FIRST_CONTACT_SLA_MAX_MINUTES = 10080;

export function normalizeFirstContactSlaMinutes(raw: unknown): number | null {
  return typeof raw === "number" &&
    Number.isInteger(raw) &&
    raw >= FIRST_CONTACT_SLA_MIN_MINUTES &&
    raw <= FIRST_CONTACT_SLA_MAX_MINUTES
    ? raw
    : null;
}

/** Breached only when configured and strictly older than the SLA (UTC instants). */
export function isFirstContactSlaBreached(receivedAt: string | null | undefined, slaMinutes: number | null, now: number) {
  if (slaMinutes === null || !receivedAt) return false;
  const received = Date.parse(receivedAt);
  if (!Number.isFinite(received)) return false;
  return now - received > slaMinutes * 60_000;
}
