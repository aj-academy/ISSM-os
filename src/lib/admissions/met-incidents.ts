/**
 * MET 3-strike tab-switch incident policy (pure domain helpers).
 *
 * - 1st confirmed incident: Warning
 * - 2nd confirmed incident: Final Warning
 * - 3rd confirmed incident: Automatic submission & administrative review
 *
 * Correlated visibilitychange / blur / fullscreenexit events within the
 * deduplication window collapse into a single confirmed incident.
 */

export const MET_MAX_TAB_SWITCH_INCIDENTS = 3;
export const MET_TAB_SWITCH_DEDUP_WINDOW_SECONDS = 5;

export type MetMalpracticeStatus =
  | "NONE"
  | "FLAGGED_AUTO_SUBMITTED"
  | "UNDER_REVIEW"
  | "CLEARED"
  | "CONFIRMED_MALPRACTICE";

export type MetIncidentAction =
  | "LOGGED"
  | "DEDUPLICATED"
  | "WARNING"
  | "FINAL_WARNING"
  | "AUTO_SUBMITTED"
  | "IGNORED"
  | "NOT_IN_PROGRESS";

export type MetIncidentResult = {
  accepted: boolean;
  action: MetIncidentAction;
  incidentCount: number;
  attemptStatus?: string;
  malpracticeStatus?: MetMalpracticeStatus;
};

export const TAB_SWITCH_MONITORING_EVENTS = new Set([
  "TAB_HIDDEN",
  "WINDOW_BLUR",
  "FULLSCREEN_EXIT",
]);

export function isTabSwitchIncidentEvent(eventType: string): boolean {
  return TAB_SWITCH_MONITORING_EVENTS.has(eventType);
}

export function isMalpracticeBlockingProgression(
  status: string | null | undefined,
): boolean {
  return (
    status === "FLAGGED_AUTO_SUBMITTED" ||
    status === "UNDER_REVIEW" ||
    status === "CONFIRMED_MALPRACTICE"
  );
}

export function getMetIncidentBanner(
  action: MetIncidentAction,
  incidentCount: number,
): {
  severity: "warning" | "danger";
  title: string;
  body: string;
} | null {
  if (action === "WARNING" || (action === "DEDUPLICATED" && incidentCount === 1)) {
    return {
      severity: "warning",
      title: `Warning (${incidentCount} of ${MET_MAX_TAB_SWITCH_INCIDENTS}): Tab switch or window focus loss detected`,
      body: "Stay on the assessment tab until you submit. Further tab switches or focus losses will trigger a final warning and automatic submission.",
    };
  }
  if (action === "FINAL_WARNING" || (action === "DEDUPLICATED" && incidentCount === 2)) {
    return {
      severity: "danger",
      title: `Final Warning (${incidentCount} of ${MET_MAX_TAB_SWITCH_INCIDENTS}): Return to the assessment immediately`,
      body: "One more confirmed tab switch, window focus loss, or fullscreen exit will automatically submit your assessment for administrative review.",
    };
  }
  if (action === "AUTO_SUBMITTED" || incidentCount >= MET_MAX_TAB_SWITCH_INCIDENTS) {
    return {
      severity: "danger",
      title: "Assessment automatically submitted for administrative review",
      body: "Three confirmed tab-switch or focus-loss incidents were recorded. Your saved answers have been preserved and forwarded to Admissions for review.",
    };
  }
  return null;
}
