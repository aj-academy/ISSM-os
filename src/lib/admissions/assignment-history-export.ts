import { formatAdmissionDateTime } from "@/lib/admissions/display-datetime";
import { toCsv } from "@/lib/imports/csv";
import type { AdmissionLeadAssignmentEvent } from "@/types/admissions";

export const ASSIGNMENT_HISTORY_CSV_HEADERS = [
  "Timestamp",
  "Lead Number",
  "Lead Name",
  "Source",
  "Programme",
  "Action",
  "Previous Owner",
  "New Owner",
  "Operator Reason",
  "Admin Remarks",
  "Actor",
  "Operation Batch ID",
] as const;

/** Neutralize CSV/Excel formula injection on string cells. */
export function safeAssignmentHistoryCsvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) return `'${text}`;
  return text;
}

export function assignmentHistoryExportFilename(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "00";
  return `lead-assignment-history-${get("year")}${get("month")}${get("day")}-${get("hour")}${get("minute")}.csv`;
}

export function buildAssignmentHistoryCsv(
  events: readonly AdmissionLeadAssignmentEvent[],
  timeZone: string | null = null,
): string {
  const rows = events.map((item) => {
    const isReassignment = Boolean(item.previous_owner_user_id) || item.event_type === "LEAD_REASSIGNED";
    const isUnassigned = !item.new_owner_user_id;
    const actionLabel = isReassignment
      ? "Reassignment"
      : isUnassigned
        ? "Unassigned"
        : "Initial Assignment";
    const programmeLabel = item.lead_programme_code
      ? `${item.lead_programme_code}${item.lead_programme_name ? ` — ${item.lead_programme_name}` : ""}`
      : item.lead_programme_name ?? "";
    return [
      safeAssignmentHistoryCsvCell(formatAdmissionDateTime(item.performed_at, timeZone)),
      safeAssignmentHistoryCsvCell(item.lead_number ?? item.lead_id),
      safeAssignmentHistoryCsvCell(item.lead_name ?? ""),
      safeAssignmentHistoryCsvCell(item.lead_source ?? ""),
      safeAssignmentHistoryCsvCell(programmeLabel),
      safeAssignmentHistoryCsvCell(actionLabel),
      safeAssignmentHistoryCsvCell(
        item.previous_owner_name ??
          (item.previous_owner_user_id ? item.previous_owner_user_id.slice(0, 8) : ""),
      ),
      safeAssignmentHistoryCsvCell(
        item.new_owner_name ??
          (item.new_owner_user_id ? item.new_owner_user_id.slice(0, 8) : "Unassigned"),
      ),
      safeAssignmentHistoryCsvCell(item.reason ?? ""),
      safeAssignmentHistoryCsvCell(item.admin_remarks ?? ""),
      safeAssignmentHistoryCsvCell(
        item.performed_by_name ?? (item.performed_by ? item.performed_by.slice(0, 8) : "System"),
      ),
      safeAssignmentHistoryCsvCell(item.operation_batch_id ?? ""),
    ];
  });

  return `\uFEFF${toCsv([...ASSIGNMENT_HISTORY_CSV_HEADERS], rows)}`;
}
