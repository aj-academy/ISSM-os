/**
 * Shared Admissions Calendar & Staff Availability calculation helpers.
 *
 * Supports:
 * - 30-minute, 40-minute, and custom start/end times with configurable buffers
 * - Staff availability from interviews, academic classes, working hours, leave, breaks & unavailable periods
 * - Day, week, month, faculty, and counsellor views
 */

export const CALENDAR_SLOT_PRESETS = [30, 40] as const;
export type CalendarViewMode = "day" | "week" | "month" | "faculty" | "counsellor";
export type CalendarEventKind =
  | "MET"
  | "INTERVIEW"
  | "COUNSELLING"
  | "FEE_DISCUSSION"
  | "ACADEMIC_CLASS"
  | "UNAVAILABLE"
  | "BREAK";

export type CalendarEventItem = {
  id: string;
  kind: CalendarEventKind;
  title: string;
  startAt: string;
  endAt: string;
  bufferMinutes: number;
  status: string;
  staffUserIds: string[];
  staffNames: string[];
  applicationId?: string | null;
  applicationNumber?: string | null;
  applicantName?: string | null;
  meetingLink?: string | null;
  venue?: string | null;
};

export type TimeInterval = {
  startMs: number;
  endMs: number;
  reason?: string;
};

export type AvailableSlot = {
  startAt: string;
  endAt: string;
  durationMinutes: number;
};

/**
 * Compute free bookable slots within [windowStartIso, windowEndIso] for a given
 * duration and buffer, excluding all busy intervals (existing interviews, academic
 * classes, breaks, leave, and unavailable periods).
 */
export function computeAvailableSlots(input: {
  windowStartIso: string;
  windowEndIso: string;
  durationMinutes: number;
  bufferMinutes?: number;
  stepMinutes?: number;
  busyIntervals: TimeInterval[];
}): AvailableSlot[] {
  const windowStart = new Date(input.windowStartIso).getTime();
  const windowEnd = new Date(input.windowEndIso).getTime();
  if (!Number.isFinite(windowStart) || !Number.isFinite(windowEnd) || windowEnd <= windowStart) {
    return [];
  }

  const durationMs = Math.max(10, Math.min(240, Math.round(input.durationMinutes))) * 60_000;
  const bufferMs = Math.max(0, Math.min(120, Math.round(input.bufferMinutes ?? 0))) * 60_000;
  const stepMs = Math.max(5, Math.min(60, Math.round(input.stepMinutes ?? 15))) * 60_000;

  const expandedBusy = input.busyIntervals
    .filter((b) => Number.isFinite(b.startMs) && Number.isFinite(b.endMs) && b.endMs > b.startMs)
    .map((b) => ({
      startMs: b.startMs - bufferMs,
      endMs: b.endMs + bufferMs,
    }));

  const slots: AvailableSlot[] = [];
  for (let cursor = windowStart; cursor + durationMs <= windowEnd; cursor += stepMs) {
    const slotEnd = cursor + durationMs;
    const collides = expandedBusy.some((b) => cursor < b.endMs && slotEnd > b.startMs);
    if (!collides) {
      slots.push({
        startAt: new Date(cursor).toISOString(),
        endAt: new Date(slotEnd).toISOString(),
        durationMinutes: Math.round(durationMs / 60_000),
      });
    }
  }
  return slots;
}

export function validateCustomSlotWindow(input: {
  startAt: string;
  endAt: string;
  minMinutes?: number;
  maxMinutes?: number;
}): { ok: true; durationMinutes: number } | { ok: false; message: string } {
  const startMs = new Date(input.startAt).getTime();
  const endMs = new Date(input.endAt).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    return { ok: false, message: "Enter valid start and end times." };
  }
  if (endMs <= startMs) {
    return { ok: false, message: "End time must be after start time." };
  }
  const durationMinutes = Math.round((endMs - startMs) / 60_000);
  const min = input.minMinutes ?? 10;
  const max = input.maxMinutes ?? 240;
  if (durationMinutes < min || durationMinutes > max) {
    return { ok: false, message: `Duration must be between ${min} and ${max} minutes.` };
  }
  return { ok: true, durationMinutes };
}
