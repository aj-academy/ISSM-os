"use server";

import { revalidatePath } from "next/cache";
import { toSafeClientError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger/logger";
import { archiveTimetableEntry, createTimetableDraft, publishTimetableEntry, updateTimetableEntry } from "@/server/services/timetable/entries";
import { saveTimetableDraftBatch, validateTimetableDraftBatch } from "@/server/services/timetable/draft-batch";
import type { WeeklyDraftIssue } from "@/lib/timetable/weekly-draft";
import { cancelTimetableOccurrence, rescheduleTimetableOccurrence } from "@/server/services/timetable/exceptions";

export type TimetableActionResult =
  | { ok: true; message: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

export type TimetableBatchActionResult =
  | { ok: true; message: string; issues: WeeklyDraftIssue[] }
  | { ok: false; message: string; issues: WeeklyDraftIssue[] };

function formObject(formData: FormData) {
  return Object.fromEntries(formData.entries());
}

const PATHS = [
  "/academics/admin/timetable",
  "/academics/admin/scheduling",
  "/academics/coordinator/scheduling",
  "/coordinator/timetable",
  "/coordinator/scheduling",
  "/faculty/timetable",
  "/student/timetable",
  "/academics/admin",
  "/coordinator",
  "/faculty",
  "/student",
];

async function run(label: string, work: () => Promise<unknown>): Promise<TimetableActionResult> {
  try {
    await work();
    for (const path of PATHS) revalidatePath(path);
    return { ok: true, message: label };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Timetable action failed", { label });
    }
    return { ok: false, message: safe.message, fieldErrors: safe.fieldErrors };
  }
}

export async function validateTimetableDraftBatchAction(input: unknown): Promise<TimetableBatchActionResult> {
  try {
    const issues = await validateTimetableDraftBatch(input);
    return {
      ok: issues.length === 0,
      message: issues.length === 0 ? "No conflicts found." : "Validation found problems. Nothing was saved.",
      issues,
    };
  } catch (error) {
    const safe = toSafeClientError(error);
    return { ok: false, message: safe.message, issues: [] };
  }
}

export async function saveTimetableDraftBatchAction(input: unknown): Promise<TimetableBatchActionResult> {
  try {
    const result = await saveTimetableDraftBatch(input);
    if (!result.saved) {
      return { ok: false, message: "Validation found problems. Nothing was saved.", issues: result.issues };
    }
    for (const path of PATHS) revalidatePath(path);
    return { ok: true, message: "Draft periods saved.", issues: [] };
  } catch (error) {
    const safe = toSafeClientError(error);
    if (safe.code === "INTERNAL_ERROR") {
      logger.error("Timetable batch save failed");
    }
    return { ok: false, message: safe.message, issues: [] };
  }
}

export async function createTimetableAction(formData: FormData) {
  return run("Timetable draft saved.", () =>
    createTimetableDraft(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function updateTimetableAction(formData: FormData) {
  return run("Timetable updated.", () =>
    updateTimetableEntry(formObject(formData), String(formData.get("institutionId") ?? "")),
  );
}

export async function publishTimetableAction(formData: FormData) {
  return run("Timetable published.", () => publishTimetableEntry(formObject(formData)));
}

export async function archiveTimetableAction(formData: FormData) {
  return run("Timetable archived.", () => archiveTimetableEntry(formObject(formData)));
}

export async function cancelOccurrenceAction(formData: FormData) {
  return run("Occurrence cancelled.", () => cancelTimetableOccurrence(formObject(formData)));
}

export async function rescheduleOccurrenceAction(formData: FormData) {
  return run("Occurrence rescheduled.", () => rescheduleTimetableOccurrence(formObject(formData)));
}
