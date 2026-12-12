/**
 * Pure parity helpers for Lead Desk / dashboard queue KPI counts.
 * Mirrors countLeadQueuesByIndexedHeadCounts base filters + bucket rules so the
 * SECURITY DEFINER RPC and indexed-head fallback stay semantically identical.
 */

export type LeadQueueCountProfile = "full" | "dashboard";

export type LeadQueueParityFlags = {
  actorUserId: string;
  /** From loadServiceLeadReadAccess — null for managers. */
  assignedToUserId: string | null;
  /** isCounsellorLeadScoped(ctx) — input flag, not ORed with assignedToUserId. */
  counsellorScoped: boolean;
  /** !ctx.canViewUnassignedLeads */
  excludeUnassigned: boolean;
  profile: LeadQueueCountProfile;
};

export type LeadQueueParityRow = {
  id: string;
  assigned_to_user_id: string | null;
  status: string;
  next_follow_up_at: string | null;
  scope_id: string | null;
};

export type LeadQueueCountTotals = {
  ALL: number;
  MY: number;
  UNASSIGNED: number;
  ASSIGNED: number;
  NEEDS_FOLLOW_UP: number;
  OVERDUE: number;
  QUALIFIED: number;
  CONVERTED: number;
};

const OPEN = new Set(["NEW", "CONTACTED", "FOLLOW_UP", "QUALIFIED"]);

/** Local counsellorScoped used for ASSIGNED suppression in the fallback. */
export function effectiveCounsellorScoped(flags: LeadQueueParityFlags): boolean {
  return flags.counsellorScoped || flags.assignedToUserId !== null;
}

/** hideUnassigned — zeros the UNASSIGNED bucket in the fallback. */
export function hideUnassignedBucket(flags: LeadQueueParityFlags): boolean {
  return flags.counsellorScoped || flags.excludeUnassigned;
}

/**
 * Same base-row assignee restrictions as the indexed-head `base()` builder
 * plus applyLeadReadAccess assignee clamp (scope filters are separate).
 */
export function rowMatchesAssigneeBase(
  row: Pick<LeadQueueParityRow, "assigned_to_user_id">,
  flags: LeadQueueParityFlags,
): boolean {
  // Mirrors: if (counsellorScoped && !assignedToUserId) eq actor
  // else if (!canViewUnassigned) not null
  if (flags.counsellorScoped && !flags.assignedToUserId) {
    if (row.assigned_to_user_id !== flags.actorUserId) return false;
  } else if (flags.excludeUnassigned) {
    if (row.assigned_to_user_id == null) return false;
  }
  // Mirrors applyLeadReadAccess assignee clamp when access.assignedToUserId is set.
  if (flags.assignedToUserId && row.assigned_to_user_id !== flags.assignedToUserId) {
    return false;
  }
  return true;
}

export function rowMatchesScope(
  row: Pick<LeadQueueParityRow, "scope_id">,
  scopeIds: string[],
  includeUnscoped: boolean,
): boolean {
  if (!includeUnscoped) return scopeIds.includes(row.scope_id ?? "");
  if (scopeIds.length === 0) return row.scope_id == null;
  return row.scope_id == null || scopeIds.includes(row.scope_id);
}

export function bucketLeadQueueCountsFromParityRows(
  rows: LeadQueueParityRow[],
  flags: LeadQueueParityFlags,
  opts: {
    scopeIds: string[];
    includeUnscoped: boolean;
    todayStart: string;
    todayEnd: string;
    leadIds?: string[] | null;
  },
): LeadQueueCountTotals {
  const leadIdSet =
    opts.leadIds && opts.leadIds.length > 0 ? new Set(opts.leadIds) : null;
  const base = rows.filter((row) => {
    if (leadIdSet && !leadIdSet.has(row.id)) return false;
    if (!rowMatchesAssigneeBase(row, flags)) return false;
    if (!rowMatchesScope(row, opts.scopeIds, opts.includeUnscoped)) return false;
    return true;
  });

  const open = (row: LeadQueueParityRow) => OPEN.has(row.status);
  const suppressAssigned = effectiveCounsellorScoped(flags);
  const suppressUnassigned = hideUnassignedBucket(flags);
  const dashboard = flags.profile === "dashboard";

  return {
    ALL: base.length,
    MY: dashboard
      ? 0
      : base.filter((row) => row.assigned_to_user_id === flags.actorUserId).length,
    UNASSIGNED: suppressUnassigned
      ? 0
      : base.filter(
          (row) => row.assigned_to_user_id == null && open(row),
        ).length,
    ASSIGNED:
      dashboard || suppressAssigned
        ? 0
        : base.filter((row) => row.assigned_to_user_id != null).length,
    QUALIFIED: dashboard ? 0 : base.filter((row) => row.status === "QUALIFIED").length,
    CONVERTED: dashboard ? 0 : base.filter((row) => row.status === "CONVERTED").length,
    NEEDS_FOLLOW_UP: base.filter(
      (row) =>
        open(row) &&
        row.next_follow_up_at != null &&
        row.next_follow_up_at >= opts.todayStart &&
        row.next_follow_up_at <= opts.todayEnd,
    ).length,
    OVERDUE: base.filter(
      (row) =>
        open(row) &&
        row.next_follow_up_at != null &&
        row.next_follow_up_at < opts.todayStart,
    ).length,
  };
}

/** Cache key fragments that must change whenever permission/date boundaries change. */
export function buildLeadQueueCountCacheKeyParts(input: {
  institutionId: string;
  actorUserId: string;
  profile: LeadQueueCountProfile;
  assignedToUserId: string | null;
  counsellorScoped: boolean;
  excludeUnassigned: boolean;
  includeUnscoped: boolean;
  scopeIds: string[];
  todayStart: string;
  todayEnd: string;
}): string[] {
  return [
    input.institutionId,
    input.actorUserId,
    input.profile,
    input.assignedToUserId ?? "",
    input.counsellorScoped ? "c1" : "c0",
    input.excludeUnassigned ? "xu1" : "xu0",
    input.includeUnscoped ? "1" : "0",
    [...input.scopeIds].sort().join(","),
    input.todayStart,
    input.todayEnd,
  ];
}
