"use server";

import { toSafeClientError } from "@/lib/errors/app-error";
import {
  listTimetableEntryHistory,
  type TimetableHistoryItem,
} from "@/server/services/timetable/history";

export async function loadTimetableHistoryAction(entryId: string): Promise<{
  ok: boolean;
  message?: string;
  items?: TimetableHistoryItem[];
}> {
  try {
    const items = await listTimetableEntryHistory(entryId);
    return { ok: true, items };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message };
  }
}
