/**
 * Durable once-per-calendar-day claim keys for staff SMTP alerts.
 * SMTP ignores Idempotency-Key; callers must claim before send.
 */

export function staffOpsAlertCivilDay(now = new Date(), timeZone = "Asia/Kolkata"): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

/** alert_key max length on admission_whatsapp_ops_alerts is 120. */
export function staffVendorAckBacklogAlertKey(institutionId: string, civilDay: string): string {
  const key = `STAFF_EMAIL:vendor-ack-backlog:${civilDay}`;
  // Institution is scoped by column; keep key short and stable per day.
  void institutionId;
  return key.slice(0, 120);
}

/** alert_key for a single terminal communication job failure. Unique per institution. */
export function staffCommJobTerminalAlertKey(jobId: string): string {
  const key = `STAFF_EMAIL:comm-job-fail:${jobId}`;
  return key.slice(0, 120);
}

/**
 * alert_key for institution-scoped daily terminal failure alert slots.
 * Enforces a daily cap per institution to prevent flooding staff in mass failure incidents.
 */
export function staffCommJobDailyAlertSlotKey(civilDay: string, slotIndex: number): string {
  const key = `STAFF_EMAIL:comm-job-day-slot:${civilDay}:${slotIndex}`;
  return key.slice(0, 120);
}

export const DEFAULT_COMM_JOB_FAILURE_DAILY_ALERT_CAP = 3;

export function isUniqueViolation(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "23505") return true;
  return /duplicate key|unique constraint/i.test(error.message ?? "");
}
