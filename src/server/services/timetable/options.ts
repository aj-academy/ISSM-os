import "server-only";

import { isPublicSupabaseConfigured } from "@/lib/env/public";
import { AppError } from "@/lib/errors/app-error";
import { requireTimetableManager } from "@/server/authz/timetable-access";
import { createAuthenticatedServerClient } from "@/server/db/authenticated-client";
import { listFacultyMappingOptions } from "@/server/services/academic-mapping/faculty-selector";
import { listAcademicSelectOptions } from "@/server/services/academic-mapping/options";

export async function listTimetableAssignmentOptions() {
  if (!isPublicSupabaseConfigured()) {
    return { masters: await listAcademicSelectOptions(), assignments: [] };
  }
  await requireTimetableManager();
  const supabase = await createAuthenticatedServerClient();
  const [{ data, error }, faculty] = await Promise.all([
    supabase
      .from("faculty_assignments")
      .select("id, faculty_profile_id, subject_id, programme_id, batch_id, semester_id, section_id, subjects(name, code)")
      .eq("status", "ACTIVE")
      .order("updated_at", { ascending: false })
      .limit(400),
    listFacultyMappingOptions(),
  ]);
  if (error) {
    throw new AppError("INTERNAL_ERROR");
  }
  const facultyNames = new Map(faculty.map((row) => [row.facultyProfileId, `${row.employeeId} — ${row.fullName}`]));
  return {
    masters: await listAcademicSelectOptions(),
    assignments: (data ?? []).map((row) => {
      const subject = row.subjects as { name?: string; code?: string } | null;
      const subjectName = `${subject?.code ?? ""} ${subject?.name ?? "Subject"}`.trim();
      const facultyName = facultyNames.get(row.faculty_profile_id) ?? "Faculty";
      return {
        id: row.id,
        facultyProfileId: row.faculty_profile_id,
        subjectId: row.subject_id,
        subjectName,
        facultyName,
        programmeId: row.programme_id,
        batchId: row.batch_id,
        semesterId: row.semester_id,
        sectionId: row.section_id,
        label: `${facultyName} · ${subjectName}`,
      };
    }),
  };
}
