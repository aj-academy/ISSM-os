import type {
  AttendanceConductStatus,
  AttendanceStatus,
} from "@/types/attendance";

/**
 * Central Academics Attendance policy (Phase 9D final).
 * Product-confirmed rules live here — do not scatter formulas across pages.
 */

/** Manager-confirmed default threshold (percent). Academic = PERIOD_WISE only. */
export const DEFAULT_ATTENDANCE_THRESHOLD_PERCENT = 75;

/** app_settings key for institution override (jsonb number). */
export const ATTENDANCE_THRESHOLD_SETTING_KEY = "academics.attendance.threshold_percent";

/** TWICE_DAILY business slot defaults (institution-local wall clock). */
export const TWICE_DAILY_SLOT_DEFAULTS = {
  MORNING: { label: "Morning", localTime: "09:00" },
  AFTERNOON: { label: "Afternoon", localTime: "13:30" },
} as const;

/** Conduct statuses that never contribute to academic % denominator. */
export const EXCLUDED_CONDUCT_STATUSES: readonly AttendanceConductStatus[] = [
  "NO_CLASS",
  "FACULTY_LEAVE",
  "COLLEGE_LEAVE",
  "CANCELLED",
] as const;

export function isConductedForCalculation(conduct: AttendanceConductStatus): boolean {
  return conduct === "CONDUCTED";
}

/** Confirmed: PRESENT and OD count as attended. ABSENT does not. */
export function isAttendedStatus(status: AttendanceStatus): boolean {
  return status === "PRESENT" || status === "OD";
}

export function isAbsentStatus(status: AttendanceStatus): boolean {
  return status === "ABSENT";
}

export function isCountedStudentStatus(status: AttendanceStatus): boolean {
  return status === "PRESENT" || status === "ABSENT" || status === "OD";
}

export type AttendancePercentageResult = {
  ok: boolean;
  reason: "OK" | "NO_COUNTABLE_SESSIONS";
  presentCount: number;
  absentCount: number;
  odCount: number;
  attendedCount: number;
  countedSessions: number;
  percentage: number | null;
  thresholdPercent: number;
  meetsThreshold: boolean | null;
  displayPercentage: string | null;
  statusLabel: string;
};

function roundPercent(value: number): number {
  return Math.round(value * 100) / 100;
}

export function formatAttendancePercentage(value: number | null): string | null {
  if (value == null || !Number.isFinite(value)) return null;
  return `${roundPercent(value).toFixed(2)}%`;
}

export function thresholdStatusLabel(
  percentage: number | null,
  thresholdPercent: number,
): string {
  if (percentage == null) return "No conducted classes recorded yet.";
  if (percentage + Number.EPSILON >= thresholdPercent) return "Meets 75% Requirement";
  return "Below 75% Requirement";
}

/**
 * Academic attendance percentage over student statuses from CONDUCTED periods only.
 * Caller must already exclude non-conducted sessions and TWICE_DAILY rows.
 *
 * Formula: (PRESENT + OD) / (PRESENT + OD + ABSENT) × 100
 */
export function calculateAttendancePercentage(
  statuses: AttendanceStatus[],
  thresholdPercent: number = DEFAULT_ATTENDANCE_THRESHOLD_PERCENT,
): AttendancePercentageResult {
  const presentCount = statuses.filter((s) => s === "PRESENT").length;
  const absentCount = statuses.filter((s) => s === "ABSENT").length;
  const odCount = statuses.filter((s) => s === "OD").length;
  const attendedCount = presentCount + odCount;
  const countedSessions = presentCount + odCount + absentCount;

  if (countedSessions === 0) {
    return {
      ok: false,
      reason: "NO_COUNTABLE_SESSIONS",
      presentCount,
      absentCount,
      odCount,
      attendedCount: 0,
      countedSessions: 0,
      percentage: null,
      thresholdPercent,
      meetsThreshold: null,
      displayPercentage: null,
      statusLabel: "No conducted classes recorded yet.",
    };
  }

  const percentage = (attendedCount / countedSessions) * 100;
  const rounded = roundPercent(percentage);
  const meets = rounded + Number.EPSILON >= thresholdPercent;
  return {
    ok: true,
    reason: "OK",
    presentCount,
    absentCount,
    odCount,
    attendedCount,
    countedSessions,
    percentage: rounded,
    thresholdPercent,
    meetsThreshold: meets,
    displayPercentage: formatAttendancePercentage(rounded),
    statusLabel: meets ? "Meets 75% Requirement" : "Below 75% Requirement",
  };
}

export function normalizeThresholdPercent(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 100) {
    return DEFAULT_ATTENDANCE_THRESHOLD_PERCENT;
  }
  return n;
}

export function displayConductOrLifecycle(input: {
  lifecycleStatus: string | null;
  conductStatus: AttendanceConductStatus | null;
  collegeLeave?: boolean;
}): string {
  if (input.collegeLeave || input.conductStatus === "COLLEGE_LEAVE") return "College Leave";
  if (input.conductStatus && input.conductStatus !== "CONDUCTED") {
    if (input.conductStatus === "NO_CLASS") return "No Class";
    if (input.conductStatus === "FACULTY_LEAVE") return "Faculty Leave";
    if (input.conductStatus === "CANCELLED") return "Cancelled";
  }
  if (!input.lifecycleStatus) return "Not Started";
  if (input.lifecycleStatus === "DRAFT") return "Draft";
  if (input.lifecycleStatus === "SUBMITTED" || input.lifecycleStatus === "LOCKED") {
    return "Submitted";
  }
  return input.lifecycleStatus;
}
