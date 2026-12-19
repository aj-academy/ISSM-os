"use server";

import { toSafeClientError, type AppErrorCode } from "@/lib/errors/app-error";
import type { CalendarViewMode } from "@/lib/admissions/shared-calendar";
import {
  getStaffAvailabilitySlots,
  loadSharedAdmissionsCalendar,
} from "@/server/services/admissions/shared-calendar";

type Failure = {
  ok: false;
  message: string;
  code: AppErrorCode;
};

function failure(error: unknown): Failure {
  const safe = toSafeClientError(error);
  return { ok: false, message: safe.message, code: safe.code };
}

export async function loadSharedAdmissionsCalendarAction(input: {
  view: CalendarViewMode;
  rangeStartIso: string;
  rangeEndIso: string;
  staffUserId?: string | null;
}) {
  try {
    const data = await loadSharedAdmissionsCalendar(input);
    return { ok: true as const, data };
  } catch (error) {
    return failure(error);
  }
}

export async function getStaffAvailabilitySlotsAction(input: {
  staffUserId: string;
  windowStartIso: string;
  windowEndIso: string;
  durationMinutes: number;
  bufferMinutes?: number;
}) {
  try {
    const data = await getStaffAvailabilitySlots(input);
    return { ok: true as const, data };
  } catch (error) {
    return failure(error);
  }
}
