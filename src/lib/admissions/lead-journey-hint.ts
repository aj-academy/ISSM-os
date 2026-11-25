import type { AdmissionLeadAssignmentEvent } from "@/types/admissions";

export type LeadPreviousCounsellorHint = {
  previousCounsellorName: string;
  isNamed: boolean;
  newCounsellorName: string | null;
  reason: string | null;
  performedAt: string;
  performedByName: string | null;
};

/**
 * Extracts the latest handover / reassignment hint for Lead Journey surfaces.
 * Returns null when the lead has never been reassigned.
 * Falls back to a safe non-UUID label ("another counsellor") when RLS hides
 * another staff member's directory row from a counsellor viewer.
 */
export function extractLatestReassignmentHint(
  assignmentEvents: readonly AdmissionLeadAssignmentEvent[],
): LeadPreviousCounsellorHint | null {
  const reassignments = assignmentEvents.filter(
    (event) => event.event_type === "LEAD_REASSIGNED" || Boolean(event.previous_owner_user_id),
  );
  if (reassignments.length === 0) return null;

  const latest = [...reassignments].sort(
    (a, b) => new Date(b.performed_at).getTime() - new Date(a.performed_at).getTime(),
  )[0];
  if (!latest) return null;

  const named = latest.previous_owner_name?.trim() || "";
  return {
    previousCounsellorName: named || "another counsellor",
    isNamed: Boolean(named),
    newCounsellorName: latest.new_owner_name?.trim() || null,
    reason: latest.reason?.trim() || null,
    performedAt: latest.performed_at,
    performedByName: latest.performed_by_name?.trim() || null,
  };
}
