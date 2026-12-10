export const APPLICATION_DETAIL_TAB_IDS = [
  "overview",
  "documents",
  "eligibility",
  "assessment",
  "interview",
  "counselling",
  "selection",
  "fees",
  "offer",
  "confirmation",
  "handover",
  "communications",
  "history",
] as const;

export type ApplicationDetailTabId = (typeof APPLICATION_DETAIL_TAB_IDS)[number];

export function isApplicationDetailTabId(value: string): value is ApplicationDetailTabId {
  return (APPLICATION_DETAIL_TAB_IDS as readonly string[]).includes(value);
}

/** Map business-round / next-action tab ids onto detail tabs for prefetch. */
export function detailTabFromJourneyTabId(tabId: string | null | undefined): ApplicationDetailTabId {
  if (!tabId) return "overview";
  if (isApplicationDetailTabId(tabId)) return tabId;
  if (tabId === "met" || tabId === "assessment-met") return "assessment";
  return "overview";
}
