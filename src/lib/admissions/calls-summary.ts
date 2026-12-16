import { isSuccessfulCallOutcome } from "@/lib/admissions/first-contact-sla";
import {
  ADMISSION_LEAD_CALL_OUTCOMES,
  type AdmissionCallsDailyPoint,
  type AdmissionCallsOutcomeBreakdown,
  type AdmissionCallsSummary,
  type AdmissionLeadCallOutcome,
} from "@/types/admissions";

export type CallsSummaryInputRow = {
  outcome: string;
  duration_seconds: number | null;
  lead_id: string;
  staff_user_id: string;
  staff_name: string | null;
  called_at: string;
};

export function emptyCallsOutcomeBreakdown(): AdmissionCallsOutcomeBreakdown {
  return Object.fromEntries(ADMISSION_LEAD_CALL_OUTCOMES.map((outcome) => [outcome, 0])) as AdmissionCallsOutcomeBreakdown;
}

/** Pure KPI / chart aggregation for Calls / Activities (filter-consistent). */
export function buildCallsSummary(rows: CallsSummaryInputRow[]): AdmissionCallsSummary {
  const outcomeBreakdown = emptyCallsOutcomeBreakdown();
  const leadIds = new Set<string>();
  let durationSum = 0;
  let durationCount = 0;
  const counsellorMap = new Map<
    string,
    {
      staffName: string;
      calls: number;
      connected: number;
      callbackRequested: number;
      leads: Set<string>;
    }
  >();
  const dailyMap = new Map<string, number>();

  for (const row of rows) {
    const outcome = row.outcome as AdmissionLeadCallOutcome;
    if (outcome in outcomeBreakdown) outcomeBreakdown[outcome] += 1;
    leadIds.add(row.lead_id);
    if (typeof row.duration_seconds === "number" && row.duration_seconds >= 0) {
      durationSum += row.duration_seconds;
      durationCount += 1;
    }
    const counsellor = counsellorMap.get(row.staff_user_id) ?? {
      staffName: row.staff_name ?? "Unknown",
      calls: 0,
      connected: 0,
      callbackRequested: 0,
      leads: new Set<string>(),
    };
    counsellor.calls += 1;
    if (isSuccessfulCallOutcome(outcome)) counsellor.connected += 1;
    if (outcome === "CALLBACK_REQUESTED" || outcome === "FOLLOW_UP_REQUIRED") {
      counsellor.callbackRequested += 1;
    }
    counsellor.leads.add(row.lead_id);
    if (!counsellor.staffName && row.staff_name) counsellor.staffName = row.staff_name;
    counsellorMap.set(row.staff_user_id, counsellor);

    const day = row.called_at.slice(0, 10);
    dailyMap.set(day, (dailyMap.get(day) ?? 0) + 1);
  }

  const totalCalls = rows.length;
  const connected = outcomeBreakdown.CONNECTED + outcomeBreakdown.INTERESTED;
  const callbackRequired =
    outcomeBreakdown.CALLBACK_REQUESTED + outcomeBreakdown.FOLLOW_UP_REQUIRED;
  const counsellorStats = [...counsellorMap.entries()]
    .map(([staffUserId, value]) => ({
      staffUserId,
      staffName: value.staffName,
      calls: value.calls,
      connected: value.connected,
      callbackRequested: value.callbackRequested,
      uniqueLeads: value.leads.size,
    }))
    .sort((a, b) => b.calls - a.calls || a.staffName.localeCompare(b.staffName));

  const dailyTrend: AdmissionCallsDailyPoint[] = [...dailyMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, calls]) => ({ date, calls }));

  return {
    totalCalls,
    connected,
    connectedRate: totalCalls > 0 ? connected / totalCalls : null,
    noAnswer: outcomeBreakdown.NO_ANSWER,
    callbackRequired,
    uniqueLeads: leadIds.size,
    averageDurationSeconds: durationCount > 0 ? durationSum / durationCount : null,
    outcomeBreakdown,
    counsellorStats,
    dailyTrend,
  };
}
