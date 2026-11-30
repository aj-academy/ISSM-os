import type { LeadDeskQueueCounts } from "@/lib/admissions/lead-desk-table";

const OPEN_STATUSES = new Set(["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"]);

/** Lean projection used for one-pass queue KPI bucketing (no embeds). */
export type LeadQueueLeanRow = {
  assigned_to_user_id: string | null;
  status: string;
  next_follow_up_at: string | null;
};

/**
 * Bucket queue KPIs from a lean row set — O(n) `.length` style counters.
 * Prefer this over 8× exact `count` round-trips when service-role can read the page.
 */
export function bucketLeadQueueCountsFromRows(
  rows: readonly LeadQueueLeanRow[],
  input: {
    userId: string;
    todayStart: string;
    todayEnd: string;
    counsellorScoped: boolean;
  },
): LeadDeskQueueCounts {
  const uid = input.userId;
  let my = 0;
  let unassigned = 0;
  let assigned = 0;
  let qualified = 0;
  let converted = 0;
  let needsFollowUp = 0;
  let overdue = 0;

  for (const row of rows) {
    const status = row.status;
    const owner = row.assigned_to_user_id;
    const followUp = row.next_follow_up_at;
    const open = OPEN_STATUSES.has(status);

    if (owner === uid) my += 1;
    if (owner == null && open) unassigned += 1;
    if (owner != null) assigned += 1;
    if (status === "QUALIFIED") qualified += 1;
    if (status === "CONVERTED") converted += 1;
    if (open && followUp) {
      if (followUp >= input.todayStart && followUp <= input.todayEnd) needsFollowUp += 1;
      else if (followUp < input.todayStart) overdue += 1;
    }
  }

  return {
    ALL: rows.length,
    MY: my,
    UNASSIGNED: input.counsellorScoped ? 0 : unassigned,
    ASSIGNED: input.counsellorScoped ? 0 : assigned,
    NEEDS_FOLLOW_UP: needsFollowUp,
    OVERDUE: overdue,
    QUALIFIED: qualified,
    CONVERTED: converted,
  };
}
