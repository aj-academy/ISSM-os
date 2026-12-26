/**
 * Pure helpers for the Source-wise Lead and Call Feedback report.
 * Status labels come from recorded lead/call values — never placeholders.
 */

import {
  ADMISSION_LEAD_CALL_OUTCOME_LABELS,
  ADMISSION_LEAD_STATUS_LABELS,
  ADMISSION_APPLICATION_STATUS_LABELS,
  admissionLeadSourceLabel,
  type AdmissionApplicationStatus,
  type AdmissionLeadCallOutcome,
  type AdmissionLeadStatus,
} from "@/types/admissions";

export const SOURCE_LEAD_PAGE_SIZES = [25, 50, 100] as const;
export const SOURCE_LEAD_DEFAULT_PAGE_SIZE = 50;
export const SOURCE_LEAD_QUERY_CHUNK = 1000;
export const SOURCE_LEAD_IN_CHUNK = 150;

export type SourceLeadContactedState = "CONTACTED" | "NOT_CONTACTED";

export type SourceLeadCallSnapshot = {
  id: string;
  leadId: string;
  outcome: string;
  remarks: string | null;
  calledAt: string;
  staffUserId: string | null;
};

export type SourceLeadCallAggregate = {
  attemptCount: number;
  latest: SourceLeadCallSnapshot | null;
};

export function isKnownLeadStatus(value: string): value is AdmissionLeadStatus {
  return value in ADMISSION_LEAD_STATUS_LABELS;
}

export function leadStatusLabel(status: string | null | undefined): string {
  if (!status) return "—";
  return isKnownLeadStatus(status) ? ADMISSION_LEAD_STATUS_LABELS[status] : status;
}

export function callOutcomeLabel(outcome: string | null | undefined): string {
  if (!outcome) return "—";
  return (
    ADMISSION_LEAD_CALL_OUTCOME_LABELS[outcome as AdmissionLeadCallOutcome] ?? outcome
  );
}

export function applicationStatusLabel(status: string | null | undefined): string {
  if (!status) return "Not submitted";
  return (
    ADMISSION_APPLICATION_STATUS_LABELS[status as AdmissionApplicationStatus] ?? status
  );
}

export function sourceDisplayLabel(
  code: string | null | undefined,
  catalogueName?: string | null,
): string {
  if (catalogueName && catalogueName.trim()) return catalogueName.trim();
  return admissionLeadSourceLabel(code);
}

export function compareCallsNewestFirst(
  a: Pick<SourceLeadCallSnapshot, "calledAt" | "id">,
  b: Pick<SourceLeadCallSnapshot, "calledAt" | "id">,
): number {
  const byTime = b.calledAt.localeCompare(a.calledAt);
  if (byTime !== 0) return byTime;
  return b.id.localeCompare(a.id);
}

export function aggregateCallsByLead(
  calls: SourceLeadCallSnapshot[],
): Map<string, SourceLeadCallAggregate> {
  const byLead = new Map<string, SourceLeadCallAggregate>();
  for (const call of calls) {
    const current = byLead.get(call.leadId) ?? { attemptCount: 0, latest: null };
    current.attemptCount += 1;
    if (!current.latest || compareCallsNewestFirst(call, current.latest) < 0) {
      current.latest = call;
    }
    byLead.set(call.leadId, current);
  }
  return byLead;
}

export function callFallsInRange(
  calledAt: string,
  range: { fromIso: string; toIso: string } | null,
): boolean {
  if (!range) return true;
  return calledAt >= range.fromIso && calledAt <= range.toIso;
}

export function formatLeadFeedback(latest: SourceLeadCallSnapshot | null): string {
  if (!latest) return "Not Contacted";
  const remarks = (latest.remarks ?? "").trim();
  const status = callOutcomeLabel(latest.outcome);
  return remarks ? `${status} · ${remarks}` : status;
}

export function formatCompleteCallHistory(
  calls: SourceLeadCallSnapshot[],
  formatDateTime: (iso: string) => string,
  staffNames?: Map<string, string>,
): string {
  if (calls.length === 0) return "Not Contacted";
  const ordered = calls.slice().sort(compareCallsNewestFirst);
  return ordered
    .map((call) => {
      const when = formatDateTime(call.calledAt);
      const status = callOutcomeLabel(call.outcome);
      const staff = call.staffUserId ? staffNames?.get(call.staffUserId) : undefined;
      const remarks = (call.remarks ?? "").trim();
      const head = staff ? `${when} · ${status} (${staff})` : `${when} · ${status}`;
      return remarks ? `${head}: ${remarks}` : head;
    })
    .join(" | ");
}

export type SourceLeadSummaryInput = {
  leadStatus: string;
  nextFollowUpAt: string | null;
  applicationStatus: string | null;
  attemptCount: number;
  latestOutcome: string | null;
};

