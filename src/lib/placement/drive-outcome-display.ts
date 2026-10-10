/**
 * Drive outcome roster display helpers — client-safe (no server-only imports).
 * These are the pure UI mapping functions for PlacementDriveOutcomeRosterRow.
 */
import type { PlacementDriveOutcomeRosterRow } from "@/types/placement";

/**
 * Summarize a drive outcome roster for the summary cards.
 */
export function summarizeDriveOutcomeRoster(rows: PlacementDriveOutcomeRosterRow[]) {
  const total = rows.length;
  // "cleared" for summary = actionable SELECTED (PUBLISHED/CLOSED header) — matches Cleared tab
  const actionable = rows.filter(
    (r) =>
      r.final_result_status === "SELECTED" &&
      r.final_selection_header_status &&
      ["PUBLISHED", "CLOSED"].includes(r.final_selection_header_status),
  );
  const cleared = actionable; // alias for clarity
  const notCleared = rows.filter(
    (r) =>
      r.final_result_status === "NOT_SELECTED" ||
      r.final_result_status === "WAITLISTED" ||
      r.final_result_status === "WITHDRAWN",
  );
  // Pending tab = no result OR Draft Cleared (SELECTED under DRAFT/RESULTS_DRAFT).
  // NOT_SELECTED / WAITLISTED / WITHDRAWN are counted under Not Cleared only.
  const pending = rows.filter((r) => {
    if (
      r.final_result_status === "NOT_SELECTED" ||
      r.final_result_status === "WAITLISTED" ||
      r.final_result_status === "WITHDRAWN"
    ) {
      return false;
    }
    if (
      r.final_result_status === "SELECTED" &&
      r.final_selection_header_status &&
      ["PUBLISHED", "CLOSED"].includes(r.final_selection_header_status)
    ) {
      return false;
    }
    return true;
  });
  const draftCleared = rows.filter(
    (r) =>
      r.final_result_status === "SELECTED" &&
      r.final_selection_header_status &&
      ["DRAFT", "RESULTS_DRAFT"].includes(r.final_selection_header_status),
  );
  const withOffers = actionable.filter((r) => r.offer_id != null);
  const accepted = actionable.filter((r) => r.offer_status === "ACCEPTED");
  const declined = actionable.filter((r) => r.offer_status === "DECLINED");
  const joined = actionable.filter((r) => r.joining_status === "JOINED");
  const notJoined = actionable.filter((r) => r.joining_status === "NOT_JOINED");
  const awaitingJoining = actionable.filter((r) => r.joining_status === "AWAITING_JOINING");
  const letterReceived = actionable.filter(
    (r) => r.offer_letter_received_at != null || r.offer_letter_storage_path != null,
  );

  return {
    totalRegistered: total,
    cleared: cleared.length,
    actionableCleared: actionable.length,
    notCleared: notCleared.length,
    pending: pending.length,
    draftCleared: draftCleared.length,
    withOffers: withOffers.length,
    accepted: accepted.length,
    declined: declined.length,
    awaitingJoining: awaitingJoining.length,
    joined: joined.length,
    notJoined: notJoined.length,
    letterReceived: letterReceived.length,
  };
}
