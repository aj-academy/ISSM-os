import "server-only";

import { AppError } from "@/lib/errors/app-error";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import type { TimetableClassLabel } from "@/types/timetable";

export type TimetableEntryAssignmentRef = {
  entryId: string;
  assignmentId: string;
};

function nameOf(value: unknown, fallback = ""): string {
  if (value == null) return fallback;
  if (typeof value === "string") return value;
  if (typeof value === "object" && "name" in (value as object)) {
    const name = (value as { name?: unknown }).name;
    return typeof name === "string" ? name : fallback;
  }
  return fallback;
}

/**
 * Display names for timetable entries the caller may already see.
 * Primary path: SECURITY DEFINER RPC (students cannot join assignments).
 * Gap fill: flat assignment + dimension reads when RPC omits DRAFT rows
 * (or campus) so faculty week/attendance stay consistent without a second
 * nested embed fan-out when the RPC is complete.
 */
export async function loadTimetableClassLabels(
  entryIds: string[],
  entryAssignments?: TimetableEntryAssignmentRef[],
) {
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
    campus_name?: string | null;
  }>) {
    labels.set(row.entry_id, {
      entryId: row.entry_id,
      subjectName: row.subject_name,
      facultyName: row.faculty_name,
      programmeName: row.programme_name,
      batchName: row.batch_name,
      semesterName: row.semester_name,
      sectionName: row.section_name,
      campusName: row.campus_name ?? null,
    });
  }

  const missing = entryIds.filter((id) => {
    const label = labels.get(id);
    return !label || !label.subjectName || !label.sectionName;
  });
  if (missing.length === 0 || !entryAssignments?.length) {
    return labels;
  }

  const assignmentByEntry = new Map(
    entryAssignments.map((row) => [row.entryId, row.assignmentId] as const),
  );
  const assignmentIds = [
    ...new Set(
      missing
        .map((entryId) => assignmentByEntry.get(entryId))
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  if (assignmentIds.length === 0) {
    return labels;
  }

  const { data: assignmentRows, error: assignmentError } = await supabase
    .from("faculty_assignments")
    .select(
      "id, subject_id, faculty_profile_id, programme_id, batch_id, semester_id, section_id",
    )
    .in("id", assignmentIds);
  if (assignmentError) {
    throw new AppError("INTERNAL_ERROR");
  }
  const assignments = assignmentRows ?? [];
  if (assignments.length === 0) {
    return labels;
  }

  const subjectIds = [...new Set(assignments.map((row) => String(row.subject_id)).filter(Boolean))];
  const facultyIds = [
    ...new Set(assignments.map((row) => String(row.faculty_profile_id)).filter(Boolean)),
  ];
  const programmeIds = [
    ...new Set(assignments.map((row) => String(row.programme_id)).filter(Boolean)),
  ];
  const batchIds = [...new Set(assignments.map((row) => String(row.batch_id)).filter(Boolean))];
  const semesterIds = [
    ...new Set(assignments.map((row) => String(row.semester_id)).filter(Boolean)),
  ];
  const sectionIds = [...new Set(assignments.map((row) => String(row.section_id)).filter(Boolean))];

  const [subjectsRes, facultyRes, programmesRes, batchesRes, semestersRes, sectionsRes] =
    await Promise.all([
      subjectIds.length
        ? supabase.from("subjects").select("id, name").in("id", subjectIds).limit(subjectIds.length)
        : Promise.resolve({ data: [] as Array<{ id: string; name: string | null }>, error: null }),
      facultyIds.length
        ? supabase
            .from("faculty_profiles")
            .select("id, full_name")
            .in("id", facultyIds)
            .limit(facultyIds.length)
        : Promise.resolve({
            data: [] as Array<{ id: string; full_name: string | null }>,
            error: null,
          }),
      programmeIds.length
        ? supabase
            .from("programmes")
            .select("id, name")
            .in("id", programmeIds)
            .limit(programmeIds.length)
        : Promise.resolve({ data: [] as Array<{ id: string; name: string | null }>, error: null }),
      batchIds.length
        ? supabase.from("batches").select("id, name").in("id", batchIds).limit(batchIds.length)
        : Promise.resolve({ data: [] as Array<{ id: string; name: string | null }>, error: null }),
      semesterIds.length
        ? supabase
            .from("semesters")
            .select("id, name")
            .in("id", semesterIds)
            .limit(semesterIds.length)
        : Promise.resolve({ data: [] as Array<{ id: string; name: string | null }>, error: null }),
      sectionIds.length
        ? supabase
            .from("sections")
            .select("id, name, campus_id")
            .in("id", sectionIds)
            .limit(sectionIds.length)
        : Promise.resolve({
            data: [] as Array<{ id: string; name: string | null; campus_id: string | null }>,
            error: null,
          }),
    ]);

  if (
    subjectsRes.error ||
    facultyRes.error ||
    programmesRes.error ||
    batchesRes.error ||
    semestersRes.error ||
    sectionsRes.error
  ) {
    throw new AppError("INTERNAL_ERROR");
  }

  const campusIds = [
    ...new Set(
      (sectionsRes.data ?? [])
        .map((row) => (row.campus_id ? String(row.campus_id) : ""))
        .filter(Boolean),
    ),
  ];
  const campusNameById = new Map<string, string>();
  if (campusIds.length > 0) {
    const { data: campuses, error: campusError } = await supabase
      .from("campuses")
      .select("id, name")
      .in("id", campusIds)
      .limit(campusIds.length);
    if (campusError) {
      throw new AppError("INTERNAL_ERROR");
    }
    for (const campus of campuses ?? []) {
      campusNameById.set(String(campus.id), String(campus.name ?? ""));
    }
  }

  const subjectNameById = new Map(
    (subjectsRes.data ?? []).map((row) => [String(row.id), nameOf(row)] as const),
  );
  const facultyNameById = new Map(
    (facultyRes.data ?? []).map(
      (row) => [String(row.id), String(row.full_name ?? "")] as const,
    ),
  );
  const programmeNameById = new Map(
    (programmesRes.data ?? []).map((row) => [String(row.id), nameOf(row)] as const),
  );
  const batchNameById = new Map(
    (batchesRes.data ?? []).map((row) => [String(row.id), nameOf(row)] as const),
  );
  const semesterNameById = new Map(
    (semestersRes.data ?? []).map((row) => [String(row.id), nameOf(row)] as const),
  );
  const sectionById = new Map(
    (sectionsRes.data ?? []).map((row) => {
      const campusId = row.campus_id ? String(row.campus_id) : null;
      return [
        String(row.id),
        {
          name: nameOf(row),
          campusName: campusId ? (campusNameById.get(campusId) ?? null) : null,
        },
      ] as const;
    }),
  );
  const assignmentById = new Map(assignments.map((row) => [String(row.id), row] as const));

  for (const entryId of missing) {
    const assignmentId = assignmentByEntry.get(entryId);
    if (!assignmentId) continue;
    const assignment = assignmentById.get(assignmentId);
    if (!assignment) continue;
    const section = sectionById.get(String(assignment.section_id));
    labels.set(entryId, {
      entryId,
      subjectName: subjectNameById.get(String(assignment.subject_id)) || "Subject",
      facultyName: facultyNameById.get(String(assignment.faculty_profile_id)) || "Faculty",
      programmeName: programmeNameById.get(String(assignment.programme_id)) || "Programme",
      batchName: batchNameById.get(String(assignment.batch_id)) || "Batch",
      semesterName: semesterNameById.get(String(assignment.semester_id)) || "Semester",
      sectionName: section?.name || "Section",
      campusName: section?.campusName ?? null,
    });
  }

  return labels;
}
