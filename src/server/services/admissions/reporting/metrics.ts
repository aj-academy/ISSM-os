/**
 * Admissions MIS + Performance Reports — shared, pure metric definitions.
 *
 * This module intentionally has NO database access and NO "server-only"
 * import so its math can be unit tested directly and reused identically by
 * the Command Center dashboard and every report.
 *
 * ---------------------------------------------------------------------------
 * Funnel stage definitions (institution-scoped counts within the resolved
 * date window):
 *   - Leads:          admission_leads.created_at
 *   - Applications:   admission_applications.submitted_at if not null,
 *                      else admission_applications.created_at
 *   - Eligible:       admission_eligibility_reviews.status in
 *                      (ELIGIBLE, CONDITIONALLY_ELIGIBLE), dated by
 *                      updated_at if it differs from created_at, else
 *                      created_at (i.e. "when the review reached that
 *                      state" — reviews are updated in place, not
 *                      versioned, so updated_at is the best proxy)
 *   - Interviewed:    admission_interviews.status = COMPLETED, dated by
 *                      completed_at if not null, else scheduled_at
 *   - Selected:        admission_selection_decisions.decision = SELECTED,
 *                      dated by created_at
 *   - Offers:          admission_offers.status in (ISSUED, ACCEPTED,
 *                      DECLINED, EXPIRED, WITHDRAWN) — i.e. "offer was
 *                      issued at some point" — dated by issued_at
 *   - Confirmed:       admission_confirmations.status = CONFIRMED, dated
 *                      by confirmed_at
 *
 * Conversion %: safeDivide(count, previousStageCount) * 100, rounded to 1
 * decimal place. A null or zero denominator yields `null` (displayed as
 * "—" in the UI, not 0%, since 0% would incorrectly imply a real ratio).
 * ---------------------------------------------------------------------------
 * Counsellor attribution rule (documented, single source of truth):
 *   "Assigned Leads" for a counsellor + date range = DISTINCT lead_ids from
 *   admission_lead_assignment_events where:
 *     - new_owner_user_id = counsellor
 *     - event_type in (LEAD_ASSIGNED, LEAD_REASSIGNED, ASSIGNMENT_ENGINE_APPLIED)
 *     - performed_at is within the range
 *   UNION leads whose CURRENT assigned_to_user_id = counsellor AND
 *   created_at is within the range (covers create-with-assignee paths that
 *   already have a matching assignment event in normal flows; the union is
 *   idempotent).
 *
 *   Downstream Applications / Selected / Confirmed for a counsellor are
 *   attributed only through those assigned leads' converted_application_id
 *   (lead → application → selection/confirmation). There is no multi-touch
 *   model.
 *
 *   Calls / follow-ups / tasks are attributed to whoever performed them
 *   (staff_user_id / created_by), regardless of current lead ownership.
 *   "Follow-ups Completed" = status COMPLETED; "Overdue Follow-ups" =
 *   status OPEN and due_at < now().
 *
 * Primary lead source attribution:
 *   admission_leads.source only. Duplicates come from
 *   admission_lead_import_batches.duplicate_rows aggregated by batch source
 *   filename/period where available — not multi-touch vendor attribution.
 * ---------------------------------------------------------------------------
 */

export type FunnelStageKey =
  | "leads"
  | "applications"
  | "eligible"
  | "interviewed"
  | "selected"
  | "offers"
  | "confirmed";

export const FUNNEL_STAGE_ORDER: Array<{ key: FunnelStageKey; label: string }> = [
  { key: "leads", label: "Leads" },
  { key: "applications", label: "Application" },
  { key: "eligible", label: "Pre-Screening" },
  { key: "interviewed", label: "R2 Interview" },
  { key: "selected", label: "Selection" },
  { key: "offers", label: "Offer" },
  { key: "confirmed", label: "Confirmed" },
];

export type FunnelCounts = Record<FunnelStageKey, number>;

export type FunnelStage = {
  key: FunnelStageKey;
  label: string;
  count: number;
  conversionFromPrevious: number | null;
  conversionFromFirst: number | null;
};

/**
 * Safe division helper. Returns null (never NaN/Infinity) when the
 * denominator is missing, zero, or non-finite.
 */
export function safeDivide(numerator: number, denominator: number | null | undefined): number | null {
  if (denominator === null || denominator === undefined) return null;
  if (!Number.isFinite(denominator) || denominator === 0) return null;
  if (!Number.isFinite(numerator)) return null;
  return numerator / denominator;
}

/** Conversion percentage rounded to 1 decimal place. null when denom is 0/null. */
export function toConversionPercent(
  numerator: number,
  denominator: number | null | undefined,
): number | null {
  const ratio = safeDivide(numerator, denominator);
  if (ratio === null) return null;
  return Math.round(ratio * 1000) / 10;
}

/** Formats a conversion percent (or null) for display, using "—" for null. */
export function formatConversionPercent(value: number | null): string {
  return value === null ? "—" : `${value}%`;
}

/**
 * Builds ordered funnel stages with conversion-from-previous and
 * conversion-from-first percentages from raw stage counts. Pure — shared by
 * the Command Center dashboard and the Funnel report so both always agree.
 */
export function buildFunnelStages(counts: FunnelCounts): FunnelStage[] {
  const first = counts.leads;
  return FUNNEL_STAGE_ORDER.map((stage, index) => {
    const count = counts[stage.key];
    const previousKey = index === 0 ? null : FUNNEL_STAGE_ORDER[index - 1]!.key;
    const previous = previousKey === null ? null : counts[previousKey];
    return {
      key: stage.key,
      label: stage.label,
      count,
      conversionFromPrevious: previous === null ? null : toConversionPercent(count, previous),
      conversionFromFirst:
        stage.key === "leads" ? null : toConversionPercent(count, first),
    };
  });
}

/** Resolves the date field used for an application per the funnel definition. */
export function resolveApplicationDateValue(row: {
  submitted_at: string | null;
  created_at: string;
}): string {
  return row.submitted_at ?? row.created_at;
}

export type ReportSummaryStat = {
  label: string;
  value: number | string;
};
