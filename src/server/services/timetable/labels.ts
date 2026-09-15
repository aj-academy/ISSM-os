import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type { TimetableClassLabel } from "@/types/timetable";

export async function loadTimetableClassLabels(entryIds: string[]) {
  if (entryIds.length === 0) {
    return new Map<string, TimetableClassLabel>();
  }
  const supabase = await createAuthenticatedServerClient();
  const { data, error } = await supabase.rpc("timetable_class_labels", {
    p_entry_ids: entryIds,
  });
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  const labels = new Map<string, TimetableClassLabel>();
  for (const row of (data ?? []) as Array<{
    entry_id: string;
    subject_name: string;
    faculty_name: string;
    programme_name: string;
    batch_name: string;
    semester_name: string;
    section_name: string;
  }>) {
    labels.set(row.entry_id, {
      entryId: row.entry_id,
      subjectName: row.subject_name,
      facultyName: row.faculty_name,
      programmeName: row.programme_name,
      batchName: row.batch_name,
      semesterName: row.semester_name,
      sectionName: row.section_name,
    });
  }
  return labels;
}
