"use server";

import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import {
  getStaffMoodTodayStatus,
  listOwnStaffMoodHistory,
  listStaffMoodInstitutionSummary,
  skipStaffMoodCheckin,
  submitStaffMoodCheckin,
  type StaffMoodAggregateDay,
  type StaffMoodHistoryItem,
  type StaffMoodTodayStatus,
} from "@/server/services/wellbeing/mood-checkin";

export type StaffMoodActionResult =
  | {
      ok: true;
      message: string;
      checkinDate?: string;
      today?: StaffMoodTodayStatus;
      history?: StaffMoodHistoryItem[];
      days?: StaffMoodAggregateDay[];
      timeZone?: string;
      fromDate?: string;
      toDate?: string;
      schemaStatus?: string;
    }
  | { ok: false; message: string; code?: string; schemaStatus?: string };

function safeFail(error: unknown, context: string): StaffMoodActionResult {
  const safe = toSafeClientError(error);
  if (safe.code === "INTERNAL_ERROR") {
    logger.error(context, {
      message: error instanceof Error ? error.message : String(error),
    });
  }
  return { ok: false, message: safe.message, code: safe.code };
}

export async function getStaffMoodTodayStatusAction(): Promise<StaffMoodActionResult> {
  try {
    const today = await getStaffMoodTodayStatus();
    return {
      ok: true,
      message: "ok",
      today,
      checkinDate: today.checkinDate,
      timeZone: today.timeZone,
      schemaStatus: today.status,
    };
  } catch (error) {
    return safeFail(error, "Staff mood today status failed");
  }
}

export async function submitStaffMoodCheckinAction(input: {
  moodScore: number;
  comment?: string | null;
}): Promise<StaffMoodActionResult> {
  try {
    const result = await submitStaffMoodCheckin(input);
    if (!result.ok) {
      return { ok: false, message: result.message, code: result.code };
    }
    return {
      ok: true,
      message: "Thanks — your check-in was saved privately.",
      checkinDate: result.checkinDate,
    };
  } catch (error) {
    return safeFail(error, "Staff mood submit failed");
  }
}

export async function skipStaffMoodCheckinAction(): Promise<StaffMoodActionResult> {
  try {
    const result = await skipStaffMoodCheckin();
    if (!result.ok) {
      return { ok: false, message: result.message, code: result.code };
    }
    return {
      ok: true,
      message: "Check-in skipped for today.",
      checkinDate: result.checkinDate,
    };
  } catch (error) {
    return safeFail(error, "Staff mood skip failed");
  }
}

export async function listOwnStaffMoodHistoryAction(): Promise<StaffMoodActionResult> {
  try {
    const listed = await listOwnStaffMoodHistory();
    return {
      ok: true,
      message: listed.message ?? "ok",
      history: listed.items,
      timeZone: listed.timeZone,
      schemaStatus: listed.status,
    };
  } catch (error) {
    return safeFail(error, "Staff mood history failed");
  }
}

export async function listStaffMoodInstitutionSummaryAction(input?: {
  fromDate?: string;
  toDate?: string;
}): Promise<StaffMoodActionResult> {
  try {
    const listed = await listStaffMoodInstitutionSummary(input);
    return {
      ok: true,
      message: listed.message ?? "ok",
      days: listed.days,
      timeZone: listed.timeZone,
      fromDate: listed.fromDate,
      toDate: listed.toDate,
      schemaStatus: listed.status,
    };
  } catch (error) {
    return safeFail(error, "Staff mood institution summary failed");
  }
}
