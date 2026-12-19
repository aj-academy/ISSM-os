import {
  ADMISSION_LEAD_MANUAL_STATUSES,
  ADMISSION_LEAD_STATUSES,
  ADMISSION_LEAD_TRANSITIONS,
  type AdmissionLeadStatus,
} from "@/types/admissions";

export const LEAD_POST_CALL_STORAGE_KEY = "issm.leadPostCall.v1";
export const LEAD_POST_CALL_MIN_AGE_MS = 700;

export type LeadPostCallPending = {
  leadId: string;
  institutionId: string;
  leadLabel: string;
  leadStatus: AdmissionLeadStatus;
  mobile: string;
  startedAt: number;
};

/** Pure gate used by host mount restore and visibility/focus reopen. */
export function resolveLeadPostCallHostState(input: {
  pending: LeadPostCallPending | null;
  now: number;
  visibilityState: DocumentVisibilityState | "hidden" | "visible";
  minAgeMs?: number;
}): { pending: LeadPostCallPending | null; open: boolean } {
  const minAgeMs = input.minAgeMs ?? LEAD_POST_CALL_MIN_AGE_MS;
  if (input.visibilityState !== "visible") {
    return { pending: null, open: false };
  }
  if (!input.pending) {
    return { pending: null, open: false };
  }
  if (input.now - input.pending.startedAt < minAgeMs) {
    return { pending: null, open: false };
  }
  return { pending: input.pending, open: true };
}

export function initialCallOutcomeLeadStatus(
  leadStatus: AdmissionLeadStatus,
): AdmissionLeadStatus {
  return leadStatus === "CONVERTED" ? "CONTACTED" : leadStatus;
}

/**
 * Returns all manually selectable canonical lead statuses for the Log Call Outcome
 * dropdown, irrespective of the lead's current status.
 * CONVERTED remains excluded per the conversion workflow business rule.
 */
export function callOutcomeLeadStatusOptions(
  current: AdmissionLeadStatus,
): AdmissionLeadStatus[] {
  if (current === "CONVERTED") {
    return [...ADMISSION_LEAD_MANUAL_STATUSES];
  }
  const allowed = ADMISSION_LEAD_TRANSITIONS[current] ?? [];
  const set = new Set<AdmissionLeadStatus>([current, ...allowed]);
  return ADMISSION_LEAD_STATUSES.filter((status) => set.has(status) && status !== "CONVERTED");
}

export function leadCallOutcomeFormKey(pending: LeadPostCallPending): string {
  return `${pending.leadId}:${pending.startedAt}`;
}