export type SourceLeadSummaryCounts = {
  totalLeads: number;
  contactedLeads: number;
  notContactedLeads: number;
  interestedLeads: number;
  notInterestedLeads: number;
  followUpPending: number;
  applicationsSubmitted: number;
  totalCallAttempts: number;
};

/**
 * Summary definitions aligned with existing Admissions statuses:
 * - Contacted / Not contacted: at least one recorded call attempt vs none
 * - Interested: latest recorded call outcome INTERESTED
 * - Not interested: lead status NOT_INTERESTED or latest call outcome NOT_INTERESTED
 * - Follow-up pending: lead.next_follow_up_at is set
 * - Applications submitted: linked application status SUBMITTED
 */
export function summarizeSourceLeads(rows: SourceLeadSummaryInput[]): SourceLeadSummaryCounts {
  const counts: SourceLeadSummaryCounts = {
    totalLeads: rows.length,
    contactedLeads: 0,
    notContactedLeads: 0,
    interestedLeads: 0,
    notInterestedLeads: 0,
    followUpPending: 0,
    applicationsSubmitted: 0,
    totalCallAttempts: 0,
  };
  for (const row of rows) {
    counts.totalCallAttempts += row.attemptCount;
    if (row.attemptCount > 0) counts.contactedLeads += 1;
    else counts.notContactedLeads += 1;
    if (row.latestOutcome === "INTERESTED") counts.interestedLeads += 1;
    if (row.leadStatus === "NOT_INTERESTED" || row.latestOutcome === "NOT_INTERESTED") {
      counts.notInterestedLeads += 1;
    }
    if (row.nextFollowUpAt) counts.followUpPending += 1;
    if (row.applicationStatus === "SUBMITTED") counts.applicationsSubmitted += 1;
  }
  return counts;
}

export function sourceLeadSummaryStats(counts: SourceLeadSummaryCounts) {
  return [
    { label: "Total leads", value: counts.totalLeads },
    { label: "Contacted leads", value: counts.contactedLeads },
    { label: "Not contacted leads", value: counts.notContactedLeads },
    { label: "Interested leads", value: counts.interestedLeads },
    { label: "Not interested leads", value: counts.notInterestedLeads },
    { label: "Follow-up pending", value: counts.followUpPending },
    { label: "Applications submitted", value: counts.applicationsSubmitted },
    { label: "Total call attempts", value: counts.totalCallAttempts },
  ];
}

export const SOURCE_LEAD_SUMMARY_COLUMNS = [
  { key: "name", label: "Student Name" },
  { key: "mobile", label: "Student Mobile Number" },
  { key: "email", label: "Email ID" },
  { key: "source", label: "Lead Source" },
  { key: "programme", label: "Programme" },
  { key: "createdAt", label: "Lead Created Date" },
  { key: "assignedTo", label: "Assigned Counsellor" },
  { key: "leadStatus", label: "Current Lead Status" },
  { key: "latestCallStatus", label: "Latest Call Status" },
  { key: "latestFeedback", label: "Latest Call Feedback and Remarks" },
  { key: "completeCallHistory", label: "Complete Call History" },
  { key: "lastCallAt", label: "Last Call Date and Time" },
  { key: "callAttempts", label: "Total Call Attempts" },
  { key: "nextFollowUpAt", label: "Next Follow-up Date" },
  { key: "applicationStatus", label: "Application Status" },
] as const;

export const SOURCE_LEAD_HISTORY_COLUMNS = [
  { key: "name", label: "Student Name" },
  { key: "mobile", label: "Student Mobile Number" },
  { key: "email", label: "Email ID" },
  { key: "source", label: "Lead Source" },
  { key: "programme", label: "Programme" },
  { key: "assignedTo", label: "Assigned Counsellor" },
  { key: "leadStatus", label: "Current Lead Status" },
  { key: "callStaff", label: "Call Counsellor" },
  { key: "calledAt", label: "Call Date and Time" },
  { key: "callStatus", label: "Call Status" },
  { key: "feedback", label: "Complete Feedback" },
  { key: "contactState", label: "Contact State" },
  { key: "applicationStatus", label: "Application Status" },
] as const;

export const SOURCE_LEAD_SOURCE_SUMMARY_COLUMNS = [
  { key: "source", label: "Lead Source" },
  { key: "totalLeads", label: "Total Leads" },
  { key: "contactedLeads", label: "Contacted Leads" },
  { key: "notContactedLeads", label: "Not Contacted Leads" },
  { key: "interestedLeads", label: "Interested Leads" },
  { key: "notInterestedLeads", label: "Not Interested Leads" },
  { key: "followUpPending", label: "Follow-up Pending" },
  { key: "applicationsSubmitted", label: "Applications Submitted" },
  { key: "totalCallAttempts", label: "Total Call Attempts" },
] as const;
