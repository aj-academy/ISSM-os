/**
 * First-contact SLA (institution-scoped `first_contact_sla_minutes` on
 * admission_lead_assignment_settings). Null means "not configured": no lead
 * is ever flagged and no due time is invented. Bounds mirror the DB check.
 *
 * Policy (assignment-response SLA):
 * - Clock starts at latest assignment / reassignment performed_at when present,
 *   else lead intake/created time.
 * - Successful first contact = CONNECTED call (or lead status moved off NEW via
 *   a meaningful counsellor interaction). Channel opens / notes do not count.
 * - On reassignment, assignment-response SLA restarts for the new counsellor;
 *   original lead first-contact history remains in call/CRM event rows.
 */
export const FIRST_CONTACT_SLA_MIN_MINUTES = 1;
export const FIRST_CONTACT_SLA_MAX_MINUTES = 10080;

/** Operational labels — derived; do not replace canonical lead.status. */
export const FIRST_CONTACT_OPERATIONAL_STATES = [
  "NEWLY_ASSIGNED",
  "WITHIN_SLA",
  "SLA_DUE_SOON",
  "SLA_BREACHED",
  "CONTACTED",
] as const;
export type FirstContactOperationalState = (typeof FIRST_CONTACT_OPERATIONAL_STATES)[number];

/** Remaining fraction at/below which we surface SLA_DUE_SOON (25%). */
export const FIRST_CONTACT_SLA_DUE_SOON_RATIO = 0.25;

export function normalizeFirstContactSlaMinutes(raw: unknown): number | null {
  return typeof raw === "number" &&
    Number.isInteger(raw) &&
    raw >= FIRST_CONTACT_SLA_MIN_MINUTES &&
    raw <= FIRST_CONTACT_SLA_MAX_MINUTES
    ? raw
    : null;
}

/** Breached only when configured and strictly older than the SLA (UTC instants). */
export function isFirstContactSlaBreached(
  clockStartedAt: string | null | undefined,
  slaMinutes: number | null,
  now: number,
) {
  if (slaMinutes === null || !clockStartedAt) return false;
  const started = Date.parse(clockStartedAt);
  if (!Number.isFinite(started)) return false;
  return now - started > slaMinutes * 60_000;
}

export function firstContactElapsedSeconds(
  clockStartedAt: string | null | undefined,
  firstContactAt: string | null | undefined,
): number | null {
  if (!clockStartedAt || !firstContactAt) return null;
  const start = Date.parse(clockStartedAt);
  const contact = Date.parse(firstContactAt);
  if (!Number.isFinite(start) || !Number.isFinite(contact)) return null;
  return Math.max(0, Math.round((contact - start) / 1000));
}

/**
 * Derive operational first-contact label for queues/dashboards.
 * `hasSuccessfulContact` should reflect CONNECTED call (or equivalent policy).
 */
export function deriveFirstContactOperationalState(input: {
  assignedToUserId: string | null | undefined;
  hasSuccessfulContact: boolean;
  clockStartedAt: string | null | undefined;
  slaMinutes: number | null;
  now?: number;
}): FirstContactOperationalState {
  if (input.hasSuccessfulContact) return "CONTACTED";
  if (!input.assignedToUserId) return "NEWLY_ASSIGNED";

  const now = input.now ?? Date.now();
  const slaMinutes = input.slaMinutes;
  if (slaMinutes === null || !input.clockStartedAt) return "NEWLY_ASSIGNED";

  const started = Date.parse(input.clockStartedAt);
  if (!Number.isFinite(started)) return "NEWLY_ASSIGNED";

  const elapsedMs = now - started;
  const slaMs = slaMinutes * 60_000;
  if (elapsedMs > slaMs) return "SLA_BREACHED";
  if (elapsedMs >= slaMs * (1 - FIRST_CONTACT_SLA_DUE_SOON_RATIO)) return "SLA_DUE_SOON";
  if (elapsedMs >= 0) return "WITHIN_SLA";
  return "NEWLY_ASSIGNED";
}

/** Outcomes that count as successful first contact (not mere attempts). */
export const SUCCESSFUL_CALL_OUTCOMES = ["CONNECTED", "INTERESTED"] as const;

export function isSuccessfulCallOutcome(outcome: string | null | undefined): boolean {
  return (SUCCESSFUL_CALL_OUTCOMES as readonly string[]).includes(String(outcome ?? ""));
}
